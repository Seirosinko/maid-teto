// /teto chats: Maid Teto reads your habits, remembers the last few messages and some
// long-term facts about you, answers in character, and can take small actions for you.
import { PERSONA_CORE, CHAT_RULES, APP_RULES, MOODS, READING_LOG_RULES, moneyRules, appMoneyRules, ownRules } from "./persona.js";
import { cleanMove, askedMove } from "../public/teto-moves.js";
import { loreBlock } from "./lore.js";
import { todayList, streak, monthReport, findHabit, setDone, addHabit, parseWhen, whenAt, wakeHabit, wakeText } from "./habits.js";
import { loadState, saveState } from "./keeper.js";
import { loadWakeLog, logWake, unlogWake } from "./wake.js";
import { visionModels, imageDataUrl, withImage, describeImage } from "./vision.js";
import { aiOn, runModel, modelsFor } from "./ai.js";
import { loadMemory, saveMemory, remember, forget, setPinned, pickMemories, memoryLine, markUsed, vectorsFor, queryVector, dropVectors, loadDiary, logChat, dedupe, styleRules } from "./memory.js";
import { loadReadings, readingFacts } from "./reading.js";
import { logOn, logActions, logFacts, LOG_ACTIONS } from "./readinglog.js";
import { loadModes, modeAction, askedMode, modeFacts } from "./modes.js";
import { moneyOn, moneyReport, moneyText, makeEntry, addEntry, fmt, defaultCurrency, readAmount, matchCurrency } from "./money.js";

const HISTORY = 10;      // messages she remembers from the current chat
const MAX_ACTIONS = 5;

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export { loadMemory };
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
          type: { type: "string", enum: ["tick", "untick", "add_habit", "remind", "remember", "forget", "pin", "money"] },
          id: { type: "string" }, replaces: { type: "string" }, date: { type: "string" }, core: { type: "boolean" }, style: { type: "boolean" },
          habit: { type: "string" }, name: { type: "string" }, time: { type: "string" },
          when: { type: "string" }, what: { type: "string" }, fact: { type: "string" },
          kind: { type: "string" }, amount: { type: "number" }, currency: { type: "string" },
          item: { type: "string" }, category: { type: "string" }, notes: { type: "string" },
        },
        required: ["type"],
      },
    },
  },
  required: ["reply", "actions"],
};

const ZOOMS = ["in", "out", "normal"];
const APP_SCHEMA = {
  type: "object",
  properties: {
    actions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["tick", "untick", "add_habit", "remind", "money", "start_mode", "stop_mode", ...LOG_ACTIONS] },
          habit: { type: "string" }, name: { type: "string" }, time: { type: "string" }, when: { type: "string" }, what: { type: "string" },
          mode: { type: "string" }, minutes: { type: "number" }, book: { type: "string" }, chapter: { type: "string" },
          to: { type: "string" }, column: { type: "string" }, value: { type: "string" },
          kind: { type: "string" }, amount: { type: "number" }, currency: { type: "string" },
          item: { type: "string" }, category: { type: "string" }, notes: { type: "string" },
        },
        required: ["type"],
      },
    },
    reply: { type: "string" }, mood: { type: "string", enum: MOODS }, move: { type: "object" }, zoom: { type: "string", enum: ZOOMS } },
  required: ["reply", "mood"],
};

/** Everything she should know right now, as plain text. */
export function facts(state, now, { tz, memory = [], memoryTotal = null, diary = [], oneoffs = [], clock, money = null, wakeLog = null }) {
  const list = todayList(state, now.date);
  const dow = DAYS[new Date(now.date + "T00:00:00Z").getUTCDay()];
  const month = monthReport(state, now.date, wakeLog);
  const lines = [
    `Right now: ${dow} ${now.date}, ${hhmm(now.minutes)} (${tz} time).`,
    "Today's habits:",
    ...(list.length ? list.map(({ h, done }) => {
      const s = streak(state, h.id, now.date, wakeLog);
      return `- ${h.name} (${h.time || "any time"}): ${done ? "DONE" : "not done yet"}${s >= 2 ? `, streak ${s} days` : ""}`;
    }) : ["- (no habits yet)"]),
    `This month so far: ${month.total ? Math.round((month.done / month.total) * 100) : 0}% of habit-days done.` +
      (month.items.some((x) => x.missed.length) ? " Missed days: " + month.items.filter((x) => x.missed.length).map((x) => `${x.name} on ${x.missed.join(", ")}`).join("; ") + "." : " No misses.") +
      month.items.filter((x) => x.late?.length).map((x) => ` Late wake-ups (not counted as done): ${x.late.map((l) => `${l.day} at ${l.at}`).join(", ")}.`).join(""),
    "Upcoming one-time reminders: " + (oneoffs.length ? oneoffs.map((o) => `${clock(new Date(o.at))} ${o.text}`).join("; ") : "none") + ".",
    "What you remember about your master" + (memoryTotal > memory.length ? ` (the ${memory.length} of your ${memoryTotal} memories that matter right now)` : "") + ": " +
      (memory.length ? "\n" + memory.map((m) => memoryLine(m, now.date)).join("\n") : "nothing yet."),
  ];
  if (diary.length) lines.push("Your diary of the last days (what happened with your master):\n" + diary.slice(-3).map((d) => `- ${d.date}: ${d.text}`).join("\n"));
  const wh = wakeHabit(state);
  if (wh && wakeLog) lines.push("WAKING UP (they press \"I'm awake\" every morning; scold them if they're often late): " + wakeText(wakeLog, wh.time, now.date));
  if (money) lines.push("MONEY (from the Notion money tracker):\n" + money);
  return lines.join("\n");
}

