import { test } from "node:test";
import assert from "node:assert/strict";
import { localNow, dueReminders, validState } from "../src/habits.js";

const state = {
  habits: [
    { id: "a", name: "Drink water", time: "08:00", created: "2026-12-01" },
    { id: "b", name: "Walk", time: "12:30", created: "2026-12-01" },
    { id: "c", name: "Journal", time: "", created: "2026-12-01" },
  ],
  done: { "2026-12-07": ["b"] },
};

test("Jakarta time is UTC+7", () => {
  assert.deepEqual(localNow("Asia/Jakarta", new Date("2026-12-07T01:00:00Z")), { date: "2026-12-07", minutes: 480 });
});
test("sends a due habit that is not done", () => {
  assert.deepEqual(dueReminders(state, { date: "2026-12-07", minutes: 480 }).map((r) => r.id), ["a"]);
});
test("skips habits already ticked", () => {
  assert.deepEqual(dueReminders(state, { date: "2026-12-07", minutes: 12 * 60 + 31 }), []);
});
test("does not resend", () => {
  assert.deepEqual(dueReminders(state, { date: "2026-12-07", minutes: 485 }, ["a"]), []);
});
test("nothing after an hour has passed", () => {
  assert.deepEqual(dueReminders(state, { date: "2026-12-07", minutes: 9 * 60 + 1 }), []);
});
test("evening nudge lists open any-time habits", () => {
  const r = dueReminders(state, { date: "2026-12-07", minutes: 20 * 60 });
  assert.equal(r.length, 1); assert.deepEqual(r[0].data.open, ["Journal"]);
});
test("all done means silence", () => {
  const all = { ...state, done: { "2026-12-07": ["a", "b", "c"] } };
  assert.deepEqual(dueReminders(all, { date: "2026-12-07", minutes: 480 }), []);
  assert.deepEqual(dueReminders(all, { date: "2026-12-07", minutes: 1200 }), []);
});
test("validates data", () => {
  assert.ok(validState(state));
  assert.ok(!validState({ habits: [{ id: 1 }] }));
  for (const bad of [null, {}, { habits: [null] }, { habits: [], done: { "2026-12-07": "a" } }]) assert.equal(validState(bad), false);
});

import { dueSummary, newlyDone, doneData } from "../src/habits.js";
import { buildPayload } from "../src/messages.js";
const opts = { everyHours: "3", start: "07:00", end: "22:00" };
test("summary at 07:00, 10:00, 13:00 slots", () => {
  const r = dueSummary(state, { date: "2026-12-07", minutes: 7 * 60 }, [], opts);
  assert.equal(r.id, "summary-0"); assert.equal(r.data.done, 1); assert.equal(r.data.total, 3);
  assert.deepEqual(r.data.items.map((x) => [x.name, x.done]), [["Drink water", false], ["Walk", true], ["Journal", false]]);
  assert.equal(dueSummary(state, { date: "2026-12-07", minutes: 8 * 60 }, [], opts), null);
  assert.equal(dueSummary(state, { date: "2026-12-07", minutes: 10 * 60 + 2 }, ["summary-0"], opts).id, "summary-1");
  assert.equal(dueSummary(state, { date: "2026-12-07", minutes: 10 * 60 + 3 }, ["summary-0", "summary-1"], opts), null);
});
test("summary off and outside hours", () => {
  assert.equal(dueSummary(state, { date: "2026-12-07", minutes: 7 * 60 }, [], { everyHours: "" }), null);
  assert.equal(dueSummary(state, { date: "2026-12-07", minutes: 23 * 60 }, [], opts), null);
});
test("all done: one celebration, then quiet", () => {
  const all = { ...state, done: { "2026-12-07": ["a", "b", "c"] } };
  assert.equal(dueSummary(all, { date: "2026-12-07", minutes: 13 * 60 }, [], opts).id, "summary-alldone");
  assert.equal(dueSummary(all, { date: "2026-12-07", minutes: 16 * 60 }, ["summary-alldone"], opts), null);
});
test("newly done and message", () => {
  const after = { ...state, done: { "2026-12-07": ["b", "a"] } };
  const ticked = newlyDone(state, after, "2026-12-07");
  assert.deepEqual(ticked.map((h) => h.id), ["a"]);
  assert.deepEqual(doneData(after, ticked[0], "2026-12-07"), { name: "Drink water", done: 2, total: 3, left: ["Journal"], streak: 1 });
  assert.deepEqual(newlyDone(after, state, "2026-12-07"), []);
});

