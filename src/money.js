// Your money tracker in Notion: Teto can log income and expenses and tell you what's left.
// It talks to Notion's official API with your integration secret (NOTION_TOKEN).
// Each currency has its own database ("data source"), set in Money in config.js (or NOTION_EGP_SOURCE and so on).
// Column names must match your Notion databases: Item, Amount, Type, Category, Date, Notes.

import { aiOn, runModel, modelsFor } from "./ai.js";
import { currencies, categories, currencyOf } from "./currencies.js";

const API = "https://api.notion.com/v1";
const VERSION = "2026-12-01";

// Words that point to a category, so "pizza" or "uber" land in the right place.
const CATEGORY_WORDS = {
  "Food": ["food", "lunch", "dinner", "breakfast", "meal", "eat", "makan", "groceries", "grocery", "pizza", "koshary", "rice", "chicken", "restaurant"],
  "Cafe & Snacks": ["cafe", "coffee", "kopi", "snack", "tea", "drink", "boba", "juice", "dessert", "ice cream", "chips"],
  "Bills": ["bill", "rent", "electric", "electricity", "internet", "wifi", "phone", "pulsa", "data", "water bill", "gas bill", "subscription"],
  "Study & Printing": ["study", "print", "printing", "book", "books", "kitab", "course", "class", "photocopy", "fotokopi", "stationery", "pen"],
  "Debt": ["debt", "loan", "hutang", "utang", "owe", "repay", "pay back"],
  "Transport": ["transport", "uber", "taxi", "bus", "metro", "train", "careem", "indriver", "gojek", "grab", "ojek", "fuel", "bensin", "microbus"],
  "Shopping": ["shopping", "clothes", "shoes", "shirt", "buy", "bought", "shopee", "tokopedia", "amazon"],
  "Travel": ["travel", "trip", "flight", "ticket", "hotel", "tiket"],
  "Cash Withdrawal": ["withdraw", "withdrawal", "atm", "cash out", "tarik tunai"],
};

/** "food", "Cafe and snacks", "uber" → a real category name (or "Other"). */
export function matchCategory(text) {
  const t = String(text || "").toLowerCase().replace(/\band\b/g, "&").replace(/\s+/g, " ").trim();
  if (!t) return "Other";
  const all = categories();
  const exact = all.find((c) => c.toLowerCase() === t);
  if (exact) return exact;
  for (const [cat, words] of Object.entries(CATEGORY_WORDS)) {
    if (all.includes(cat) && words.some((w) => new RegExp(`(^|[^a-z])${w}([^a-z]|$)`).test(t))) return cat;
  }
  return all.find((c) => t.includes(c.toLowerCase().split(" ")[0])) || "Other";
}

/** "egp", "pounds", "LE", "rp", "rupiah" → "EGP" / "IDR" (or the fallback, or your first currency). */
export function matchCurrency(text, fallback) {
  const t = String(text || "").toLowerCase().trim();
  const names = currencies().flatMap((c) => [c.code, c.symbol, ...c.words].map((w) => ({ w: w.toLowerCase(), code: c.code })));
  // The exact word first, then the longest one it starts with ("pounds" → "pound").
  const hit = t && (names.find((n) => n.w === t) || names.filter((n) => t.startsWith(n.w)).sort((a, b) => b.w.length - a.w.length)[0]);
  if (hit) return hit.code;
  const back = String(fallback || "").toUpperCase();
  return currencies().some((c) => c.code === back) ? back : currencies()[0].code;
}

/** Every way to write your currencies next to a number, longest first. "k", "rb" and "jt" mean thousand or million, so not those. */
function currencyWords() {
  const words = currencies().flatMap((c) => [c.code, c.symbol, ...c.words]).map((w) => w.toLowerCase().replace(/\s/g, ""))
    .filter((w) => !/^(jt|juta|m|k|rb|ribu)$/.test(w));
  return [...new Set(words)].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
}

/** 45, "45", "2.5k", "50rb", "1,5jt", "1.250.000" → a number, or null. */
export function parseAmount(v) {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null;
  let t = String(v || "").toLowerCase().replace(/\s/g, "");
  const cur = currencyWords();
  t = t.replace(new RegExp(`^(${cur})`), "").replace(new RegExp(`(${cur})s?$`), "");
  const mult = /(jt|juta|m)$/.test(t) ? 1e6 : /(k|rb|ribu)$/.test(t) ? 1e3 : 1;
  t = t.replace(/(jt|juta|m|k|rb|ribu)$/, "");
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");      // 1.250.000 (Indonesian thousands)
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, ""); // 1,250.50
  else t = t.replace(",", ".");                                       // 1,5 → 1.5
  const n = Number(t) * mult;
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

