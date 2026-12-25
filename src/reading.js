// Reading mode: you say which book and chapter, read, then write what it was about. Teto saves it, no questions asked,
// and says one short thing about it:
// in KV "readings" (newest first) and in the Notion database NOTION_READING_SOURCE.
import { notion } from "./money.js";
import { todayList } from "./habits.js";
import { aiLine } from "./ai.js";
import { splitBook, tidyBook, placeOf, pathOf, noteTitle } from "./books.js";

const MAX_LOG = 200;
const cut = (v, n) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");

/** The log, newest first. Entries from before volumes existed are split when they're read. */
export const loadReadings = async (env) => ((await env.HABITS.get("readings", "json")) || []).map((e) => (e.volume === undefined ? { ...e, ...splitBook(e.title, e.chapter) } : e));
const booksIn = (list) => [...new Set(list.map((e) => e.title))];
/** What you typed as { title, volume, chapter }, under the book you already have when there is one. */
export const tidyReading = async (env, b) => (cut(b?.title, 120) ? tidyBook(env, cut(b.title, 120), cut(b.chapter, 60), booksIn(await loadReadings(env))) : null);
export const saveReadings = (env, list) => env.HABITS.put("readings", JSON.stringify(list));

/** What the page sent, checked: { title, volume, chapter, text, minutes, tidy } or null without a title or text. `tidy` = you saw this name on the page, so it is kept exactly. */
export function cleanReading(b) {
  const title = cut(b?.title, 120);
  const text = String(typeof b?.text === "string" ? b.text : "").trim().slice(0, 3000);
  if (!title || !text) return null;
  const m = Math.round(Number(b.minutes));
  return { title, volume: cut(b.volume, 20), chapter: cut(b.chapter, 60), text, tidy: b.tidy === true,
    minutes: Number.isFinite(m) ? Math.min(1440, Math.max(0, m)) : 0 };
}

