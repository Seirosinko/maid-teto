import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

const keys = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
const hex = (b) => Buffer.from(b).toString("hex");
const DISCORD_PUBLIC_KEY = hex(await crypto.subtle.exportKey("raw", keys.publicKey));
const OWNER = "111", HOME = "home";

let kv, sent;
beforeEach((t) => {
  kv = new Map(); sent = [];
  t.mock.method(globalThis, "fetch", async (url, o = {}) => {
    sent.push({ url: String(url), method: o.method || "GET", body: o.body ? JSON.parse(o.body) : null });
    return new Response(JSON.stringify(/\/channels\/c$/.test(url) ? { guild_id: HOME } : { id: "1", results: [] }));
  });
});
const env = (more = {}) => ({ APP_PASSWORD: "p", TIMEZONE: "UTC", AI_ENABLED: "false", LORE_PAGE: "", DISCORD_PUBLIC_KEY, DISCORD_BOT_TOKEN: "t", DISCORD_CHANNEL_ID: "c", DISCORD_USER_ID: OWNER,
  HABITS: { get: async (k, type) => { const v = kv.get(k) ?? null; return v && type === "json" ? JSON.parse(v) : v; }, put: async (k, v) => { kv.set(k, v); } }, ...more });

async function command(name, { user = OWNER, guild = HOME, permissions = "8", e = env(), age = 0, options = [] } = {}) {
  const body = JSON.stringify({ type: 2, guild_id: guild, application_id: "a", token: "tok", member: { user: { id: user }, permissions }, data: { name, options } });
  const ts = String(Math.floor(Date.now() / 1000) - age), waits = [];
  const sig = hex(await crypto.subtle.sign("Ed25519", keys.privateKey, new TextEncoder().encode(ts + body)));
  const r = await worker.fetch(new Request("https://x/discord", { method: "POST", headers: { "X-Signature-Ed25519": sig, "X-Signature-Timestamp": ts }, body }), e, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r.status === 200 ? r.json() : r.status;
}
const words = (r) => JSON.stringify(r.data);

test("discord: only the owner is answered, not other admins or other servers", async () => {
  assert.match(words(await command("today")), /Habits|habits/);
  for (const [who, why] of [[{ user: "222" }, /only listen to my owner/], [{ guild: "other" }, /only work for my owner/]]) {
    const r = await command("today", who);
    assert.match(words(r), why);
    assert.equal(r.data.flags, 64);
  }
});

test("discord: without an owner set nobody is served, and an admin is told their own id to fill in", async () => {
  const e = env({ DISCORD_USER_ID: undefined });
  assert.match(words(await command("today", { e, user: "222" })), /userId: .*222/);
  assert.doesNotMatch(words(await command("today", { e, user: "222", permissions: "0" })), /222/);
});

test("discord: money answers are only visible to you, unless you turn that off", async () => {
  const on = { NOTION_TOKEN: "n", NOTION_EGP_SOURCE: "s" };
  assert.deepEqual(await command("money", { e: env(on) }), { type: 5, data: { flags: 64 } });
  assert.deepEqual(await command("money", { e: env({ ...on, DISCORD_PRIVATE_MONEY: "false" }) }), { type: 5 });
  const spend = { options: [{ name: "amount", value: "5" }, { name: "item", value: "tea" }] };
  assert.deepEqual(await command("spend", { ...spend, e: env(on) }), { type: 5, data: { flags: 64 } });
  const chat = { options: [{ name: "message", value: "hi" }] };
  assert.deepEqual(await command("teto", chat), { type: 5 });
  assert.deepEqual(await command("teto", { ...chat, e: env({ DISCORD_PRIVATE_CHAT: "true" }) }), { type: 5, data: { flags: 64 } });
});

test("discord: a request that was signed long ago is refused", async () => {
  assert.equal(await command("today", { age: 600 }), 401);
});

const cron = async (e) => { const waits = []; await worker.scheduled({}, e, { waitUntil: (p) => waits.push(p) }); await Promise.all(waits); };
const minute = () => { const d = new Date(); return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };

test("reminders: when one can't be sent, the others aren't repeated and it's tried again", async (t) => {
  const quiet = { WAKE_TIME: "", SUMMARY_EVERY_HOURS: "", ANYTIME_NUDGE_TIME: "", DREAM_TIME: "", NAG_AFTER_MINUTES: "" };
  kv.set("state", JSON.stringify({ habits: [{ id: "a", name: "Read", time: minute(), created: "2026-01-01" }], done: {} }));
  kv.set("oneoffs", JSON.stringify([{ id: "r1", at: Date.now() - 1000, text: "phone grandma" }, { id: "old", at: Date.now() - 2 * 3600_000, text: "ancient" }, { id: "later", at: Date.now() + 9e6, text: "later" }]));
  const posts = []; let broken = true;
  t.mock.method(globalThis, "fetch", async (url, o = {}) => {
    if (o.method !== "POST") return new Response("{}");
    if (broken && /phone grandma|ancient/.test(o.body)) return new Response("no", { status: 500 });
    posts.push(/phone grandma/.test(o.body) ? "call" : "Read");
    return new Response("{}");
  });
  await cron(env(quiet));
  assert.deepEqual(posts, ["Read"]);
  assert.deepEqual(JSON.parse(kv.get("oneoffs")).map((o) => o.id), ["r1", "later"]);
  broken = false;
  await cron(env(quiet));
  assert.deepEqual(posts, ["Read", "call"]);
  assert.deepEqual(JSON.parse(kv.get("oneoffs")).map((o) => o.id), ["later"]);
});

test("reminders: who gets pinged", async () => {
  const pinged = async (more) => { sent.length = 0; kv.set("oneoffs", JSON.stringify([{ id: "r", at: Date.now() - 1, text: "x" }]));
    await cron(env({ WAKE_TIME: "", SUMMARY_EVERY_HOURS: "", ANYTIME_NUDGE_TIME: "", DREAM_TIME: "", ...more })); return sent.find((s) => s.method === "POST").body.content ?? ""; };
  assert.match(await pinged({}), /<@111>/);
  assert.match(await pinged({ DISCORD_MENTION: "everyone" }), /@everyone/);
  assert.doesNotMatch(await pinged({ DISCORD_MENTION: "none" }), /@/);
  assert.match(await pinged({ DISCORD_USER_ID: "" }), /@everyone/);
});

test("discord: the check Discord does when you save the address works before anything else is set", async () => {
  const body = '{"type":1}', ts = String(Math.floor(Date.now() / 1000));
  const sig = hex(await crypto.subtle.sign("Ed25519", keys.privateKey, new TextEncoder().encode(ts + body)));
  const ask = (s) => worker.fetch(new Request("https://x/discord", { method: "POST", headers: { "X-Signature-Ed25519": s, "X-Signature-Timestamp": ts }, body }), env({ DISCORD_USER_ID: undefined }), {});
  assert.deepEqual(await (await ask(sig)).json(), { type: 1 });
  assert.equal((await ask("0".repeat(128))).status, 401);
});