const AMOUNT_PROMPT = (currency) => `You turn a typed money amount into a plain number. Currency: ${currency}.
Shorthand: k or rb or ribu = thousand, jt or juta = million, m = million.
In IDR, dots separate thousands (1.250.000 = 1250000) and a comma is a decimal point (1,5jt = 1500000).
Amounts can also be words, in English or Indonesian (dua puluh ribu = 20000, fifty = 50, setengah juta = 500000).
Answer ONLY with JSON like {"amount": 50000}. If it is not an amount, answer {"amount": null}.`;

/**
 * Read an amount the way you'd type it. Simple ones (45, 50k, 20rb, 1,5jt) are read directly;
 * anything else ("dua puluh ribu", "50 rebu", "1.5 jutaan") is read by Teto's AI.
 */
export async function readAmount(env, text, currency = currencies()[0].code) {
  const direct = parseAmount(text);
  if (direct) return direct;
  const raw = String(text ?? "").trim().slice(0, 60);
  if (!raw || !env || !aiOn(env)) return null;
  for (const model of modelsFor(env)) {
    try {
      const r = await runModel(env, model, {
        messages: [{ role: "system", content: AMOUNT_PROMPT(currency) }, { role: "user", content: raw }],
        max_tokens: 60, temperature: 0, timeoutMs: 8000,
      });
      const out = typeof r.output === "string" ? r.output : JSON.stringify(r.output);
      const m = out.match(/"amount"\s*:\s*("?)([\d.,]+)\1/) || out.match(/^\s*([\d.,]+)\s*$/);
      const n = m ? parseAmount(m[m.length - 1]) : null;
      if (n) return n;
      if (/"amount"\s*:\s*null/.test(out)) return null;
    } catch (e) {
      console.log(`AI amount with ${model} failed: ${e.message}`);
    }
  }
  return null;
}

/** E£1,234.50 or Rp 1.250.000 */
export function fmt(amount, currency) {
  const n = Number(amount) || 0, c = currencyOf(currency);
  const digits = Math.abs(n).toLocaleString(c.locale, { minimumFractionDigits: 0, maximumFractionDigits: c.decimals });
  return `${n < 0 ? "-" : ""}${c.symbol}${/[a-z.]$/i.test(c.symbol) ? " " : ""}${digits}`;
}

/** A clean entry from whatever the AI or a slash command gave. Returns { entry } or { error }. */
export function makeEntry(input, { date, defaultCurrency }) {
  const amount = parseAmount(input.amount);
  if (!amount) return { error: "I need an amount bigger than zero." };
  const item = String(input.item || "").trim().slice(0, 100);
  if (!item) return { error: "What was it for? I need a name for the entry." };
  const type = /^(income|earn|in|got|received)/i.test(String(input.kind || input.type || "")) ? "Income" : "Expense";
  return {
    entry: {
      item, amount, type,
      category: input.category ? matchCategory(input.category) : type === "Income" ? (matchCategory(item) === "Debt" ? "Debt" : "Other") : matchCategory(item),
      currency: matchCurrency(input.currency, defaultCurrency),
      date: /^\d{4}-\d{2}-\d{2}$/.test(input.date || "") ? input.date : date,
      notes: String(input.notes || input.note || "").trim().slice(0, 500),
    },
  };
}

/** The Notion "properties" for a new row. */
export function toProperties(e) {
  return {
    Item: { title: [{ text: { content: e.item } }] },
    Amount: { number: e.amount },
    Type: { select: { name: e.type } },
    Category: { select: { name: e.category } },
    Date: { date: { start: e.date } },
    ...(e.notes ? { Notes: { rich_text: [{ text: { content: e.notes } }] } } : {}),
  };
}

/** A Notion row → { id, item, amount, type, category, date }. */
export function fromPage(p) {
  const pr = p.properties || {};
  return {
    id: p.id,
    item: (pr.Item?.title || []).map((t) => t.plain_text ?? t.text?.content ?? "").join("") || "(no name)",
    amount: Number(pr.Amount?.number) || 0,
    type: pr.Type?.select?.name === "Income" ? "Income" : "Expense",
    category: pr.Category?.select?.name || "Other",
    date: pr.Date?.date?.start?.slice(0, 10) || "",
  };
}

/** Balance, this month's in/out, spending by category, and the latest entries. */
export function summarize(rows, date, currency) {
  const month = date.slice(0, 7);
  let balance = 0, income = 0, spent = 0;
  const cats = {};
  for (const r of rows) {
    const net = r.type === "Income" ? r.amount : -r.amount;
    balance += net;
    if (r.date.slice(0, 7) !== month) continue;
    if (r.type === "Income") income += r.amount;
    else { spent += r.amount; cats[r.category] = (cats[r.category] || 0) + r.amount; }
  }
  const round = (n) => Math.round(n * 100) / 100;
  const byCategory = Object.entries(cats).map(([name, amount]) => ({ name, amount: round(amount) })).sort((a, b) => b.amount - a.amount);
  const recent = [...rows].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const today = rows.filter((r) => r.date === date && r.type === "Expense").reduce((s, r) => s + r.amount, 0);
  return { currency, month, balance: round(balance), income: round(income), spent: round(spent), today: round(today), byCategory, recent, count: rows.length };
}

/** The money summary as plain text for Teto's chat facts. */
export function moneyText(s) {
  const f = (n) => fmt(n, s.currency);
  return `${s.currency}: balance ${f(s.balance)}; this month income ${f(s.income)}, spent ${f(s.spent)}` +
    (s.byCategory.length ? ` (${s.byCategory.slice(0, 4).map((c) => `${c.name} ${f(c.amount)}`).join(", ")})` : "") +
    `; spent today ${f(s.today)}.` +
    (s.recent.length ? ` Latest: ${s.recent.slice(0, 3).map((r) => `${r.date} ${r.type === "Income" ? "+" : "-"}${f(r.amount)} ${r.item}`).join("; ")}.` : "");
}

// ── Talking to Notion ────────────────────────────────────────────────────────
export const moneyOn = (env) => Boolean(env.NOTION_TOKEN && String(env.MONEY_ENABLED ?? "true") !== "false" && activeCurrencies(env).length);
export const defaultCurrency = (env) => matchCurrency(env.MONEY_DEFAULT_CURRENCY);
const sourceFor = (env, currency) => env[`NOTION_${currency}_SOURCE`] || null;
/** The currencies that have a database set up. */
export const activeCurrencies = (env) => currencies().map((c) => c.code).filter((c) => sourceFor(env, c));

export async function notion(env, path, { method = "GET", body, page = "money tracker's page" } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.NOTION_TOKEN}`, "Notion-Version": VERSION, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const text = await res.text();
    let msg = text.slice(0, 200);
    try { msg = JSON.parse(text).message || msg; } catch { /* keep the raw text */ }
    if (res.status === 401) msg = "Notion didn't accept the NOTION_TOKEN secret.";
    if (res.status === 404) msg = `Notion can't see that database. In Notion, open the ${page} > ⋯ > Connections and add your integration.`;
    throw new Error(`Notion ${res.status}: ${msg}`);
  }
  return res.json();
}

