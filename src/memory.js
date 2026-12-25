// Memory 2.0: Teto's long-term memory about you.
// - Facts live in KV "memory": [{ id, text, created, used?, date?, pinned?, core?, style? }]
//   core   = part of her "about my master" card, always in her head
//   pinned = never forgotten (📌 in /memory)
//   style  = a rule you taught her about how she talks or acts (🎭), always followed, never forgotten
//   date   = the day it happens ("exam on Dec 20"): shows up in countdowns and the morning brief,
//            and clears itself a few days after it has passed
// - Search: each fact gets a "meaning fingerprint" (embedding, Workers AI bge-m3), kept small in KV "memvec".
//   Each chat pulls the facts that fit what you just said, so she can keep hundreds of facts.
// - Forgetting: facts nobody used for MEMORY_FORGET_DAYS (180) fade away (not core or pinned ones).
// Ideas borrowed from Aelios, Mem0 and Letta. The duplicate check (dedupe) is adapted from Aelios
// src/memory/dedupGate.ts, Copyright (c) wusaki0723 (saki), AGPL-3.0: https://github.com/wusaki0723/Aelios
import { addDays } from "./habits.js";

export const MAX_FACTS = 300;
const EMBED_MODEL = "@cf/baai/bge-m3";
export const DEDUP_COSINE = 0.85; // a new fact this close in meaning to an old one updates it instead
const RELATED = 8;          // how many searched facts go into each chat
const UPCOMING_DAYS = 30;   // dated facts this close are always in her head
const PAST_DAYS = 3;        // dated facts clear themselves this many days after their date

const isDate = (d) => /^\d{4}-\d\d-\d\d$/.test(String(d || ""));
const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);

/** Old memories ({ id, text }) get the new fields. */
export function normalize(list) {
  return (Array.isArray(list) ? list : []).filter((m) => m && m.id && m.text).map((m) => ({
    id: String(m.id), text: String(m.text).slice(0, 300), created: isDate(m.created) ? m.created : "2026-12-01",
    ...(isDate(m.used) ? { used: m.used } : {}), ...(isDate(m.date) ? { date: m.date } : {}),
    ...(m.pinned ? { pinned: true } : {}), ...(m.core ? { core: true } : {}), ...(m.style ? { style: true } : {}),
  }));
}
export const loadMemory = async (env) => normalize(await env.HABITS.get("memory", "json"));
export const saveMemory = (env, list) => env.HABITS.put("memory", JSON.stringify(list));
const newId = (list) => "m" + Date.now().toString(36) + (list.length % 36).toString(36);
const keep = (m) => m.core || m.pinned || m.style;

// ── Changing memories (pure: they return a new list and a short note) ──────
/**
 * Save a fact the smart way: `replaces` (an id) updates that fact instead of adding a second one,
 * an identical fact is skipped, and when the list is full the least-used plain fact makes room.
 */
export function remember(list, { fact, date, core, style, replaces }, today) {
  const text = String(fact || "").trim().slice(0, 300);
  if (!text) return { list, note: null };
  const extra = { ...(isDate(date) ? { date } : {}), ...(core ? { core: true } : {}), ...(style ? { style: true } : {}) };
  const old = replaces && list.find((m) => m.id === replaces);
  if (old) {
    const updated = { ...old, ...extra, text, used: today };
    if (updated.text === old.text && updated.date === old.date && !!updated.core === !!old.core && !!updated.style === !!old.style) return { list, note: null };
    return { list: list.map((m) => (m === old ? updated : m)), note: `${updated.style ? "🎭 Rule updated" : "🧠 Updated"}: ${text}`, changedId: old.id };
  }
  const same = list.find((m) => m.text.toLowerCase() === text.toLowerCase());
  if (same) return { list, note: null };
  let next = [...list, { id: newId(list), text, created: today, ...extra }];
  while (next.length > MAX_FACTS) {
    const plain = next.filter((m) => !keep(m)).sort((a, b) => (a.used || a.created).localeCompare(b.used || b.created));
    if (!plain.length) break;
    next = next.filter((m) => m !== plain[0]);
  }
  return { list: next, note: `${style ? "🎭 New rule for me" : "🧠 Remembered"}: ${text}` };
}

/** Forget by id, or by words in the fact. Pinned facts stay unless asked by id. */
export function forget(list, { id, fact }) {
  const q = String(fact || "").trim().toLowerCase();
  // By words it must be clear which one is meant, so a loose word can never wipe several memories at once.
  const gone = id ? list.filter((m) => m.id === id) : q.length > 2 ? list.filter((m) => !m.pinned && m.text.toLowerCase().includes(q)) : [];
  if (!gone.length) return { list, note: null };
  if (gone.length > 1) return { list, note: `⚠️ ${gone.length} memories match "${q.slice(0, 60)}", so I kept them all. Which one? (/memory shows them)` };
  return { list: list.filter((m) => !gone.includes(m)), note: `🧠 Forgot: ${gone.map((m) => m.text).join("; ")}` };
}

