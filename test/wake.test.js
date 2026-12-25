import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { ensureWakeHabit, dueWake, dueReminders, wakeText, wakeHabit } from "../src/habits.js";
import { awakeData, logWake } from "../src/wake.js";
import { facts } from "../src/chat.js";
import { buildPayload } from "../src/messages.js";
import worker from "../src/worker.js";

const D = "2026-12-12";
const base = { habits: [{ id: "a", name: "Read", time: "07:00", created: "2026-12-01" }], done: {} };
const withWake = ensureWakeHabit(base, "07:00", "2026-12-01").state;
const at = (hh, mm = 0) => ({ date: D, minutes: hh * 60 + mm });

test("wake habit is created once and follows WAKE_TIME", () => {
  const r = ensureWakeHabit(base, "07:00", D);
  assert.equal(r.changed, true);
  assert.deepEqual(wakeHabit(r.state), { id: "wake", name: "Wake up", time: "07:00", created: D, wake: true });
  assert.equal(ensureWakeHabit(r.state, "07:00", D).changed, false);
  assert.equal(wakeHabit(ensureWakeHabit(r.state, "06:30", D).state).time, "06:30");
  assert.equal(ensureWakeHabit(base, "", D).changed, false);
});

test("normal reminders leave the wake habit alone", () => {
  assert.deepEqual(dueReminders(withWake, at(7)).map((r) => r.id), ["a"]);
});

test("morning brief at the wake time, then nags until you're awake", () => {
  assert.equal(dueWake(withWake, at(6, 59)), null);
  assert.equal(dueWake(withWake, at(7)).kind, "morning");
  assert.equal(dueWake(withWake, at(7, 10), ["wake-0"]), null);
  const n1 = dueWake(withWake, at(7, 16), ["wake-0"]);
  assert.deepEqual([n1.id, n1.kind, n1.data.level, n1.data.late], ["wake-1", "wakenag", 1, 16]);
  const n2 = dueWake(withWake, at(7, 35), ["wake-0"]); // missed the 07:15 check: only the newest goes out
  assert.deepEqual([n2.id, n2.alsoSent], ["wake-2", ["wake-1"]]);
  assert.equal(dueWake(withWake, at(8), ["wake-0", "wake-1", "wake-2"]).data.level, 3);
  assert.equal(dueWake(withWake, at(8, 5), ["wake-0", "wake-1", "wake-2", "wake-3"]), null);
});

test("no nags once awake; skips a day it is set up way too late", () => {
  const awake = { ...withWake, done: { [D]: ["wake"] } };
  assert.equal(dueWake(awake, at(7, 20), ["wake-0"]), null);
  assert.equal(dueWake(awake, at(7)).data.awake, true); // brief still comes, without the button
  assert.equal(dueWake(withWake, at(8, 30)), null);
});

test("awake reaction knows how late you are", () => {
  assert.deepEqual(awakeData(withWake, at(7, 5)), { time: "07:05", wakeTime: "07:00", late: 5, onTime: true, streak: 0 });
  const soso = awakeData({ ...withWake, done: { [D]: ["wake"] } }, at(7, 43));
  assert.deepEqual([soso.late, soso.onTime, soso.streak], [43, true, 1]); // under 60 minutes is still on time
  const late = awakeData({ ...withWake, done: { [D]: ["wake"] } }, at(8, 0));
  assert.deepEqual([late.late, late.onTime], [60, false]); // 60 minutes or more is late
});

test("wake log keeps the first check-in of the day", async () => {
  const kv = new Map();
  const env = { HABITS: { get: async (k) => (kv.has(k) ? JSON.parse(kv.get(k)) : null), put: async (k, v) => kv.set(k, v) } };
  await logWake(env, D, 443);
  await logWake(env, D, 500);
  assert.deepEqual(JSON.parse(kv.get("wakelog")), { [D]: 443 });
  assert.match(wakeText({ [D]: 443 }, "07:00", D), /checked in at 07:23 \(on time\).*1 check-ins, 0 late/);
  assert.match(wakeText({ [D]: 552 }, "07:00", D), /checked in at 09:12 \(2h 12m late\).*1 check-ins, 1 late/);
  const f = facts(withWake, at(9), { tz: "Europe/Helsinki", clock: () => "", wakeLog: { [D]: 443 } });
  assert.match(f, /WAKING UP.*07:23/);
});

test("morning, nag and awake cards", () => {
  const app = { appUrl: "https://example.workers.dev", mention: null, withButtons: true };
  const m = buildPayload("morning", { id: "wake", time: "07:00", day: "Saturday", date: D, habits: [{ name: "Read", time: "07:00" }], reminders: [], money: [], streak: 2 }, app);
  assert.match(m.embeds[0].title, /Good morning/);
  assert.equal(m.components[0].components[0].custom_id, "awake:wake");
  const n = buildPayload("wakenag", { id: "wake", time: "07:00", late: 30, level: 2, of: 3 }, app);
  assert.equal(n.components[0].components[0].custom_id, "awake:wake");
  const a = buildPayload("awake", { time: "07:43", wakeTime: "07:00", late: 43, onTime: false, streak: 1 }, app);
  assert.match(a.embeds[0].title, /07:43.*43 min late/);
  assert.equal(a.components, undefined);
});

