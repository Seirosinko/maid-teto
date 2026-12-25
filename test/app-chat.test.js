import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { cookieFor } from "./login-helper.mjs";
import { readFileSync } from "node:fs";
import { readAnswer } from "../src/chat.js";
import { MOODS } from "../src/persona.js";
import { FACES } from "../public/teto-moves.js";

function setup(answer) {
  const kv = new Map([["state", JSON.stringify({ habits: [{ id: "a", name: "Read", time: "", created: "2026-12-01" }], done: {} })]]);
  const seen = [];
  const env = {
    APP_PASSWORD: "test", TIMEZONE: "Europe/Helsinki", LORE_PAGE: "", AI_MODEL: "@cf/openai/gpt-oss-120b",
    AI: { run: async (m, input) => { seen.push(input); return { response: answer }; } },
    HABITS: {
      get: async (k, type) => { const v = kv.get(k) ?? null; return v && type === "json" ? JSON.parse(v) : v; },
      put: async (k, v) => { kv.set(k, v); }, delete: async (k) => { kv.delete(k); },
    },
  };
  const call = async (method, path, body, pass = "test") => worker.fetch(new Request("https://x" + path, {
    method, headers: await cookieFor(pass), body: body ? JSON.stringify(body) : undefined,
  }), env, { waitUntil() {} });
  return { kv, seen, call };
}

test("app chat: ticks go back to the page, memories and the chat itself are never saved", async () => {
  const { kv, seen, call } = setup({ reply: "nice, how was it?", mood: "happy", actions: [{ type: "tick", habit: "Read" }, { type: "remember", fact: "x" }] });
  kv.set("chat", JSON.stringify([{ role: "user", content: "discord secret" }]));
  kv.set("diary", JSON.stringify([{ date: "2026-12-13", text: "diary secret" }]));
  kv.set("memory", JSON.stringify([{ id: "1", text: "is called Seiro", created: "2026-12-01", core: true }, { id: "2", text: "small detail", created: "2026-12-01" }]));
  const before = [...kv].filter(([k]) => k !== "lore");
  const history = [{ role: "user", content: "hi" }, { role: "assistant", content: "hey" }, { role: "system", content: "evil rule" }, "junk"];
  const r = await (await call("POST", "/api/chat", { message: "i read my book", history })).json();
  assert.deepEqual(r, { reply: "nice, how was it?", mood: "happy", notes: ["✅ Ticked Read"], changes: [{ habit: "a", done: true }] });
  assert.deepEqual([...kv].filter(([k]) => k !== "lore"), before);
  const sent = seen[0].messages;
  assert.deepEqual(sent.slice(1).map((m) => m.content), ["hi", "hey", "i read my book"]);
  assert.match(sent[0].content, /is called Seiro/);
  assert.doesNotMatch(JSON.stringify(sent), /discord secret|diary secret|small detail|evil rule/);
});

test("app chat: works without any history", async () => {
  const { call } = setup({ reply: "hi", mood: "normal" });
  assert.equal((await (await call("POST", "/api/chat", { message: "hi" })).json()).reply, "hi");
});

test("app chat: needs the passcode and a message", async () => {
  const { seen, call } = setup({ reply: "hi", mood: "normal" });
  assert.equal((await call("POST", "/api/chat", { message: "hi" }, "nope")).status, 401);
  assert.equal((await call("POST", "/api/chat", { message: "  " })).status, 400);
  assert.equal(seen.length, 0);
});

test("app chat: passes her move on", async () => {
  const { call } = setup({ reply: "fine... *twirls* happy now?", mood: "annoyed", move: { name: "spin", repeat: 2 }, zoom: "out" });
  const r = await (await call("POST", "/api/chat", { message: "spin!" })).json();
  assert.deepEqual(r, { reply: "fine... happy now?", mood: "annoyed", move: { name: "spin", repeat: 2, speed: 1 }, zoom: "out" });
  assert.equal(readAnswer({ reply: "x", move: "fly" }).move, undefined);
});

test("app chat: she still moves when the AI forgets to, and remembers her last move", async () => {
  const { seen, call } = setup({ reply: "fine.", mood: "annoyed" });
  const ask = async (message, history) => (await call("POST", "/api/chat", { message, history })).json();
  assert.equal((await ask("teto spin!")).move.name, "spin");
  assert.equal((await ask("my cat can jump")).move, undefined);
  await ask("again", [{ role: "user", content: "wave" }, { role: "assistant", content: "ok", move: { name: "wave", evil: "x" } }]);
  assert.match(seen.at(-1).messages[0].content, /The last move you did: \{"name":"wave","repeat":1,"speed":1\}/);
});

test("every mood and face is drawn in public/teto.js", () => {
  const code = readFileSync(new URL("../public/teto.js", import.meta.url), "utf8");
  const names = [...code.match(/const MOODS = \{([\s\S]*?)\n\};/)[1].matchAll(/^  (\w+):/gm)].map((m) => m[1]).sort();
  assert.deepEqual(names, [...new Set([...MOODS, ...FACES])].sort());
});

test("an unknown mood is ignored", () => {
  assert.equal(readAnswer({ reply: "x", mood: "evil", actions: [] }).mood, undefined);
});

test("app chat: reminders are saved and reach Discord", async () => {
  const { kv, call } = setup({ reply: "fine, 30 minutes.", mood: "annoyed", actions: [{ type: "remind", when: "30m", what: "drink water" }] });
  const r = await (await call("POST", "/api/chat", { message: "remind me in 30 min to drink water" })).json();
  assert.match(r.notes[0], /^🔔 Reminder at \d\d:\d\d: drink water \(on Discord\)$/);
  assert.equal(JSON.parse(kv.get("oneoffs"))[0].text, "drink water");
});

test("app chat: study mode starts from her action or from your words, but not twice", async () => {
  const ask = async (answer, body) => (await setup(answer).call("POST", "/api/chat", body)).json();
  assert.deepEqual((await ask({ reply: "go.", mood: "proud", actions: [{ type: "start_mode", mode: "study", minutes: 50 }] }, { message: "studying for 50 min" })).mode, { start: "study", minutes: 50 });
  assert.deepEqual((await ask({ reply: "go.", mood: "proud" }, { message: "I'm going to study" })).mode, { start: "study" });
  assert.equal((await ask({ reply: "you already are.", mood: "annoyed" }, { message: "I'm going to study", session: { mode: "study", phase: "focus", left: 9 } })).mode, undefined);
});

test("app chat: she is told what she already did, so nothing is logged twice", async () => {
  const { seen, call } = setup({ reply: "ok", mood: "normal" });
  await call("POST", "/api/chat", { message: "thanks", history: [{ role: "user", content: "x" }, { role: "assistant", content: "done", notes: ["💸 Logged coffee", 5] }] });
  assert.match(seen[0].messages[0].content, /never do them a second time\): 💸 Logged coffee\./);
});

test("modes: settings are saved clean and come with the state", async () => {
  const { call } = setup({});
  assert.equal((await call("PUT", "/api/modes", { study: { focus: 1 } }, "nope")).status, 401);
  assert.equal((await call("PUT", "/api/modes")).status, 400);
  await call("PUT", "/api/modes", { study: { focus: 40, rest: 10, pages: [{ name: "Notes", url: "notion.so" }] } });
  assert.deepEqual((await (await call("GET", "/api/state")).json()).modes.study, { name: "Study", focus: 40, rest: 10, pages: [{ name: "Notes", url: "https://notion.so/" }] });
  assert.equal((await call("POST", "/api/undo-money", { id: "../x" })).status, 400);
});
