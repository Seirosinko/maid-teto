import { test } from "node:test";
import assert from "node:assert/strict";
import {
  matchCategory, matchCurrency, parseAmount, fmt, makeEntry, toProperties, fromPage, summarize,
  moneyText, loadRows, addEntry, trashEntry, moneyOn, activeCurrencies, readAmount,
} from "../src/money.js";
import { runActions, facts } from "../src/chat.js";
import { buttons, buildPayload } from "../src/messages.js";
import { COMMANDS } from "../src/commands.js";

const EGP = "11111111-1111-4111-8111-111111111111";
const IDR = "22222222-2222-4222-8222-222222222222";
const env = { NOTION_TOKEN: "ntn_test", NOTION_EGP_SOURCE: EGP, NOTION_IDR_SOURCE: IDR, MONEY_DEFAULT_CURRENCY: "EGP" };

/** Swap fetch for a fake Notion that records every call. */
function fakeNotion(handler) {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const call = { url: String(url), method: init.method || "GET", headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null };
    calls.push(call);
    const { status = 200, json = {} } = (await handler(call)) || {};
    return new Response(JSON.stringify(json), { status });
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}

const page = (id, item, amount, type, category, date) => ({
  object: "page", id,
  properties: {
    Item: { type: "title", title: [{ plain_text: item }] },
    Amount: { type: "number", number: amount },
    Type: { type: "select", select: { name: type } },
    Category: { type: "select", select: { name: category } },
    Date: { type: "date", date: { start: date } },
  },
});

test("categories: exact names, loose words and fallback", () => {
  assert.equal(matchCategory("Cafe and Snacks"), "Cafe & Snacks");
  assert.equal(matchCategory("food"), "Food");
  assert.equal(matchCategory("koshary"), "Food");
  assert.equal(matchCategory("uber to uni"), "Transport");
  assert.equal(matchCategory("printing notes"), "Study & Printing");
  assert.equal(matchCategory("coffee"), "Cafe & Snacks");
  assert.equal(matchCategory("spend"), "Other");          // "pen" inside a word doesn't count
  assert.equal(matchCategory("mystery thing"), "Other");
});

test("currencies: pounds and rupiah words", () => {
  assert.equal(matchCurrency("LE"), "EGP");
  assert.equal(matchCurrency("pounds"), "EGP");
  assert.equal(matchCurrency("rupiah"), "IDR");
  assert.equal(matchCurrency("rp"), "IDR");
  assert.equal(matchCurrency("", "IDR"), "IDR");
  assert.equal(matchCurrency("dollars", "nonsense"), "EGP");
});

test("amounts: plain, k/rb/jt, Indonesian and English separators", () => {
  assert.equal(parseAmount(45), 45);
  assert.equal(parseAmount("45.5"), 45.5);
  assert.equal(parseAmount("2.5k"), 2500);
  assert.equal(parseAmount("50rb"), 50000);
  assert.equal(parseAmount("1,5jt"), 1500000);
  assert.equal(parseAmount("1.250.000"), 1250000);
  assert.equal(parseAmount("1,250.50"), 1250.5);
  assert.equal(parseAmount("Rp 20.000"), 20000);
  assert.equal(parseAmount("0"), null);
  assert.equal(parseAmount("-5"), null);
  assert.equal(parseAmount("lots"), null);
});

test("money is shown in each currency's style", () => {
  assert.equal(fmt(1234.5, "EGP"), "E£1,234.5");
  assert.equal(fmt(-45, "EGP"), "-E£45");
  assert.equal(fmt(1250000, "IDR"), "Rp 1.250.000");
});

test("makeEntry fills in type, category, currency and date", () => {
  const { entry } = makeEntry({ kind: "expense", amount: "45", item: "koshary" }, { date: "2026-12-12", defaultCurrency: "EGP" });
  assert.deepEqual(entry, { item: "koshary", amount: 45, type: "Expense", category: "Food", currency: "EGP", date: "2026-12-12", notes: "" });
  const inc = makeEntry({ kind: "income", amount: 500, item: "pocket money", currency: "rupiah" }, { date: "2026-12-12" }).entry;
  assert.equal(inc.type, "Income");
  assert.equal(inc.category, "Other");
  assert.equal(inc.currency, "IDR");
  assert.ok(makeEntry({ amount: 0, item: "x" }, { date: "2026-12-12" }).error);
  assert.ok(makeEntry({ amount: 5, item: " " }, { date: "2026-12-12" }).error);
});

test("Notion properties match the database columns", () => {
  const p = toProperties({ item: "koshary", amount: 45, type: "Expense", category: "Food", date: "2026-12-12", notes: "with extra sauce" });
  assert.deepEqual(Object.keys(p).sort(), ["Amount", "Category", "Date", "Item", "Notes", "Type"]);
  assert.equal(p.Item.title[0].text.content, "koshary");
  assert.equal(p.Amount.number, 45);
  assert.equal(p.Type.select.name, "Expense");
  assert.equal(p.Date.date.start, "2026-12-12");
  assert.ok(!("Notes" in toProperties({ item: "a", amount: 1, type: "Expense", category: "Food", date: "2026-12-12", notes: "" })));
});

