// Makes Teto's Notion databases for you (one per currency in Money, and the Reading Log) with the right columns and views,
// and writes their ids into config.js. Databases you already have are left alone, so you can run it again after adding a currency.
// Run with:  npm run notion-setup      (needs notionToken in config.js, see README step 4)
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { notion } from "../src/money.js";
import { currencies, categories } from "../src/currencies.js";
import { loadSettings } from "./settings-file.mjs";
import { CONFIG, hasConfig, getValue, setValue } from "./config.mjs";

const choices = (names) => ({ select: { options: names.map((name) => ({ name })) } });
// The app fills in the first six. Net and Month are formulas Notion works out by itself, for sums and for grouping.
const money = () => ({ Item: { title: {} }, Amount: { number: {} }, Type: choices(["Income", "Expense"]), Category: choices(categories()), Date: { date: {} }, Notes: { rich_text: {} },
  Net: { formula: { expression: 'if(prop("Type") == "Income", prop("Amount"), -prop("Amount"))' } }, Month: { formula: { expression: 'formatDate(prop("Date"), "YYYY-MM")' } } });

// Ways to look at the same rows (the tabs above a Notion database).
const by = (property, direction = "descending") => ({ property, direction });
const moneyViews = [
  { name: "By Month", type: "table", sorts: [by("Date")], configuration: { type: "table", group_by: { type: "formula", property_id: "Month", sort: { type: "descending" }, hide_empty_groups: true,
    group_by: { type: "text", group_by: "exact", sort: { type: "descending" } } } } },
  { name: "Spending by Category", type: "board", sorts: [by("Date")], filter: { property: "Type", select: { equals: "Expense" } },
    configuration: { type: "board", group_by: { type: "select", property_id: "Category", sort: { type: "manual" }, hide_empty_groups: true } } },
];
const readingViews = [
  { name: "Journal", type: "list", sorts: [by("Date")], configuration: { type: "list", properties: ["Reading", "Book", "Date"].map((p) => ({ property_id: p, visible: true })) } },
  { name: "Books", type: "table", sorts: [by("Volume", "ascending"), by("Date", "ascending")],
    configuration: { type: "table", group_by: { type: "select", property_id: "Book", sort: { type: "manual" }, hide_empty_groups: true } } },
];

/** The databases for your settings. The columns match toProperties (money.js) and readingRow (reading.js). */
export const databases = () => [
  ...currencies().map(({ code }) => ({ setting: `NOTION_${code}_SOURCE`, code, name: `Money Tracker (${code})`, icon: "💰", properties: money(), views: moneyViews })),
  { setting: "NOTION_READING_SOURCE", name: "Reading Log", icon: "📖", views: readingViews,
    properties: { Reading: { title: {} }, Book: { select: {} }, Volume: { number: {} }, Chapter: { rich_text: {} }, Date: { date: {} }, Minutes: { number: {} } } },
];

/** The page id out of a Notion link (or an id by itself), or null. */
export function pageId(link) {
  const path = String(link || "").trim().split(/[?#]/)[0].replace(/\/+$/, "");
  return path.replace(/-/g, "").match(/([0-9a-f]{32})$/i)?.[1].toLowerCase() || null;
}

// Where a database's id lives in config.js.
const inConfig = ({ code }) => (code ? ["money", code] : ["own", "readingNotion"]);
// And in a wrangler.jsonc you made yourself: "notion" in its currency or in READING, or the older flat name.
const places = ({ code, setting }) => [
  code ? new RegExp(`("code"\\s*:\\s*"${code}"[^{}]*?"notion"\\s*:\\s*")([^"]*)(")`, "i") : /("READING"\s*:\s*\{[^{}]*?"notion"\s*:\s*")([^"]*)(")/,
  new RegExp(`^(\\s*"${setting}"\\s*:\\s*")([^"]*)(")`, "m"),
];
const isConfig = (text) => /^export const /m.test(text);
/** The id in the text of config.js or wrangler.jsonc ("" = empty), or null if there's no place for it. */
export const readId = (text, db) => (isConfig(text) ? getValue(text, inConfig(db)) : places(db).map((p) => text.match(p)?.[2]).find((x) => x !== undefined) ?? null);
/** The same text with that id filled in; comments and everything else stay as they are. */
export const writeId = (text, db, id) => isConfig(text) ? setValue(text, inConfig(db), id) : text.replace(places(db).find((p) => p.test(text)), (_, before, old, after) => before + id + after);

/** Make every database that has no id yet. `save(db, id)` runs after each one, so a problem halfway loses nothing. */
export async function makeDatabases(env, page, text, save, say = console.log) {
  for (const db of databases()) {
    const now = readId(text, db);
    if (now === null) { say(`- ${db.name}: skipped, its line has no notion: ""`); continue; }
    if (now) { say(`- ${db.name}: you already have one`); continue; }
    const made = await notion(env, "/databases", { method: "POST", page: "page", body: {
      parent: { type: "page_id", page_id: page }, icon: { type: "emoji", emoji: db.icon },
      title: [{ type: "text", text: { content: db.name } }], initial_data_source: { properties: db.properties },
    } });
    const id = made.data_sources?.[0]?.id;
    if (!id) throw new Error(`Notion made ${db.name} but didn't give its id. Copy it by hand (README step 4).`);
    save(db, id);
    say(`- ${db.name}: made`);
    // The extra views are only for looking: if Notion refuses one, everything still works.
    for (const view of db.views) {
      try { await notion(env, "/views", { method: "POST", page: "page", body: { database_id: made.id, data_source_id: id, ...view } }); }
      catch (e) { say(`  (couldn't add the "${view.name}" view: ${e.message})`); }
    }
  }
}

async function main() {
  const stop = (why) => { console.error(why); process.exitCode = 1; };
  if (!process.env.NOTION_TOKEN) return stop("notionToken is empty in config.js (README step 4).");
  const file = hasConfig() ? CONFIG : "wrangler.jsonc";
  let text = readFileSync(file, "utf8");
  loadSettings(); // your currencies and categories
  let link = process.argv[2];
  if (!link) {
    const ask = createInterface({ input: process.stdin, output: process.stdout });
    link = await ask.question("Paste the link of your Notion page: ");
    ask.close();
  }
  const page = pageId(link);
  if (!page) return stop("That doesn't look like a Notion page link. In Notion: Share > Copy link.");
  try {
    await makeDatabases({ NOTION_TOKEN: process.env.NOTION_TOKEN }, page, text, (db, id) => { text = writeId(text, db, id); writeFileSync(file, text); });
    console.log(`Done! The ids are in ${file}. Next: npm run deploy`);
  } catch (e) { stop(e.message.replace("that database", "that page")); }
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) await main();
