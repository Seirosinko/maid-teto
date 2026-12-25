// AI services you bring your own key for: the AI list in config.js. By the time it gets here, "key" is only the NAME of a
// secret (scripts/config.mjs splits them), never the key itself. Entries whose secret isn't set are skipped, and with none
// left Teto uses the free Cloudflare models. All but Claude speak OpenAI's "chat completions" format.
import { addSpend, checkBudget, spent } from "./claude.js";

export const PROVIDERS = {
  claude: { key: "ANTHROPIC_API_KEY" }, // goes through claude.js
  openai: { url: "https://api.openai.com/v1", key: "OPENAI_API_KEY" },
  gemini: { url: "https://generativelanguage.googleapis.com/v1beta/openai", key: "GEMINI_API_KEY" },
  groq: { url: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY" },
  openrouter: { url: "https://openrouter.ai/api/v1", key: "OPENROUTER_API_KEY" },
  deepseek: { url: "https://api.deepseek.com", key: "DEEPSEEK_API_KEY" },
  mistral: { url: "https://api.mistral.ai/v1", key: "MISTRAL_API_KEY" },
};

/** An address on this same PC, like Ollama's http://localhost:11434/v1. */
export const isLocal = (url) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?(\/[^\s@]*)?$/i.test(String(url || ""));

/**
 * The entries that can be used: known provider (or your own https address), a model, and a secret that is set.
 * An AI on this PC needs no key, but only works here (LOCAL, set in .dev.vars): Cloudflare can't reach your PC.
 */
export function readyApis(env) {
  const out = [];
  for (const a of Array.isArray(env.AI_APIS) ? env.AI_APIS : []) {
    const provider = String(a?.provider || "").toLowerCase(), known = PROVIDERS[provider], model = String(a?.model || "").trim();
    const url = String(a?.url || known?.url || "").replace(/\/+$/, ""), key = String(a?.key || known?.key || "");
    const skip = (why) => console.log(`AI "${provider || "?"}" skipped: ${why}`);
    if (!model) { skip("no model"); continue; }
    if (isLocal(url)) { if (env.LOCAL) out.push({ provider, model, url, key: env[key] ? key : "", pictures: a.pictures ?? false, price: null }); continue; }
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) { skip("\"key\" must be the name of a secret, like GEMINI_API_KEY, not the key itself"); continue; }
    if (provider !== "claude" && !/^https:\/\//.test(url)) { skip("unknown provider, and no \"url\" that starts with https://"); continue; }
    if (!env[key]) continue; // no key yet: the next one answers
    out.push({ provider, model, url, key, pictures: a.pictures ?? provider === "claude", price: a.price || null });
  }
  return out;
}

/** Ask one of them. Same answer shape as runClaude: { output, usage, cost }. */
export async function runApi(env, api, { messages, max_tokens = 300, timeoutMs = 20000 }) {
  const cap = await checkBudget(env);
  const room = max_tokens + 2048; // models that think first count that too
  const res = await fetch(`${api.url}/chat/completions`, {
    method: "POST",
    headers: { ...(api.key ? { Authorization: `Bearer ${env[api.key]}` } : {}), "Content-Type": "application/json" },
    // No temperature: some models refuse it. OpenAI's newer models want the other name for the limit.
    body: JSON.stringify({ model: api.model, messages, [api.provider === "openai" ? "max_completion_tokens" : "max_tokens"]: room }),
    signal: AbortSignal.timeout(api.price === null && isLocal(api.url) ? 120_000 : timeoutMs), // a PC is slower than a data center
    redirect: "manual", // never follow a redirect: your key would go along to another address
  });
  if (!res.ok) throw new Error(`${api.provider || api.url} said ${res.status}${res.status === 401 ? ` (check ${api.key})` : ""}`);
  const data = await res.json(), usage = data.usage || null;
  const cost = api.price ? ((usage?.prompt_tokens || 0) * (Number(api.price.in) || 0) + (usage?.completion_tokens || 0) * (Number(api.price.out) || 0)) / 1e6 : 0;
  spent.calls++; spent.input += usage?.prompt_tokens || 0; spent.output += usage?.completion_tokens || 0; spent.usd += cost;
  if (cap > 0) await addSpend(env, cost).catch((e) => console.log("couldn't save AI spending:", e.message));
  return { output: data.choices?.[0]?.message?.content ?? "", usage, cost };
}
