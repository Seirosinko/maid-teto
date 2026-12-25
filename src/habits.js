// Pure habit logic: no Cloudflare-specific code here, so it can move to any server later.

/** Local date and time in a time zone, e.g. { date: "2026-12-07", minutes: 480 } for 08:00. */
export function localNow(timeZone, now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(now).map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

// ── When the clocks change ──────────────────────────────────────────────────
const wall = (timeZone, at) => { const t = localNow(timeZone, new Date(at)); return Date.parse(t.date + "T00:00:00Z") + t.minutes * 60_000; };

/** Minutes the clock jumped over in the last hour: 60 just after summer time starts, otherwise 0. */
export const skippedMinutes = (timeZone, at = Date.now()) => Math.max(0, (wall(timeZone, at) - wall(timeZone, at - 3600_000)) / 60_000 - 60);

/**
 * The moment (ms) that belongs to parseWhen's answer. "2h" is simply two hours from now. "08:00" is when the clock really shows 08:00,
 * also if the clocks change in between. A time that is skipped that night (like 02:30) becomes one hour later.
 */
export function whenAt({ inMinutes, clock }, timeZone, now = Date.now()) {
  const at = now + inMinutes * 60_000;
  if (!clock) return at;
  const want = wall(timeZone, now) + inMinutes * 60_000;
  for (let off = -120; off <= 120; off += 30) { // the first one that fits, so a time that comes twice rings the first time
    const t = at + off * 60_000;
    if (t > now && wall(timeZone, t) === want) return t;
  }
  return at;
}

export const toMinutes = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const isDone = (state, id, date) => (state.done?.[date] || []).includes(id);

/**
 * Which reminders to send right now.
 * - Timed habits: from their time until 59 minutes after, if not done and not already sent today.
 * - Any-time habits: one evening nudge at nudgeTime listing those still open.
 * Habits you have ticked are skipped, so when everything is done nothing is sent.
 */
export function dueReminders(state, { date, minutes, jumped = 0 }, sent = [], nudgeTime = "20:00", { nagAfter } = {}) {
  const habits = (state.habits || []).filter((h) => h.created <= date && !isDone(state, h.id, date));
  const out = [];
  nagAfter = Number(nagAfter) || 0;
  for (const h of habits) {
    if (!h.time || h.wake) continue; // the wake-up check-in has its own rules (dueWake)
    const late = minutes - toMinutes(h.time);
    const data = { id: h.id, name: h.name, time: h.time, streak: streak(state, h.id, date), ...progress(state, date) };
    if (!sent.includes(h.id)) {
      if (late >= 0 && late < 60 + jumped) out.push({ id: h.id, kind: "reminder", data });
    } else if (nagAfter && !sent.includes(`${h.id}-nag`) && late >= nagAfter && late < nagAfter + 60) {
      // Second, grumpier reminder when the first one was ignored.
      out.push({ id: `${h.id}-nag`, kind: "nag", data });
    }
  }
  const open = habits.filter((h) => !h.time);
  if (nudgeTime && open.length && !sent.includes("anytime-nudge")) {
    const late = minutes - toMinutes(nudgeTime);
    if (late >= 0 && late < 60 + jumped) out.push({ id: "anytime-nudge", kind: "nudge", data: { open: open.map((h) => h.name), openIds: open.map((h) => h.id), ...progress(state, date) } });
  }
  return out;
}

/** Basic shape check before saving what the app sends. */
export function validState(s) {
  return Boolean(s) && Array.isArray(s.habits) && s.habits.length <= 100 && typeof (s.done || {}) === "object" &&
    Object.values(s.done || {}).every(Array.isArray) &&
    s.habits.every((h) => h && typeof h.id === "string" && typeof h.name === "string" && h.name.length <= 100 &&
      typeof h.time === "string" && /^(\d\d:\d\d)?$/.test(h.time) && /^\d{4}-\d\d-\d\d$/.test(h.created));
}

/**
 * Two changes at once: what you changed (from `base` to `mine`), done to the newest list (`now`).
 * So a tick from Discord stays when a page with an older list saves, and the other way round.
 * Without a base we can't tell what you removed, so then things are only added.
 */
export function mergeState(base, mine, now) {
  base = base || { habits: [], done: {} };
  const byId = (s) => new Map((s.habits || []).map((h) => [h.id, h]));
  const was = byId(base), want = byId(mine), have = byId(now);
  const habits = (now.habits || []).filter((h) => !was.has(h.id) || want.has(h.id)).map((h) => {
    const a = was.get(h.id), b = want.get(h.id), out = { ...h };
    if (a && b) for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[k] !== b[k]) { if (b[k] === undefined) delete out[k]; else out[k] = b[k]; }
    return out;
  });
  for (const h of want.values()) if (!was.has(h.id) && !have.has(h.id) && habits.length < 100) habits.push(h);
  const known = new Set(habits.map((h) => h.id)), done = {};
  for (const date of new Set([...Object.keys(now.done || {}), ...Object.keys(mine.done || {})])) {
    if (!/^\d{4}-\d\d-\d\d$/.test(date)) continue;
    const a = new Set(base.done?.[date] || []), b = new Set(mine.done?.[date] || []);
    const ids = new Set((now.done?.[date] || []).filter((id) => (!was.has(id) || want.has(id)) && (!a.has(id) || b.has(id))));
    for (const id of b) if (!a.has(id) && known.has(id)) ids.add(id);
    if (ids.size) done[date] = [...ids];
  }
  return { ...now, habits, done };
}

