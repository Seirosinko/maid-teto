import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { withSettings } from "../src/settings.js";
import { setMoney, currencies, categories } from "../src/currencies.js";
import { readyApis } from "../src/providers.js";
import { modelsFor, runModel, aiOn } from "../src/ai.js";
import { visionModels } from "../src/vision.js";
import { fmt, parseAmount, matchCurrency, matchCategory, moneyOn, activeCurrencies, defaultCurrency, addEntry, makeEntry } from "../src/money.js";
import { buildCommands } from "../src/commands.js";
import { appMoneyRules } from "../src/persona.js";
import { parseJsonc } from "../scripts/settings-file.mjs";
import { convert } from "../scripts/config.mjs";

afterEach(() => setMoney());
const example = await import("../config.example.js");
const template = convert({ ...example, App: { ...example.App, timezone: "Europe/Berlin" } }).settings;
const FREE = ["@cf/openai/gpt-oss-120b", "@cf/meta/llama-4-scout-17b-16e-instruct"];

test("jsonc: comments and extra commas go, text in quotes stays", () => {
  assert.deepEqual(parseJsonc('{ // hi\n "a": "http://x, ]", /* no */ "b": [1, 2,], }'), { a: "http://x, ]", b: [1, 2] });
});

test("config.example.js gives the settings the app expects", () => {
  const e = withSettings(template);
  const before = { APP_URL: "", TIMEZONE: "Europe/Berlin", ANYTIME_NUDGE_TIME: "20:00", DISCORD_MENTION: "me", SUMMARY_EVERY_HOURS: "3",
    SUMMARY_START: "07:00", SUMMARY_END: "22:00", NOTIFY_ON_DONE: "true", SNOOZE_MINUTES: "10", NAG_AFTER_MINUTES: "30", AI_ENABLED: "true",
    AI_FALLBACK_MODEL: FREE.join(","), CLAUDE_DAILY_CAP_USD: "0.04", CLAUDE_EFFORT: "low", DREAM_TIME: "03:00", LORE_PAGE: "Kasane_Teto",
    MEMORY_FORGET_DAYS: "180", WAKE_TIME: "07:00", WAKE_NAGS: "15,30,60", NOTION_USD_SOURCE: "",
    NOTION_READING_SOURCE: "", MONEY_DEFAULT_CURRENCY: "USD" };
  for (const [k, v] of Object.entries(before)) assert.equal(e[k], v, k);
});

test("old flat settings pass through untouched", () => {
  const old = { TIMEZONE: "Asia/Jakarta", WAKE_NAGS: "5", NOTION_IDR_SOURCE: "x", AI_MODEL: "claude-haiku-5-5" };
  assert.deepEqual(withSettings(old), old);
  assert.deepEqual(modelsFor(old), ["claude-haiku-5-5", ...FREE]);
});

test("switching things off", () => {
  const e = withSettings({ WAKE_UP: { enabled: false, time: "07:00" }, MEMORY: { dream: false, dreamTime: "03:00" }, READING: { enabled: false, notion: "r" },
    REMINDERS: { summary: { enabled: false, everyHours: 3 }, messageWhenDone: false }, AI_SETTINGS: { enabled: false }, AI: {}, NOTION_TOKEN: "t",
    MONEY: { enabled: false, currencies: [{ code: "EGP", notion: "x" }] } });
  assert.deepEqual([e.WAKE_TIME, e.DREAM_TIME, e.NOTION_READING_SOURCE, e.SUMMARY_EVERY_HOURS, e.NOTIFY_ON_DONE], ["", "", "", "", "false"]);
  assert.equal(aiOn(e), false);
  assert.equal(moneyOn(e), false);
});

const APIS = [
  { provider: "gemini", model: "g-model", key: "GEMINI_API_KEY", pictures: true },
  { provider: "claude", model: "claude-haiku-5-5", key: "MY_CLAUDE" },
  { provider: "my-ai", url: "https://ai.example/v1/", model: "own", key: "OWN_KEY", price: { in: 1, out: 2 } },
];

test("an empty list, or keys that aren't set, means the free models", () => {
  assert.deepEqual(modelsFor(withSettings({ AI_SETTINGS: { apis: [] } })), FREE);
  assert.deepEqual(modelsFor(withSettings({ AI_SETTINGS: { apis: APIS } })), FREE);
  assert.deepEqual(visionModels(withSettings({ AI_SETTINGS: {} })), [FREE[1]]);
});

test("your AIs with a key come first, in your order", () => {
  const e = withSettings({ AI_SETTINGS: { apis: APIS }, GEMINI_API_KEY: "a", MY_CLAUDE: "b", OWN_KEY: "c" });
  assert.deepEqual(modelsFor(e), ["g-model", "claude-haiku-5-5", "own", ...FREE]);
  assert.deepEqual(visionModels(e), ["g-model", "claude-haiku-5-5", FREE[1]]);
  assert.equal(aiOn(e), true); // even without Cloudflare's AI
});

test("a real key pasted into the settings is refused and never logged", (t) => {
  const log = t.mock.method(console, "log", () => {});
  assert.deepEqual(readyApis({ AI_APIS: [{ provider: "openai", model: "m", key: "sk-secret123" }, { provider: "nope", model: "m", key: "K" }, { provider: "x", url: "http://a", model: "m", key: "K" }], K: "1" }), []);
  assert.equal(log.mock.callCount(), 3);
  assert.ok(!JSON.stringify(log.mock.calls.map((c) => c.arguments)).includes("sk-secret"));
});

