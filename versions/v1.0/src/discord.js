// Everything that talks to Discord: sending messages (bot or webhook) and answering
// slash commands and button presses (the "Interactions Endpoint" at /discord).
import {
  localNow, todayList, progress, doneData, findHabit, setDone, addHabit, removeHabit, monthReport, parseWhen,
} from "./habits.js";
import { buildPayload } from "./messages.js";
import { withLine } from "./ai.js";
import { chat, loadMemory } from "./chat.js";

const API = "https://discord.com/api/v10";
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
const appUrl = (env) => (env.APP_URL || "").replace(/\/$/, "");
const snoozeMinutes = (env) => Math.max(1, Number(env.SNOOZE_MINUTES) || 10);

// ── Saved data ───────────────────────────────────────────────────────────────
export const loadState = async (env) => (await env.HABITS.get("state", "json")) || { habits: [], done: {} };
export const saveState = (env, state) => env.HABITS.put("state", JSON.stringify(state));
export const now = (env, at) => localNow(env.TIMEZONE || "Asia/Jakarta", at);

// Bot mode: messages come from your bot, so they can have buttons.
// Without DISCORD_BOT_TOKEN and DISCORD_CHANNEL_ID it falls back to the webhook (no buttons).
export const botMode = (env) => Boolean(env.DISCORD_BOT_TOKEN && env.DISCORD_CHANNEL_ID);

/** "HH:MM" for a moment in time, in your time zone. */
export function clock(env, at) {
  const t = now(env, at).minutes;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/** Your pending one-time reminders (/remindme), soonest first. */
export async function loadOneoffs(env) {
  return ((await env.HABITS.get("oneoffs", "json")) || []).sort((a, b) => a.at - b.at);
}

// ── The sender's profile picture (bot's or webhook's), looked up once an hour ─
let avatarCache = { url: null, at: 0 };
export async function senderAvatar(env) {
  if (Date.now() - avatarCache.at < 3600_000) return avatarCache.url;
  try {
    const res = botMode(env)
      ? await fetch(`${API}/users/@me`, { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } })
      : env.DISCORD_WEBHOOK_URL ? await fetch(env.DISCORD_WEBHOOK_URL) : null;
    if (res?.ok) {
      const w = await res.json();
      avatarCache.url = w.avatar
        ? `https://cdn.discordapp.com/avatars/${w.id}/${w.avatar}.${w.avatar.startsWith("a_") ? "gif" : "png"}?size=256`
        : null;
      avatarCache.at = Date.now();
    }
  } catch { /* keep the last known picture */ }
  return avatarCache.url;
}

// ── Sending a message to your channel ────────────────────────────────────────
export async function sendDiscord(env, kind, data) {
  // Who to ping: your user ID if set, otherwise @everyone (set DISCORD_MENTION to "none" for no ping).
  const userId = env.DISCORD_USER_ID;
  const mode = userId ? "user" : (env.DISCORD_MENTION || "everyone");
  const mention = mode === "user" ? { text: `<@${userId}>`, allowed: { users: [userId] } }
    : mode === "everyone" ? { text: "@everyone", allowed: { parse: ["everyone"] } } : null;
  const bot = botMode(env);
  data = await withLine(env, kind, data); // Teto's own words from the AI, when it's on
  if (!bot && !env.DISCORD_WEBHOOK_URL) throw new Error("Set DISCORD_BOT_TOKEN and DISCORD_CHANNEL_ID (or DISCORD_WEBHOOK_URL)");
  const body = buildPayload(kind, data, {
    appUrl: appUrl(env), mention, webhookAvatar: await senderAvatar(env),
    withButtons: bot, snoozeMinutes: snoozeMinutes(env),
  });
  if (bot) { delete body.username; delete body.avatar_url; }
  const res = await fetch(bot ? `${API}/channels/${env.DISCORD_CHANNEL_ID}/messages` : env.DISCORD_WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(bot ? { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } : {}) },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Discord answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

// ── Checking that a request really comes from Discord ────────────────────────
const hex = (s) => new Uint8Array((s.match(/../g) || []).map((h) => parseInt(h, 16)));
export async function verifyDiscord(request, publicKey) {
  const sig = request.headers.get("X-Signature-Ed25519"), ts = request.headers.get("X-Signature-Timestamp");
  const body = await request.text();
  if (!sig || !ts || !publicKey || !/^[0-9a-f]{128}$/i.test(sig)) return null;
  try {
    const key = await crypto.subtle.importKey("raw", hex(publicKey), { name: "Ed25519" }, false, ["verify"]);
    const ok = await crypto.subtle.verify({ name: "Ed25519" }, key, hex(sig), new TextEncoder().encode(ts + body));
    return ok ? body : null;
  } catch { return null; }
}

// Your server: the one that holds DISCORD_CHANNEL_ID, looked up once and remembered.
let homeServer = null;
async function homeServerId(env) {
  if (homeServer || !botMode(env)) return homeServer;
  try {
    const res = await fetch(`${API}/channels/${env.DISCORD_CHANNEL_ID}`, { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } });
    if (res.ok) homeServer = (await res.json()).guild_id || null;
  } catch { /* try again next time */ }
  return homeServer;
}

