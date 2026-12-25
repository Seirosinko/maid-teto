// Cloudflare Worker: serves the app (from /public), stores your habits in KV,
// answers your Discord bot's slash commands and buttons (at /discord),
// and every minute sends Discord reminders for habits you haven't ticked yet.
import { skippedMinutes, dueReminders, validState, dueSummary, newlyDone, doneData, progress, streak, ensureWakeHabit, dueWake } from "./habits.js";
import { now, timeZone, sendDiscord, handleInteraction, loadOneoffs, clock } from "./discord.js";
import { Keeper, loadState, saveState, changeState, restoreBackup } from "./keeper.js";
import { morningData, awakeData, logWake, unlogWake, loadWakeLog } from "./wake.js";
import { dream } from "./dream.js";
import { testModel } from "./modeltest.js";
import { appChat } from "./chat.js";
import { loadModes, cleanModes, cleanSession } from "./modes.js";
import { readingLog, cleanReading, tidyReading, finishReading, deleteReading } from "./reading.js";
import { trashEntry } from "./money.js";
import { withSettings } from "./settings.js";
import { readyApis } from "./providers.js";
import { login, loggedIn, logoutCookie, fromThisSite } from "./login.js";

// Private answers: never kept by a cache, and never read as anything but data. (The page's own headers are in public/_headers.)
const SAFE = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Strict-Transport-Security": "max-age=31536000" };
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...SAFE, ...extra } });

/** Minutes late for each wake-up nag, from WAKE_NAGS ("15,30,60"). */
const wakeNags = (env) => String(env.WAKE_NAGS ?? "15,30,60").split(",").map(Number).filter((n) => n > 0).sort((a, b) => a - b);

async function runReminders(env) {
  await restoreBackup(env).catch((e) => console.log("putting the backup back failed:", e.message));
  let state = await loadState(env);
  const today = { ...now(env), jumped: skippedMinutes(timeZone(env)) };
  // The "Wake up" habit follows WAKE_TIME (created the first time; "" leaves it alone).
  const wake = ensureWakeHabit(state, env.WAKE_TIME ?? "07:00", today.date);
  if (wake.changed) state = await saveState(env, wake.state, state);
  const sentKey = `sent:${today.date}`;
  const sent = (await env.HABITS.get(sentKey, "json")) || [];
  const oneoffs = await loadOneoffs(env);
  const due = [];

  // Morning check-in: the morning brief at the wake time, then grumpier nags until you press "I'm awake".
  const morning = env.WAKE_TIME === "" ? null : dueWake(state, today, sent, { nags: wakeNags(env) });
  if (morning) {
    if (morning.kind === "morning") morning.data = { ...morning.data, ...(await morningData(env, state, today, { oneoffs, clock: (at) => clock(env, at) })) };
    due.push(morning);
    sent.push(...morning.alsoSent);
  }
  due.push(...dueReminders(state, today, sent, env.ANYTIME_NUDGE_TIME ?? "20:00", { nagAfter: env.NAG_AFTER_MINUTES ?? "30" }));
  const summary = dueSummary(state, today, sent, {
    everyHours: env.SUMMARY_EVERY_HOURS, start: env.SUMMARY_START || "07:00", end: env.SUMMARY_END || "22:00",
  });
  // The morning brief already covers the summary, so skip one that lands at the same minute.
  if (summary && morning?.kind === "morning") sent.push(summary.id);
  else if (summary) due.push(summary);

  // Snoozed reminders whose time has come (skipped if you ticked the habit meanwhile).
  const snoozes = (await env.HABITS.get("snoozes", "json")) || [];
  const ready = snoozes.filter((s) => s.at <= Date.now());
  for (const s of ready) {
    const h = (state.habits || []).find((x) => x.id === s.id);
    if (h && !(state.done?.[today.date] || []).includes(h.id)) {
      due.push({ snooze: s.id, at: s.at, kind: "reminder", data: { id: h.id, name: h.name, time: h.time || "Any time", streak: streak(state, h.id, today.date), ...progress(state, today.date) } });
    }
  }

  // One-time reminders from /remindme whose time has come.
  const readyOnce = oneoffs.filter((o) => o.at <= Date.now());
  for (const o of readyOnce) due.push({ once: o.id, at: o.at, kind: "custom", data: { text: o.text } });

  // One that fails must not stop or repeat the others: it's tried again next minute (for up to an hour).
  const again = new Set();
  for (const r of due) {
    try { await sendDiscord(env, r.kind, r.data); if (r.id) sent.push(r.id); }
    catch (e) {
      console.log(`sending ${r.kind} failed:`, e.message);
      if (r.at > Date.now() - 3600_000) again.add(r.once ?? r.snooze);
    }
  }
  // Remember what was sent today so each reminder goes out once; expires after 2 days.
  // Each list is read again first: writing the messages takes a few seconds, and you may have added something meanwhile.
  if (due.some((r) => r.id) || morning) {
    const newer = (await env.HABITS.get(sentKey, "json")) || [];
    await env.HABITS.put(sentKey, JSON.stringify([...new Set([...newer, ...sent])]), { expirationTtl: 172800 });
  }
  const finished = (list, gone) => list.filter((x) => again.has(x.id) || !gone.some((g) => g.id === x.id && g.at === x.at));
  if (ready.length) await env.HABITS.put("snoozes", JSON.stringify(finished((await env.HABITS.get("snoozes", "json")) || [], ready)));
  if (readyOnce.length) await env.HABITS.put("oneoffs", JSON.stringify(finished(await loadOneoffs(env), readyOnce)));
  // Once a night: diary + memory tidy-up (src/dream.js).
  await dream(env, today).catch((e) => console.log("dream failed:", e.message));
  return due.length;
}

