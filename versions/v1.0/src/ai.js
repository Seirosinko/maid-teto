// Lets Maid Teto write her own lines with Cloudflare Workers AI (free up to a daily limit).
// Her personality is in src/persona.js. If anything goes wrong, this returns null and
// the card uses a random line from LINES in src/messages.js instead.
import { PERSONA, ASK } from "./persona.js";

const DEFAULT_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

/** Which message kinds get an AI-written line. */
export const aiKinds = new Set(Object.keys(ASK));

export const aiOn = (env) => Boolean(env.AI) && String(env.AI_ENABLED ?? "true") !== "false";

/** Ask the AI for one line in Teto's voice. Gives up after `timeoutMs` and returns null. */
export async function aiLine(env, kind, data, { timeoutMs = 8000 } = {}) {
  if (!aiOn(env) || !aiKinds.has(kind)) return null;
  let timer;
  try {
    const run = env.AI.run(env.AI_MODEL || DEFAULT_MODEL, {
      messages: [
        { role: "system", content: PERSONA },
        { role: "user", content: ASK[kind](data || {}) },
      ],
      max_tokens: 80,
      temperature: 0.9,
    });
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("took too long")), timeoutMs); });
    const out = await Promise.race([run, timeout]);
    return clean(out?.response);
  } catch (e) {
    console.log(`AI line for ${kind} failed: ${e.message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Tidy the AI's answer: one line, no quotes, no pings, not too long. */
export function clean(text) {
  if (typeof text !== "string") return null;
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
  return line ? { ...data, line } : data;
}
