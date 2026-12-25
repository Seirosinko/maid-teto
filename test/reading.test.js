import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { cookieFor } from "./login-helper.mjs";
import { cleanReading, readingHabit, readingRow, noteText } from "../src/reading.js";
import { splitBook, pathOf, sameBook, readSpelling, tidyBook } from "../src/books.js";
import { cellValue } from "../src/readinglog.js";
import { askedMode, modeAction, cleanSession, cleanModes, modeFacts } from "../src/modes.js";

const TEXT = "Santiago decides to follow his dream and sells his sheep to the merchant so he can sail to Africa.";
function setup(answer, extra = {}) {
  const kv = new Map([["state", JSON.stringify({ habits: [{ id: "a", name: "Read 20 pages", time: "", created: "2026-12-01" }], done: {} })]]);
  const seen = [];
  const env = {
    APP_PASSWORD: "test", TIMEZONE: "Europe/Helsinki", LORE_PAGE: "", AI_MODEL: "@cf/openai/gpt-oss-120b",
    AI: { run: async (m, input) => { seen.push(input); if (!answer) throw new Error("down"); return { response: answer }; } },
    HABITS: { get: async (k, t) => { const v = kv.get(k) ?? null; return v && t === "json" ? JSON.parse(v) : v; }, put: async (k, v) => { kv.set(k, v); }, delete: async (k) => { kv.delete(k); } },
    ...extra,
  };
  const call = async (method, path, body, pass = "test") => {
    const r = await worker.fetch(new Request("https://x" + path, { method, headers: await cookieFor(pass), body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} });
    return { status: r.status, data: await r.json() };
  };
  return { kv, seen, call, log: () => JSON.parse(kv.get("readings") || "[]") };
}
async function withNotion(handler, run) {
  const real = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), method: init.method, body: init.body && JSON.parse(init.body) }); return handler(calls.length); };
  try { await run(calls); } finally { globalThis.fetch = real; }
}
const NOTION = { NOTION_TOKEN: "x", NOTION_READING_SOURCE: "src" };
const book = { title: "The Alchemist", chapter: "part 1", text: TEXT, minutes: 31 };

test("reading: notes are saved as they are, even when the AI is down, and tick the reading habit", async () => {
  const { call, log } = setup(null);
  const { data } = await call("POST", "/api/readings", { ...book, text: "it was good" });
  assert.deepEqual(data.changes, [{ habit: "a", done: true }]);
  assert.equal(log()[0].text, "it was good");
  assert.match(data.notes[0], /The Alchemist \/ Part 1$/);
  assert.equal(data.reply, undefined); // the page has a ready-made line
  assert.deepEqual((await call("DELETE", "/api/readings?id=" + log()[0].id)).data, []);
});

test("reading: she reacts in one small AI call that sees only the start of the notes", async () => {
  const { call, log, seen } = setup("Hmph, selling all his sheep? Bold.");
  const text = "A".repeat(600) + "B".repeat(2000);
  const { data } = await call("POST", "/api/readings", { ...book, tidy: true, text });
  assert.equal(data.reply, "Hmph, selling all his sheep? Bold.");
  assert.equal(seen.length, 1);
  assert.ok(!JSON.stringify(seen[0].messages).includes("BBB"));
  assert.equal(log()[0].text, text);
});

test("reading: notes go to Notion, and wait there if Notion fails", async () => {
  const { call, log } = setup(null, NOTION);
  await withNotion((n) => (n === 1 ? new Response("{}", { status: 404 }) : Response.json({ id: "page-1" })), async (calls) => {
    const first = (await call("POST", "/api/readings", book)).data;
    assert.match(first.notes.join(" "), /Not in Notion yet.*Reading Log/);
    assert.equal(log().length, 1);
    assert.equal((await call("GET", "/api/readings")).data[0].notion, "page-1");
    assert.equal(calls[1].body.parent.data_source_id, "src");
    assert.equal(calls[1].body.children[0].paragraph.rich_text[0].text.content, TEXT); // your words are the note itself
    await call("GET", "/api/readings");
    assert.equal(calls.length, 2); // already there, so never added twice
    await call("DELETE", "/api/readings?id=" + log()[0].id);
    assert.deepEqual(calls[2].body, { in_trash: true });
  });
});