/** Today's habits (those that already existed) with their done state. */
export function todayList(state, date) {
  return (state.habits || [])
    .filter((h) => h.created <= date)
    .sort((a, b) => (a.time || "99").localeCompare(b.time || "99"))
    .map((h) => ({ h, done: isDone(state, h.id, date) }));
}

/**
 * Progress summary every `everyHours` hours between start and end (e.g. 07:00 to 22:00).
 * Returns { id, text } when a summary is due and not yet sent, otherwise null.
 * Once everything is done it sends one "all done" message and then stays quiet for the day.
 */
export function dueSummary(state, { date, minutes }, sent = [], { everyHours, start = "07:00", end = "22:00" } = {}) {
  const every = Number(everyHours) * 60;
  if (!every || every < 60) return null;
  const s = toMinutes(start), e = toMinutes(end);
  if (minutes < s || minutes > e) return null;
  const list = todayList(state, date);
  if (!list.length || sent.includes("summary-alldone")) return null;
  const slot = Math.floor((minutes - s) / every);
  const id = `summary-${slot}`;
  if (sent.includes(id) || minutes - (s + slot * every) >= 15) return null;
  const doneCount = list.filter((x) => x.done).length;
  if (doneCount === list.length) {
    return { id: "summary-alldone", kind: "alldone", data: { total: list.length } };
  }
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0"), mm = String(minutes % 60).padStart(2, "0");
  return {
    id, kind: "summary",
    data: { time: `${hh}:${mm}`, done: doneCount, total: list.length,
      items: list.map((x) => ({ id: x.h.id, name: x.h.name, time: x.h.time, done: x.done })) },
  };
}

/** Habits that became done on `date` between the old and new saved state. */
export function newlyDone(oldState, newState, date) {
  const before = new Set(oldState?.done?.[date] || []);
  return (newState.done?.[date] || []).filter((id) => !before.has(id))
    .map((id) => (newState.habits || []).find((h) => h.id === id)).filter(Boolean);
}

/** Data for the message about a habit you just ticked. */
export function doneData(state, habit, date) {
  const list = todayList(state, date);
  return { name: habit.name, done: list.filter((x) => x.done).length, total: list.length,
    left: list.filter((x) => !x.done).map((x) => x.h.name), streak: streak(state, habit.id, date) };
}

