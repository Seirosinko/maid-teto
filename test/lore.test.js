import { test } from "node:test";
import assert from "node:assert/strict";
import { readExtract, refreshLore, loreBlock } from "../src/lore.js";

const kvEnv = (init = {}, extra = {}) => {
  const kv = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { kv, env: { HABITS: { get: async (k) => (kv.has(k) ? JSON.parse(kv.get(k)) : null), put: async (k, v) => kv.set(k, v) }, ...extra } };
};
const wiki = (extract) => ({ query: { pages: { "123": { title: "Kasane Teto", extract } } } });

test("reads a Wikipedia extract and drops the reference tail", () => {
  const t = readExtract(wiki("Kasane Teto is a character.\n\n\n\nCharacter\nShe likes baguettes.\n\nReferences\nlots of links"));
  assert.equal(t, "Kasane Teto is a character.\n\nCharacter\nShe likes baguettes.");
  assert.equal(readExtract({}), "");
});

test("lore: fetched once, refreshed weekly, put in her chat as her own story", async () => {
  let calls = 0, url = "", ua = "";
  const fetcher = async (u, o) => { calls++; url = u; ua = o.headers["User-Agent"]; return { ok: true, json: async () => wiki("Kasane Teto is officially 31 years old.") }; };
  const { env, kv } = kvEnv();
  const block = await loreBlock(env, fetcher); // first chat fetches it
  assert.match(block, /WHO YOU REALLY ARE[\s\S]*31 years old/);
  assert.match(url, /titles=Kasane_Teto/);
  assert.match(ua, /MaidTeto/);
  assert.equal(await refreshLore(env, JSON.parse(kv.get("lore")).date, fetcher), null); // fresh: no refetch
  assert.equal(calls, 1);
  assert.ok(await refreshLore(env, "2099-01-01", fetcher)); // a week later: refetch
  assert.equal(calls, 2);
  // Off switch, and a failing Wikipedia never breaks the chat.
  assert.equal(await loreBlock({ ...env, LORE_PAGE: "" }, fetcher), "");
  const { env: env2 } = kvEnv();
  assert.equal(await loreBlock(env2, async () => ({ ok: false, status: 503 })), "");
});