/** Read what the AI answered: { reply, actions } (tolerates a string or an object). */
/** End on a whole sentence: a reply that was cut off mid-word loses the broken last bit (or gets "…"). */
export function wholeSentences(text) {
  const t = String(text || "").trim();
  if (!t || /[.!?…~)\]"'*\p{Extended_Pictographic}]$/u.test(t)) return t;
  const cut = Math.max(...[". ", "! ", "? ", "… "].map((p) => t.lastIndexOf(p)));
  return cut > 20 ? t.slice(0, cut + 1) : t + "…";
}

/** Her words out of an answer that isn't clean JSON (cut off, or plain text). */
export function salvage(raw) {
  const m = String(raw).match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)/);
  const t = m ? m[1].replace(/\\n/g, " ").replace(/\\"/g, '"').replace(/\\\\/g, "\\") : String(raw).replace(/^\s*\{?\s*/, "");
  const words = t.replace(/@(everyone|here)/gi, "$1").replace(/<@[!&]?\d+>/g, "").trim().slice(0, 1500);
  return words ? (m ? wholeSentences(words) : words) : null; // only a cut-off JSON reply is trimmed
}

export function readAnswer(raw) {
  let out = raw;
  if (typeof out === "string") {
    const json = out.match(/\{[\s\S]*\}/);
    try { out = JSON.parse(json ? json[0] : out); } catch { return { reply: salvage(raw), actions: [] }; }
  }
  if (!out || typeof out !== "object") return { reply: null, actions: [] };
  const actions = Array.isArray(out.actions) ? out.actions.filter((a) => a && typeof a.type === "string").slice(0, MAX_ACTIONS) : [];
  const reply = typeof out.reply === "string" ? out.reply.trim().replace(/@(everyone|here)/gi, "$1").replace(/<@[!&]?\d+>/g, "").slice(0, 1500) : null;
  return { reply, actions, ...(MOODS.includes(out.mood) ? { mood: out.mood } : {}), ...(cleanMove(out.move) ? { move: cleanMove(out.move) } : {}), ...(ZOOMS.includes(out.zoom) ? { zoom: out.zoom } : {}) };
}

/**
 * Carry out what she decided to do, through the same rules as the slash commands.
 * Returns the new state and short notes like "✅ Ticked Read".
 */