// Only your own server, and only people there who can manage it (you), may use commands and buttons.
// So even if someone else added your bot to their server, it would ignore them.
async function allowed(i, env) {
  const p = i.member?.permissions;
  if (!p || !i.guild_id || i.guild_id !== (await homeServerId(env))) return false;
  const bits = BigInt(p);
  return (bits & 0x8n) !== 0n || (bits & 0x20n) !== 0n; // Administrator or Manage Server
}

/** A message body for replies (no ping, optionally only visible to you). */
async function message(env, kind, data, ephemeral = false) {
  const p = buildPayload(kind, data, { appUrl: appUrl(env), webhookAvatar: await senderAvatar(env), withButtons: true });
  return { embeds: p.embeds, components: p.components || [], allowed_mentions: { parse: [] }, flags: ephemeral ? 64 : undefined };
}
const reply = async (env, kind, data, ephemeral) => json({ type: 4, data: await message(env, kind, data, ephemeral) });
const oops = (env, text) => reply(env, "oops", { text }, true);

/** Send an extra message after answering a button press (with Teto's AI line, if on). */
function followup(env, ctx, i, kind, data, ephemeral) {
  ctx.waitUntil((async () => {
    await new Promise((r) => setTimeout(r, 300)); // let Discord receive our first answer
    const res = await fetch(`${API}/webhooks/${i.application_id}/${i.token}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(await message(env, kind, await withLine(env, kind, data), ephemeral)),
    });
    if (!res.ok) console.log("follow-up failed", res.status, await res.text());
  })());
}

/**
 * Answer a slash command "later": Discord shows "Maid Teto is thinking…" while the AI writes,
 * then the answer replaces it. (Discord only waits 3 seconds for a direct answer.)
 */
function thinking(env, ctx, i, kind, data) {
  ctx.waitUntil((async () => {
    let body;
    try { body = await message(env, kind, await withLine(env, kind, data)); }
    catch { body = await message(env, kind, data); }
    const res = await fetch(`${API}/webhooks/${i.application_id}/${i.token}/messages/@original`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!res.ok) console.log("deferred answer failed", res.status, await res.text());
  })());
  return json({ type: 5 });
}

// ── Answering slash commands, buttons and autocomplete ───────────────────────
export async function handleInteraction(request, env, ctx) {
  const body = await verifyDiscord(request, env.DISCORD_PUBLIC_KEY);
  if (body === null) return new Response("invalid request signature", { status: 401 });
  const i = JSON.parse(body);

  if (i.type === 1) return json({ type: 1 }); // Discord checking that we're alive
  if (!(await allowed(i, env))) {
    return i.type === 4 ? json({ type: 8, data: { choices: [] } }) : oops(env, "Sorry, I only work for my owner, in my owner's server.");
  }

  const state = await loadState(env);
  const { date } = now(env);
  const doneToday = new Set(state.done?.[date] || []);

  // Autocomplete: suggest habit names while you type.
  if (i.type === 4) {
    const typed = String((i.data.options || []).find((o) => o.focused)?.value || "").toLowerCase();
    let list = (state.habits || []).filter((h) => h.created <= date);
    if (i.data.name === "done") list = list.filter((h) => !doneToday.has(h.id));
    if (i.data.name === "undo") list = list.filter((h) => doneToday.has(h.id));
    const choices = list.filter((h) => h.name.toLowerCase().includes(typed)).slice(0, 25)
      .map((h) => ({ name: (h.time ? `${h.time}  ${h.name}` : h.name).slice(0, 100), value: h.id }));
    return json({ type: 8, data: { choices } });
  }

  // Buttons under reminders: "done:<habit id>" or "snooze:<habit id>".
  if (i.type === 3) {
    const [action, id] = String(i.data.custom_id).split(":");
    // "Forget" under /memory: Teto forgets that fact.
    if (action === "forget") {
      await env.HABITS.put("memory", JSON.stringify((await loadMemory(env)).filter((m) => m.id !== id)));
      const components = (i.message?.components || [])
        .map((row) => ({ ...row, components: row.components.filter((c) => c.custom_id !== `forget:${id}`) }))
        .filter((row) => row.components.length);
      return json({ type: 7, data: { components } });
    }
    // "Cancel" under /reminders: forget that one-time reminder.
    if (action === "cancel") {
      const oneoffs = await loadOneoffs(env);
      await env.HABITS.put("oneoffs", JSON.stringify(oneoffs.filter((o) => o.id !== id)));
      const components = (i.message?.components || [])
        .map((row) => ({ ...row, components: row.components.filter((c) => c.custom_id !== `cancel:${id}`) }))
        .filter((row) => row.components.length);
      return json({ type: 7, data: { components } });
    }
    const habit = (state.habits || []).find((h) => h.id === id);
    // Take this habit's buttons off the message that was clicked.
    const components = (i.message?.components || [])
      .map((row) => ({ ...row, components: row.components.filter((c) => !String(c.custom_id).endsWith(`:${id}`)) }))
      .filter((row) => row.components.length);
    if (!habit) followup(env, ctx, i, "oops", { text: "That habit doesn't exist anymore." }, true);
    else if (action === "done") {
      if (doneToday.has(id)) followup(env, ctx, i, "oops", { text: `**${habit.name}** is already ticked today.` }, true);
      else {
        const fresh = setDone(state, id, date, true);
        await saveState(env, fresh);
        followup(env, ctx, i, "done", doneData(fresh, habit, date), false);
      }
    } else if (action === "snooze") {
      const at = Date.now() + snoozeMinutes(env) * 60_000;
      const snoozes = ((await env.HABITS.get("snoozes", "json")) || []).filter((s) => s.id !== id);
      snoozes.push({ id, at });
      await env.HABITS.put("snoozes", JSON.stringify(snoozes));
      // The snoozed reminder replaces the "you're ignoring me" nag for this habit today.
      const sentKey = `sent:${date}`;
      const sent = (await env.HABITS.get(sentKey, "json")) || [];
      if (!sent.includes(`${id}-nag`)) await env.HABITS.put(sentKey, JSON.stringify([...new Set([...sent, id, `${id}-nag`])]), { expirationTtl: 172800 });
      followup(env, ctx, i, "snoozed", { name: habit.name, time: clock(env, new Date(at)) }, true);
    }
    return json({ type: 7, data: { components } });
  }

  // Slash commands.
  if (i.type === 2) {
    const opt = (name) => (i.data.options || []).find((o) => o.name === name)?.value;
    switch (i.data.name) {
      case "today": {
        const list = todayList(state, date);
        return reply(env, "today", {
          date, ...progress(state, date),
          items: list.map((x) => ({ name: x.h.name, time: x.h.time, done: x.done })),
        });
      }
      case "done": {
        const h = findHabit(state, opt("habit"));
        if (!h) return oops(env, `I can't find a habit called "${opt("habit")}". Try \`/today\` to see them.`);
        if (doneToday.has(h.id)) return oops(env, `**${h.name}** is already ticked today.`);
        const fresh = setDone(state, h.id, date, true);
        await saveState(env, fresh);
        return thinking(env, ctx, i, "done", doneData(fresh, h, date));
      }
      case "undo": {
        const h = findHabit(state, opt("habit"));
        if (!h) return oops(env, `I can't find a habit called "${opt("habit")}".`);
        if (!doneToday.has(h.id)) return oops(env, `**${h.name}** isn't ticked today.`);
        const fresh = setDone(state, h.id, date, false);
        await saveState(env, fresh);
        return reply(env, "undone", { name: h.name, ...progress(fresh, date) });
      }
      case "add": {
        const r = addHabit(state, opt("name"), opt("time"), date);
        if (r.error) return oops(env, r.error);
        await saveState(env, r.state);
        return reply(env, "added", r.habit);
      }
      case "remove": {
        const h = findHabit(state, opt("habit"));
        if (!h) return oops(env, `I can't find a habit called "${opt("habit")}".`);
        await saveState(env, removeHabit(state, h.id));
        return reply(env, "removed", h);
      }
      case "month":
        return reply(env, "month", monthReport(state, date));
      case "remindme": {
        const when = parseWhen(opt("when"), now(env).minutes);
        if (when.error) return oops(env, when.error);
        const text = String(opt("what") || "").trim().slice(0, 200);
        if (!text) return oops(env, "What should I remind you about?");
        const oneoffs = await loadOneoffs(env);
        if (oneoffs.length >= 25) return oops(env, "You already have 25 reminders waiting. Cancel some with `/reminders`.");
        const at = Date.now() + when.inMinutes * 60_000;
        oneoffs.push({ id: "r" + Date.now().toString(36), at, text });
        await env.HABITS.put("oneoffs", JSON.stringify(oneoffs));
        return reply(env, "reminderset", { text, time: clock(env, new Date(at)), tomorrow: now(env, new Date(at)).date !== date });
      }
      case "teto": {
        const message = String(opt("message") || "").trim().slice(0, 1000);
        if (!message) return oops(env, "Say something, then.");
        ctx.waitUntil((async () => {
          let content;
          try {
            const r = await chat(env, state, now(env), message, {
              tz: env.TIMEZONE || "Asia/Jakarta", clock: (at) => clock(env, at),
              oneoffs: await loadOneoffs(env), fresh: opt("new_topic") === true,
            });
            content = `> ${message.slice(0, 300).replace(/\n/g, "\n> ")}\n${r.reply}` + (r.notes.length ? `\n-# ${r.notes.join(" · ")}` : "");
          } catch (e) {
            console.log("teto chat failed:", e.message);
            content = `> ${message.slice(0, 300)}\nHmph… something went wrong on my side. Try again.`;
          }
          const res = await fetch(`${API}/webhooks/${i.application_id}/${i.token}/messages/@original`, {
            method: "PATCH", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content: content.slice(0, 2000), allowed_mentions: { parse: [] } }),
          });
          if (!res.ok) console.log("chat answer failed", res.status, await res.text());
        })());
        return json({ type: 5 }); // "Maid Teto is thinking…"
      }
      case "memory":
        return reply(env, "memory", { items: await loadMemory(env) }, true);
      case "reminders": {
        const items = (await loadOneoffs(env)).map((o) => ({
          id: o.id, text: o.text, time: clock(env, new Date(o.at)), tomorrow: now(env, new Date(o.at)).date !== date,
        }));
        return reply(env, "reminders", { items }, true);
      }
      default:
        return reply(env, "help", {});
    }
  }
  return oops(env, "I don't know that one.");
}