export function setPinned(list, id, on) {
  const m = list.find((x) => x.id === id);
  if (!m) return { list, note: null };
  const next = list.map((x) => (x === m ? (on ? { ...x, pinned: true } : (({ pinned, ...r }) => r)(x)) : x));
  return { list: next, note: on ? `📌 Pinned: ${m.text}` : `Unpinned: ${m.text}` };
}

/** Clean-up: dated facts a few days past their date, and plain facts unused for `forgetDays`. */
export function expire(list, today, forgetDays = 180) {
  const tooOld = addDays(today, -forgetDays), past = addDays(today, -PAST_DAYS);
  return list.filter((m) => keep(m) || ((!m.date || m.date >= past) && (m.used || m.created) >= tooOld));
}

// ── Choosing what she thinks of in a chat ───────────────────────────────────
/** Facts that are always in her head: core, pinned, and dated ones coming up soon. */
export const alwaysOn = (list, today) => list.filter((m) => keep(m) || (m.date && m.date >= addDays(today, -1) && m.date <= addDays(today, UPCOMING_DAYS)));

/** Dated facts within `days` from today, soonest first (for the morning brief). */
export const upcoming = (list, today, days = 7) => list
  .filter((m) => m.date && m.date >= today && m.date <= addDays(today, days))
  .sort((a, b) => a.date.localeCompare(b.date))
  .map((m) => ({ text: m.text, date: m.date, inDays: daysBetween(today, m.date) }));

/**
 * Pick the facts for this chat: always-on ones, plus the ones closest in meaning to the message
 * (or the newest ones if search isn't available).
 */
export function pickMemories(list, today, { queryVec = null, vecs = null, k = RELATED } = {}) {
  const always = alwaysOn(list, today);
  const rest = list.filter((m) => !always.includes(m));
  let related;
  if (queryVec && vecs) {
    related = rest.filter((m) => vecs[m.id]).map((m) => ({ m, s: dot(queryVec, vecs[m.id]) }))
      .sort((a, b) => b.s - a.s).slice(0, k).map((x) => x.m);
    if (related.length < k) related.push(...rest.filter((m) => !vecs[m.id]).slice(-(k - related.length)));
  } else {
    related = [...rest].sort((a, b) => (a.used || a.created).localeCompare(b.used || b.created)).slice(-k * 2);
  }
  return [...always, ...related];
}

/** How a fact reads in her FACTS, with its id so she can update or forget it. */
export function memoryLine(m, today) {
  const tags = [m.core && "core", m.pinned && "pinned", m.style && "style rule"].filter(Boolean);
  let when = "";
  if (m.date) {
    const n = daysBetween(today, m.date);
    when = n === 0 ? " (TODAY)" : n === 1 ? " (tomorrow)" : n > 1 ? ` (on ${m.date}, in ${n} days)` : ` (was on ${m.date}, ${-n} days ago)`;
  }
  return `- [${m.id}] ${m.text}${when}${tags.length ? ` {${tags.join(", ")}}` : ""}`;
}

/** Mark the facts she used today (only changes facts not already marked today). */
export function markUsed(list, ids, today) {
  let changed = false;
  const set = new Set(ids);
  const next = list.map((m) => (set.has(m.id) && m.used !== today ? ((changed = true), { ...m, used: today }) : m));
  return { list: next, changed };
}

// ── Meaning search (embeddings) ─────────────────────────────────────────────
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length && i < b.length; i++) s += a[i] * b[i]; return s; };

/** Read the vectors out of whatever shape the embedding model answers with. */
export function readVectors(res, n) {
  const v = res?.data ?? res?.response?.data ?? res?.response ?? res;
  if (!Array.isArray(v) || v.length !== n || !v.every((x) => Array.isArray(x) && x.length && typeof x[0] === "number")) return null;
  return v;
}

/** Unit-length vectors (so a dot product = similarity), rounded to small numbers to save space. */
export function pack(vec) {
  const len = Math.sqrt(vec.reduce((s, x) => s + x * x, 0)) || 1;
  const q = new Int8Array(vec.length);
  for (let i = 0; i < vec.length; i++) q[i] = Math.max(-127, Math.min(127, Math.round((vec[i] / len) * 127)));
  let s = "";
  for (let i = 0; i < q.length; i++) s += String.fromCharCode(q[i] & 255);
  return btoa(s);
}
export function unpack(b64) {
  const s = atob(b64), out = new Float32Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = ((s.charCodeAt(i) << 24) >> 24) / 127;
  return out;
}

