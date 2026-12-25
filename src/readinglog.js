// Teto changes the Reading Log in Notion when you ask her in the web chat: add or rename a column, fill in a cell, fix a
// volume or chapter, rename a book. She can't delete anything here, so a misunderstanding never loses your notes.
import { notion } from "./money.js";
import { loadReadings, saveReadings, syncReadings, moveReading } from "./reading.js";
import { splitBook, sameBook, pathOf, typos } from "./books.js";

export const logOn = (env) => Boolean(env.NOTION_TOKEN && env.NOTION_READING_SOURCE);
export const LOG_ACTIONS = ["log_add_column", "log_rename_column", "log_fill", "log_rename_book"];

/** Kinds of column she can make, as she calls them, with Notion's name for each. */
const KINDS = { number: "number", text: "rich_text", select: "select", tags: "multi_select", checkbox: "checkbox", date: "date", link: "url" };
const kindName = (type) => Object.keys(KINDS).find((k) => KINDS[k] === type) || type;
/** Columns the app writes itself (readingRow in reading.js). Renaming one would stop your readings from being saved. */
const OWN = ["reading", "book", "volume", "chapter", "date", "minutes"];

const cut = (v, n) => (typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v).replace(/\s+/g, " ").trim().slice(0, n) : "");
const PAGE = { page: "Reading Log" };

/** The column you mean: same name, or one small typo away. `columns` = Notion's { name: { type } }. */
export function findColumn(columns, name) {
  const want = cut(name, 60).toLowerCase(), names = Object.keys(columns);
  return names.find((n) => n.toLowerCase() === want) || (want.length >= 5 && names.find((n) => typos(n.toLowerCase(), want) <= 1)) || null;
}

/** What you said as a value for that kind of column, or { error }. */
export function cellValue(type, value, today) {
  const v = cut(value, 1900);
  if (!v) return { error: "I didn't get what to fill in" };
  if (type === "number") {
    const m = v.match(/-?\d+(?:[.,]\d+)?/);
    return m ? { number: Number(m[0].replace(",", ".")) } : { error: `"${v}" isn't a number` };
  }
  if (type === "rich_text") return { rich_text: [{ text: { content: v } }] };
  if (type === "select") return { select: { name: v.replace(/,/g, "").slice(0, 100) } };
  if (type === "multi_select") return { multi_select: v.split(",").map((x) => x.trim().slice(0, 100)).filter(Boolean).map((name) => ({ name })) };
  if (type === "checkbox") {
    if (/^(yes|true|done|checked?|on|ya|iya|sudah|1)$/i.test(v)) return { checkbox: true };
    if (/^(no|false|unchecked?|off|tidak|nggak|belum|0)$/i.test(v)) return { checkbox: false };
    return { error: `That column is a checkbox, so it has to be yes or no` };
  }
  if (type === "date") {
    if (/^(today|hari ini)$/i.test(v)) return { date: { start: today } };
    return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? { date: { start: v } } : { error: `"${v}" isn't a date I can use` };
  }
  if (type === "url") return /^https?:\/\/\S+$/i.test(v) ? { url: v } : { error: `"${v}" isn't a web address` };
  return { error: "I can't fill in that kind of column" };
}

/** The reading you mean: the newest one of that book (and volume or chapter, if you gave them). Without a book, the newest of all. */
export function findReading(list, book, place) {
  if (!cut(book, 120) && !cut(place, 60)) return list[0] || null;
  const b = splitBook(cut(book, 120) || list[0]?.title || "", cut(place, 60));
  const title = sameBook(b.title, [...new Set(list.map((e) => e.title))]);
  const same = (a, z) => !a || a.toLowerCase() === String(z || "").toLowerCase();
  return (title && list.find((e) => e.title === title && same(b.volume, e.volume) && same(b.chapter, e.chapter))) || null;
}

