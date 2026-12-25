import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { pickImage, toBase64, withImage, VISION_BACKUP } from "../src/vision.js";
import { chat } from "../src/chat.js";
import { COMMANDS } from "../src/commands.js";

test("/teto has an optional image box", () => {
  const teto = COMMANDS.find((c) => c.name === "teto");
  const img = teto.options.find((o) => o.name === "image");
  assert.equal(img.type, 11); // attachment
  assert.equal(img.required, false);
  assert.equal(teto.options.find((o) => o.name === "message").required, false);
});

test("only pictures under 5 MB are accepted", () => {
  assert.deepEqual(pickImage({ url: "https://cdn/x.png", content_type: "image/png", size: 1000, filename: "x.png" }), { url: "https://cdn/x.png", type: "image/png", name: "x.png" });
  assert.equal(pickImage({ url: "https://cdn/x.jpg", size: 10, filename: "lunch.JPG" }).type, "image/jpeg");
  assert.match(pickImage({ url: "https://cdn/a.pdf", content_type: "application/pdf", size: 10 }).error, /only look at pictures/);
  assert.match(pickImage({ url: "https://cdn/x.png", content_type: "image/png", size: 9e6 }).error, /too big/);
  assert.match(pickImage(undefined).error, /couldn't find/);
});

test("base64 matches Node's, even for big files", () => {
  const bytes = new Uint8Array(200000).map((_, i) => (i * 7) % 256);
  assert.equal(toBase64(bytes), Buffer.from(bytes).toString("base64"));
});

test("without a Claude key a picture goes to Llama 4 Scout; history keeps only words", async () => {
  const kv = new Map();
  const calls = [];
  const env = {
    AI_ENABLED: "true", AI_MODEL: "@cf/openai/gpt-oss-120b",
    HABITS: { get: async (k) => (kv.has(k) ? JSON.parse(kv.get(k)) : null), put: async (k, v) => kv.set(k, v) },
    AI: { run: async (model, input) => {
      calls.push({ model, input });
      const describe = /^Describe this picture/.test(input.messages[0].content?.[0]?.text || "");
      return { response: describe ? "A photo of a plate of koshary on a wooden table." : '{"reply":"Is that koshary? Looks good, eat it all.","actions":[]}' };
    } },
  };
  mock.method(globalThis, "fetch", async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
  try {
    const r = await chat(env, { habits: [], done: {} }, { date: "2026-12-12", minutes: 780 }, "my lunch", {
      tz: "Europe/Helsinki", clock: () => "", image: { url: "https://cdn.discordapp.com/x.jpg", type: "image/jpeg", name: "x.jpg" },
    });
    assert.match(r.reply, /koshary/);
    assert.ok(calls.every((c) => c.model === VISION_BACKUP));
    const last = calls.find((c) => c.input.messages[0].role === "system").input.messages.at(-1).content;
    assert.deepEqual(last, withImage("my lunch", "data:image/jpeg;base64,AQID"));
    const history = JSON.parse(kv.get("chat"));
    assert.equal(history[0].content, "[sent a picture: A photo of a plate of koshary on a wooden table.] my lunch");
  } finally { mock.restoreAll(); }
});

test("if the picture can't be downloaded she says so", async () => {
  const env = { AI_ENABLED: "true", HABITS: { get: async () => null, put: async () => {} }, AI: { run: async () => { throw new Error("should not be called"); } } };
  mock.method(globalThis, "fetch", async () => new Response("gone", { status: 404 }));
  try {
    const r = await chat(env, { habits: [], done: {} }, { date: "2026-12-12", minutes: 780 }, "", { tz: "Europe/Helsinki", clock: () => "", image: { url: "https://cdn/x.png", type: "image/png" } });
    assert.match(r.reply, /couldn't open your picture/);
  } finally { mock.restoreAll(); }
});