test("reading: input is checked, and needs the passcode", async () => {
  assert.equal(cleanReading({ title: "  ", text: "x" }), null);
  assert.equal(cleanReading({ title: "x", text: " " }), null);
  assert.equal(noteText("x".repeat(3000))[0].paragraph.rich_text.length, 2);
  assert.deepEqual(noteText("one\n\n two ").map((b) => b.paragraph.rich_text[0].text.content), ["one", "two"]);
  assert.equal(noteText("a\n".repeat(500)).length, 90);
  const { call } = setup({});
  assert.equal((await call("POST", "/api/readings", book, "no")).status, 401);
  assert.equal((await call("POST", "/api/readings", {})).status, 400);
});

test("reading: only one clear, open reading habit is ticked", () => {
  const st = (...names) => ({ habits: names.map((name, i) => ({ id: String(i), name, time: "", created: "2026-12-01" })), done: {} });
  assert.equal(readingHabit(st("Read Quran"), "2026-12-23"), null);
  assert.equal(readingHabit(st("Read Quran", "Baca buku"), "2026-12-23").id, "1");
  assert.equal(readingHabit(st("Read A", "Read B"), "2026-12-23"), null);
});

test("reading: starts from words, and she knows the book", () => {
  for (const yes of ["I'm going to read", "mau baca buku dulu", "reading mode", "ok teto, im gonna read a book now"]) assert.deepEqual(askedMode(yes), { start: "reading" }, yes);
  for (const no of ["I'm going to read tomorrow", "i'm going to read quran", "nggak mau baca", "I read a book"]) assert.equal(askedMode(no), null, no);
  assert.deepEqual(modeAction({ type: "start_mode", mode: "reading", book: "Dune", chapter: 3 }, null), { start: "reading", title: "Dune", chapter: "3" });
  assert.deepEqual(modeAction({ type: "start_mode", mode: "reading" }, null), { start: "reading" });
  const s = cleanSession({ mode: "reading", phase: "read", left: 12, title: "Dune", chapter: "3" });
  assert.match(modeFacts(cleanModes(null), s), /reading mode is ON: they are reading "Dune", 3, 12 min/);
  assert.equal(cleanSession({ mode: "reading", phase: "focus", title: "Dune" }), null);
});

test("books: volume and chapter are split from what you typed, and never guessed", () => {
  for (const [title, where, path] of [
    ["mushoku tensei vol 26 ch 12", "", "Mushoku Tensei / Vol 26 / Ch 12"],
    ["Mushoku Tensei", "vol26/ch12", "Mushoku Tensei / Vol 26 / Ch 12"],
    ["mushoku tensei (vol 26)", "bab 3 hal 10-20", "Mushoku Tensei / Vol 26 / Ch 3, pages 10-20"],
    ["mushoku tensei v26 chpter 12", "", "Mushoku Tensei / Vol 26 / Ch 12"],
    ["selfish gene", "", "Selfish Gene"],
    ["selfish gene", "3", "Selfish Gene / Ch 3"],
    ["one piece", "vol 2", "One Piece / Vol 2"],
    ["Dune", "prologue", "Dune / Prologue"],
    ["Dune", "p. 30-45", "Dune / Pages 30-45"],
    ["Catch 22", "", "Catch 22"], ["HAL 9000", "", "HAL 9000"], ["1984", "ch 1-3", "1984 / Ch 1-3"], ["Chapter 3", "", "Chapter 3"],
  ]) assert.equal(pathOf(splitBook(title, where)), path);
});

test("books: typos find the book you already have, other books stay apart", () => {
  const known = ["Selfish Gene", "Mushoku Tensei", "Dune", "Dune 2", "The Alchemist", "History Part One"];
  for (const [typed, want] of [["Slefish gene", "Selfish Gene"], ["mushoku tensi", "Mushoku Tensei"], ["MushokuTensei", "Mushoku Tensei"], ["alchemist", "The Alchemist"], ["dune", "Dune"],
    ["June", null], ["Dune 3", null], ["Dune Messiah", null], ["History Part Two", null], ["The Selfish Giant", null]]) assert.equal(sameBook(typed, known), want, typed);
});

test("books: the AI may only fix the spelling of a new book, and is not asked for a known one", async () => {
  assert.equal(readSpelling('{"title":"Selfish Gene"}', "Slefish Gene"), "Selfish Gene");
  assert.equal(readSpelling('{"title":"The Lord of the Rings"}', "Slefish Gene"), null);
  assert.equal(readSpelling('{"title":"Dune 2"}', "Dune"), null);
  assert.equal(readSpelling("hmph", "Dune"), null);
  let asked = 0;
  const env = (response) => ({ AI_MODEL: "@cf/openai/gpt-oss-120b", AI: { run: async () => { asked++; if (!response) throw new Error("down"); return { response }; } } });
  assert.deepEqual(await tidyBook(env('{"title":"Selfish Gene"}'), "slefish gene", "ch 3", []), { title: "Selfish Gene", volume: "", chapter: "3" });
  assert.equal((await tidyBook(env(null), "slefish gene", "", [])).title, "Slefish Gene"); // AI down: kept as typed
  asked = 0;
  assert.equal((await tidyBook(env('{"title":"x"}'), "slefish gene", "", ["Selfish Gene"])).title, "Selfish Gene");
  assert.equal(asked, 0);
});