/** Do what she decided, in order. Returns { notes, readings? } (`readings` only when the app's own log changed). */
export async function logActions(env, actions, today) {
  const notes = [];
  let columns = null, list = null, changed = false;
  const path = `/data_sources/${env.NOTION_READING_SOURCE}`;
  const patch = async (properties) => { columns = (await notion(env, path, { ...PAGE, method: "PATCH", body: { properties } })).properties; };
  try {
    for (const a of actions) {
      if (a.type === "log_rename_book") {
        list ??= await loadReadings(env);
        const from = sameBook(cut(a.name, 120), [...new Set(list.map((e) => e.title))]), to = cut(a.to, 120);
        if (!from || !to) { notes.push(`⚠️ I couldn't find a book called "${cut(a.name, 120)}" in your reading log`); continue; }
        const n = list.filter((e) => e.title === from).length;
        list = list.map((e) => (e.title === from ? moveReading(e, { title: to }) : e));
        changed = true;
        notes.push(`📖 Renamed ${from} to ${to} (${n} reading${n === 1 ? "" : "s"})`);
        continue;
      }
      columns ??= (await notion(env, path, PAGE)).properties;
      if (a.type === "log_add_column") {
        const name = cut(a.name, 40), type = KINDS[cut(a.kind, 20).toLowerCase() || "text"];
        if (!name || !type) { notes.push("⚠️ I need a name and a kind for the new column"); continue; }
        const there = Object.keys(columns).find((c) => c.toLowerCase() === name.toLowerCase());
        if (there) { notes.push(`📓 Your Reading Log already has the column ${there}`); continue; }
        await patch({ [name]: { [type]: {} } });
        notes.push(`📓 Added the column ${name} (${kindName(type)}) to your Reading Log`);
      } else if (a.type === "log_rename_column") {
        const from = findColumn(columns, a.name), to = cut(a.to, 40);
        if (!from || !to) { notes.push(`⚠️ I couldn't find a column called "${cut(a.name, 40)}" in your Reading Log`); continue; }
        if (OWN.includes(from.toLowerCase())) { notes.push(`⚠️ I need the column ${from} to save your readings, so I left its name alone`); continue; }
        if (Object.keys(columns).some((c) => c !== from && c.toLowerCase() === to.toLowerCase())) { notes.push(`⚠️ Your Reading Log already has a column called ${to}`); continue; }
        await patch({ [from]: { name: to } });
        notes.push(`📓 Renamed the column ${from} to ${to}`);
      } else if (a.type === "log_fill") {
        list ??= await loadReadings(env);
        const e = findReading(list, a.book, a.chapter), column = findColumn(columns, a.column);
        if (!e) { notes.push("⚠️ I couldn't find that reading in your log"); continue; }
        if (!column) { notes.push(`⚠️ Your Reading Log has no column called "${cut(a.column, 40)}"`); continue; }
        const own = column.toLowerCase();
        if (own === "volume" || own === "chapter") {
          const value = cut(a.value, own === "volume" ? 20 : 60).replace(/^(vol(ume)?|ch(apter)?)\.?\s*(?=\d)/i, "");
          if (!value) { notes.push("⚠️ I didn't get what to fill in"); continue; }
          const moved = moveReading(e, { [own]: value });
          list = list.map((x) => (x === e ? moved : x));
          changed = true;
          notes.push(`📖 ${pathOf(e)} is now ${pathOf(moved)}`);
          continue;
        }
        if (OWN.includes(own)) { notes.push(`⚠️ I don't change ${column} from the chat. You can edit it in Notion`); continue; }
        if (!e.notion) { notes.push(`⚠️ ${pathOf(e)} isn't in Notion yet, so I can't fill that in`); continue; }
        const value = cellValue(columns[column].type, a.value, today);
        if (value.error) { notes.push(`⚠️ ${value.error}`); continue; }
        await notion(env, `/pages/${e.notion}`, { ...PAGE, method: "PATCH", body: { properties: { [column]: value } } });
        notes.push(`📓 ${pathOf(e)}: ${column} is now ${cut(a.value, 80)}`);
      }
    }
  } catch (err) {
    console.log("reading log change failed:", err.message);
    notes.push(`⚠️ Couldn't change your Reading Log: ${err.message}`);
  }
  if (columns) await env.HABITS.put("reading-columns", JSON.stringify(Object.entries(columns).filter(([n]) => !OWN.includes(n.toLowerCase())).map(([n, c]) => `${n} (${kindName(c.type)})`).slice(0, 30)));
  if (!changed) return { notes };
  await saveReadings(env, list); // saved here first, then sent to Notion
  const synced = await syncReadings(env, list);
  if (synced.changed) await saveReadings(env, synced.list);
  if (synced.error) notes.push(`⚠️ Not in Notion yet, I'll try again by myself. ${synced.error}`);
  return { notes, readings: synced.list };
}

/** The extra columns, for her facts (remembered from her last look, so chatting doesn't ask Notion every time). */
export async function logFacts(env) {
  const extra = (await env.HABITS.get("reading-columns", "json")) || [];
  return `Reading Log columns in Notion: Reading, Book, Volume, Chapter, Date, Minutes${extra.length ? ", " + extra.join(", ") : ""}.`;
}