test("every message kind builds a valid Discord embed", () => {
  const app = { appUrl: "https://example.workers.dev", mention: { text: "@everyone", allowed: { parse: ["everyone"] } } };
  const samples = {
    reminder: { name: "Read", time: "21:00", done: 1, total: 3 },
    nudge: { open: ["Journal"], done: 1, total: 3 },
    summary: { time: "13:00", done: 1, total: 2, items: [{ name: "A", time: "08:00", done: true }, { name: "B", time: "", done: false }] },
    done: { name: "Walk", done: 3, total: 3, left: [] },
    alldone: { total: 3 },
    test: {},
  };
  for (const [kind, data] of Object.entries(samples)) {
    const p = buildPayload(kind, data, app);
    const e = p.embeds[0];
    assert.equal(p.content, "@everyone");
    assert.ok(e.title && e.title.length <= 256, kind);
    assert.ok(!e.description || e.description.length <= 4096, kind);
    for (const f of e.fields || []) assert.ok(f.name && f.value && f.value.length <= 1024, kind + " field");
    assert.equal(e.thumbnail.url, "https://example.workers.dev/icon.png");
  }
});

// ── Discord bot: commands, buttons and the habit changes they make ──
import { setDone, addHabit, removeHabit, findHabit, monthReport } from "../src/habits.js";
import { buttons } from "../src/messages.js";
import { COMMANDS } from "../src/commands.js";

test("tick, untick, add and remove from Discord", () => {
  const ticked = setDone(state, "a", "2026-12-07", true);
  assert.deepEqual(ticked.done["2026-12-07"].sort(), ["a", "b"]);
  const back = setDone(setDone(ticked, "a", "2026-12-07", false), "b", "2026-12-07", false);
  assert.equal(back.done["2026-12-07"], undefined);
  assert.equal(findHabit(state, "drink WATER").id, "a");
  const r = addHabit(state, " Stretch ", "7:15", "2026-12-07");
  assert.deepEqual([r.habit.name, r.habit.time, r.habit.created], ["Stretch", "07:15", "2026-12-07"]);
  assert.ok(validState(r.state));
  assert.ok(addHabit(state, "Walk", "", "2026-12-07").error);
  assert.ok(addHabit(state, "X", "24:00", "2026-12-07").error);
  const gone = removeHabit(state, "b");
  assert.deepEqual(gone.habits.map((h) => h.id), ["a", "c"]);
  assert.equal(gone.done["2026-12-07"], undefined);
});

test("month record counts done days and missed dates", () => {
  const s = { habits: [{ id: "a", name: "Walk", time: "", created: "2026-11-20" }, { id: "b", name: "Read", time: "21:00", created: "2026-12-05" }],
    done: { "2026-12-01": ["a"], "2026-12-06": ["a", "b"] } };
  const m = monthReport(s, "2026-12-07");
  assert.equal(m.month, "December 2026");
  assert.deepEqual(m.items.map((x) => [x.done, x.days, x.missed, x.today]), [[2, 6, [2, 3, 4, 5], false], [1, 2, [5], false]]);
  // Today counts once it's done.
  s.done["2026-12-07"] = ["b"];
  assert.deepEqual(monthReport(s, "2026-12-07").items.map((x) => [x.done, x.days, x.today]), [[2, 6, false], [2, 3, true]]);
});

