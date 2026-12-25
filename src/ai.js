// Lets Maid Teto write her own lines with Cloudflare Workers AI (free up to a daily limit).
// Her personality is in src/persona.js. If anything goes wrong, this returns null and
// the card uses a random line from LINES in src/messages.js instead.
import { PERSONA, ASK, ownRules } from "./persona.js";
import { loadMemory, styleRules } from "./memory.js";
import { isClaude, runClaude } from "./claude.js";
import { readyApis, runApi } from "./providers.js";

// v1.4: Claude Haiku 5.5 (paid, ~$0.0003 a message; passed Teto's exam 20/20 on 2026-12-13).
export const DEFAULT_MODEL = "claude-haiku-5-5";
// Free backups, in order, when Claude fails, has no key, or today's budget is used up:
// gpt-oss-120b (8/8 on 2026-12-11), then Llama 4 Scout (7/8, fastest).
export const DEFAULT_FALLBACK = "@cf/openai/gpt-oss-120b,@cf/meta/llama-4-scout-17b-16e-instruct";

/**
 * The models to try, in order. With the "apis" array: your own AIs that have a key, then the free ones.
 * Without it (the older flat settings): AI_MODEL, then AI_FALLBACK_MODEL (several, separated by commas).
 */
export const modelsFor = (env, main) => [...new Set([
  ...(env.AI_APIS ? [...(main ? [main] : []), ...readyApis(env).map((a) => a.model)] : [main || env.AI_MODEL || DEFAULT_MODEL]),
  ...String(env.AI_FALLBACK_MODEL || DEFAULT_FALLBACK).split(",").map((m) => m.trim()).filter(Boolean),
])];

/** Which message kinds get an AI-written line. */
export const aiKinds = new Set(Object.keys(ASK));

export const aiOn = (env) => Boolean(env.AI || env.ANTHROPIC_API_KEY || readyApis(env).length) && String(env.AI_ENABLED ?? "true") !== "false";

// Models that support Workers AI "JSON mode" (answers that must follow a shape).
const JSON_MODE = new Set([
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/meta/llama-3.1-8b-instruct", "@cf/meta/llama-3-8b-instruct",
]);
// Models that "think" before answering need more room to write.
const THINKERS = /gpt-oss|qwen3|qwq|nemotron|glm-4\.7|deepseek-r1|kimi/;

const stripThink = (t) => t.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^[\s\S]*?<\/think>/i, "").trim();

/** Different models answer in different shapes; this pulls out the text (or JSON object). */
export function readModelOutput(res) {
  if (res == null) return null;
  if (typeof res === "string") return stripThink(res);
  if (typeof res.response === "string") return stripThink(res.response);
  if (res.response && typeof res.response === "object") return res.response;
  const c = res.choices?.[0]?.message?.content;
  if (typeof c === "string") return stripThink(c);
  if (Array.isArray(res.output)) {
    for (const item of res.output) {
      const t = item?.type === "message" && item.content?.find((x) => typeof x?.text === "string")?.text;
      if (t) return stripThink(t);
    }
  }
  if (typeof res.output_text === "string") return stripThink(res.output_text);
  return null;
}

/**
 * Ask any model: one of your own AIs (providers.js), Claude, or a Workers AI text model. Tries JSON mode when asked and supported, then plain.
 * Returns { output, usage, ms, model } or throws the last error.
 */
export async function runModel(env, model, { messages, max_tokens = 300, temperature = 0.8, json = null, timeoutMs = 20000 }) {
  const api = readyApis(env).find((a) => a.model === model);
  if (api || isClaude(model)) {
    const t0 = Date.now();
    const r = api && api.provider !== "claude" ? await runApi(env, api, { messages, max_tokens, timeoutMs })
      : await runClaude(env, model, { messages, max_tokens, timeoutMs, ...(api ? { apiKey: env[api.key], price: api.price } : {}) });
    if (!String(r.output).trim()) throw new Error("empty answer");
    return { output: stripThink(r.output), usage: r.usage, cost: r.cost, ms: Date.now() - t0, model };
  }
  const room = THINKERS.test(model) ? Math.max(max_tokens * 4, 1500) : max_tokens;
  const base = { messages, max_tokens: room, temperature };
  const tries = [];
  if (json && JSON_MODE.has(model)) tries.push({ ...base, response_format: { type: "json_schema", json_schema: json } });
  tries.push(base);
  let last;
  for (const input of tries) {
    const t0 = Date.now();
    let timer;
    try {
      const res = await Promise.race([
        env.AI.run(model, input),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("took too long")), timeoutMs); }),
      ]);
      const output = readModelOutput(res);
      if (output == null || output === "") throw new Error("empty answer");
      return { output, usage: res?.usage || null, ms: Date.now() - t0, model };
    } catch (e) {
      last = e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw last;
}

