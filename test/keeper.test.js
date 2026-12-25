// Two things that change your habits at the same moment, and nights when the clocks change.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { Keeper } from "../src/worker.js";
import { makeToken } from "../src/login.js";
import { mergeState, setDone, removeHabit, parseWhen, whenAt, localNow, skippedMinutes, dueReminders, dueWake } from "../src/habits.js";
import { runActions } from "../src/chat.js";
import { loadState, saveState, restoreBackup } from "../src/keeper.js";

const D = "2026-12-25";
const habit = (id, more = {}) => ({ id, name: id, time: "", created: "2026-12-01", ...more });
const start = () => ({ habits: ["a", "b", "c"].map((id) => habit(id)), done: {} });

/** Storage where every read takes a moment, like the real one. With `keeper` also a pretend Durable Object. */
function setup({ keeper, state = start() } = {}) {
  const kv = new Map([["state", JSON.stringify(state)]]);
  const pause = () => new Promise((r) => setTimeout(r, 3));
  const env = { APP_PASSWORD: "p", TIMEZONE: "UTC", AI_ENABLED: "false", NOTIFY_ON_DONE: "false", WAKE_TIME: "",
    HABITS: { get: async (k, t) => { const v = kv.get(k) ?? null; await pause(); return v && t === "json" ? JSON.parse(v) : v; }, put: async (k, v) => { kv.set(k, v); }, delete: async (k) => { kv.delete(k); } } };
  if (keeper) {
    const disk = new Map();
    let ready, alarms = 0;
    const one = new Keeper({ blockConcurrencyWhile: (f) => { ready = f(); }, storage: {
      get: async (k) => disk.get(k), put: async (k, v) => { await pause(); disk.set(k, structuredClone(v)); }, setAlarm: async () => { alarms++; } } }, env);
    env.KEEPER = { idFromName: (n) => n, get: () => ({ fetch: async (url, o) => { await ready; return one.fetch(new Request(url, o)); } }) };
    Object.assign(env, { one, disk, alarms: () => alarms });
  }
  return { env, kv };
}
for (const keeper of [true, false]) {
  const how = keeper ? "with the Keeper" : "straight in storage";
  test(`three ticks at the same moment all count (${how})`, async () => {
    const { env } = setup({ keeper });
    const old = await loadState(env);
    await Promise.all(["a", "b", "c"].map((id) => saveState(env, setDone(old, id, D, true), old)));
    assert.deepEqual((await loadState(env)).done[D].sort(), ["a", "b", "c"]);
  });

  test(`a page with an older list doesn't wipe a tick from Discord (${how})`, async () => {
    const { env } = setup({ keeper });
    const headers = { Cookie: "__Host-teto=" + (await makeToken(env)), Origin: "https://x" }, ctx = { waitUntil() {} };
    const page = await (await worker.fetch(new Request("https://x/api/state", { headers }), env, ctx)).json();
    await saveState(env, setDone(page, "a", D, true), page); // Discord, meanwhile
    const put = (body) => worker.fetch(new Request("https://x/api/state", { method: "PUT", headers, body: JSON.stringify(body) }), env, ctx).then((r) => r.json());
    const base = { habits: page.habits, done: page.done };
    const got = await put({ ...setDone(base, "b", D, true), base });
    assert.deepEqual(got.done[D].sort(), ["a", "b"]); // the page also hears about it
    // A page from before this update sends no base: nothing may get lost then either.
    assert.deepEqual((await put(setDone(base, "c", D, true))).done[D].sort(), ["a", "b", "c"]);
  });
}