test("summary: balance over all time, month totals, categories, today", () => {
  const rows = [
    page("1", "Salary", 3000, "Income", "Other", "2026-11-30"),
    page("2", "Rent", 1500, "Expense", "Bills", "2026-12-01"),
    page("3", "Koshary", 45, "Expense", "Food", "2026-12-12"),
    page("4", "Coffee", 30, "Expense", "Cafe & Snacks", "2026-12-12"),
    page("5", "Pocket money", 200, "Income", "Other", "2026-12-05"),
  ].map(fromPage);
  const s = summarize(rows, "2026-12-12", "EGP");
  assert.equal(s.balance, 3000 - 1500 - 45 - 30 + 200);
  assert.equal(s.income, 200);
  assert.equal(s.spent, 1575);
  assert.equal(s.today, 75);
  assert.deepEqual(s.byCategory.map((c) => c.name), ["Bills", "Food", "Cafe & Snacks"]);
  assert.equal(s.recent[0].date, "2026-12-12");
  assert.match(moneyText(s), /EGP: balance E£1,625/);
});

test("loadRows asks Notion for only the needed columns and follows pages", async () => {
  const n = fakeNotion(({ body }) => body.start_cursor
    ? { json: { results: [page("b", "Tea", 10, "Expense", "Cafe & Snacks", "2026-12-12")], has_more: false } }
    : { json: { results: [page("a", "Bus", 5, "Expense", "Transport", "2026-12-12")], has_more: true, next_cursor: "next" } });
  try {
    const rows = await loadRows(env, "EGP");
    assert.deepEqual(rows.map((r) => r.item), ["Bus", "Tea"]);
    assert.equal(n.calls.length, 2);
    assert.match(n.calls[0].url, new RegExp(`/v1/data_sources/${EGP}/query\\?filter_properties=Item&filter_properties=Amount`));
    assert.equal(n.calls[0].headers["Notion-Version"], "2026-12-01");
    assert.equal(n.calls[0].headers.Authorization, "Bearer ntn_test");
    assert.equal(n.calls[1].body.start_cursor, "next");
  } finally { n.restore(); }
});

test("addEntry and trashEntry send the right requests; errors are readable", async () => {
  const n = fakeNotion(({ method }) => (method === "POST" ? { json: { id: "page-1" } } : { json: {} }));
  try {
    const id = await addEntry(env, { item: "Bus", amount: 5, type: "Expense", category: "Transport", currency: "IDR", date: "2026-12-12", notes: "" });
    assert.equal(id, "page-1");
    assert.deepEqual(n.calls[0].body.parent, { type: "data_source_id", data_source_id: IDR });
    await trashEntry(env, "page-1");
    assert.equal(n.calls[1].method, "PATCH");
    assert.match(n.calls[1].url, /\/v1\/pages\/page-1$/);
    assert.deepEqual(n.calls[1].body, { in_trash: true });
  } finally { n.restore(); }
  const bad = fakeNotion(() => ({ status: 404, json: { message: "not found" } }));
  try {
    await assert.rejects(addEntry(env, { item: "x", amount: 1, type: "Expense", category: "Other", currency: "EGP", date: "2026-12-12" }), /Connections/);
  } finally { bad.restore(); }
});

test("money is on only with a token and a database", () => {
  assert.equal(moneyOn(env), true);
  assert.equal(moneyOn({ ...env, NOTION_TOKEN: "" }), false);
  assert.deepEqual(activeCurrencies({ ...env, NOTION_IDR_SOURCE: "" }), ["EGP"]);
});

test("Teto's money action logs to Notion and reports it", async () => {
  const kv = new Map();
  const fakeEnv = { ...env, HABITS: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v) } };
  const n = fakeNotion(() => ({ json: { id: "p-42" } }));
  try {
    const r = await runActions(fakeEnv, { habits: [], done: {} }, { date: "2026-12-12", minutes: 600 },
      [{ type: "money", kind: "expense", amount: 45, item: "koshary", currency: "LE" }, { type: "money", amount: 0, item: "nothing" }],
      { clock: () => "10:00" });
    assert.equal(n.calls.length, 1);
    assert.equal(n.calls[0].body.properties.Category.select.name, "Food");
    assert.deepEqual(r.logged, [{ id: "p-42", label: "-E£45 koshary" }]);
    assert.match(r.notes[0], /Logged -E£45 koshary \(Food\)/);
    assert.match(r.notes[1], /amount/);
  } finally { n.restore(); }
  const off = await runActions({ HABITS: fakeEnv.HABITS }, { habits: [], done: {} }, { date: "2026-12-12", minutes: 600 },
    [{ type: "money", amount: 5, item: "tea" }], { clock: () => "10:00" });
  assert.match(off.notes[0], /isn't connected/);
});

