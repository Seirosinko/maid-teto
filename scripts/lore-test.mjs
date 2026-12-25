// Asks Teto about herself with her Wikipedia lore, on Claude, straight from your PC (Teto online doesn't change).
// Run with:  npm run lore-test     (about half a US cent)
import { writeFileSync } from "node:fs";
import { chat } from "../src/chat.js";
import { spent } from "../src/claude.js";
import { loadSettings, claudeKey } from "./settings-file.mjs";

const key = claudeKey(loadSettings());
if (!key) { console.error("This test needs a claude line with a key in AI in config.js."); process.exit(1); }
const kv = new Map();
const env = {
  ANTHROPIC_API_KEY: key, AI_ENABLED: "true", AI_MODEL: "claude-haiku-5-5", AI_FALLBACK_MODEL: "claude-haiku-5-5",
  HABITS: { get: async (k, t) => (kv.has(k) ? (t === "json" ? JSON.parse(kv.get(k)) : kv.get(k)) : null), put: async (k, v) => kv.set(k, v) },
};
const state = { habits: [{ id: "s", name: "Study 1 hour", time: "19:00", created: "2026-12-09" }], done: {} };
const now = { date: "2026-12-14", minutes: 20 * 60 };
const questions = [
  "who are you?",
  "how old are you?",
  "who created you?",
  "are you a character or a program?",
  "what's your favorite food?",
  "i listened to your song machine love today",
  "i drew you today, red drills and all",
];
let md = `# Teto lore test (${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC)\n\n`;
for (const q of questions) {
  const r = await chat(env, state, now, q, { tz: "UTC", clock: () => "20:00", fresh: true });
  console.log(`\n> ${q}\n${r.reply}`);
  md += `**> ${q}**\n\n${r.reply}\n\n`;
}
const lore = JSON.parse(kv.get("lore") || "null");
md += `---\nWikipedia text she read: ${lore ? `${lore.text.length} characters from "${lore.title}"` : "NONE (fetch failed)"}.\n`;
md += `Cost: about $${spent.usd.toFixed(4)} (${spent.calls} calls).\n`;
writeFileSync("lore-test-results.md", md);
console.log(`\n${lore ? `Read ${lore.text.length} chars of Wikipedia.` : "Wikipedia fetch FAILED."} Cost about $${spent.usd.toFixed(4)}. Saved lore-test-results.md`);