test("reminder buttons and new cards are valid", () => {
  const rows = buttons("reminder", { id: "a", name: "Read" }, 10);
  assert.deepEqual(rows[0].components.map((c) => c.custom_id), ["done:a", "snooze:a"]);
  const many = buttons("nudge", { open: Array.from({ length: 30 }, (_, i) => "H" + i), openIds: Array.from({ length: 30 }, (_, i) => "h" + i) });
  assert.equal(many.length, 5); assert.ok(many.every((r) => r.components.length === 5));
  assert.equal(buttons("summary", { items: [{ id: "a", name: "A", done: true }] }), undefined);
  const samples = {
    today: { date: "2026-12-07", done: 1, total: 2, items: [{ name: "A", time: "", done: true }, { name: "B", time: "08:00", done: false }] },
    month: monthReport(state, "2026-12-07"), added: { name: "Read", time: "" }, removed: { name: "Read" },
    undone: { name: "Read", done: 0, total: 2 }, snoozed: { name: "Read", time: "08:10" }, help: {}, oops: { text: "no" },
  };
  for (const [kind, data] of Object.entries(samples)) {
    const e = buildPayload(kind, data, {}).embeds[0];
    assert.ok(e.title && e.title.length <= 256, kind);
    for (const f of e.fields || []) assert.ok(f.name && f.value && f.value.length <= 1024, kind + " field");
  }
});

test("slash commands follow Discord's rules", () => {
  for (const c of COMMANDS) {
    assert.match(c.name, /^[a-z]{1,32}$/);
    assert.ok(c.description.length >= 1 && c.description.length <= 100, c.name);
    for (const o of c.options || []) assert.ok(o.description.length <= 100 && /^[-_a-z0-9]{1,32}$/.test(o.name));
  }
});

// ── Phase 1 and 2: nags, streaks, one-time reminders, Teto's lines and the AI ──
import { streak, parseWhen } from "../src/habits.js";
import { aiLine, clean, withLine } from "../src/ai.js";

test("a second nag 30 minutes after an ignored reminder, once", () => {
  const at = (m, sent) => dueReminders(state, { date: "2026-12-07", minutes: m }, sent, "", { nagAfter: 30 }).map((r) => r.id);
  assert.deepEqual(at(8 * 60 + 29, ["a"]), []);
  assert.deepEqual(at(8 * 60 + 30, ["a"]), ["a-nag"]);
  assert.deepEqual(at(8 * 60 + 31, ["a", "a-nag"]), []);
  assert.deepEqual(at(8 * 60 + 30, []), ["a"]); // first reminder not sent yet: no nag
  assert.deepEqual(dueReminders(state, { date: "2026-12-07", minutes: 8 * 60 + 30 }, ["a"], "", {}), []); // nag off
});

test("streak counts days in a row", () => {
  const s = { habits: [{ id: "a", name: "A", time: "", created: "2026-12-01" }], done: { "2026-12-05": ["a"], "2026-12-06": ["a"], "2026-12-07": ["a"] } };
  assert.equal(streak(s, "a", "2026-12-07"), 3);
  assert.equal(streak(s, "a", "2026-12-08"), 3); // not ticked today yet
  assert.equal(streak(s, "a", "2026-12-09"), 0);
});

test("/remindme understands times", () => {
  assert.equal(parseWhen("17:00", 16 * 60).inMinutes, 60);
  assert.equal(parseWhen("07:00", 16 * 60).inMinutes, 15 * 60); // tomorrow
  assert.equal(parseWhen("1h30m", 0).inMinutes, 90);
  assert.equal(parseWhen("45 min", 0).inMinutes, 45);
  assert.ok(parseWhen("tomorrow", 0).error);
  assert.ok(parseWhen("50h", 0).error);
});

test("cards use the AI line when given, a LINES line otherwise", () => {
  const d = { name: "Walk", done: 1, total: 2, left: ["Read"], streak: 4 };
  assert.match(buildPayload("done", { ...d, line: "hmph, fine." }).embeds[0].description, /hmph, fine\./);
  const e = buildPayload("done", d).embeds[0];
  assert.ok(e.description.split("\n")[1].length > 3);
  assert.ok(e.fields.some((f) => f.name.includes("Streak")));
  for (const kind of ["reminder", "nag", "custom", "reminderset", "reminders"]) {
    const p = buildPayload(kind, { id: "a", name: "Walk", time: "08:00", done: 0, total: 1, text: "call mom", items: [{ id: "r1", text: "call mom", time: "17:00" }] }, { withButtons: true });
    assert.ok(p.embeds[0].title, kind);
  }
  assert.deepEqual(buildPayload("nag", { id: "a", name: "W", time: "08:00" }, { withButtons: true }).components[0].components.map((c) => c.custom_id), ["done:a", "snooze:a"]);
});

