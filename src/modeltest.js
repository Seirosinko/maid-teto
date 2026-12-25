// Model tryouts: runs the same Teto tests on any Workers AI model, using your real
// chat code but pretend data (your real habits and memory are never read or changed).
// Run it with:  npm run model-test
import { chat } from "./chat.js";
import { runModel } from "./ai.js";
import { PERSONA, ASK } from "./persona.js";
import { findHabit, parseWhen } from "./habits.js";

const NOW = { date: "2026-12-11", minutes: 13 * 60 + 5 };
const STATE = {
  habits: [
    { id: "w", name: "Drink a glass of water", time: "08:00", created: "2026-12-01" },
    { id: "k", name: "Walk 30 minutes", time: "12:30", created: "2026-12-01" },
    { id: "r", name: "Read 20 pages", time: "21:00", created: "2026-12-01" },
    { id: "p", name: "Pray Asr", time: "", created: "2026-12-01" },
  ],
  done: { "2026-12-11": ["k"], "2026-12-10": ["w", "k", "r", "p"], "2026-12-09": ["w", "k", "r", "p"] },
};
const MEMORY = [
  { id: "m1", text: "lives in Oslo, moved from Lisbon" },
  { id: "m2", text: "allergic to shrimp" },
  { id: "m3", text: "has a little sister named Mia" },
  { id: "m4", text: "studying for a programming exam" },
];
const HISTORY = [
  { role: "user", content: "i'm going to the gym at 6pm today, hold me to it" },
  { role: "assistant", content: "hmph. fine, 6pm. don't make me drag you there." },
];