/** How many of today's habits are done. */
export function progress(state, date) {
  const list = todayList(state, date);
  return { done: list.filter((x) => x.done).length, total: list.length };
}

// ── Changes made from Discord (slash commands and buttons) ──────────────────

/** Find a habit by its id or by its name (capitals ignored). */
export function findHabit(state, query) {
  const q = String(query || "").trim().toLowerCase();
  return (state.habits || []).find((h) => h.id === query) ||
    (state.habits || []).find((h) => h.name.toLowerCase() === q);
}

/** Mark a habit done (on = true) or not done (on = false) for `date`. Returns a new state. */
export function setDone(state, id, date, on) {
  const ids = new Set(state.done?.[date] || []);
  if (on) ids.add(id); else ids.delete(id);
  const done = { ...(state.done || {}) };
  if (ids.size) done[date] = [...ids]; else delete done[date];
  return { ...state, done };
}

/** Add a habit. `time` is "HH:MM" or "" for any time. Returns { state, habit } or { error }. */
export function addHabit(state, name, time, date) {
  name = String(name || "").trim().slice(0, 100);
  time = String(time || "").trim();
  if (!name) return { error: "The habit needs a name." };
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time.padStart(5, "0"))) return { error: "Time must look like 07:30 or 21:00." };
  if (time) time = time.padStart(5, "0");
  if ((state.habits || []).length >= 100) return { error: "You already have 100 habits, which is the limit." };
  if (findHabit(state, name)) return { error: `You already have a habit called "${name}".` };
  const habit = { id: "h" + Date.now().toString(36), name, time, created: date };
  return { state: { ...state, habits: [...(state.habits || []), habit] }, habit };
}

/** Remove a habit and its history. Returns a new state. */
export function removeHabit(state, id) {
  const done = {};
  for (const [d, ids] of Object.entries(state.done || {})) {
    const left = ids.filter((x) => x !== id);
    if (left.length) done[d] = left;
  }
  return { ...state, habits: (state.habits || []).filter((h) => h.id !== id), done };
}

/** Add `n` days to a "YYYY-MM-DD" date. */
export function addDays(date, n) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * This month's record up to `date`: for each habit, days done, days counted, and the
 * days of the month it was missed (today is not counted as missed yet).
 */
export function monthReport(state, date, wakeLog = null) {
  const first = date.slice(0, 8) + "01";
  const month = new Date(first + "T00:00:00Z").toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const items = (state.habits || []).filter((h) => h.created <= date).map((h) => {
    // Today only counts once it's done: an unfinished today isn't a miss yet, so it isn't in the total either.
    // A late wake-up still counts as a day, but not as done: it goes in its own "late" list.
    let done = 0, days = 0;
    const missed = [], late = [], onTime = [];
    for (let d = h.created > first ? h.created : first; d <= date; d = addDays(d, 1)) {
      const ok = (state.done?.[d] || []).includes(h.id);
      if (ok && h.wake && wokeLate(h.time, wakeLog, d)) { days++; late.push({ day: Number(d.slice(8)), at: hhmm(wakeLog[d]) }); }
      else if (ok) { done++; days++; if (h.wake && wakeLog?.[d] != null) onTime.push({ day: Number(d.slice(8)), at: hhmm(wakeLog[d]) }); }
      else if (d < date) { days++; missed.push(Number(d.slice(8))); }
    }
    const today = (state.done?.[date] || []).includes(h.id);
    return { name: h.name, time: h.time, done, days, missed, today, ...(h.wake ? { late, onTime } : {}) };
  });
  const done = items.reduce((a, x) => a + x.done, 0), total = items.reduce((a, x) => a + x.days, 0);
  const monthShort = new Date(first + "T00:00:00Z").toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  return { month, monthShort, done, total, items };
}

/**
 * This week (Monday to Sunday) as a grid: for each habit, one mark per day:
 * "done", "late" (woke up late), "miss", "open" (today, not done yet) or "none" (future, or before the habit started).
 * Also last week's score, to see if you're getting better.
 */
