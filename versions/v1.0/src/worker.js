// Cloudflare Worker: serves the app (from /public), stores your habits in KV,
// answers your Discord bot's slash commands and buttons (at /discord),
// and every minute sends Discord reminders for habits you haven't ticked yet.
import { dueReminders, validState, dueSummary, newlyDone, doneData, progress, streak } from "./habits.js";
import { loadState, saveState, now, sendDiscord, handleInteraction, loadOneoffs } from "./discord.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

function authorized(request, env) {
  const given = (request.headers.get("Authorization") || "").replace(/^Bearer /, "");
  return env.APP_PASSWORD && given.length === env.APP_PASSWORD.length && given === env.APP_PASSWORD;
}

async function runReminders(env) {
  const state = await loadState(env);
  const today = now(env);
  const sentKey = `sent:${today.date}`;
  const sent = (await env.HABITS.get(sentKey, "json")) || [];
  const due = dueReminders(state, today, sent, env.ANYTIME_NUDGE_TIME ?? "20:00", { nagAfter: env.NAG_AFTER_MINUTES ?? "30" });
  const summary = dueSummary(state, today, sent, {
    everyHours: env.SUMMARY_EVERY_HOURS, start: env.SUMMARY_START || "07:00", end: env.SUMMARY_END || "22:00",
  });
  if (summary) due.push(summary);

  // Snoozed reminders whose time has come (skipped if you ticked the habit meanwhile).
  const snoozes = (await env.HABITS.get("snoozes", "json")) || [];
  const ready = snoozes.filter((s) => s.at <= Date.now());
  for (const s of ready) {
    const h = (state.habits || []).find((x) => x.id === s.id);
    if (h && !(state.done?.[today.date] || []).includes(h.id)) {
      due.push({ kind: "reminder", data: { id: h.id, name: h.name, time: h.time || "Any time", streak: streak(state, h.id, today.date), ...progress(state, today.date) } });
    }
  }

  // One-time reminders from /remindme whose time has come.
  const oneoffs = await loadOneoffs(env);
  const readyOnce = oneoffs.filter((o) => o.at <= Date.now());
  for (const o of readyOnce) due.push({ kind: "custom", data: { text: o.text } });

  for (const r of due) {
    await sendDiscord(env, r.kind, r.data);
    if (r.id) sent.push(r.id);
  }
  // Remember what was sent today so each reminder goes out once; expires after 2 days.
  if (due.some((r) => r.id)) await env.HABITS.put(sentKey, JSON.stringify(sent), { expirationTtl: 172800 });
  if (ready.length) await env.HABITS.put("snoozes", JSON.stringify(snoozes.filter((s) => s.at > Date.now())));
  if (readyOnce.length) await env.HABITS.put("oneoffs", JSON.stringify(oneoffs.filter((o) => !readyOnce.includes(o))));
  return due.length;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // Discord sends slash commands and button presses here (Interactions Endpoint URL).
    if (url.pathname === "/discord" && request.method === "POST") return handleInteraction(request, env, ctx);

    if (url.pathname.startsWith("/api/")) {
      if (!authorized(request, env)) return json({ error: "wrong passcode" }, 401);
      // Also tells the app your time zone, so its "today" matches Discord's.
      if (url.pathname === "/api/state" && request.method === "GET") return json({ ...(await loadState(env)), tz: env.TIMEZONE || "Asia/Jakarta" });
      if (url.pathname === "/api/state" && request.method === "PUT") {
        const body = await request.json().catch(() => null);
        if (!validState(body)) return json({ error: "invalid data" }, 400);
        const old = await env.HABITS.get("state", "json");
        const fresh = { habits: body.habits, done: body.done || {} };
        await saveState(env, fresh);
        // Tell Discord about habits you just ticked today (turn off with NOTIFY_ON_DONE = "false").
        if (String(env.NOTIFY_ON_DONE ?? "true") !== "false" && old) {
          const { date } = now(env);
          const ticked = newlyDone(old, fresh, date);
          if (ticked.length) ctx.waitUntil(Promise.all(ticked.map((h) => sendDiscord(env, "done", doneData(fresh, h, date)).catch(() => {}))));
        }
        return json({ ok: true });
      }
      if (url.pathname === "/api/test-discord" && request.method === "POST") {
        try { await sendDiscord(env, "test", {}); return json({ ok: true }); }
        catch (e) { return json({ error: e.message }, 502); }
      }
      return json({ error: "not found" }, 404);
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runReminders(env));
  },
};
