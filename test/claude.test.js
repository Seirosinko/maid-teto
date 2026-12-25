import { test } from "node:test";
import assert from "node:assert/strict";
import { toClaude, runClaude, costOf, isClaude } from "../src/claude.js";
import { withImage } from "../src/vision.js";

test("Teto's messages become Claude's shape", () => {
  const { system, messages } = toClaude([
    { role: "system", content: "You are Teto." },
    { role: "user", content: "hi" },
    { role: "user", content: "again" },
    { role: "assistant", content: "hmph" },
    { role: "user", content: withImage("look", "data:image/png;base64,AAAA") },
  ]);
  assert.equal(system, "You are Teto.");
  assert.deepEqual(messages[0], { role: "user", content: "hi\nagain" });
  assert.deepEqual(messages[2].content[1], { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } });
  assert.equal(toClaude([{ role: "user", content: "a" }, { role: "assistant", content: "b" }]).messages.at(-1).role, "user");
});

test("cost of Haiku 5.5", () => {
  assert.equal(isClaude("claude-haiku-5-5"), true);
  assert.equal(isClaude("@cf/openai/gpt-oss-120b"), false);
  assert.ok(Math.abs(costOf("claude-haiku-5-5", { input_tokens: 1e6, output_tokens: 1e6 }) - 0.6) < 1e-9);
});

test("another Claude model counts with the price from config.js", async () => {
  const usage = { input_tokens: 1e6, output_tokens: 1e5 };
  assert.equal(costOf("claude-other", usage), 0);
  assert.equal(costOf("claude-other", usage, { in: 3, out: 15 }), 4.5);
  const kv = new Map(), env = { K: "x", AI_APIS: [{ provider: "claude", model: "claude-other", key: "K", price: { in: 3, out: 15 } }],
    HABITS: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } } };
  const real = globalThis.fetch;
  globalThis.fetch = fakeFetch({ content: [{ type: "text", text: "hi" }], usage }, []);
  try {
    await runModel(env, "claude-other", { messages: [{ role: "user", content: "x" }] });
    assert.equal(await spentToday(env), 4.5);
    await assert.rejects(runModel(env, "claude-other", { messages: [{ role: "user", content: "x" }] }), /budget/);
  } finally { globalThis.fetch = real; }
});

const fakeFetch = (reply, seen) => async (url, init) => {
  seen.push({ url: String(url), body: JSON.parse(init.body), headers: init.headers });
  return new Response(JSON.stringify(reply), { status: 200, headers: { "content-type": "application/json" } });
};

test("asks Claude the Haiku 5.5 way and reads the text after thinking", async () => {
  const seen = [];
  const r = await runClaude({ ANTHROPIC_API_KEY: "test" }, "claude-haiku-5-5", {
    messages: [{ role: "system", content: "Be Teto." }, { role: "user", content: "hi" }], max_tokens: 100,
    fetch: fakeFetch({ id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "end_turn",
      content: [{ type: "thinking", thinking: "", signature: "x" }, { type: "text", text: "hmph, hi." }],
      usage: { input_tokens: 1000, output_tokens: 100 } }, seen),
  });
  assert.equal(r.output, "hmph, hi.");
  assert.ok(seen[0].url.endsWith("/v1/messages"));
  const body = seen[0].body;
  assert.equal(body.model, "claude-haiku-5-5");
  assert.equal(body.system, "Be Teto.");
  assert.equal(body.temperature, undefined); // Haiku 5.5 rejects temperature
  assert.deepEqual(body.output_config, { effort: "low" });
  assert.equal(body.max_tokens, 2148);
  assert.ok(Math.abs(r.cost - 0.00015) < 1e-9);
});

test("a refusal or missing key is an error (so the backup model takes over)", async () => {
  await assert.rejects(runClaude({}, "claude-haiku-5-5", { messages: [{ role: "user", content: "x" }] }), /ANTHROPIC_API_KEY/);
  await assert.rejects(runClaude({ ANTHROPIC_API_KEY: "t" }, "claude-haiku-5-5", {
    messages: [{ role: "user", content: "x" }],
    fetch: fakeFetch({ id: "m", type: "message", role: "assistant", stop_reason: "refusal", content: [], usage: { input_tokens: 1, output_tokens: 0 } }, []),
  }), /declined/);
});

import { modelsFor, runModel } from "../src/ai.js";
import { spentToday, dailyCap } from "../src/claude.js";
import { chat } from "../src/chat.js";