export async function runActions(env, state, now, actions, { clock }) {
  const notes = [], logged = [];
  // Habits first, and on the newest list: she thinks for a few seconds, and you may have ticked something in the app meanwhile.
  const onHabits = (a) => ["tick", "untick", "add_habit"].includes(a.type);
  if (actions.some(onHabits)) {
    state = await loadState(env);
    actions = [...actions.filter(onHabits), ...actions.filter((a) => !onHabits(a))];
  }
  let before = state, changed = false, oneoffs = null, memory = null, memoryChanged = false;
  const reembed = [];
  const saveHabits = async () => { if (changed) before = state = await saveState(env, state, before); changed = false; };
  for (const a of actions) {
    if (!onHabits(a)) await saveHabits(); // before slower things like Notion
    if (a.type === "tick" || a.type === "untick") {
      const h = findHabit(state, a.habit);
      if (!h) { notes.push(`⚠️ I couldn't find a habit called "${a.habit}"`); continue; }
      const on = a.type === "tick", isDone = (state.done?.[now.date] || []).includes(h.id);
      if (on === isDone) continue;
      state = setDone(state, h.id, now.date, on); changed = true;
      if (on && h.wake) await logWake(env, now.date, now.minutes);
      if (!on && h.wake) await unlogWake(env, now.date);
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
      const at = whenAt(when, env.TIMEZONE || "UTC");
      oneoffs.push({ id: "r" + Date.now().toString(36) + oneoffs.length, at, text });
      notes.push(`🔔 Reminder at ${clock(new Date(at))}: ${text}`);
    } else if (a.type === "remember" || a.type === "forget" || a.type === "pin") {
      // Memory 2.0 (src/memory.js): update instead of duplicate, dates, core facts, pins.
      memory ??= await loadMemory(env);
      const r = a.type === "remember" ? remember(memory, (await dedupe(env, memory, [a]))[0], now.date)
        : a.type === "forget" ? forget(memory, a) : setPinned(memory, String(a.id || ""), true);
      if (!r.note) continue;
      memory = r.list; memoryChanged = true;
      if (r.changedId) reembed.push(r.changedId);
      notes.push(r.note);
    } else if (a.type === "money") {
      if (!moneyOn(env)) { notes.push("⚠️ The Notion money tracker isn't connected"); continue; }
      const currency = matchCurrency(a.currency, defaultCurrency(env));
      const r = makeEntry({ ...a, currency, amount: await readAmount(env, a.amount, currency) }, { date: now.date, defaultCurrency: currency });
      if (r.error) { notes.push(`⚠️ ${r.error}`); continue; }
      const e = r.entry;
      try {
        const id = await addEntry(env, e);
        const label = `${e.type === "Income" ? "+" : "-"}${fmt(e.amount, e.currency)} ${e.item}`;
        logged.push({ id, label });
        notes.push(`${e.type === "Income" ? "💰" : "💸"} Logged ${label} (${e.category})`);
      } catch (err) {
        console.log("money log failed:", err.message);
        notes.push(`⚠️ Couldn't save to Notion: ${err.message}`);
      }
    }
  }
  await saveHabits();
  if (oneoffs) await env.HABITS.put("oneoffs", JSON.stringify(oneoffs));
  if (memoryChanged) { await saveMemory(env, memory); await dropVectors(env, reembed); }
  return { state, notes, logged };
}

/**
 * One chat turn: your message in, Teto's reply (and what she did) out.
 */
export async function chat(env, state, now, message, { tz, clock, oneoffs = [], fresh = false, model = null, save = true, image = null }) {
  if (!aiOn(env)) return { reply: "The AI is turned off (useAI in config.js), so I can't chat right now. Hmph.", notes: [] };
  const withMoney = save && moneyOn(env);
  const [memory, history, money, wakeLog, diary] = await Promise.all([loadMemory(env), fresh ? [] : loadHistory(env), withMoney ? loadMoneyText(env, now.date) : null, save ? loadWakeLog(env) : null, save ? loadDiary(env) : []]);
  // Memory search: the facts closest in meaning to what you said (plus core, pinned and upcoming ones).
  const [vecs, queryVec] = memory.length > 12
    ? await Promise.all([vectorsFor(env, memory).catch(() => null), queryVector(env, message || "picture").catch(() => null)])
    : [null, null];
  const picked = pickMemories(memory, now.date, { vecs, queryVec }).filter((m) => !m.style);
  const style = styleRules(memory);
  const lore = save ? await loreBlock(env) : "";
  const factText = facts(state, now, { tz, memory: picked, memoryTotal: memory.length, diary, oneoffs, clock, money, wakeLog });
  const system = `${PERSONA_CORE}${lore ? "\n\n" + lore : ""}\n\n${CHAT_RULES}${withMoney ? "\n" + moneyRules(defaultCurrency(env)) : ""}${ownRules(env)}${style ? "\n\n" + style : ""}\n\nFACTS:\n${factText}`;
  // A picture goes to the model that can see (Llama 4 Scout); words alone go to the usual chat model.
  let userContent = message, described = null;
  if (image) {
    try {
      const dataUrl = await imageDataUrl(image);
      userContent = withImage(message, dataUrl);
      if (save) described = describeImage(env, dataUrl); // runs while she answers
    }
    catch (e) {
      console.log("image download failed:", e.message);
      return { reply: "Hmph… I couldn't open your picture. Send it again?", notes: [], failed: true };
    }
  }
  const messages = [{ role: "system", content: system }, ...history, { role: "user", content: userContent }];
  // In model tryouts only the model being tested is used; normally the backup model can step in.
  const models = image ? visionModels(env) : save ? modelsFor(env, model || env.CHAT_MODEL) : [model || env.AI_MODEL];
  let answer = { reply: null, actions: [] };
  for (const m of models) {
    answer = await chatWith(env, m, messages, history, userContent, factText, SCHEMA);
    if (answer.reply) break;
  }
  if (!answer.reply) return { reply: "Hmph… my head's all fuzzy right now (the AI didn't answer). Try again in a bit.", notes: [], failed: true };
  if (!save) return { reply: answer.reply, actions: answer.actions, notes: [] };

  const { notes, logged } = await runActions(env, state, now, answer.actions, { clock });
  // History keeps words only: what the picture showed (so she remembers it later), then the message.
  const seen = described ? await described : null;
  const said = image ? `[sent a picture${seen ? `: ${seen}` : ""}] ${message}`.trim() : message;
  const kept = [...history, { role: "user", content: said.slice(0, 1500) }, { role: "assistant", content: answer.reply }].slice(-HISTORY);
  await env.HABITS.put("chat", JSON.stringify(kept), { expirationTtl: 7 * 86400 }); // the short memory fades after a week of silence
  // For the nightly dream (diary + new memories), and so unused memories can fade.
  await logChat(env, now, said, answer.reply).catch((e) => console.log("chat log failed:", e.message));
  const used = markUsed(await loadMemory(env), picked.map((m) => m.id), now.date);
  if (used.changed) await saveMemory(env, used.list);
  return { reply: answer.reply, notes, logged };
}