test("chat facts include the money summary when given", () => {
  const text = facts({ habits: [], done: {} }, { date: "2026-12-12", minutes: 600 }, { tz: "Europe/Helsinki", clock: () => "", money: "EGP: balance E£100" });
  assert.match(text, /MONEY \(from the Notion money tracker\):\nEGP: balance E£100/);
  assert.doesNotMatch(facts({ habits: [], done: {} }, { date: "2026-12-12", minutes: 600 }, { tz: "x", clock: () => "" }), /MONEY/);
});

test("logged card has an Undo button; money card shows each currency", () => {
  const b = buttons("logged", { id: "p-42" });
  assert.equal(b[0].components[0].custom_id, "unlog:p-42");
  const card = buildPayload("logged", { type: "Expense", amountText: "E£45", item: "koshary", category: "Food", date: "2026-12-12", line: "hmph." }).embeds[0];
  assert.match(card.description, /-E£45  koshary/);
  const s = summarize([fromPage(page("1", "Salary", 100, "Income", "Other", "2026-12-01"))], "2026-12-12", "IDR");
  const m = buildPayload("money", { reports: [s], line: "ok" }).embeds[0];
  assert.equal(m.fields[0].value, "**Rp 100**");
});

test("money slash commands are valid for Discord", () => {
  const byName = Object.fromEntries(COMMANDS.map((c) => [c.name, c]));
  for (const name of ["spend", "earn", "money"]) assert.ok(byName[name], name);
  for (const name of ["spend", "earn"]) {
    const [cur, amount] = byName[name].options;
    assert.equal(cur.name, "currency");                    // pick EGP or IDR first
    assert.equal(cur.required, true);
    assert.deepEqual(cur.choices.map((c) => c.value), ["EGP", "IDR"]);
    assert.equal(amount.name, "amount");
    assert.equal(amount.type, 3);                          // text, so 50k / 20rb / 1,5jt can be typed
  }
  for (const c of COMMANDS) {
    assert.ok(c.description.length <= 100, c.name);
    for (const o of c.options || []) {
      assert.ok(o.description.length <= 100, `${c.name}.${o.name}`);
      assert.ok(!o.choices || o.choices.length <= 25);
    }
    // Discord wants required options before optional ones.
    const req = (c.options || []).map((o) => !!o.required);
    assert.deepEqual(req, [...req].sort((a, b) => b - a), c.name);
  }
});

test("readAmount: shorthand is read directly, words go to Teto's AI", async () => {
  let asked = [];
  const aiEnv = (answer) => ({
    AI_ENABLED: "true",
    AI: { run: async (model, input) => { asked.push(input.messages[1].content); return { response: answer }; } },
  });
  // Typed shorthand never needs the AI.
  for (const [typed, want] of [["50k", 50000], ["20rb", 20000], ["1,5jt", 1500000], ["1.250.000", 1250000], ["Rp 15.000", 15000], ["45", 45]]) {
    assert.equal(await readAmount(aiEnv('{"amount": 1}'), typed, "IDR"), want, typed);
  }
  assert.equal(asked.length, 0);
  // Words are read by the AI.
  assert.equal(await readAmount(aiEnv('{"amount": 20000}'), "dua puluh ribu", "IDR"), 20000);
  assert.equal(await readAmount(aiEnv('{"amount": "500000"}'), "setengah juta", "IDR"), 500000);
  assert.equal(asked.at(-1), "setengah juta");
  // Nonsense stays nonsense, and without AI only shorthand works.
  assert.equal(await readAmount(aiEnv('{"amount": null}'), "banana", "IDR"), null);
  assert.equal(await readAmount({}, "dua puluh ribu", "IDR"), null);
  assert.equal(await readAmount({}, "75rb", "IDR"), 75000);
});

test("Teto's money action reads AI words for the amount too", async () => {
  const fakeEnv = {
    ...env, AI_ENABLED: "true", AI: { run: async () => ({ response: '{"amount": 20000}' }) },
    HABITS: { get: async () => null, put: async () => {} },
  };
  const n = fakeNotion(() => ({ json: { id: "p-1" } }));
  try {
    const r = await runActions(fakeEnv, { habits: [], done: {} }, { date: "2026-12-12", minutes: 600 },
      [{ type: "money", amount: "dua puluh ribu", item: "nasi goreng", currency: "rupiah" }], { clock: () => "10:00" });
    assert.equal(n.calls[0].body.properties.Amount.number, 20000);
    assert.equal(n.calls[0].body.parent.data_source_id, IDR);
    assert.deepEqual(r.logged, [{ id: "p-1", label: "-Rp 20.000 nasi goreng" }]);
  } finally { n.restore(); }
});

test("income for a repaid debt goes to Debt, other income to Other", async () => {
  const { makeEntry } = await import("../src/money.js");
  assert.equal(makeEntry({ kind: "income", amount: 155, item: "debt" }, { date: "2026-12-14" }).entry.category, "Debt");
  assert.equal(makeEntry({ kind: "income", amount: 155, item: "salary" }, { date: "2026-12-14" }).entry.category, "Other");
});