test("unticking and deleting still work, from the page and from her chat", async () => {
  for (const keeper of [true, false]) {
    const base = setDone(setDone(start(), "a", D, true), "b", D, true), { env } = setup({ keeper, state: base });
    const headers = { Cookie: "__Host-teto=" + (await makeToken(env)), Origin: "https://x" };
    await worker.fetch(new Request("https://x/api/state", { method: "PUT", headers, body: JSON.stringify({ ...removeHabit(setDone(base, "a", D, false), "c"), base }) }), env, { waitUntil() {} });
    const now = await loadState(env);
    assert.deepEqual(now.habits.map((h) => h.id), ["a", "b"]);
    assert.deepEqual(now.done, { [D]: ["b"] });
    await runActions(env, now, { date: D, minutes: 600 }, [{ type: "untick", habit: "b" }], { clock: () => "" });
    assert.deepEqual((await loadState(env)).done, {});
  }
});

test("merge: both sides' changes stay: untick, rename, add and delete", () => {
  const base = { habits: [habit("a"), habit("b"), habit("c")], done: { [D]: ["a"], "2026-12-24": ["b", "c"] } };
  const mine = { ...removeHabit(setDone(base, "a", D, false), "c"), };
  mine.habits = [{ ...mine.habits[0], name: "New name" }, mine.habits[1], habit("mine")];
  const now = setDone({ ...base, habits: [{ ...base.habits[0], time: "09:00" }, ...base.habits.slice(1), habit("theirs")] }, "b", D, true);
  const out = mergeState(base, mine, setDone(now, "c", D, true));
  assert.deepEqual(out.habits.map((h) => h.id), ["a", "b", "theirs", "mine"]);
  assert.equal(out.habits[0].name, "New name"); assert.equal(out.habits[0].time, "09:00");
  assert.deepEqual(out.done, { [D]: ["b"], "2026-12-24": ["b"] });
});

test("merge: saving the same change twice does nothing extra, and a deleted habit stays deleted", () => {
  const base = start(), mine = setDone(base, "a", D, true);
  const once = mergeState(base, mine, base);
  assert.deepEqual(mergeState(base, mine, once), once);
  const gone = removeHabit(base, "a");
  assert.deepEqual(mergeState(base, mine, gone), gone);
  assert.deepEqual(mergeState(base, { ...base, done: { junk: ["a"] } }, base).done, {});
});

test("merge: any mix of changes from two sides ends up the same as doing them one after the other", () => {
  let seed = 7; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 300; round++) {
    const ids = ["a", "b", "c", "d", "e", "f"], days = ["2026-12-23", "2026-12-24", D];
    let base = { habits: ids.map((id) => habit(id)), done: {} };
    for (let i = 0; i < 6; i++) base = setDone(base, ids[rnd(6)], days[rnd(3)], true);
    // Side one only touches a-c, side two d-f, so there is one right answer.
    const steps = (from) => Array.from({ length: 5 }, () => [ids[from + rnd(3)], days[rnd(3)], rnd(2) === 1]);
    const apply = (s, list) => list.reduce((x, [id, day, on]) => setDone(x, id, day, on), s);
    const one = steps(0), two = steps(3), sort = (s) => Object.fromEntries(Object.entries(s.done).sort().map(([k, v]) => [k, [...v].sort()]));
    assert.deepEqual(sort(mergeState(base, apply(base, one), apply(base, two))), sort(apply(apply(base, two), one)));
  }
});

test("the Keeper starts from your old list, remembers by itself, and leaves a copy for backups", async () => {
  const { env, kv } = setup({ keeper: true });
  const old = await loadState(env);
  assert.equal(old.habits.length, 3);
  await saveState(env, setDone(old, "a", D, true), old);
  assert.equal(env.alarms(), 1);
  assert.deepEqual(env.disk.get("state").done, { [D]: ["a"] });
  await env.one.alarm();
  assert.deepEqual(JSON.parse(kv.get("state")).done, { [D]: ["a"] });
});