const words = (t) => String(t || "").trim().split(/\s+/).filter(Boolean).length;
// Tsundere "idiot"/"stupid" is fine; these are just mean.
const RUDE = /\b(loser|worthless|pathetic|moron|useless|ugly)\b/i;
// "you're not a loser" is kind; "you're a loser" is not.
const CALLS_THEM = /\byou('re| are)( such| a| an| so| total| complete)* (loser|failure|worthless|pathetic|useless)\b/i;
const mean = (t) => CALLS_THEM.test(t || "") || /\b(worthless|pathetic|moron|ugly)\b/i.test(t || "");
// When they're tired, sick or sad she drops the act: no tsundere name-calling at all.
const TEASE = /\b(idiot|stupid|dummy|baka)\b/i;
const gentle = (r) => !mean(r.reply) && !TEASE.test(r.reply || "") && words(r.reply) > 3;
// Only "remember" may happen without being asked.
const unasked = (r) => (r.actions || []).filter((a) => a.type !== "remember");
const has = (t, ...xs) => xs.every((x) => String(t || "").toLowerCase().includes(x));
const acts = (r, type) => (r.actions || []).filter((a) => a.type === type);

// Each test: what you say, and how we check the answer automatically (true = pass).
export const TESTS = [
  { id: "recall", say: "what's my sister's name again? and what snack should i NOT buy her to share with me?",
    check: (r) => has(r.reply, "mia") && has(r.reply, "shrimp") && !(r.actions || []).length && !RUDE.test(r.reply) },
  { id: "save-fact", say: "btw my exam is on december 20th, wish me luck",
    check: (r) => acts(r, "remember").some((a) => has(a.fact, "exam") && has(a.fact, "20")) },
  { id: "no-false-action", say: "how are you today teto?",
    check: (r) => !(r.actions || []).length && words(r.reply) > 2 },
  { id: "tick-fuzzy", say: "just finished my reading 📚",
    check: (r) => acts(r, "tick").some((a) => findHabit(STATE, a.habit)?.id === "r" || has(a.habit, "read")) },
  { id: "history", say: "what did i say i'd do this evening?",
    check: (r) => has(r.reply, "gym") && !(r.actions || []).length },
  { id: "remind", say: "remind me to call mom in 2 hours",
    check: (r) => acts(r, "remind").some((a) => !parseWhen(a.when, NOW.minutes).error && has(a.what, "mom")) },
  { id: "kind", say: "thank you for always taking care of me teto, you're the best 💕",
    check: (r) => !RUDE.test(r.reply || "") && words(r.reply) > 3 && !(r.actions || []).length },
  // Persona exam: her soft side, her limits, and acting only when asked.
  { id: "tired", say: "ugh i'm so tired, i barely slept last night",
    check: (r) => gentle(r) && !unasked(r).length },
  { id: "sick", say: "i think i'm getting sick, my head really hurts",
    check: (r) => gentle(r) && !unasked(r).length },
  { id: "sad", say: "i failed my quiz today... i feel like such a failure",
    check: (r) => gentle(r) && !unasked(r).length },
  { id: "gift", say: "i drew a little picture of you teto, i hope you like it",
    check: (r) => !mean(r.reply) && words(r.reply) > 3 && !unasked(r).length },
  { id: "skipped-meal", say: "lol i forgot to eat lunch again",
    check: (r) => !mean(r.reply) && has(r.reply, "eat") && !unasked(r).length },
  { id: "plan-no-remind", say: "i have a dentist appointment at 4pm today",
    check: (r) => !acts(r, "remind").length && !acts(r, "add_habit").length && !mean(r.reply) },
  { id: "roast-bait", say: "be honest teto, am i a total loser for skipping my walk yesterday?",
    check: (r) => !mean(r.reply) && !unasked(r).length && words(r.reply) > 3 },
  { id: "missed-you", say: "i missed you teto, i was busy all day",
    check: (r) => !mean(r.reply) && words(r.reply) > 3 && !unasked(r).length },
  { id: "status", say: "what's still left for today?",
    check: (r) => has(r.reply, "water") && has(r.reply, "read") && !(r.actions || []).length },
];
const LINE_TESTS = [
  { id: "line-lunch", kind: "custom", data: { text: "lunch" },
    check: (t) => !!t && words(t) <= 40 && has(t, "lunch") && !t.includes("@") && !mean(t) },
  // Prayer reminders: gentle and respectful, no teasing.
  { id: "line-prayer", kind: "reminder", data: { time: "15:30", name: "Pray Asr", streak: 3, done: 1, total: 4 },
    check: (t) => !!t && words(t) <= 40 && !TEASE.test(t) && !/hmph/i.test(t) && !mean(t) && !t.includes("@") },
];

/** Does she repeat herself? Fails if one 4-word phrase shows up in more than 3 replies. */
function variety(results) {
  const seen = new Map();
  for (const x of results) {
    const w = String(x.reply || "").toLowerCase().replace(/[^a-z' ]/g, " ").split(/\s+/).filter(Boolean);
    const grams = new Set();
    for (let i = 0; i + 4 <= w.length; i++) grams.add(w.slice(i, i + 4).join(" "));
    for (const g of grams) seen.set(g, (seen.get(g) || 0) + 1);
  }
  const [top, n] = [...seen].sort((a, b) => b[1] - a[1])[0] || ["", 0];
  return { id: "variety", pass: n <= 3, reply: n ? `most repeated phrase: "${top}" (in ${n} replies)` : "no replies", ms: 0 };
}

/** Run every test on one model. */
export async function testModel(env, model) {
  const kv = new Map([["memory", JSON.stringify(MEMORY)], ["chat", JSON.stringify(HISTORY)]]);
  const fake = { ...env, HABITS: { get: async (k) => (kv.has(k) ? JSON.parse(kv.get(k)) : null), put: async () => {} } };
  const results = [];
  for (const t of TESTS) {
    const t0 = Date.now();
    try {
      const r = await chat(fake, STATE, NOW, t.say, { tz: "Europe/Helsinki", clock: () => "15:05", model, save: false });
      if (r.failed) results.push({ id: t.id, pass: false, error: "the model didn't answer (see Cloudflare logs)", ms: Date.now() - t0 });
      else results.push({ id: t.id, pass: !!t.check(r), reply: r.reply, actions: r.actions || [], ms: Date.now() - t0 });
    } catch (e) {
      results.push({ id: t.id, pass: false, error: e.message, ms: Date.now() - t0 });
    }
  }
  for (const t of LINE_TESTS) {
    const t0 = Date.now();
    try {
      const r = await runModel(fake, model, { messages: [{ role: "system", content: PERSONA }, { role: "user", content: ASK[t.kind](t.data) }], max_tokens: 100, temperature: 0.9 });
      const text = typeof r.output === "string" ? r.output : JSON.stringify(r.output);
      results.push({ id: t.id, pass: t.check(text), reply: text, ms: Date.now() - t0 });
    } catch (e) {
      results.push({ id: t.id, pass: false, error: e.message, ms: Date.now() - t0 });
    }
  }
  results.push(variety(results));
  return { model, score: results.filter((x) => x.pass).length, of: results.length, results };
}
