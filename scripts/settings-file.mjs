// Reads wrangler.jsonc for the scripts (JSON with comments), and changes one value without touching the rest.
import { readFileSync } from "node:fs";
import { flatSettings } from "../src/settings.js";
import { setMoney } from "../src/currencies.js";

/** JSON with // and /* comments and extra commas → an object. Text in quotes is left alone. */
export function parseJsonc(text) {
  const bare = text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, quoted) => quoted || "");
  return JSON.parse(bare.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, quoted) => quoted || ""));
}

/** Your settings by their flat names, and your currencies switched on. `null` when there's no wrangler.jsonc. */
export function loadSettings(file = "wrangler.jsonc") {
  let text;
  try { text = readFileSync(file, "utf8"); } catch { return null; }
  const vars = parseJsonc(text).vars || {};
  setMoney(vars.MONEY);
  return { ...vars, ...flatSettings(vars) };
}

/** The key of the first Claude in your AI list (or the older ANTHROPIC_API_KEY), for the tests that only use Claude. */
export const claudeKey = (settings) => process.env[(settings?.AI_APIS || []).find((a) => a.provider === "claude" && process.env[a.key || "ANTHROPIC_API_KEY"])?.key || "ANTHROPIC_API_KEY"];