test("AI: cleans its answer and falls back when it fails or is slow", async () => {
  assert.equal(clean('Teto: "hmph, finally. @everyone look"\nextra line'), "hmph, finally. everyone look");
  const ok = { AI: { run: async (model, input) => ({ response: `"done with ${input.messages[1].content.includes("Walk") ? "Walk" : "?"}"` }) } };
  assert.equal(await aiLine(ok, "done", { name: "Walk", done: 1, total: 1, left: [] }), "done with Walk");
  const broken = { AI: { run: async () => { throw new Error("quota"); } } };
  assert.equal(await aiLine(broken, "done", { name: "Walk", left: [] }), null);
  const slow = { AI: { run: () => new Promise((r) => setTimeout(() => r({ response: "late" }), 500)) } };
  assert.equal(await aiLine(slow, "done", { name: "Walk", left: [] }, { timeoutMs: 50 }), null);
  assert.equal(await aiLine({ ...ok, AI_ENABLED: "false" }, "done", { name: "Walk", left: [] }), null);
  assert.deepEqual(await withLine(broken, "done", { name: "Walk" }), { name: "Walk" }); // no line: card picks from LINES
  assert.equal(await aiLine(ok, "today", {}), null); // only message kinds with a prompt
});

// ── Phase 3: /teto chat ──
import { facts, readAnswer, runActions, chat } from "../src/chat.js";

const memKV = (init = {}) => { const kv = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { kv, HABITS: { get: async (k) => (kv.has(k) ? JSON.parse(kv.get(k)) : null), put: async (k, v) => kv.set(k, v) } }; };
const clock = () => "17:00";

test("chat facts describe today, streaks, reminders and memory", () => {
  const f = facts(state, { date: "2026-12-07", minutes: 615 }, { tz: "Europe/Helsinki", memory: [{ id: "m1", text: "lives in Oslo" }], oneoffs: [{ at: 0, text: "call mom" }], clock });
  assert.match(f, /Monday 2026-12-07, 10:15 \(Europe\/Helsinki time\)/);
  assert.match(f, /Walk \(12:30\): DONE/);
  assert.match(f, /Journal \(any time\): not done yet/);
  assert.match(f, /17:00 call mom/);
  assert.match(f, /- \[m1\] lives in Oslo/);
});

test("reads the AI's answer, object or string, and strips pings", () => {
  assert.deepEqual(readAnswer({ reply: "hi @everyone", actions: [{ type: "tick", habit: "Walk" }] }), { reply: "hi everyone", actions: [{ type: "tick", habit: "Walk" }] });
  assert.equal(readAnswer('```json\n{"reply":"ok","actions":[]}\n```').reply, "ok");
  assert.equal(readAnswer("just words").reply, "just words");
  assert.equal(readAnswer({ actions: [] }).reply, null);
});

test("chat actions go through the normal rules", async () => {
  const env = memKV({ state });
  const now = { date: "2026-12-07", minutes: 600 };
  const r = await runActions(env, state, now, [
    { type: "tick", habit: "drink water" }, { type: "tick", habit: "Walk" }, { type: "tick", habit: "Nope" },
    { type: "add_habit", name: "Stretch", time: "07:00" }, { type: "remind", when: "30m", what: "call mom" },
    { type: "remind", when: "someday", what: "x" }, { type: "remember", fact: "lives in Oslo" }, { type: "remember", fact: "Lives in Oslo" },
    { type: "delete_everything" },
  ], { clock });
  assert.deepEqual(r.state.done["2026-12-07"].sort(), ["a", "b"]);
  assert.ok(r.state.habits.some((h) => h.name === "Stretch"));
  assert.equal(JSON.parse(env.kv.get("oneoffs")).length, 1);
  assert.deepEqual(JSON.parse(env.kv.get("memory")).map((m) => m.text), ["lives in Oslo"]);
  assert.equal(r.notes.length, 6); // tick, not-found, add, remind, bad time, remember
  const f = await runActions(env, r.state, now, [{ type: "forget", fact: "oslo" }], { clock });
  assert.deepEqual(JSON.parse(env.kv.get("memory")), []); assert.match(f.notes[0], /Forgot/);
});