test("asks another AI the OpenAI way, counts its cost, and stops at the daily limit", async (t) => {
  const kv = new Map(), calls = [];
  t.mock.method(globalThis, "fetch", async (url, o) => {
    calls.push({ url, auth: o.headers.Authorization, body: JSON.parse(o.body) });
    return Response.json({ choices: [{ message: { content: "<think>x</think>hmph." } }], usage: { prompt_tokens: 1000, completion_tokens: 500 } });
  });
  const e = withSettings({ AI_SETTINGS: { apis: APIS, dailyLimitUSD: 0.002 }, OWN_KEY: "c", HABITS: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v) } });
  const r = await runModel(e, "own", { messages: [{ role: "user", content: "hi" }], max_tokens: 100 });
  assert.equal(r.output, "hmph.");
  assert.equal(r.cost, 0.002);
  assert.deepEqual([calls[0].url, calls[0].auth, calls[0].body.model, calls[0].body.max_tokens], ["https://ai.example/v1/chat/completions", "Bearer c", "own", 2148]);
  await assert.rejects(runModel(e, "own", { messages: [] }), /budget/);
  assert.equal(calls.length, 1);
});

test("an error or empty answer from an AI is thrown, so the next one answers", async (t) => {
  const e = withSettings({ AI_SETTINGS: { apis: APIS }, GEMINI_API_KEY: "secret-value" });
  const f = t.mock.method(globalThis, "fetch", async () => new Response("no", { status: 401 }));
  await assert.rejects(runModel(e, "g-model", { messages: [] }), (x) => /401 \(check GEMINI_API_KEY\)/.test(x.message) && !x.message.includes("secret-value"));
  f.mock.mockImplementation(async () => Response.json({ choices: [{ message: { content: "" } }] }));
  await assert.rejects(runModel(e, "g-model", { messages: [] }), /empty/);
});

test("your own currencies: only a code is needed", async (t) => {
  const e = withSettings({ NOTION_TOKEN: "t", MONEY: { default: "JPY", currencies: [{ code: "jpy", words: ["yen"], notion: "src-jpy" }, { code: "USD", notion: "" }, { code: "bad code" }] } });
  assert.deepEqual(currencies().map((c) => c.code), ["JPY", "USD"]);
  assert.deepEqual([fmt(1234.4, "JPY"), fmt(-4.5, "USD")], ["¥1,234", "-$4.5"]);
  assert.deepEqual([matchCurrency("yen"), matchCurrency("dollars", "USD"), matchCurrency("$"), matchCurrency("??")], ["JPY", "USD", "USD", "JPY"]);
  assert.deepEqual([parseAmount("¥500"), parseAmount("50k yen"), parseAmount("$4.50"), parseAmount("20rb")], [500, 50000, 4.5, 20000]);
  assert.deepEqual([moneyOn(e), activeCurrencies(e), defaultCurrency(e)], [true, ["JPY"], "JPY"]);
  const f = t.mock.method(globalThis, "fetch", async () => Response.json({ id: "p" }));
  await addEntry(e, makeEntry({ amount: "500 yen", item: "tea" }, { date: "2026-12-25", defaultCurrency: "JPY" }).entry);
  assert.equal(JSON.parse(f.mock.calls[0].arguments[1].body).parent.data_source_id, "src-jpy");
  assert.match(appMoneyRules("JPY"), /"currency":"JPY or USD"/);
  assert.deepEqual(buildCommands().find((c) => c.name === "spend").options[0].choices.map((c) => c.value), ["JPY", "USD"]);
});

test("your own categories, always with Other", () => {
  withSettings({ MONEY: { categories: ["Games", "Food, drinks"] } });
  assert.deepEqual(categories(), ["Games", "Food drinks", "Other"]);
  assert.deepEqual([matchCategory("games"), matchCategory("uber")], ["Games", "Other"]);
});

test("Claude in the list uses the secret you named", async (t) => {
  const f = t.mock.method(globalThis, "fetch", async () => Response.json({ id: "m", type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: "hmph." }], usage: { input_tokens: 1, output_tokens: 1 } }));
  const r = await runModel(withSettings({ AI_SETTINGS: { apis: APIS }, MY_CLAUDE: "my-key" }), "claude-haiku-5-5", { messages: [{ role: "user", content: "hi" }] });
  assert.equal(r.output, "hmph.");
  const h = new Headers(f.mock.calls[0].arguments[1].headers);
  assert.match(h.get("authorization") || h.get("x-api-key"), /my-key$/);
});

test("an AI on your own PC: only with LOCAL, no key sent, and no address that only looks local", async (t) => {
  const line = (url) => ({ AI_APIS: [{ provider: "ollama", model: "tiny", url }], LOCAL: "true" });
  assert.equal(readyApis(line("http://localhost:11434/v1")).length, 1);
  assert.equal(readyApis({ ...line("http://localhost:11434/v1"), LOCAL: undefined }).length, 0);
  t.mock.method(console, "log", () => {});
  for (const url of ["http://localhost.evil.example/v1", "http://localhost:1@evil.example", "http://192.168.1.5:11434", "http://evil.example/localhost"]) assert.equal(readyApis(line(url)).length, 0, url);
  let sent;
  t.mock.method(globalThis, "fetch", async (url, o) => { sent = { url, ...o }; return new Response('{"choices":[{"message":{"content":"hi"}}]}'); });
  assert.equal((await runModel(line("http://localhost:11434/v1"), "tiny", { messages: [{ role: "user", content: "x" }] })).output, "hi");
  assert.deepEqual([sent.url, sent.headers.Authorization, sent.redirect], ["http://localhost:11434/v1/chat/completions", undefined, "manual"]);
});