/** Fingerprints for some texts, or null if the AI isn't available. */
export async function embed(env, texts) {
  if (!env.AI || !texts.length) return null;
  try {
    const out = [];
    for (let i = 0; i < texts.length; i += 50) {
      const part = texts.slice(i, i + 50).map((t) => String(t).slice(0, 1000));
      const v = readVectors(await env.AI.run(env.EMBED_MODEL || EMBED_MODEL, { text: part }), part.length);
      if (!v) throw new Error("unexpected answer from the embedding model");
      out.push(...v);
    }
    return out.map(pack);
  } catch (e) {
    console.log("embedding failed:", e.message);
    return null;
  }
}

/** Fingerprints of all facts ({ id: Float32Array }), making any that are missing. Null if search is off. */
export async function vectorsFor(env, list) {
  if (!env.AI) return null;
  const stored = (await env.HABITS.get("memvec", "json")) || {};
  const ids = new Set(list.map((m) => m.id));
  let changed = false;
  for (const id of Object.keys(stored)) if (!ids.has(id)) { delete stored[id]; changed = true; }
  const missing = list.filter((m) => !stored[m.id]);
  if (missing.length) {
    const packed = await embed(env, missing.map((m) => m.text));
    if (packed) { missing.forEach((m, i) => { stored[m.id] = packed[i]; }); changed = true; }
  }
  if (changed) await env.HABITS.put("memvec", JSON.stringify(stored));
  const out = {};
  for (const [id, b64] of Object.entries(stored)) out[id] = unpack(b64);
  return out;
}

/** Drop a fact's fingerprint after its text changed (it gets remade next time). */
export async function dropVectors(env, ids) {
  if (!ids.length) return;
  const stored = (await env.HABITS.get("memvec", "json")) || {};
  let changed = false;
  for (const id of ids) if (stored[id]) { delete stored[id]; changed = true; }
  if (changed) await env.HABITS.put("memvec", JSON.stringify(stored));
}

/**
 * Duplicate check (from Aelios): new facts without `replaces` that say nearly the same thing as an
 * existing fact (meaning similarity >= DEDUP_COSINE) get `replaces` set to that fact's id, so they
 * update it instead of piling up. If search isn't available it changes nothing (fails open).
 */
export async function dedupe(env, list, adds) {
  const todo = adds.filter((a) => a && !a.replaces && String(a.fact || "").trim());
  if (!todo.length || !list.length || !env.AI) return adds;
  try {
    const [vecs, packed] = await Promise.all([vectorsFor(env, list), embed(env, todo.map((a) => a.fact))]);
    if (!vecs || !packed) return adds;
    const threshold = Number(env.DEDUP_COSINE || DEDUP_COSINE);
    // Style rules are only compared with style rules, and facts with facts.
    const found = new Map(todo.map((a, i) => [a, nearest(list.filter((m) => !!m.style === !!a.style), vecs, unpack(packed[i]), threshold)]));
    return adds.map((a) => (found.get(a) ? { ...a, replaces: found.get(a) } : a));
  } catch (e) {
    console.log("duplicate check failed:", e.message);
    return adds;
  }
}

/** The id of the fact closest in meaning to `vec`, if it's at least `threshold` close. */
export function nearest(list, vecs, vec, threshold) {
  let best = null, score = threshold;
  for (const m of list) {
    const v = vecs[m.id];
    if (!v) continue;
    const s = dot(vec, v);
    if (s >= score) { score = s; best = m.id; }
  }
  return best;
}

/** One fingerprint for a search question, or null. */
export async function queryVector(env, text) {
  const p = await embed(env, [text]);
  return p ? unpack(p[0]) : null;
}

/** The style rules you taught her, as a block for her instructions ("" if none). */
export function styleRules(list) {
  const rules = list.filter((m) => m.style);
  if (!rules.length) return "";
  return "YOUR MASTER'S RULES FOR HOW YOU TALK AND ACT (they taught you these; follow them always, they win over your usual style):\n" +
    rules.map((m) => `- [${m.id}] ${m.text}`).join("\n");
}

/** What /memory shows: style rules and core first, then pinned, then the newest. */
export function memoryList(list, max = 25) {
  const rank = (m) => (m.style ? 0 : m.core ? 1 : m.pinned ? 2 : 3);
  const sorted = [...list].sort((a, b) => rank(a) - rank(b) || b.created.localeCompare(a.created));
  return { items: sorted.slice(0, max), total: list.length };
}

// ── Diary (written by the nightly "dream") and today's chat log ─────────────
export const loadDiary = async (env) => (await env.HABITS.get("diary", "json")) || [];

/** Remember each chat of the day, for the nightly dream. Kept 3 days. */
export async function logChat(env, now, user, assistant) {
  const key = `chatlog:${now.date}`;
  const log = (await env.HABITS.get(key, "json")) || [];
  const hh = String(Math.floor(now.minutes / 60)).padStart(2, "0"), mm = String(now.minutes % 60).padStart(2, "0");
  log.push({ t: `${hh}:${mm}`, u: String(user).slice(0, 600), a: String(assistant).slice(0, 600) });
  await env.HABITS.put(key, JSON.stringify(log.slice(-80)), { expirationTtl: 3 * 86400 });
}
