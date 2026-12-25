// Teto's nightly "dream". The rules (DREAM_RULES), the diary background and the duplicate check are
// adapted from Aelios src/memory/dreamExtract.ts and dedupGate.ts, Copyright (c) wusaki0723 (saki),
// AGPL-3.0: https://github.com/wusaki0723/Aelios
// once a night (DREAM_TIME, default 03:00) she reads
// yesterday's chats, writes a short diary entry, and tidies her memory: adds what's worth keeping,
// updates what changed, drops what's wrong or done, and lets old unused facts fade.
// One AI call a night (about $0.001 on Claude Haiku); nothing happens on days without chats.
import { addDays, toMinutes } from "./habits.js";
import { runModel, modelsFor, aiOn } from "./ai.js";
import { PERSONA_CORE, DREAM_RULES, ownRules } from "./persona.js";
import { refreshLore } from "./lore.js";
import { loadMemory, saveMemory, loadDiary, remember, forget, expire, memoryLine, dropVectors, dedupe } from "./memory.js";

const DIARY_DAYS = 14;
const BACKGROUND_DAYS = 7; // recent diary entries she reads as background (to understand "that thing")

/** Read the dream's JSON answer; tolerates extra words around it. */
export function readDream(raw) {
  let out = raw;
  if (typeof out === "string") {
    const m = out.match(/\{[\s\S]*\}/);
    try { out = JSON.parse(m ? m[0] : out); } catch { return null; }
  }
  if (!out || typeof out !== "object") return null;
  const arr = (x) => (Array.isArray(x) ? x : []);
  return {
    diary: typeof out.diary === "string" ? out.diary.trim().slice(0, 400) : "",
    add: arr(out.add).filter((x) => x && typeof x.fact === "string").slice(0, 10),
    update: arr(out.update).filter((x) => x && typeof x.id === "string" && typeof x.fact === "string").slice(0, 10),
    delete: arr(out.delete).filter((x) => typeof x === "string").slice(0, 10),
  };
}

/** Apply the dream to the memory list (pure). Core and pinned facts are never deleted by a dream; style rules are never touched. */
export function applyDream(list, d, today) {
  const notes = [], changedIds = [];
  for (const u of d.update) {
    if (list.find((x) => x.id === u.id)?.style) continue; // style rules are yours to change, not the dream's
    const r = remember(list, { fact: u.fact, date: u.date, replaces: u.id }, today);
    if (r.note) { list = r.list; notes.push(r.note); if (r.changedId) changedIds.push(r.changedId); }
  }
  for (const id of d.delete) {
    const m = list.find((x) => x.id === id);
    if (!m || m.core || m.pinned || m.style) continue;
    const r = forget(list, { id });
    if (r.note) { list = r.list; notes.push(r.note); }
  }
  for (const a of d.add) {
    const r = remember(list, { fact: a.fact, date: a.date, replaces: a.replaces }, today);
    if (r.note) { list = r.list; notes.push(r.note); }
  }
  return { list, notes, changedIds };
}

/** Run the dream if it's time (or `force`). Returns what it did, or null if it wasn't time. */
export async function dream(env, now, { force = false } = {}) {
  if (env.DREAM_TIME === "") return null;
  if (!force && now.minutes < toMinutes(env.DREAM_TIME || "03:00")) return null;
  if (!force && (await env.HABITS.get("dream:last")) === now.date) return null;
  await env.HABITS.put("dream:last", now.date); // first, so a failure can't make it run (and cost) every minute
  await refreshLore(env, now.date); // her Wikipedia page, once a week (src/lore.js)

  const day = addDays(now.date, -1);
  const original = await loadMemory(env);
  let list = expire(original, now.date, Number(env.MEMORY_FORGET_DAYS || 180));
  const faded = original.length - list.length;
  const log = (await env.HABITS.get(`chatlog:${day}`, "json")) || [];
  let diary = null, notes = [], changedIds = [];

  if (log.length && aiOn(env)) {
    const shown = list.filter((m) => !m.style).sort((a, b) => Number(!!(b.core || b.pinned)) - Number(!!(a.core || a.pinned)) || (b.used || b.created).localeCompare(a.used || a.created)).slice(0, 120);
    const background = (await loadDiary(env)).filter((x) => x.date < day).slice(-BACKGROUND_DAYS);
    const content = (`TODAY IS ${now.date}. YOUR MEMORIES ABOUT YOUR MASTER:\n` + (shown.length ? shown.map((m) => memoryLine(m, now.date)).join("\n") : "(none yet)") +
      (background.length ? `\n\nYOUR DIARY FROM THE DAYS BEFORE (background only, don't add memories from it):\n` + background.map((x) => `- ${x.date}: ${x.text}`).join("\n") : "") +
      `\n\nYOUR CHATS WITH YOUR MASTER ON ${day}:\n` + log.map((x) => `${x.t} master: ${x.u}\n${x.t} you: ${x.a}`).join("\n")).slice(0, 24000);
    for (const model of modelsFor(env)) {
      try {
        const r = await runModel(env, model, { messages: [{ role: "system", content: `${PERSONA_CORE}${ownRules(env)}\n\n${DREAM_RULES}` }, { role: "user", content }], max_tokens: 700, temperature: 0.4, timeoutMs: 30000 });
        const d = readDream(r.output);
        if (!d) throw new Error("couldn't read the dream's answer");
        d.add = await dedupe(env, list, d.add);
        ({ list, notes, changedIds } = applyDream(list, d, now.date));
        diary = d.diary || null;
        break;
      } catch (e) {
        console.log(`dream with ${model} failed:`, e.message);
      }
    }
  }
  if (faded || notes.length) { await saveMemory(env, list); await dropVectors(env, changedIds); }
  if (diary) {
    const entries = (await loadDiary(env)).filter((x) => x.date !== day);
    entries.push({ date: day, text: diary });
    await env.HABITS.put("diary", JSON.stringify(entries.slice(-DIARY_DAYS)));
  }
  console.log(`dream for ${day}: ${log.length} chats, ${notes.length} memory changes, ${faded} faded${diary ? ", diary written" : ""}`);
  return { day, diary, notes, faded };
}
