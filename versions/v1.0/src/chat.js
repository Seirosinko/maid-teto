// /teto chats: Maid Teto reads your habits, remembers the last few messages and some
// long-term facts about you, answers in character, and can take small actions for you.
import { PERSONA_CORE, CHAT_RULES } from "./persona.js";
import { todayList, streak, monthReport, findHabit, setDone, addHabit, parseWhen } from "./habits.js";
import { aiOn, clean } from "./ai.js";

const HISTORY = 10;      // messages she remembers from the current chat
const MEMORY = 30;       // long-term facts she keeps about you
const MAX_ACTIONS = 5;

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export const loadMemory = async (env) => (await env.HABITS.get("memory", "json")) || [];
const loadHistory = async (env) => (await env.HABITS.get("chat", "json")) || [];

const SCHEMA = {
  type: "object",
  properties: {
    reply: { type: "string" },
    actions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["tick", "untick", "add_habit", "remind", "remember", "forget"] },
          habit: { type: "string" }, name: { type: "string" }, time: { type: "string" },
          when: { type: "string" }, what: { type: "string" }, fact: { type: "string" },
        },
        required: ["type"],
      },
    },
  },
  required: ["reply", "actions"],
};

/** Everything she should know right now, as plain text. */
export function facts(state, now, { tz, memory = [], oneoffs = [], clock }) {
  const list = todayList(state, now.date);
  const dow = DAYS[new Date(now.date + "T00:00:00Z").getUTCDay()];
  const month = monthReport(state, now.date);
  const lines = [
    `Right now: ${dow} ${now.date}, ${hhmm(now.minutes)} (${tz} time).`,
    "Today's habits:",
    ...(list.length ? list.map(({ h, done }) => {
      const s = streak(state, h.id, now.date);
      return `- ${h.name} (${h.time || "any time"}): ${done ? "DONE" : "not done yet"}${s >= 2 ? `, streak ${s} days` : ""}`;
    }) : ["- (no habits yet)"]),
    `This month so far: ${month.total ? Math.round((month.done / month.total) * 100) : 0}% of habit-days done.` +
      (month.items.some((x) => x.missed.length) ? " Missed days: " + month.items.filter((x) => x.missed.length).map((x) => `${x.name} on ${x.missed.join(", ")}`).join("; ") + "." : " No misses."),
    "Upcoming one-time reminders: " + (oneoffs.length ? oneoffs.map((o) => `${clock(new Date(o.at))} ${o.text}`).join("; ") : "none") + ".",
    "What you remember about your master: " + (memory.length ? "\n" + memory.map((m) => `- ${m.text}`).join("\n") : "nothing yet."),
  ];
  return lines.join("\n");
}

/** Read what the AI answered: { reply, actions } (tolerates a string or an object). */
export function readAnswer(raw) {
  let out = raw;
  if (typeof out === "string") {
    const json = out.match(/\{[\s\S]*\}/);
    try { out = JSON.parse(json ? json[0] : out); } catch { return { reply: clean(raw), actions: [] }; }
  }
  if (!out || typeof out !== "object") return { reply: null, actions: [] };
  const actions = Array.isArray(out.actions) ? out.actions.filter((a) => a && typeof a.type === "string").slice(0, MAX_ACTIONS) : [];
  const reply = typeof out.reply === "string" ? out.reply.trim().replace(/@(everyone|here)/gi, "$1").replace(/<@[!&]?\d+>/g, "").slice(0, 1500) : null;
  return { reply, actions };
}

/**
 * Carry out what she decided to do, through the same rules as the slash commands.
 * Returns the new state and short notes like "✅ Ticked Read".
 */