test("a tick from the app while she was thinking isn't lost", async () => {
  const env = memKV(), now = { date: "2026-12-07", minutes: 600 };
  const before = { habits: ["a", "b"].map((id) => ({ id, name: id === "a" ? "Read" : "Walk", time: "", created: "2026-12-01" })), done: {} };
  await env.HABITS.put("state", JSON.stringify({ ...before, done: { "2026-12-07": ["b"] } })); // ticked meanwhile
  await runActions(env, before, now, [{ type: "remember", fact: "likes tea" }, { type: "tick", habit: "Read" }], { clock });
  assert.deepEqual(JSON.parse(env.kv.get("state")).done["2026-12-07"].sort(), ["a", "b"]);
});

test("chat: answers, keeps short history, falls back when JSON fails", async () => {
  const env = memKV({ state });
  const seen = [];
  env.AI = { run: async (m, input) => { seen.push(input); return { response: { reply: "hmph, fine. ticked.", actions: [{ type: "tick", habit: "Journal" }] } }; } };
  const now = { date: "2026-12-07", minutes: 600 };
  const r = await chat(env, state, now, "i journaled", { tz: "Europe/Helsinki", clock });
  assert.equal(r.reply, "hmph, fine. ticked."); assert.match(r.notes[0], /Journal/);
  assert.ok(JSON.parse(env.kv.get("state")).done["2026-12-07"].includes("c"));
  assert.equal(JSON.parse(env.kv.get("chat")).length, 2);
  await chat(env, state, now, "again", { tz: "Europe/Helsinki", clock });
  assert.equal(seen.at(-1).messages.length, 4); // system + 2 history + new
  await chat(env, state, now, "new", { tz: "Europe/Helsinki", clock, fresh: true });
  assert.equal(seen.at(-1).messages.length, 2);
  env.AI = { run: async (m, input) => { if (input.response_format) throw new Error("JSON Mode couldn't be met"); return { response: "plain answer" }; } };
  const p = await chat(env, state, now, "hi", { tz: "Europe/Helsinki", clock });
  assert.equal(p.reply, "plain answer"); assert.deepEqual(p.notes, []);
  env.AI = { run: async () => { throw new Error("quota"); } };
  assert.match((await chat(env, state, now, "hi", { tz: "x", clock })).reply, /fuzzy/);
});

test("reads answers from any model's shape", async () => {
  const { readModelOutput } = await import("../src/ai.js");
  assert.equal(readModelOutput({ response: "hi" }), "hi");
  assert.deepEqual(readModelOutput({ response: { reply: "x" } }), { reply: "x" });
  assert.equal(readModelOutput({ choices: [{ message: { content: "<think>hmm</think> yo" } }] }), "yo");
  assert.equal(readModelOutput({ output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: "ok" }] }] }), "ok");
  assert.equal(readModelOutput({}), null);
});

test("backup model steps in when the main model fails", async () => {
  const { aiLine } = await import("../src/ai.js");
  const env = memKV();
  env.AI = { run: async (model) => { if (model.includes("gpt-oss")) throw new Error("busy"); return { response: model.includes("scout") ? "scout here, eat lunch" : "?" }; } };
  assert.equal(await aiLine(env, "custom", { text: "lunch" }), "scout here, eat lunch");
  const r = await chat(env, state, { date: "2026-12-07", minutes: 600 }, "hi", { tz: "x", clock });
  assert.equal(r.reply, "scout here, eat lunch");
});
