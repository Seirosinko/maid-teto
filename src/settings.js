// Your settings from config.js, which scripts/setup.mjs puts in wrangler.jsonc in groups: APP, TETO, DISCORD, AI_SETTINGS, MONEY, ...
// The rest of the code reads the older flat names (TIMEZONE, WAKE_NAGS, ...), so this turns the groups into those.
// The flat names still work by themselves: an older wrangler.jsonc of your own needs no changes.
import { setMoney } from "./currencies.js";

const isGroup = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
/** true / "true" / missing count as on; false / "false" as off. */
const on = (x) => String(x ?? true) !== "false";
const list = (x) => (Array.isArray(x) ? x : x ? [x] : []);

/** The settings groups as flat names. Anything you leave out keeps its default. */
export function flatSettings(env) {
  const out = {};
  const put = (name, value) => { if (value !== undefined && value !== null) out[name] = String(value); };
  const { APP: app, AI_SETTINGS: ai, MONEY: money, READING: reading, REMINDERS: rem, WAKE_UP: wake, MEMORY: mem, TETO: teto, DISCORD: dc } = env;
  if (isGroup(app)) { put("APP_URL", app.url); put("TIMEZONE", app.timezone); put("OWNER_NAME", app.yourName); }
  if (isGroup(teto)) { put("TETO_LANGUAGE", teto.language); out.TETO_RULES = list(teto.extraRules); }
  if (isGroup(dc)) {
    put("DISCORD_MENTION", dc.ping);
    put("DISCORD_PRIVATE_MONEY", dc.privateMoney);
    put("DISCORD_PRIVATE_CHAT", dc.privateChat);
  }
  if (isGroup(ai)) {
    put("AI_ENABLED", on(ai.enabled));
    out.AI_APIS = list(ai.apis).filter(isGroup);
    if (list(ai.freeModels).length) put("AI_FALLBACK_MODEL", list(ai.freeModels).join(","));
    put("CLAUDE_DAILY_CAP_USD", ai.dailyLimitUSD);
    put("CLAUDE_EFFORT", ai.effort);
  }
  if (isGroup(money)) {
    put("MONEY_ENABLED", on(money.enabled));
    put("MONEY_DEFAULT_CURRENCY", money.default);
    for (const c of list(money.currencies)) if (c?.code) put(`NOTION_${String(c.code).toUpperCase()}_SOURCE`, c.notion);
  }
  if (isGroup(reading)) put("NOTION_READING_SOURCE", on(reading.enabled) ? reading.notion : "");
  if (isGroup(rem)) {
    put("DISCORD_MENTION", rem.ping);
    put("NOTIFY_ON_DONE", rem.messageWhenDone);
    put("SNOOZE_MINUTES", rem.snoozeMinutes);
    put("NAG_AFTER_MINUTES", rem.nagAfterMinutes);
    put("ANYTIME_NUDGE_TIME", rem.anytimeNudge);
    if (isGroup(rem.summary)) {
      put("SUMMARY_EVERY_HOURS", on(rem.summary.enabled) ? rem.summary.everyHours ?? 3 : "");
      put("SUMMARY_START", rem.summary.from);
      put("SUMMARY_END", rem.summary.to);
    }
  }
  if (isGroup(wake)) {
    put("WAKE_TIME", on(wake.enabled) ? wake.time : "");
    if (Array.isArray(wake.nagMinutes)) put("WAKE_NAGS", wake.nagMinutes.join(","));
  }
  if (isGroup(mem)) {
    put("DREAM_TIME", on(mem.dream) ? mem.dreamTime : "");
    put("MEMORY_FORGET_DAYS", mem.forgetAfterDays);
    put("LORE_PAGE", mem.wikipediaPage);
  }
  return out;
}

/** Every key the app can use. */
const isKey = (name) => /^(APP_PASSWORD|NOTION_TOKEN|DISCORD_(WEBHOOK_URL|APP_ID|PUBLIC_KEY|BOT_TOKEN|CHANNEL_ID|USER_ID)|\w+_API_KEY|AI_KEY_\d+)$/.test(name);

/** What the app should use everywhere: storage and secrets as they are, settings by their flat names. */
export function withSettings(env) {
  setMoney(isGroup(env.MONEY) ? env.MONEY : {});
  const all = { ...env, ...flatSettings(env) };
  // Keys you emptied in config.js are ignored, even while Cloudflare still has the old ones.
  if (Array.isArray(env.KEYS_IN_USE)) for (const name of Object.keys(all)) if (isKey(name) && !env.KEYS_IN_USE.includes(name)) delete all[name];
  return all;
}
