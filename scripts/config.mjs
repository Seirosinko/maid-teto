// Reads config.js, checks it, and splits it in two: settings (not secret) and keys (secret).
// Used by setup.mjs and deploy.mjs. The app itself never reads config.js, so your keys can't end up in its code.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PROVIDERS, isLocal } from "../src/providers.js";
import { cleanCurrency } from "../src/currencies.js";

export const CONFIG = "config.js";
const isObject = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const zoneOk = (tz) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } };
const myZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** The filled-in config.js as an object, or an Error with a message for people. */
export async function readConfig(file = CONFIG) {
  try { return await import(pathToFileURL(resolve(file)).href); } catch (e) {
    const line = spawnSync(process.execPath, ["--check", resolve(file)], { encoding: "utf8" }).stderr?.match(/\.js:(\d+)/)?.[1]; // Node only tells the line this way
    throw new Error(`config.js has a typing mistake${line ? ` around line ${line}` : ""}: ${e.message}\nCheck for a missing comma, quote or bracket there. config.example.js shows how it should look.`);
  }
}

/**
 * config.js → { settings, secrets, problems }.
 * settings: the groups src/settings.js reads. secrets: { NAME: value }. problems: what to fix, in plain words.
 * Messages never contain a key, only where it is.
 */
export function convert(c) {
  const problems = [], bad = (why) => problems.push(why);
  const group = (name) => { if (c[name] !== undefined && !isObject(c[name])) bad(`${name} should be a group: { ... }`); return isObject(c[name]) ? c[name] : {}; };
  const list = (name, x = c[name]) => { if (x !== undefined && !Array.isArray(x)) bad(`${name} should be a list: [ ... ]`); return Array.isArray(x) ? x : []; };
  const word = (v) => (v === undefined || v === null ? "" : String(v).trim());
  const time = (where, v) => { const t = word(v); if (t && !TIME.test(t)) bad(`${where} should be a time like "07:30"`); return t; };
  const number = (where, v, min = 0) => { if (v !== undefined && !(Number(v) >= min && word(v) !== "")) bad(`${where} should be a number${min ? `, ${min} or more` : ""}`); return v; };
  const onOff = (where, v) => { if (v !== undefined && typeof v !== "boolean") bad(`${where} should be true or false, without quotes`); return v; };
  const oneOf = (where, v, options) => { if (v !== undefined && !options.includes(v)) bad(`${where} should be one of: ${options.map((o) => `"${o}"`).join(", ")}`); return v; };

  const app = group("App"), dc = group("Discord"), teto = group("Teto"), wake = group("WakeUp"), rem = group("Reminders"), sum = group("Summary"), mem = group("Memory");
  const secrets = {};
  const secret = (name, where, value, shape, hint) => {
    const v = word(value);
    if (!v) return;
    if (/[\r\n]/.test(v)) bad(`${where} has a line break in it`);
    else if (shape && !shape.test(v)) bad(`${where} doesn't look right: ${hint}`);
    secrets[name] = v;
  };

  // ── App ──
  const name = word(app.name) || "maid-teto";
  if (!/^[a-z0-9]([a-z0-9-]{0,52}[a-z0-9])?$/.test(name)) bad("App.name can only have small letters, numbers and - (54 at most)");
  if (!word(app.passcode)) bad("App.passcode is empty. Make one up, 8 characters or more");
  if (/^\s|\s$/.test(String(app.passcode ?? ""))) bad("App.passcode starts or ends with a space");
  secret("APP_PASSWORD", "App.passcode", app.passcode);
  const zone = word(app.timezone) || myZone();
  if (!zoneOk(zone)) bad(`App.timezone "${zone}" doesn't exist. Use one like "Asia/Jakarta" or "Europe/Berlin"`);
  const url = word(app.url).replace(/\/+$/, "");
  if (url && !/^https:\/\/[^\s/]+$/.test(url)) bad("App.url should look like https://maid-teto.<you>.workers.dev, without anything after it");
  const storageId = word(app.storageId);
  if (storageId && !/^[0-9a-f]{32}$/i.test(storageId)) bad("App.storageId should be 32 letters and numbers, or \"\" to let npm run deploy make it");

  // ── Discord ──
  secret("DISCORD_WEBHOOK_URL", "Discord.webhookLink", dc.webhookLink, /^https:\/\/([a-z]+\.)?discord(app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/, "it starts with https://discord.com/api/webhooks/");
  secret("DISCORD_APP_ID", "Discord.appId", dc.appId, /^\d{15,22}$/, "it is only numbers, in quotes");
  secret("DISCORD_PUBLIC_KEY", "Discord.publicKey", dc.publicKey, /^[0-9a-f]{64}$/i, "it is 64 letters and numbers");
  secret("DISCORD_BOT_TOKEN", "Discord.botToken", dc.botToken, /^\S{50,}$/, "it's the long text from Bot > Reset Token");
  secret("DISCORD_CHANNEL_ID", "Discord.channelId", dc.channelId, /^\d{15,22}$/, "it is only numbers, in quotes");
  secret("DISCORD_USER_ID", "Discord.userId", dc.userId, /^\d{15,22}$/, "it is only numbers, in quotes (not your username)");
  for (const k of ["appId", "channelId", "userId"]) if (typeof dc[k] === "number") bad(`Discord.${k} needs quotes around it, or the last digits change`);
  for (const [k, name] of [["appId", "DISCORD_APP_ID"], ["publicKey", "DISCORD_PUBLIC_KEY"], ["channelId", "DISCORD_CHANNEL_ID"]]) {
    if (secrets.DISCORD_BOT_TOKEN && !secrets[name]) bad(`Discord.${k} is empty. A bot needs it (README, step 3)`);
  }
  if (secrets.DISCORD_BOT_TOKEN && !secrets.DISCORD_USER_ID) bad("Discord.userId is empty. The bot only listens to this person, so without it she ignores everyone, also you");

  // ── AI: each key gets its own secret, and the settings only know that secret's name ──
  const apis = [];
  list("AI").forEach((a, i) => {
    const where = `AI line ${i + 1}`;
    if (!isObject(a)) return bad(`${where} should look like { provider: "...", model: "...", key: "..." }`);
    const provider = word(a.provider).toLowerCase(), model = word(a.model), key = word(a.key), link = word(a.url).replace(/\/+$/, "");
    const local = isLocal(link);
    if (!key && !local) return; // no key: skipped
    if (!provider) bad(`${where} has no provider`);
    if (!model) return bad(`${where} (${provider}) has a key but no model`);
    if (/^@cf\//.test(model)) bad(`${where}: models that start with @cf/ go in FreeAI`);
    if (!PROVIDERS[provider] && !link) bad(`${where}: I don't know "${provider}". Check the spelling, or add its url`);
    if (link && !local && !/^https:\/\//.test(link)) bad(`${where}: url should start with https:// (only an AI on this PC may use http://localhost)`);
    const id = key ? `AI_KEY_${i + 1}` : "";
    if (key) secret(id, `${where}: key`, key, /^\S+$/, "a key has no spaces");
    apis.push({ provider, model, ...(id ? { key: id } : {}), ...(link ? { url: link } : {}), pictures: a.pictures === true, ...(isObject(a.price) ? { price: { in: Number(a.price.in) || 0, out: Number(a.price.out) || 0 } } : {}) });
  });
  if (new Set(apis.map((a) => a.model)).size !== apis.length) bad("AI has the same model twice. Remove one of them");
  const free = list("FreeAI").map(word).filter(Boolean);
  for (const m of free) if (!/^@(cf|hf)\//.test(m)) bad(`FreeAI only takes Cloudflare's own models (@cf/...). Put "${m}" in AI instead`);

  // ── Notion ──
  secret("NOTION_TOKEN", "notionToken", c.notionToken, /^(ntn_|secret_)\w+$/, "it starts with ntn_");
  const currencies = [];
  for (const m of list("Money")) {
    const clean = cleanCurrency(m);
    if (!clean) { bad(`Money: every line needs a code of three letters, like { code: "USD", notion: "" }`); continue; }
    if (currencies.some((x) => x.code === clean.code)) bad(`Money has ${clean.code} twice`);
    currencies.push(isObject(m) ? { ...m, code: clean.code, notion: word(m.notion) } : { code: clean.code, notion: "" });
  }
  const money = word(c.defaultCurrency).toUpperCase();
  if (money && currencies.length && !currencies.some((x) => x.code === money)) bad(`defaultCurrency "${money}" isn't in Money`);

  const nags = list("WakeUp.nagMinutes", wake.nagMinutes);
  if (nags.some((n) => !(Number(n) > 0))) bad("WakeUp.nagMinutes should only have numbers above 0");

  const settings = {
    APP: { url, timezone: zone, yourName: word(app.yourName).slice(0, 40) },
    TETO: { language: word(teto.language), extraRules: list("Teto.extraRules", teto.extraRules).map(word).filter(Boolean) },
    DISCORD: { ping: oneOf("Discord.ping", dc.ping, ["me", "everyone", "none"]), privateMoney: onOff("Discord.privateMoney", dc.privateMoney), privateChat: onOff("Discord.privateChat", dc.privateChat) },
    AI_SETTINGS: { enabled: onOff("useAI", c.useAI), apis, freeModels: free, dailyLimitUSD: number("dailyLimit", c.dailyLimit), effort: oneOf("thinking", c.thinking, ["low", "medium", "high"]) },
    MONEY: { enabled: onOff("useMoney", c.useMoney), default: money || undefined, currencies, categories: list("Categories").map(word).filter(Boolean) },
    READING: { enabled: onOff("useReading", c.useReading), notion: word(c.readingNotion) },
    REMINDERS: {
      messageWhenDone: onOff("Discord.messageWhenDone", dc.messageWhenDone), snoozeMinutes: number("Reminders.snoozeMinutes", rem.snoozeMinutes, 1),
      nagAfterMinutes: number("Reminders.nagAfterMinutes", rem.nagAfterMinutes), anytimeNudge: time("Reminders.anytimeNudge", rem.anytimeNudge),
      summary: { enabled: onOff("Summary.enabled", sum.enabled), everyHours: number("Summary.everyHours", sum.everyHours, 1), from: time("Summary.from", sum.from) || undefined, to: time("Summary.to", sum.to) || undefined },
    },
    WAKE_UP: { enabled: onOff("WakeUp.enabled", wake.enabled), time: time("WakeUp.time", wake.time) || "07:00", ...(wake.nagMinutes ? { nagMinutes: nags.map(Number) } : {}) },
    MEMORY: { dream: onOff("Memory.dream", mem.dream), dreamTime: time("Memory.dreamTime", mem.dreamTime) || "03:00", forgetAfterDays: number("Memory.forgetAfterDays", mem.forgetAfterDays, 1), wikipediaPage: teto.wikipediaPage === undefined ? undefined : word(teto.wikipediaPage) },
    // The names (not the values) of the keys in use. A key you empty in config.js stops working right away, even if Cloudflare still has it.
    KEYS_IN_USE: Object.keys(secrets),
  };
  return { name, storageId, settings, secrets, problems };
}

// ── Filling in a value by itself (address, storage, Notion ids) ──────────────
const quoted = `(["'])((?:(?!\\2).)*)\\2`;
const placeOf = (where) => ({
  app: (key) => new RegExp(`(export const App\\s*=\\s*\\{[^}]*?\\b${key}\\s*:\\s*)${quoted}`),
  money: (code) => new RegExp(`(\\bcode\\s*:\\s*["']${code}["'][^{}]*?\\bnotion\\s*:\\s*)${quoted}`, "i"),
  own: (key) => new RegExp(`(export const ${key}\\s*=\\s*)${quoted}`),
}[where[0]](where[1]));
/** The line it's on, skipping examples inside comments. */
function find(text, where) {
  const place = placeOf(where);
  return [...text.matchAll(new RegExp(place.source, place.flags + "g"))].find((m) => !text.slice(text.lastIndexOf("\n", m.index) + 1, m.index).includes("//"));
}
/** The value there now ("" = empty), or null if config.js has no such line. */
export const getValue = (text, where) => find(text, where)?.[3] ?? null;
/** The same text with that value filled in. Your comments and everything else stay as they are. */
export function setValue(text, where, value) {
  const m = find(text, where);
  return m ? text.slice(0, m.index) + m[1] + m[2] + value + m[2] + text.slice(m.index + m[0].length) : text;
}
export function saveValue(where, value, file = CONFIG) {
  const text = readFileSync(file, "utf8");
  if (getValue(text, where) === null) return false;
  writeFileSync(file, setValue(text, where, value));
  return true;
}
export const hasConfig = () => existsSync(CONFIG);