/** Ask the AI for one line in Teto's voice. Gives up after `timeoutMs` and returns null. */
export async function aiLine(env, kind, data, { timeoutMs = 15000 } = {}) {
  if (!aiOn(env) || !aiKinds.has(kind)) return null;
  const style = styleRules(await loadMemory(env).catch(() => [])); // rules you taught her in /teto
  for (const model of modelsFor(env)) {
    try {
      const { output } = await runModel(env, model, {
        messages: [
          { role: "system", content: PERSONA + ownRules(env) + (style ? "\n\n" + style : "") },
          { role: "user", content: ASK[kind](data || {}) },
        ],
        max_tokens: 100, temperature: 0.9, timeoutMs,
      });
      const line = clean(typeof output === "string" ? output : output?.reply);
      if (line) return line;
    } catch (e) {
      console.log(`AI line for ${kind} with ${model} failed: ${e.message}`);
    }
  }
  return null;
}

// Words that only show up when she reads her own instructions out loud instead of talking to you.
const LEAK = /\b(drop(ping)? the (tsundere )?act|the act completely|tsundere|teasing|your master|in character|mention it by name|these rules)\b/i;

/** Tidy the AI's answer: one line, no quotes, no pings, not too long. A leaked-instructions line is thrown away. */
export function clean(text) {
  if (typeof text !== "string") return null;
  if (LEAK.test(text.split("\n").find((l) => l.trim()) || "")) return null; // her ready-made line is used instead
  let t = text.trim().split("\n").find((l) => l.trim()) || "";
  t = t.trim()
    .replace(/^(maid\s+)?teto\s*:\s*/i, "")
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .replace(/@(everyone|here)/gi, "$1")
    .replace(/<@[!&]?\d+>/g, "")
    .trim();
  return t ? t.slice(0, 300) : null;
}

/** Add Teto's AI line to the data (as `line`) when the AI is on; otherwise leave it as is. */
export async function withLine(env, kind, data, opts) {
  if (data?.line || !aiKinds.has(kind) || !aiOn(env)) return data;
  const line = await aiLine(env, kind, data, opts);
  if (line) await noteInChat(env, kind, data, line).catch((e) => console.log("chat note failed:", e.message));
  return line ? { ...data, line } : data;
}

// What happened, in the master's words, for things they did outside /teto (or her morning call).
// Saved into her /teto chat so she knows what she just said in other messages.
const EVENTS = {
  logged: (d) => `(I used /${d.type === "Income" ? "earn" : "spend"}: ${d.type === "Income" ? "income" : "expense"} ${d.amountText} for "${d.item}", category ${d.category}. It's saved in my money tracker.)`,
  money: () => "(I checked my money with /money.)",
  done: (d) => `(I ticked "${d.name}" as done.)`,
  alldone: () => "(I finished all my habits today.)",
  awake: (d) => `(I pressed "I'm awake" at ${d.time}.)`,
  morning: () => "(You sent my morning wake-up message.)",
  wakenag: () => "(I still hadn't woken up, so you called me again.)",
  custom: (d) => `(You reminded me: "${d.text}".)`,
};

/** Put a command's event and Teto's line into the /teto chat history (the same 10-message window). */
export async function noteInChat(env, kind, data, line) {
  if (!EVENTS[kind] || !env.HABITS) return;
  const history = (await env.HABITS.get("chat", "json")) || [];
  const kept = [...history, { role: "user", content: EVENTS[kind](data || {}) }, { role: "assistant", content: line }].slice(-10);
  await env.HABITS.put("chat", JSON.stringify(kept), { expirationTtl: 7 * 86400 });
}