/** Add one row. Returns the Notion page id. */
export async function addEntry(env, e) {
  const source = sourceFor(env, e.currency);
  if (!source) throw new Error(`No Notion database is set for ${e.currency}.`);
  const page = await notion(env, "/pages", {
    method: "POST",
    body: { parent: { type: "data_source_id", data_source_id: source }, properties: toProperties(e) },
  });
  return page.id;
}

/** Move a row to Notion's trash (the Undo button). */
export const trashEntry = (env, pageId) => notion(env, `/pages/${pageId}`, { method: "PATCH", body: { in_trash: true } });

/** Every row of one currency (up to 2,000). */
export async function loadRows(env, currency) {
  const source = sourceFor(env, currency);
  if (!source) return [];
  const props = ["Item", "Amount", "Type", "Category", "Date"].map((p) => `filter_properties=${encodeURIComponent(p)}`).join("&");
  const rows = [];
  let cursor;
  for (let page = 0; page < 20; page++) {
    const r = await notion(env, `/data_sources/${source}/query?${props}`, {
      method: "POST", body: { page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) },
    });
    rows.push(...(r.results || []).filter((x) => x.object === "page").map(fromPage));
    if (!r.has_more || !r.next_cursor) break;
    cursor = r.next_cursor;
  }
  return rows;
}

/** Summaries for each currency (or just one). */
export async function moneyReport(env, date, only = null) {
  const list = only ? [only] : activeCurrencies(env);
  return Promise.all(list.map(async (c) => summarize(await loadRows(env, c), date, c)));
}
