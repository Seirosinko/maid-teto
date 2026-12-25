// Claude (Anthropic API) as a model for Teto, next to the free Cloudflare models.
// Needs the secret ANTHROPIC_API_KEY. Model ids start with "claude-", e.g. "claude-haiku-5-5".
import Anthropic from "@anthropic-ai/sdk";
import { localNow } from "./habits.js";

export const isClaude = (model) => /^claude-/.test(String(model || ""));

// Price of Claude Haiku 5.5 in US dollars per million tokens (prompts up to 100K tokens).
export const PRICE = { "claude-haiku-5-5": { in: 0.10, out: 0.50 } };

/** Running total for this run (used by the test script to show what it cost). */
export const spent = { calls: 0, input: 0, output: 0, usd: 0 };

// ── Daily spending cap ──────────────────────────────────────────────────────
// What Claude cost today is kept in KV ("claude-spend:YYYY-MM-DD", in dollars). Once it reaches
// CLAUDE_DAILY_CAP_USD, Claude is skipped until tomorrow and the free Cloudflare models answer instead.
const spendKey = (env) => `claude-spend:${localNow(env.TIMEZONE || "UTC").date}`;
export const dailyCap = (env) => Number(env.CLAUDE_DAILY_CAP_USD ?? "0.04");

/** Dollars spent on Claude today (0 when there's no KV, e.g. in the PC test). */
export async function spentToday(env) {
  if (!env.HABITS) return 0;
  return Number(await env.HABITS.get(spendKey(env))) || 0;
}

export async function addSpend(env, usd) {
  if (!env.HABITS || !usd) return;
  const total = (await spentToday(env)) + usd;
  await env.HABITS.put(spendKey(env), String(Math.round(total * 1e6) / 1e6), { expirationTtl: 3 * 86400 });
}

/** Throws when today's budget is used up; otherwise gives the cap. The budget is shared by every AI with a known price. */
export async function checkBudget(env) {
  const cap = dailyCap(env);
  if (cap > 0 && (await spentToday(env)) >= cap) throw new Error(`today's AI budget ($${cap}) is used up`);
  return cap;
}

/** What one answer cost, in US dollars: with your own `price` from config.js, or the built-in one (0 if we know neither). */
export function costOf(model, usage, price) {
  const own = price && { in: Number(price.in) || 0, out: Number(price.out) || 0 };
  const p = own || PRICE[model];
  if (!p || !usage) return 0;
  const input = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) * 1.25 + (usage.cache_read_input_tokens || 0) * 0.1;
  return (input * p.in + (usage.output_tokens || 0) * p.out) / 1e6;
}

/** A picture as Teto's code holds it ("data:image/png;base64,....") in Claude's shape. */
function imageBlock(url) {
  const m = String(url).match(/^data:(image\/[a-z]+);base64,(.+)$/);
  return m ? { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } } : { type: "image", source: { type: "url", url } };
}

/** Turn Teto's chat messages (OpenAI style) into Claude's: system text apart, pictures as image blocks. */
export function toClaude(messages) {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const rest = [];
  for (const m of messages.filter((x) => x.role !== "system")) {
    const content = Array.isArray(m.content)
      ? m.content.map((p) => (p.type === "image_url" ? imageBlock(p.image_url?.url) : { type: "text", text: String(p.text ?? "") }))
      : String(m.content ?? "");
    const last = rest[rest.length - 1];
    // Claude wants user and assistant turns to take turns; join two in a row.
    if (last && last.role === m.role && typeof last.content === "string" && typeof content === "string") last.content += "\n" + content;
    else rest.push({ role: m.role === "assistant" ? "assistant" : "user", content });
  }
  // The conversation must end with the user (an assistant turn at the end isn't allowed on Haiku 5.5).
  if (rest.length && rest[rest.length - 1].role === "assistant") rest.push({ role: "user", content: "(continue)" });
  return { system, messages: rest };
}

/**
 * Ask Claude. `max_tokens` is the room for her answer; thinking gets extra room on top.
 * Haiku 5.5 doesn't accept temperature, so it isn't sent. Returns { output, usage, cost }.
 */
export async function runClaude(env, model, { messages, max_tokens = 300, timeoutMs = 20000, effort, apiKey = env.ANTHROPIC_API_KEY, price, fetch: fetchFn }) {
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");
  await checkBudget(env);
  const client = new Anthropic({ apiKey, maxRetries: 1, timeout: timeoutMs, ...(fetchFn ? { fetch: fetchFn } : {}) });
  const { system, messages: msgs } = toClaude(messages);
  // Her rules are long and the same in every chat; only the FACTS at the end change. Marking the rules lets Claude reuse
  // them for 5 minutes at a tenth of the price ("prompt caching"), so your daily limit lasts longer.
  const at = system.lastIndexOf("\n\nFACTS:\n");
  const parts = at > 3000 ? [{ type: "text", text: system.slice(0, at), cache_control: { type: "ephemeral" } }, { type: "text", text: system.slice(at) }] : system;
  const res = await client.messages.create({
    model,
    max_tokens: max_tokens + 2048, // thinking counts toward max_tokens (deep questions need more)
    ...(system ? { system: parts } : {}),
    messages: msgs,
    output_config: { effort: effort || env.CLAUDE_EFFORT || "low" },
  });
  const cost = costOf(model, res.usage, price);
  spent.calls++; spent.input += res.usage?.input_tokens || 0; spent.output += res.usage?.output_tokens || 0; spent.usd += cost;
  await addSpend(env, cost).catch((e) => console.log("couldn't save Claude spending:", e.message));
  if (res.stop_reason === "refusal") throw new Error("Claude declined to answer");
  // Read the answer by block type: thinking blocks can come first.
  const text = (res.content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  if (!text) throw new Error(`empty answer (stop: ${res.stop_reason})`);
  return { output: text, usage: res.usage, cost };
}