test("reading: rows are grouped by book, a name you chose is kept, and old entries are split", async () => {
  const row = readingRow({ title: "I, Robot", volume: "26", chapter: "12", text: "x", date: "2026-12-23", minutes: 1 });
  assert.equal(row.Reading.title[0].text.content, "Vol 26, Chapter 12");
  assert.equal(row.Notes, undefined);
  assert.equal(row.Book.select.name, "I Robot");
  assert.equal(row.Volume.number, 26);
  const plain = readingRow({ title: "Selfish Gene", volume: "", chapter: "", text: "x", date: "2026-12-23", minutes: 1 });
  assert.equal(plain.Volume.number, null);
  assert.equal(plain.Reading.title[0].text.content, "Selfish Gene");
  const { kv, call, log } = setup(null);
  kv.set("readings", JSON.stringify([{ id: "old", date: "2026-12-22", title: "selfish gene", chapter: "vol 1 ch 2", minutes: 3, text: "x" }]));
  assert.deepEqual((await call("POST", "/api/readings/tidy", { title: "slefish gene" })).data, { title: "Selfish Gene", volume: "", chapter: "" });
  assert.equal((await call("POST", "/api/readings/tidy", {})).status, 400);
  await call("POST", "/api/readings", { title: "Slefish Gene", volume: "", chapter: "", tidy: true, text: "x" });
  assert.deepEqual(log().map((e) => [e.title, e.volume, e.chapter]), [["Slefish Gene", "", ""], ["Selfish Gene", "1", "2"]]);
});

// ── She changes the Reading Log from the chat (src/readinglog.js) ──
const COLUMNS = { Reading: { type: "title" }, Book: { type: "select" }, Volume: { type: "number" }, Chapter: { type: "rich_text" }, Date: { type: "date" }, Minutes: { type: "number" } };
/** One chat message with these actions, against a pretend Notion that keeps its columns. */
async function chatLog(actions, { readings = [], extra = {}, fail = null } = {}) {
  const s = setup(JSON.stringify({ reply: "fine.", mood: "annoyed", actions }), NOTION);
  s.kv.set("readings", JSON.stringify(readings));
  let columns = { ...COLUMNS, ...extra };
  const real = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init) => {
    const body = init.body && JSON.parse(init.body), at = String(url).replace("https://api.notion.com/v1", "");
    calls.push({ at, method: init.method, body });
    if (fail) return new Response(JSON.stringify({ message: "nope" }), { status: fail });
    if (at.startsWith("/data_sources/") && init.method === "PATCH") {
      for (const [n, p] of Object.entries(body.properties)) {
        if (p.name) { columns[p.name] = columns[n]; delete columns[n]; } else columns[n] = { type: Object.keys(p)[0] };
      }
    }
    return Response.json({ id: "page-1", properties: columns });
  };
  try { return { ...s, calls, columns: () => columns, data: (await s.call("POST", "/api/chat", { message: "do it" })).data }; } finally { globalThis.fetch = real; }
}
const MT = { id: "b1", date: "2026-12-23", title: "Mushoku Tensei", volume: "26", chapter: "12", minutes: 5, text: "my notes", notion: "p1" };
const SG = { id: "b0", date: "2026-12-22", title: "Slefish Gene", volume: "", chapter: "3", minutes: 5, text: "x", notion: "p0" };

test("reading log: she adds a column and fills it in, in one message, and remembers it", async () => {
  const r = await chatLog([{ type: "log_add_column", name: "Rating", kind: "number" }, { type: "log_fill", column: "rating", value: "9/10" }], { readings: [MT, SG] });
  assert.deepEqual(r.data.notes, ["📓 Added the column Rating (number) to your Reading Log", "📓 Mushoku Tensei / Vol 26 / Ch 12: Rating is now 9/10"]);
  assert.deepEqual(r.calls.map((c) => `${c.method} ${c.at}`), ["GET /data_sources/src", "PATCH /data_sources/src", "PATCH /pages/p1"]);
  assert.deepEqual(r.calls[2].body.properties, { Rating: { number: 9 } });
  assert.deepEqual(JSON.parse(r.kv.get("reading-columns")), ["Rating (number)"]);
  assert.equal(r.data.readings, undefined);
  assert.match(r.seen[0].messages[0].content, /log_add_column/);
});