export async function runActions(env, state, now, actions, { clock }) {
  const notes = [];
  let changed = false, oneoffs = null, memory = null;
  for (const a of actions) {
    if (a.type === "tick" || a.type === "untick") {
      const h = findHabit(state, a.habit);
      if (!h) { notes.push(`⚠️ I couldn't find a habit called "${a.habit}"`); continue; }
      const on = a.type === "tick", isDone = (state.done?.[now.date] || []).includes(h.id);
      if (on === isDone) continue;
      state = setDone(state, h.id, now.date, on); changed = true;
      notes.push(on ? `✅ Ticked **${h.name}**` : `↩️ Unticked **${h.name}**`);
    } else if (a.type === "add_habit") {
      const r = addHabit(state, a.name, a.time, now.date);
      if (r.error) { notes.push(`⚠️ ${r.error}`); continue; }
      state = r.state; changed = true;
      notes.push(`➕ Added **${r.habit.name}**${r.habit.time ? ` at ${r.habit.time}` : " (any time)"}`);
    } else if (a.type === "remind") {
      const when = parseWhen(a.when, now.minutes);
      const text = String(a.what || "").trim().slice(0, 200);
      if (when.error || !text) { notes.push(`⚠️ ${when.error || "No reminder text"}`); continue; }
      oneoffs ??= (await env.HABITS.get("oneoffs", "json")) || [];
      if (oneoffs.length >= 25) { notes.push("⚠️ You already have 25 reminders waiting"); continue; }
      const at = Date.now() + when.inMinutes * 60_000;
      oneoffs.push({ id: "r" + Date.now().toString(36) + oneoffs.length, at, text });
      notes.push(`🔔 Reminder at ${clock(new Date(at))}: ${text}`);
    } else if (a.type === "remember") {
      const text = String(a.fact || "").trim().slice(0, 200);
      if (!text) continue;
      memory ??= await loadMemory(env);
      if (memory.some((m) => m.text.toLowerCase() === text.toLowerCase())) continue;
      memory.push({ id: "m" + Date.now().toString(36) + memory.length, text });
      if (memory.length > MEMORY) memory = memory.slice(-MEMORY);
      notes.push(`🧠 Remembered: ${text}`);
    } else if (a.type === "forget") {
      const q = String(a.fact || "").trim().toLowerCase();
      memory ??= await loadMemory(env);
      const gone = q ? memory.filter((m) => m.text.toLowerCase().includes(q)) : [];
      if (!gone.length) continue;
      memory = memory.filter((m) => !gone.includes(m));
      notes.push(`🧠 Forgot: ${gone.map((m) => m.text).join("; ")}`);
    }
  }
  if (changed) await env.HABITS.put("state", JSON.stringify(state));
  if (oneoffs) await env.HABITS.put("oneoffs", JSON.stringify(oneoffs));
  if (memory) await env.HABITS.put("memory", JSON.stringify(memory));
  return { state, notes };
}

/** One chat turn: your message in, Teto's reply (and what she did) out. */
export async function chat(env, state, now, message, { tz, clock, oneoffs = [], fresh = false }) {
  if (!aiOn(env)) return { reply: "The AI is turned off (AI_ENABLED in wrangler.jsonc), so I can't chat right now. Hmph.", notes: [] };
  const [memory, history] = await Promise.all([loadMemory(env), fresh ? [] : loadHistory(env)]);
  const system = `${PERSONA_CORE}\n\n${CHAT_RULES}\n\nFACTS:\n${facts(state, now, { tz, memory, oneoffs, clock })}`;
  const messages = [{ role: "system", content: system }, ...history, { role: "user", content: message }];
  const model = env.AI_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

  let answer = { reply: null, actions: [] };
  try {
    const res = await env.AI.run(model, { messages, max_tokens: 400, temperature: 0.8, response_format: { type: "json_schema", json_schema: SCHEMA } });
    answer = readAnswer(res?.response);
  } catch (e) {
    console.log("chat (JSON) failed:", e.message);
  }
  if (!answer.reply) {
    // Second try: plain words, no actions.
    try {
      const res = await env.AI.run(model, { messages: [{ role: "system", content: `${PERSONA_CORE}\nReply in 1 to 4 short sentences, plain text.\n\nFACTS:\n${facts(state, now, { tz, memory, oneoffs, clock })}` }, ...history, { role: "user", content: message }], max_tokens: 250, temperature: 0.8 });
      answer = { reply: typeof res?.response === "string" ? res.response.trim().slice(0, 1500) : null, actions: [] };
    } catch (e) {
      console.log("chat (plain) failed:", e.message);
    }
  }
  if (!answer.reply) return { reply: "Hmph… my head's all fuzzy right now (the AI didn't answer). Try again in a bit.", notes: [] };

  const { notes } = await runActions(env, state, now, answer.actions, { clock });
  const kept = [...history, { role: "user", content: message.slice(0, 1000) }, { role: "assistant", content: answer.reply }].slice(-HISTORY);
  await env.HABITS.put("chat", JSON.stringify(kept), { expirationTtl: 7 * 86400 }); // the short memory fades after a week of silence
  return { reply: answer.reply, notes };
}
