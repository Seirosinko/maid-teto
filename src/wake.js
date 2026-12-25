// Morning wake-up check-in: the morning brief data, the wake-up log, and the "I'm awake" reaction.
import { todayList, addDays, streak, lateBy, wakeHabit, WAKE_ID, isLate, hhmm } from "./habits.js";
import { loadMemory, upcoming } from "./memory.js";
import { moneyOn, activeCurrencies, loadRows, summarize, fmt } from "./money.js";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const weekday = (date) => DAYS[new Date(date + "T00:00:00Z").getUTCDay()];

/** The wake-up log: { "YYYY-MM-DD": minutes after midnight }, kept for 60 days. */
export const loadWakeLog = async (env) => (await env.HABITS.get("wakelog", "json")) || {};

/** Write down when you checked in today (only the first time counts). */
export async function logWake(env, date, minutes) {
  const log = await loadWakeLog(env);
  if (log[date] != null) return log;
  log[date] = minutes;
  const keep = addDays(date, -60);
  for (const d of Object.keys(log)) if (d < keep) delete log[d];
  await env.HABITS.put("wakelog", JSON.stringify(log));
  return log;
}

/** Forget today's check-in (after unticking "Wake up"), so the next press logs the real time. */
export async function unlogWake(env, date) {
  const log = await loadWakeLog(env);
  if (log[date] == null) return log;
  delete log[date];
  await env.HABITS.put("wakelog", JSON.stringify(log));
  return log;
}

/** Money for the brief: yesterday's spending and the balance, per currency. Never throws. */
async function moneyBrief(env, date) {
  if (!moneyOn(env)) return [];
  let timer;
  try {
    const yesterday = addDays(date, -1);
    return await Promise.race([
      Promise.all(activeCurrencies(env).map(async (c) => {
        const rows = await loadRows(env, c);
        return { currency: c, yesterday: fmt(summarize(rows, yesterday, c).today, c), balance: fmt(summarize(rows, date, c).balance, c) };
      })),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("took too long")), 8000); }),
    ]);
  } catch (e) {
    console.log("morning money failed:", e.message);
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** Everything the morning card shows. */
export async function morningData(env, state, now, { oneoffs = [], clock }) {
  const h = wakeHabit(state);
  const habits = todayList(state, now.date).filter((x) => !x.h.wake).map((x) => ({ name: x.h.name, time: x.h.time }));
  const reminders = oneoffs.filter((o) => {
    const d = new Date(o.at);
    return clock(d) && o.at - Date.now() < 24 * 3600_000;
  }).map((o) => ({ time: clock(new Date(o.at)), text: o.text }));
  const log = await loadWakeLog(env);
  const yesterday = log[addDays(now.date, -1)];
  const soon = upcoming(await loadMemory(env).catch(() => []), now.date, 7);
  return {
    upcoming: soon,
    id: h?.id || WAKE_ID, time: h?.time || "", day: weekday(now.date), date: now.date,
    habits, reminders, money: await moneyBrief(env, now.date),
    streak: h ? streak(state, h.id, addDays(now.date, -1), log) : 0,
    yesterdayLate: yesterday != null && h ? lateBy(h.time, yesterday) : null,
  };
}

/** What Teto says when you press "I'm awake". `log` is the wake-up log, today's check-in included. */
export function awakeData(state, now, log = null) {
  const h = wakeHabit(state);
  const late = h ? Math.max(0, lateBy(h.time, now.minutes)) : 0;
  return { time: hhmm(now.minutes), wakeTime: h?.time || "", late, onTime: !isLate(late), streak: h ? streak(state, h.id, now.date, log) : 0 };
}