test("Haiku first, then the free models", () => {
  assert.deepEqual(modelsFor({}), ["claude-haiku-5-5", "@cf/openai/gpt-oss-120b", "@cf/meta/llama-4-scout-17b-16e-instruct"]);
  assert.deepEqual(modelsFor({ AI_MODEL: "@cf/openai/gpt-oss-120b", AI_FALLBACK_MODEL: "@cf/openai/gpt-oss-120b, x" }), ["@cf/openai/gpt-oss-120b", "x"]);
});

const kvEnv = (extra = {}) => {
  const kv = new Map();
  return { kv, env: { TIMEZONE: "Europe/Helsinki", ANTHROPIC_API_KEY: "t", HABITS: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => kv.set(k, v) }, ...extra } };
};
const okReply = (usage) => fakeFetch({ id: "m", type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: "hmph." }], usage }, []);

test("spending is added up per day and the cap stops Claude", async () => {
  const { env } = kvEnv({ CLAUDE_DAILY_CAP_USD: "0.0002" });
  assert.equal(dailyCap({}), 0.04);
  await runClaude(env, "claude-haiku-5-5", { messages: [{ role: "user", content: "x" }], fetch: okReply({ input_tokens: 1000, output_tokens: 100 }) });
  assert.ok(Math.abs((await spentToday(env)) - 0.00015) < 1e-9);
  await runClaude(env, "claude-haiku-5-5", { messages: [{ role: "user", content: "x" }], fetch: okReply({ input_tokens: 1000, output_tokens: 100 }) });
  await assert.rejects(runClaude(env, "claude-haiku-5-5", { messages: [{ role: "user", content: "x" }], fetch: okReply({}) }), /budget/);
});

test("when the budget is used up, the free model answers the chat", async () => {
  const { env, kv } = kvEnv({ AI_ENABLED: "true", CLAUDE_DAILY_CAP_USD: "0.01",
    AI: { run: async (model) => ({ response: `{"reply":"free ${model}","actions":[]}` }) } });
  // Set today's spending (Oslo date) way over the cap.
  const { localNow } = await import("../src/habits.js");
  kv.set(`claude-spend:${localNow("Europe/Helsinki").date}`, "1");
  const r = await chat(env, { habits: [], done: {} }, { date: "2026-12-13", minutes: 600 }, "hi", { tz: "Europe/Helsinki", clock: () => "" });
  assert.match(r.reply, /free @cf\/openai\/gpt-oss-120b/);
});

test("a line where she reads out her own instructions is thrown away", async () => {
  const { clean } = await import("../src/ai.js");
  assert.equal(clean("Prayer time, so drop the teasing and be gentle. Asr is the habit, so mention it by name..."), null);
  assert.equal(clean("I drop the act for this one: Asr is due."), null);
  assert.equal(clean("It's time for Asr. Take a quiet moment 🤍"), "It's time for Asr. Take a quiet moment 🤍");
});

test("a cut-off or plain-text chat answer keeps whole sentences and isn't capped at 300 characters", async () => {
  const { salvage, readAnswer } = await import("../src/chat.js");
  const long = "that slot machine picture is a heavy one, seiro. " + "kindness doesn't have to be a bet with a payout. ".repeat(6) + "ask yourself whether, and i";
  const out = readAnswer(`{"reply":"${long}`).reply;
  assert.ok(out.length > 300);
  assert.match(out, /payout\.$/);
  assert.equal(salvage("just plain words!"), "just plain words!");
  assert.equal(salvage('{"reply":"short and cut'), "short and cut…");
  assert.equal(salvage("no punctuation here"), "no punctuation here");
});

test("her long rules are marked for reuse, and the facts that change aren't", async () => {
  const seen = [], ask = (system) => runClaude({ ANTHROPIC_API_KEY: "t" }, "claude-haiku-5-5", { messages: [{ role: "system", content: system }, { role: "user", content: "hi" }],
    fetch: fakeFetch({ content: [{ type: "text", text: "hmph" }], usage: { input_tokens: 1, output_tokens: 1 } }, seen) });
  const rules = "rule. ".repeat(700);
  await ask(rules + "\n\nFACTS:\nit is 10:00");
  await ask("short\n\nFACTS:\nit is 10:00");
  const [first, facts] = seen[0].body.system;
  assert.deepEqual([first.text, first.cache_control, facts.text, facts.cache_control], [rules, { type: "ephemeral" }, "\n\nFACTS:\nit is 10:00", undefined]);
  assert.equal(seen[1].body.system, "short\n\nFACTS:\nit is 10:00");
});