/**
 * What she decided to do from the web app's chat. Reminders and money are saved here, like in Discord. Habits and modes
 * go back to the page as `changes` and `mode`, and the page does them the same way as when you tap them yourself.
 */
export async function appActions(env, state, now, actions, { clock, message, session }) {
  const out = { notes: [], changes: [], logged: [], mode: null };
  for (const a of actions) {
    if (a.type === "tick" || a.type === "untick") {
      const h = findHabit(state, a.habit), on = a.type === "tick";
      if (!h) { out.notes.push(`⚠️ I couldn't find a habit called "${a.habit}"`); continue; }
      if (on === (state.done?.[now.date] || []).includes(h.id)) continue;
      state = setDone(state, h.id, now.date, on);
      out.changes.push({ habit: h.id, done: on });
      out.notes.push(on ? `✅ Ticked ${h.name}` : `↩️ Unticked ${h.name}`);
    } else if (a.type === "add_habit") {
      const r = addHabit(state, a.name, a.time, now.date);
      if (r.error) { out.notes.push(`⚠️ ${r.error}`); continue; }
      state = r.state;
      out.changes.push({ add: r.habit });
      out.notes.push(`➕ Added ${r.habit.name}${r.habit.time ? ` at ${r.habit.time}` : " (any time)"}`);
    } else if (a.type === "remind" || a.type === "money") {
      const r = await runActions(env, state, now, [a], { clock });
      out.notes.push(...r.notes.map((n) => (n.startsWith("🔔") ? `${n} (on Discord)` : n)));
      out.logged.push(...r.logged);
    } else if (!LOG_ACTIONS.includes(a.type)) out.mode ??= modeAction(a, session);
  }
  const log = logOn(env) ? actions.filter((a) => LOG_ACTIONS.includes(a.type)) : [];
  if (log.length) {
    const r = await logActions(env, log, now.date);
    out.notes.push(...r.notes);
    if (r.readings) out.readings = r.readings;
  }
  if (!session) out.mode ??= askedMode(message); // a mode still starts if the AI forgot to
  return out;
}

/**
 * The web app's chat box: same personality, and she can do things (appActions). The conversation isn't saved: the page
 * keeps it and sends it along (`history`), so it's gone when the tab closes. She knows today's habits, who you are
 * (core facts) and the 🎭 rules you taught her, but no diary, memory search or balances, to keep it light.
 */
