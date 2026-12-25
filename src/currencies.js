// The currencies and categories of your money tracker, from Money and Categories in config.js.
// A currency only needs its code ("JPY"): the symbol and decimals are looked up. EGP and IDR come with extra words.

const KNOWN = {
  EGP: { name: "Egyptian pounds", symbol: "E£", decimals: 2, words: ["le", "l.e", "£", "pound", "guinea", "genih", "gneh", "egyptian"] },
  IDR: { name: "rupiah", symbol: "Rp", decimals: 0, locale: "id-ID", words: ["rp", "rupiah", "ribu", "rb", "k", "jt", "juta"] },
};
const DEFAULT_CODES = ["EGP", "IDR"];
export const DEFAULT_CATEGORIES = [
  "Food", "Cafe & Snacks", "Bills", "Study & Printing", "Debt",
  "Transport", "Shopping", "Travel", "Cash Withdrawal", "Other",
];

/** One line of the currencies array → everything the app needs, or null if the code isn't three letters. */
export function cleanCurrency(c) {
  const code = String((typeof c === "string" ? c : c?.code) || "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return null;
  const mine = typeof c === "object" ? c : {}, known = KNOWN[code] || {};
  const part = (display) => new Intl.NumberFormat("en-US", { style: "currency", currency: code, currencyDisplay: display });
  const words = [...(Array.isArray(mine.words) ? mine.words : []), ...(known.words || [])].map((w) => String(w).toLowerCase().trim()).filter(Boolean);
  const decimals = Number(mine.decimals ?? known.decimals ?? part("code").resolvedOptions().maximumFractionDigits);
  return {
    code,
    name: String(mine.name || known.name || part("name").formatToParts(2).find((p) => p.type === "currency")?.value || code),
    symbol: String(mine.symbol || known.symbol || part("narrowSymbol").formatToParts(1).find((p) => p.type === "currency")?.value || code).trim(),
    decimals: Number.isInteger(decimals) && decimals >= 0 && decimals <= 4 ? decimals : 2,
    locale: known.locale || "en-US",
    words: [...new Set(words)],
  };
}

let money, categoryList;
/** Use these currencies and categories from now on; anything missing or empty means the defaults. */
export function setMoney({ currencies: list, categories: cats } = {}) {
  const clean = (Array.isArray(list) ? list : []).map(cleanCurrency).filter(Boolean);
  money = clean.length ? clean.filter((c, i) => clean.findIndex((x) => x.code === c.code) === i) : DEFAULT_CODES.map(cleanCurrency);
  // Notion doesn't allow commas in a select, and "Other" has to exist: it's where unknown things go.
  const names = (Array.isArray(cats) ? cats : []).map((c) => String(c).replace(/,/g, "").trim()).filter(Boolean);
  categoryList = names.length ? [...new Set([...names.filter((n) => n !== "Other"), "Other"])] : DEFAULT_CATEGORIES;
}
setMoney();

export const currencies = () => money;
export const categories = () => categoryList;
export const currencyOf = (code) => money.find((c) => c.code === code) || cleanCurrency(code) || money[0];