export function weekReport(state, date, wakeLog = null) {
  const dow = (new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7; // Monday = 0
  const monday = addDays(date, -dow);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const mark = (h, d) => {
    if (d > date || d < h.created) return "none";
    if ((state.done?.[d] || []).includes(h.id)) return h.wake && wokeLate(h.time, wakeLog, d) ? "late" : "done";
    return d === date ? "open" : "miss";
  };
  const score = (list) => {
    let done = 0, total = 0;
    for (const h of state.habits || []) for (const d of list) {
      const m = mark(h, d);
      if (m === "done") { done++; total++; } else if (m === "late" || m === "miss") total++;
    }
    return { done, total, pct: total ? Math.round((done / total) * 100) : null };
  };
  const items = (state.habits || []).filter((h) => h.created <= date).map((h) => {
    const marks = days.map((d) => mark(h, d));
    return { name: h.name, time: h.time, marks, done: marks.filter((m) => m === "done").length,
      days: marks.filter((m) => m === "done" || m === "late" || m === "miss").length };
  });
  const lastWeek = Array.from({ length: 7 }, (_, i) => addDays(monday, i - 7));
  return { from: monday, to: days[6], today: dow, days, items, ...score(days), last: score(lastWeek).pct };
}

/**
 * How many days in a row a habit has been done, counting back from today
 * (or from yesterday, if today isn't ticked yet).
 */
export function streak(state, id, date, wakeLog = null) {
  const habit = (state.habits || []).find((h) => h.id === id);
  if (!habit) return 0;
  // For "Wake up", a late morning breaks the streak (pass the wake-up log to check).
  const ok = (d) => isDone(state, id, d) && !(habit.wake && wokeLate(habit.time, wakeLog, d));
  let d = isDone(state, id, date) ? date : addDays(date, -1), n = 0;
  while (d >= habit.created && ok(d) && n < 3660) { n++; d = addDays(d, -1); }
  return n;
}

/**
 * Understand a /remindme time: "17:00" (next time the clock shows it), "30m", "2h", "1h30m".
 * `nowMinutes` is the local time of day in minutes. Returns { inMinutes, clock? } or { error }.
 */
export function parseWhen(text, nowMinutes) {
  const t = String(text || "").trim().toLowerCase().replace(/\s+/g, "");
  let m = t.match(/^(\d{1,2})[:.](\d{2})$/);
  if (m) {
    const h = Number(m[1]), min = Number(m[2]);
    if (h > 23 || min > 59) return { error: "That time doesn't exist. Use 00:00 to 23:59." };
    let diff = h * 60 + min - nowMinutes;
    if (diff <= 0) diff += 1440; // already passed today, so tomorrow
    return { inMinutes: diff, clock: true }; // whenAt() turns this into the exact moment
  }
  m = t.match(/^(?:(\d+)(?:h|hr|hrs|hour|hours))?(?:(\d+)(?:m|min|mins|minute|minutes))?$/);
  if (m && (m[1] || m[2])) {
    const total = Number(m[1] || 0) * 60 + Number(m[2] || 0);
    if (total < 1) return { error: "That's now! Give me at least 1 minute." };
    if (total > 48 * 60) return { error: "I can only remember things up to 48 hours ahead." };
    return { inMinutes: total };
  }
  return { error: "I didn't understand that time. Try 17:00, 30m, 2h or 1h30m." };
}

// ── Morning wake-up check-in ────────────────────────────────────────────────
// A special habit ({ wake: true }) that Teto runs herself: a morning greeting at the wake time,
// then grumpier messages until you press "I'm awake".

export const WAKE_ID = "wake";
export const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Make sure the "Wake up" habit exists with the right time. Returns { state, changed }. */
export function ensureWakeHabit(state, wakeTime, date) {
  const habits = state.habits || [];
  const h = habits.find((x) => x.wake);
  if (!wakeTime) return { state, changed: false };
  if (!h) {
    const habit = { id: WAKE_ID, name: "Wake up", time: wakeTime, created: date, wake: true };
    return { state: { ...state, habits: [habit, ...habits] }, changed: true };
  }
  if (h.time !== wakeTime) {
    return { state: { ...state, habits: habits.map((x) => (x === h ? { ...x, time: wakeTime } : x)) }, changed: true };
  }
  return { state, changed: false };
}

/** The wake-up habit, if there is one. */
export const wakeHabit = (state) => (state.habits || []).find((h) => h.wake) || null;

/**
 * What the wake-up check-in should send right now:
 * - at the wake time: the morning greeting ("morning", id "wake-0")
 * - then, if you haven't pressed "I'm awake": a nag at each step in `nags` (minutes late), ids "wake-1", "wake-2", …
 * Returns null or { id, kind, data, alsoSent: [ids] }. Only one message per check, even if some were missed.
 */
export function dueWake(state, { date, minutes, jumped = 0 }, sent = [], { nags = [15, 30, 60] } = {}) {
  const h = wakeHabit(state);
  if (!h || h.created > date) return null;
  const late = minutes - toMinutes(h.time);
  if (late < 0 || late >= 180) return null;
  const done = isDone(state, h.id, date);
  if (!sent.includes("wake-0")) {
    if (late >= 60 + jumped) return null; // way past the time (e.g. the app was just set up): skip today
    return { id: "wake-0", kind: "morning", data: { id: h.id, time: h.time, awake: done }, alsoSent: [] };
  }
  if (done) return null;
  let step = -1;
  nags.forEach((n, i) => { if (late >= n) step = i; });
  if (step < 0 || sent.includes(`wake-${step + 1}`)) return null;
  const skipped = nags.slice(0, step).map((_, i) => `wake-${i + 1}`).filter((x) => !sent.includes(x));
  return { id: `wake-${step + 1}`, kind: "wakenag", data: { id: h.id, time: h.time, late, level: step + 1, of: nags.length }, alsoSent: skipped };
}

/** How late you were: minutes after the wake time (0 or less = on time). */
export const lateBy = (wakeTime, minutes) => minutes - toMinutes(wakeTime);

/** Checking in this many minutes (or more) after the wake time counts as late. */
export const WAKE_LATE = 60;
export const isLate = (minutesLate) => minutesLate >= WAKE_LATE;

/** Did you check in late that day? `log` is { "YYYY-MM-DD": minutes }; no entry counts as on time. */
export const wokeLate = (wakeTime, log, date) => log?.[date] != null && isLate(lateBy(wakeTime, log[date]));

/** For the "Wake up" row in /today: when you checked in and how late. {} for other habits or before you check in. */
export function wokeAt(habit, log, date) {
  if (!habit?.wake || log?.[date] == null) return {};
  return { woke: hhmm(log[date]), late: wokeLate(habit.time, log, date) ? lateBy(habit.time, log[date]) : 0 };
}

/** "45 min" or "2h 12m". */
export const lateText = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m` : `${m} min`);

/** Short text about recent wake-ups for Teto's facts. `log` is { "YYYY-MM-DD": minutes }. */
export function wakeText(log, wakeTime, date) {
  if (!wakeTime) return "";
  const today = log[date];
  const week = Array.from({ length: 7 }, (_, i) => addDays(date, -i)).filter((d) => log[d] != null);
  const lateDays = week.filter((d) => isLate(lateBy(wakeTime, log[d]))).length;
  return `Wake-up time is ${wakeTime}. ` +
    (today != null ? `Today they checked in at ${hhmm(today)}${isLate(lateBy(wakeTime, today)) ? ` (${lateText(lateBy(wakeTime, today))} late)` : " (on time)"}. ` : "They haven't checked in yet today. ") +
    `Last 7 days: ${week.length} check-ins, ${lateDays} late.`;
}