export async function appChat(env, state, now, message, history, { tz, clock, session = null }) {
  if (!aiOn(env)) return { reply: "The AI is turned off (useAI in config.js), so I can't chat right now. Hmph.", mood: "annoyed" };
  const past = (Array.isArray(history) ? history : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content)
    .slice(-HISTORY).map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }));
  const lastMove = cleanMove((Array.isArray(history) ? history : []).findLast((m) => m?.move)?.move); // for "again" and "faster"
  const did = (Array.isArray(history) ? history : []).slice(-HISTORY).flatMap((m) => (Array.isArray(m?.notes) ? m.notes : []))
    .filter((n) => typeof n === "string").map((n) => n.slice(0, 200)).slice(-10);
  const [memory, lore, modes, readings, columns] = await Promise.all([loadMemory(env), loreBlock(env), loadModes(env), loadReadings(env), logOn(env) ? logFacts(env) : null]);
  const style = styleRules(memory), about = memory.filter((m) => m.core && !m.style);
  const factText = [
    `Right now: ${DAYS[new Date(now.date + "T00:00:00Z").getUTCDay()]} ${now.date}, ${hhmm(now.minutes)} (${tz} time).`,
    "Today's habits: " + (todayList(state, now.date).map(({ h, done }) => `${h.name} (${done ? "done" : "not yet"})`).join(", ") || "none") + ".",
    modeFacts(modes, session),
    ...(readings.length ? [readingFacts(readings)] : []),
    ...(columns ? [columns] : []),
    ...(did.length ? ["You already did these earlier in this chat (never do them a second time): " + did.join("; ") + "."] : []),
    ...(about.length ? ["About your master: " + about.map((m) => m.text).join("; ") + "."] : []),
    ...(lastMove ? ["The last move you did: " + JSON.stringify(lastMove)] : []),
  ].join("\n");
  const system = `${PERSONA_CORE}${lore ? "\n\n" + lore : ""}\n\n${APP_RULES}${moneyOn(env) ? "\n" + appMoneyRules(defaultCurrency(env)) : ""}${columns ? "\n" + READING_LOG_RULES : ""}${ownRules(env)}${style ? "\n\n" + style : ""}\n\nFACTS:\n${factText}`;
  const messages = [{ role: "system", content: system }, ...past, { role: "user", content: message }];
  const moved = (move) => move || askedMove(message); // she still moves if the AI forgot to
  const finish = async (answer, actions) => {
    const { notes, changes, logged, mode, readings: log } = await appActions(env, state, now, actions, { clock, message, session });
    return { ...answer, ...(notes.length ? { notes } : {}), ...(changes.length ? { changes } : {}), ...(logged.length ? { logged } : {}), ...(mode ? { mode } : {}), ...(log ? { readings: log } : {}) };
  };
  for (const m of modelsFor(env, env.CHAT_MODEL)) {
    const { reply, actions, mood = "normal", move, zoom } = await chatWith(env, m, messages, past, message, factText, APP_SCHEMA, 1500);
    // You can see her move, so drop words like *waves*.
    if (reply) return finish({ reply: reply.replace(/\*[^*\n]+\*/g, "").replace(/ {2,}/g, " ").trim() || reply, mood, ...(moved(move) ? { move: moved(move) } : {}), ...(zoom ? { zoom } : {}) }, actions);
  }
  return finish({ reply: "Hmph… my head's all fuzzy right now (the AI didn't answer). Try again in a bit.", mood: "worried", ...(moved() ? { move: moved() } : {}) }, []);
}

/** The money summary for her facts; if Notion is slow or broken she just doesn't know it. */
async function loadMoneyText(env, date) {
  let timer;
  try {
    const report = await Promise.race([
      moneyReport(env, date),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("took too long")), 6000); }),
    ]);
    return report.map(moneyText).join("\n");
  } catch (e) {
    console.log("money facts failed:", e.message);
    return "(couldn't reach the money tracker right now)";
  } finally {
    clearTimeout(timer);
  }
}

/** One model's try: JSON answer with actions first, then plain words. */
async function chatWith(env, model, messages, history, message, factText, schema, room = 600) {
  let answer = { reply: null, actions: [] };
  try {
    const r = await runModel(env, model, { messages, max_tokens: room, temperature: 0.8, json: schema });
    answer = readAnswer(r.output);
  } catch (e) {
    console.log("chat (JSON) failed:", e.message);
  }
  if (!answer.reply) {
    // Second try: plain words, no actions.
    try {
      const r = await runModel(env, model, { messages: [{ role: "system", content: `${PERSONA_CORE}${ownRules(env)}\n\nReply in 1 to 4 short sentences, plain text.\n\nFACTS:\n${factText}` }, ...history, { role: "user", content: message }], max_tokens: 250, temperature: 0.8 });
      answer = { reply: typeof r.output === "string" ? r.output.trim().slice(0, 1500) : null, actions: [] };
    } catch (e) {
      console.log("chat (plain) failed:", e.message);
    }
  }
  return answer;
}