test("reading log: columns are renamed, but never the ones that save your readings", async () => {
  const r = await chatLog([{ type: "log_rename_column", name: "raitng", to: "Score" }, { type: "log_rename_column", name: "Minutes", to: "Time" }, { type: "log_add_column", name: "score", kind: "text" }, { type: "log_fill", column: "Date", value: "today" }], { readings: [MT], extra: { Rating: { type: "number" } } });
  assert.match(r.data.notes.join("\n"), /Renamed the column Rating to Score\n⚠️ I need the column Minutes.*\n📓 Your Reading Log already has the column Score\n⚠️ I don't change Date/);
  assert.ok(r.columns().Minutes && r.columns().Score && !r.columns().Rating);
  assert.equal(r.calls.filter((c) => c.method !== "GET").length, 1);
});

test("reading log: a renamed book or fixed chapter changes here and in Notion, and your notes aren't touched", async () => {
  const r = await chatLog([{ type: "log_rename_book", name: "slefish gene", to: "Selfish Gene" }, { type: "log_fill", book: "mushoku tensi", chapter: "vol 26 ch 12", column: "Chapter", value: "ch 13" }], { readings: [MT, SG] });
  assert.deepEqual(r.data.notes, ["📖 Renamed Slefish Gene to Selfish Gene (1 reading)", "📖 Mushoku Tensei / Vol 26 / Ch 12 is now Mushoku Tensei / Vol 26 / Ch 13"]);
  assert.deepEqual(r.data.readings.map((e) => [e.title, e.chapter, e.moved]), [["Mushoku Tensei", "13", undefined], ["Selfish Gene", "3", undefined]]);
  assert.deepEqual(r.log(), r.data.readings);
  const sent = r.calls.filter((c) => c.at.startsWith("/pages/"));
  assert.equal(sent.length, 2);
  assert.ok(sent.every((c) => c.method === "PATCH" && !c.body.children && !c.body.in_trash));
});

test("reading log: a name change waits when Notion is down, and a row you deleted there is left alone", async () => {
  const rename = [{ type: "log_rename_book", name: "Mushoku Tensei", to: "Jobless" }];
  const down = await chatLog(rename, { readings: [MT], fail: 500 });
  assert.equal(down.log()[0].title, "Jobless");
  assert.equal(down.log()[0].moved, true);
  assert.match(down.data.notes.join(" "), /Not in Notion yet/);
  const gone = await chatLog(rename, { readings: [MT], fail: 404 });
  assert.equal(gone.log()[0].moved, undefined);
});

test("reading log: unclear requests change nothing, and without Notion she isn't told about it", async () => {
  const r = await chatLog([{ type: "log_fill", book: "Dune", column: "Rating", value: "9" }, { type: "log_fill", column: "Mood", value: "9" }, { type: "log_fill", column: "Rating", value: "great" }, { type: "log_fill", column: "Rating" }], { readings: [MT], extra: { Rating: { type: "number" } } });
  assert.equal(r.data.notes.length, 4);
  assert.ok(r.data.notes.every((n) => n.startsWith("⚠️")));
  assert.ok(r.calls.every((c) => c.method === "GET"));
  assert.match((await chatLog([{ type: "log_add_column", name: "x" }], { fail: 404 })).data.notes[0], /Couldn't change your Reading Log.*Connections/);
  const off = setup(JSON.stringify({ reply: "no.", mood: "annoyed", actions: [{ type: "log_add_column", name: "x" }] }));
  assert.equal((await off.call("POST", "/api/chat", { message: "hi" })).data.notes, undefined);
  assert.doesNotMatch(off.seen[0].messages[0].content, /log_add_column/);
});

test("reading log: values fit the kind of column", () => {
  assert.deepEqual(cellValue("rich_text", "good"), { rich_text: [{ text: { content: "good" } }] });
  assert.deepEqual(cellValue("multi_select", "sad, short"), { multi_select: [{ name: "sad" }, { name: "short" }] });
  assert.deepEqual(cellValue("checkbox", true), { checkbox: true });
  assert.deepEqual(cellValue("date", "today", "2026-12-23"), { date: { start: "2026-12-23" } });
  for (const [type, v] of [["date", "someday"], ["checkbox", "maybe"], ["url", "javascript:x"], ["formula", "1"], ["number", ""]]) assert.ok(cellValue(type, v).error, type);
});