test("the minute check sends the brief at 07:00 Oslo and the nag at 07:15", async () => {
  const kv = new Map([["state", JSON.stringify(base)]]);
  const sentBodies = [];
  const env = {
    TIMEZONE: "Europe/Helsinki", AI_ENABLED: "false", SUMMARY_EVERY_HOURS: "3", DISCORD_MENTION: "none",
    DISCORD_BOT_TOKEN: "x", DISCORD_CHANNEL_ID: "1",
    HABITS: { get: async (k) => (kv.has(k) ? JSON.parse(kv.get(k)) : null), put: async (k, v) => kv.set(k, v) },
  };
  mock.method(globalThis, "fetch", async (url, opts) => {
    if (opts?.method === "POST") sentBodies.push(JSON.parse(opts.body));
    return new Response("{}", { status: 200 });
  });
  const run = async (iso) => {
    mock.timers.enable({ apis: ["Date"], now: new Date(iso) });
    const jobs = [];
    await worker.scheduled({}, env, { waitUntil: (p) => jobs.push(p) });
    await Promise.all(jobs);
    mock.timers.reset();
  };
  try {
    await run("2026-12-12T05:00:00Z"); // 07:00 in Oslo
    const titles = sentBodies.map((b) => b.embeds[0].title);
    assert.ok(titles.some((t) => /Good morning/.test(t)), titles.join(" | "));
    assert.ok(!titles.some((t) => /progress|summary/i.test(t)), "summary skipped at brief time");
    assert.ok(wakeHabit(JSON.parse(kv.get("state"))));
    sentBodies.length = 0;
    await run("2026-12-12T05:15:00Z");
    assert.equal(sentBodies.length, 1);
    assert.equal(sentBodies[0].components[0].components[0].custom_id, "awake:wake");
    sentBodies.length = 0;
    await run("2026-12-12T05:16:00Z");
    assert.equal(sentBodies.length, 0); // no repeats
  } finally {
    mock.restoreAll();
  }
});

// ── Late wake-ups: ticked, but shown as late, not counted as done, and they break the streak ──
import { monthReport, streak, wokeAt } from "../src/habits.js";
import { unlogWake } from "../src/wake.js";

const days3 = { ...withWake, done: { "2026-12-10": ["wake"], "2026-12-11": ["wake"], [D]: ["wake"] } };
const log3 = { "2026-12-10": 7 * 60 + 2, "2026-12-11": 9 * 60 + 12, [D]: 7 * 60 + 5 };

test("a late wake-up breaks the streak", () => {
  assert.equal(streak(days3, "wake", D, log3), 1);
  assert.equal(streak(days3, "wake", D), 3); // without the log every tick counts
  assert.equal(awakeData(days3, at(7, 5), log3).streak, 1);
  assert.equal(awakeData(days3, at(9, 30), { ...log3, [D]: 570 }).streak, 0);
});

test("/month lists late mornings with the real time", () => {
  const r = monthReport(days3, D, log3).items.find((x) => x.name === "Wake up");
  assert.equal(r.done, 2);
  assert.deepEqual(r.late, [{ day: 11, at: "09:12" }]);
  const card = buildPayload("month", monthReport(days3, D, log3), { botMode: true }).embeds[0];
  assert.match(JSON.stringify(card), /on time: Dec 10 07:02, Dec 12 07:05\\n⏰ Late 1 day: Dec 11 09:12/);
});

test("/today shows when you actually woke up", () => {
  assert.deepEqual(wokeAt(wakeHabit(days3), log3, "2026-12-11"), { woke: "09:12", late: 132 });
  assert.deepEqual(wokeAt(wakeHabit(days3), log3, D), { woke: "07:05", late: 0 });
  const card = buildPayload("today", { date: D, done: 1, total: 1, items: [{ name: "Wake up", time: "07:00", done: true, woke: "09:12", late: 132 }] }, { botMode: true });
  assert.match(card.embeds[0].description, /⏰ ~~Wake up~~  `07:00`  · woke 09:12 \(2h 12m late\)/);
});

test("unticking Wake up forgets the check-in, so the next press logs the real time", async () => {
  const kv = new Map([["wakelog", JSON.stringify({ [D]: 420 })]]);
  const env = { HABITS: { get: async (k, t) => (kv.has(k) ? (t === "json" ? JSON.parse(kv.get(k)) : kv.get(k)) : null), put: async (k, v) => kv.set(k, v) } };
  await unlogWake(env, D);
  assert.deepEqual((await logWake(env, D, 552))[D], 552);
});

// ── /week: this week as a grid ──
import { weekReport } from "../src/habits.js";
test("/week marks each day Monday to Sunday and compares with last week", () => {
  const st = { habits: [{ id: "a", name: "Read 20 pages", time: "21:00", created: "2026-12-01" }, { id: "wake", name: "Wake up", time: "07:00", created: "2026-12-01", wake: true }],
    done: { "2026-12-14": ["a", "wake"], "2026-12-15": ["wake"], "2026-12-16": ["a", "wake"], "2026-12-17": ["a"], "2026-12-09": ["a"] } };
  const r = weekReport(st, "2026-12-17", { "2026-12-15": 560 });
  assert.equal(r.from, "2026-12-14");
  assert.deepEqual(r.items[0].marks, ["done", "miss", "done", "done", "none", "none", "none"]);
  assert.deepEqual(r.items[1].marks, ["done", "late", "done", "open", "none", "none", "none"]);
  assert.deepEqual([r.pct, r.last], [71, 7]);
  const card = buildPayload("week", r, { botMode: true }).embeds[0];
  assert.match(card.title, /Dec 14 – Dec 20/);
  assert.match(card.description, /```ansi[\s\S]*Read 20 p…[\s\S]*3\/4/);
  assert.match(card.description, /up from 7% last week/);
});