/** The one open reading habit a finished reading counts for ("Read 20 pages", "Baca buku"). Quran habits are never ticked by this. */
export function readingHabit(state, date) {
  const list = todayList(state, date).filter(({ h }) => /\b(read|reading|baca|membaca)\b/i.test(h.name) && !/qur'?an|surah|tilawah|juz/i.test(h.name));
  return list.length === 1 && !list[0].done ? list[0].h : null;
}

// ── Notion ──────────────────────────────────────────────────────────────────
/** Long text in the pieces Notion accepts (2,000 letters each). */
const rich = (text) => ({ rich_text: (String(text || "").match(/[\s\S]{1,1900}/g) || []).map((content) => ({ text: { content } })) });
/** What you wrote as the text of the note: one paragraph per line (Notion takes at most 100 at a time). */
export function noteText(text) {
  const lines = String(text || "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const parts = lines.length > 90 ? [...lines.slice(0, 89), lines.slice(89).join(" ")] : lines;
  return parts.map((p) => ({ object: "block", type: "paragraph", paragraph: rich(p) }));
}
/** The columns that say which book and part it was. */
const nameCells = (e) => ({
  Reading: { title: [{ text: { content: noteTitle(e) } }] },
  Book: { select: { name: e.title.replace(/,/g, "").slice(0, 100) } }, // Notion doesn't allow commas in a select
  Volume: { number: /^\d+(\.\d+)?$/.test(e.volume) ? Number(e.volume) : null }, Chapter: rich(e.chapter),
});
export const readingRow = (e) => ({
  ...nameCells(e),
  Date: { date: { start: e.date } }, Minutes: { number: e.minutes },
});

/** A reading under another title, volume or chapter. `moved` = its Notion row still has the old name. */
export const moveReading = (e, to) => ({ ...e, ...to, ...(e.notion ? { moved: true } : {}) });

/** Send every entry that isn't in Notion yet, and the new names of the ones that are (a few at a time). Returns { list, changed, error }: an entry that fails waits for the next try. */
export async function syncReadings(env, list) {
  if (!env.NOTION_TOKEN || !env.NOTION_READING_SOURCE) return { list, changed: false, error: null };
  let changed = false, error = null;
  const out = [...list];
  for (const e of list.filter((x) => !x.notion || x.moved).slice(-10)) {
    try {
      if (e.notion) {
        // Only the name: the text of the note and your own columns stay as they are in Notion.
        await notion(env, `/pages/${e.notion}`, { method: "PATCH", page: "Reading Log", body: { properties: nameCells(e) } })
          .catch((err) => { if (!/^Notion (400|404)/.test(err.message)) throw err; }); // you deleted that row in Notion: leave it
        const { moved, ...done } = e;
        out[out.indexOf(e)] = done;
        changed = true;
        continue;
      }
      const page = await notion(env, "/pages", { method: "POST", page: "Reading Log",
        body: { parent: { type: "data_source_id", data_source_id: env.NOTION_READING_SOURCE }, icon: { type: "emoji", emoji: "📖" }, properties: readingRow(e), children: noteText(e.text) } });
      out[out.indexOf(e)] = { ...e, notion: page.id };
      changed = true;
    } catch (err) { error = err.message; console.log("reading to Notion failed:", err.message); break; }
  }
  return { list: out, changed, error };
}

/** The log for the page; entries still waiting for Notion are tried again. */
export async function readingLog(env) {
  const r = await syncReadings(env, await loadReadings(env));
  if (r.changed) await saveReadings(env, r.list);
  return r.list;
}

/** One short reaction to what you read, or null (the page has a ready-made line). Kept cheap: one small AI call that only sees the start of the notes. */
async function reaction(env, r) {
  let timer;
  const late = new Promise((done) => { timer = setTimeout(() => done(null), 9000); });
  try { return await Promise.race([aiLine(env, "read", { title: r.title, chapter: placeOf(r).join(", "), text: cut(r.text, 600) }, { timeoutMs: 8000 }), late]); }
  catch { return null; }
  finally { clearTimeout(timer); }
}

/** Save what you wrote, here and in Notion, then react to it. The page ticks the reading habit (`changes`). */
export async function finishReading(env, state, now, sent) {
  const log = await loadReadings(env);
  const r = sent.tidy ? sent : { ...sent, ...(await tidyBook(env, sent.title, sent.chapter, booksIn(log))) };
  const entry = { id: "b" + Date.now().toString(36), date: now.date, title: r.title, volume: r.volume, chapter: r.chapter, minutes: r.minutes, text: r.text };
  const before = [entry, ...log].slice(0, MAX_LOG);
  await saveReadings(env, before); // saved first, so a Notion problem never loses it
  const [synced, reply] = await Promise.all([syncReadings(env, before), reaction(env, r)]);
  if (synced.changed) await saveReadings(env, synced.list);
  const h = readingHabit(state, now.date);
  return { readings: synced.list, ...(reply ? { reply } : {}),
    notes: [synced.list[0].notion ? `📖 Saved in Notion: ${pathOf(entry)}` : `📖 Saved: ${pathOf(entry)}`,
      ...(synced.error ? [`⚠️ Not in Notion yet, I'll try again by myself. ${synced.error}`] : []),
      ...(h ? [`✅ Ticked ${h.name}`] : [])], ...(h ? { changes: [{ habit: h.id, done: true }] } : {}) };
}

/** Remove an entry here, and move its Notion row to the trash. */
export async function deleteReading(env, id) {
  const list = await loadReadings(env), gone = list.find((x) => x.id === id);
  if (!gone) return list;
  if (gone.notion && env.NOTION_TOKEN) await notion(env, `/pages/${gone.notion}`, { method: "PATCH", body: { in_trash: true } }).catch((e) => console.log("Notion trash failed:", e.message));
  const left = list.filter((x) => x !== gone);
  await saveReadings(env, left);
  return left;
}

/** The last few readings for her chat facts. */
export const readingFacts = (list) => (list.length
  ? "What they read lately (their own notes): " + list.slice(0, 3).map((x) => `${x.date} "${x.title}"${placeOf(x).map((p) => `, ${p}`).join("")}: ${cut(x.text, 200)}`).join(" | ")
  : "");