/** Everything under /api/, for a browser that logged in. */
async function api(request, env, ctx, url) {
  // Also tells the app your time zone, so its "today" matches Discord's.
  if (url.pathname === "/api/state" && request.method === "GET") return json({ ...(await loadState(env)), tz: timeZone(env), name: env.OWNER_NAME || "", wakelog: await loadWakeLog(env), modes: await loadModes(env) });
  if (url.pathname === "/api/state" && request.method === "PUT") {
    const body = await request.json().catch(() => null);
    if (!validState(body)) return json({ error: "invalid data" }, 400);
    // The page also sends the list it started from (base), so only what you changed there is saved.
    const { before: old, after: fresh } = await changeState(env, { habits: body.habits, done: body.done || {} }, validState(body.base) ? body.base : null);
    // Tell Discord about habits you just ticked today (turn off with NOTIFY_ON_DONE = "false").
    if (String(env.NOTIFY_ON_DONE ?? "true") !== "false") {
      const { date } = now(env);
      const ticked = newlyDone(old, fresh, date);
      // Unticking "Wake up" in the app forgets today's check-in, so the next tick logs the real time.
      const wake = fresh.habits.find((h) => h.wake);
      if (wake && newlyDone(fresh, old, date).some((h) => h.id === wake.id)) ctx.waitUntil(unlogWake(env, date).catch(() => {}));
      // Ticking "Wake up" counts as pressing "I'm awake": Teto logs the time and reacts to it.
      if (ticked.length) ctx.waitUntil(Promise.all(ticked.map(async (h) => {
        if (h.wake) { const t = now(env); const log = await logWake(env, t.date, t.minutes); return sendDiscord(env, "awake", awakeData(fresh, t, log)); }
        return sendDiscord(env, "done", doneData(fresh, h, date));
      }).map((p) => p.catch(() => {}))));
    }
    return json({ ok: true, habits: fresh.habits, done: fresh.done });
  }
  // The chat box in the web app. She can do things from here; the conversation itself stays in the open tab.
  if (url.pathname === "/api/chat" && request.method === "POST") {
    const body = await request.json().catch(() => null);
    const message = typeof body?.message === "string" ? body.message.trim().slice(0, 1000) : "";
    if (!message) return json({ error: "empty message" }, 400);
    try {
      return json(await appChat(env, await loadState(env), now(env), message, body.history, {
        tz: timeZone(env), clock: (at) => clock(env, at), session: cleanSession(body.session),
      }));
    } catch (e) {
      console.log("app chat failed:", e.message);
      return json({ error: "chat failed" }, 500);
    }
  }
  // The Modes tab: your minutes and pages for each mode.
  if (url.pathname === "/api/modes" && request.method === "PUT") {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ error: "invalid data" }, 400);
    const modes = cleanModes(body);
    await env.HABITS.put("modes", JSON.stringify(modes));
    return json(modes);
  }
  // Reading mode: a tidy name for what you typed, the log, saving your notes, and removing an entry.
  if (url.pathname === "/api/readings/tidy" && request.method === "POST") {
    const book = await tidyReading(env, await request.json().catch(() => null));
    return book ? json(book) : json({ error: "no title" }, 400);
  }
  if (url.pathname === "/api/readings" && request.method === "GET") return json(await readingLog(env));
  if (url.pathname === "/api/readings" && request.method === "POST") {
    const reading = cleanReading(await request.json().catch(() => null));
    if (!reading) return json({ error: "no title" }, 400);
    return json(await finishReading(env, await loadState(env), now(env), reading));
  }
  if (url.pathname === "/api/readings" && request.method === "DELETE") return json(await deleteReading(env, url.searchParams.get("id")));
  // "Undo" under a money entry she logged from the chat box.
  if (url.pathname === "/api/undo-money" && request.method === "POST") {
    const { id } = (await request.json().catch(() => null)) || {};
    if (!/^[0-9a-f-]{32,36}$/i.test(id || "")) return json({ error: "bad id" }, 400);
    try { await trashEntry(env, id); return json({ ok: true }); }
    catch (e) { return json({ error: e.message }, 502); }
  }
  // Teto's 3D model for the web app, packed by scripts/pack-teto.mjs. Kept in KV, not in public/, so it needs the passcode.
  if (url.pathname === "/api/teto-model" && request.method === "GET") {
    const model = await env.HABITS.get("teto-model", "stream");
    if (!model) return json({ error: "no model uploaded" }, 404);
    return new Response(model, { headers: { ...SAFE, "Content-Type": "application/octet-stream", "Cache-Control": "private, max-age=2592000" } });
  }
  // Model tryouts (npm run model-test): one model per request, pretend data only.
  if (url.pathname === "/api/model-test" && request.method === "POST") {
    const { model } = (await request.json().catch(() => null)) || {};
    if (!/^(@(cf|hf)\/[\w.\/-]+|claude-[a-z0-9-]+)$/.test(model || "") && !readyApis(env).some((a) => a.model === model)) return json({ error: "give a Workers AI or Claude model id, or one from your apis list" }, 400);
    if (!env.AI) return json({ error: "AI binding missing" }, 500);
    return json(await testModel(env, model));
  }
  if (url.pathname === "/api/test-discord" && request.method === "POST") {
    try { await sendDiscord(env, "test", {}); return json({ ok: true }); }
    catch (e) { return json({ error: e.message }, 502); }
  }
  return json({ error: "not found" }, 404);
}

export { Keeper }; // Cloudflare starts it by this name (wrangler.jsonc, durable_objects)

export default {
  async fetch(request, rawEnv, ctx) {
    const env = withSettings(rawEnv);
    const url = new URL(request.url);
    // Discord sends slash commands and button presses here (Interactions Endpoint URL).
    if (url.pathname === "/discord" && request.method === "POST") return handleInteraction(request, env, ctx);

    if (url.pathname.startsWith("/api/")) {
      if (!fromThisSite(request)) return json({ error: "not from this app" }, 403);
      if (url.pathname === "/api/login" && request.method === "POST") {
        const r = await login(request, env);
        return json(r.body, r.status, r.cookie ? { "Set-Cookie": r.cookie } : {});
      }
      if (url.pathname === "/api/logout" && request.method === "POST") return json({ ok: true }, 200, { "Set-Cookie": logoutCookie(request) });
      if (!(await loggedIn(request, env))) return json({ error: "log in first" }, 401);
      try { return await api(request, env, ctx, url); }
      catch (e) { console.log(`${request.method} ${url.pathname} failed:`, e.message); return json({ error: "something went wrong" }, 500); }
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runReminders(withSettings(env)));
  },
};