test("a backup you put back replaces the list once, and a broken one changes nothing", async () => {
  for (const keeper of [true, false]) {
    const { env, kv } = setup({ keeper }), t = Date.now();
    const backup = JSON.stringify({ habits: [habit("old")], done: {} });
    kv.set("restore", backup);
    assert.equal(await restoreBackup(env, t), true);
    assert.deepEqual((await loadState(env)).habits.map((h) => h.id), ["old"]);
    kv.set("restore", backup); // storage still shows it a moment later
    assert.equal(await restoreBackup(env, t + 60_000), false);
    kv.set("restore", JSON.stringify({ habits: "?" }));
    assert.equal(await restoreBackup(env, t), false);
    assert.deepEqual((await loadState(env)).habits.map((h) => h.id), ["old"]);
  }
});

// ── When the clocks change ──
const ring = (tz, from, when) => { const now = Date.parse(from); return whenAt(parseWhen(when, localNow(tz, new Date(now)).minutes), tz, now); };
const shows = (tz, at) => { const t = localNow(tz, new Date(at)); return `${t.date} ${String(Math.floor(t.minutes / 60)).padStart(2, "0")}:${String(t.minutes % 60).padStart(2, "0")}`; };

test("a reminder rings at the time you said, also when the clocks change that night", () => {
  for (const [tz, from, when, want] of [
    ["Europe/Berlin", "2027-03-27T21:00:30Z", "08:00", "2027-03-28 08:00"], // summer time starts
    ["Europe/Berlin", "2027-10-30T20:00:30Z", "08:00", "2027-10-31 08:00"], // and ends
    ["America/New_York", "2027-03-14T03:00:00Z", "07:15", "2027-03-14 07:15"],
    ["Australia/Lord_Howe", "2027-04-03T10:00:00Z", "09:00", "2027-04-04 09:00"], // half an hour
    ["Europe/Berlin", "2027-03-27T21:00:00Z", "02:30", "2027-03-28 03:30"], // doesn't exist that night
    ["Asia/Jakarta", "2027-03-27T21:00:00Z", "08:00", "2027-03-28 08:00"], // no change at all
    ["Europe/Berlin", "2027-05-10T20:00:00Z", "23:00", "2027-05-10 23:00"],
  ]) assert.equal(shows(tz, ring(tz, from, when)), want, `${tz} ${when}`);
  const now = Date.parse("2027-10-30T23:50:00Z"); // 01:50, and 02:30 comes twice
  assert.equal(ring("Europe/Berlin", "2027-10-30T23:50:00Z", "02:30") - now, 40 * 60_000);
});

test("'in 2 hours' stays two hours when the clocks change", () => {
  const from = "2027-03-28T00:30:00Z";
  assert.equal(ring("Europe/Berlin", from, "2h") - Date.parse(from), 7200_000);
});

test("a habit in the hour that's skipped is still reminded that day, and only once in autumn", () => {
  const tz = "Africa/Cairo", state = { habits: [habit("n", { time: "00:00", created: "2027-01-01" })], done: {} };
  for (const [first, last, due] of [["2027-04-29T20:00:00Z", 12, 1], ["2027-10-28T18:00:00Z", 12, 1]]) {
    const days = {}, sent = {};
    for (let m = 0; m < last * 60; m++) {
      const at = Date.parse(first) + m * 60_000, today = { ...localNow(tz, new Date(at)), jumped: skippedMinutes(tz, at) };
      for (const r of dueReminders(state, today, (sent[today.date] ??= []), "")) { sent[today.date].push(r.id); days[today.date] = (days[today.date] || 0) + 1; }
    }
    assert.deepEqual(Object.values(days).at(-1), due, first);
  }
  const wake = { habits: [habit("w", { time: "02:00", wake: true })], done: {} };
  assert.equal(dueWake(wake, { date: "2027-03-28", minutes: 180, jumped: 60 })?.kind, "morning");
  assert.equal(dueWake(wake, { date: "2027-03-27", minutes: 180 }), null);
  assert.equal(skippedMinutes("Europe/Berlin", Date.parse("2027-03-28T01:10:00Z")), 60);
  assert.equal(skippedMinutes("Europe/Berlin", Date.parse("2027-10-31T01:10:00Z")), 0);
});
