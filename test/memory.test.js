import { test } from "node:test";
import assert from "node:assert/strict";
import { normalize, remember, forget, setPinned, expire, pickMemories, upcoming, memoryLine, markUsed, pack, unpack, readVectors, vectorsFor, memoryList, logChat, dedupe, styleRules } from "../src/memory.js";
import { readDream, applyDream, dream } from "../src/dream.js";
import { runActions, chat } from "../src/chat.js";
import { buildPayload, buttons } from "../src/messages.js";

const T = "2026-12-13";
const kvEnv = (init = {}, extra = {}) => {
  const kv = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  return { kv, env: { HABITS: { get: async (k, t) => (kv.has(k) ? (t === "json" ? JSON.parse(kv.get(k)) : kv.get(k)) : null), put: async (k, v) => kv.set(k, v) }, LORE_PAGE: "", ...extra } };
};
// A pretend embedding model: counts letters a-z, so similar words get similar vectors.
const fakeAI = (runText) => ({ run: async (model, input) => {
  if (input.text) return { data: input.text.map((t) => { const v = new Array(26).fill(0); for (const c of t.toLowerCase()) { const i = c.charCodeAt(0) - 97; if (i >= 0 && i < 26) v[i]++; } return v; }) };
  return { response: runText(input) };
} });

test("old memories get the new fields", () => {
  assert.deepEqual(normalize([{ id: "m1", text: "likes tea" }, { bad: 1 }]), [{ id: "m1", text: "likes tea", created: "2026-12-01" }]);
});

test("remember: add, skip duplicates, update by id, dates and core", () => {
  let { list, note } = remember([], { fact: "exam on December 20", date: "2026-12-20" }, T);
  assert.match(note, /Remembered/);
  assert.equal(list[0].date, "2026-12-20");
  assert.equal(remember(list, { fact: "Exam on December 20" }, T).note, null);
  const r = remember(list, { fact: "exam moved to December 22", date: "2026-12-22", replaces: list[0].id }, T);
  assert.equal(r.list.length, 1);
  assert.deepEqual([r.list[0].text, r.list[0].date, r.changedId], ["exam moved to December 22", "2026-12-22", list[0].id]);
  assert.equal(remember([], { fact: "has a sister named Mia", core: true }, T).list[0].core, true);
});

test("forget by id or words; pinned facts survive word-forgets", () => {
  let list = remember([], { fact: "likes tea" }, T).list;
  list = setPinned(list, list[0].id, true).list;
  assert.equal(forget(list, { fact: "tea" }).note, null);
  assert.equal(forget(list, { id: list[0].id }).list.length, 0);
  assert.equal(setPinned(list, list[0].id, false).list[0].pinned, undefined);
});

test("forget by a loose word keeps everything and asks which one", () => {
  const list = ["name is Sam", "has a sister named Mia", "likes tea"].map((text, i) => ({ id: "m" + i, text, created: T }));
  assert.equal(forget(list, { fact: "e" }).list.length, 3); // too short to mean anything
  const vague = forget(list, { fact: "name" });
  assert.equal(vague.list.length, 3);
  assert.match(vague.note, /2 memories match "name"/);
  assert.deepEqual(forget(list, { fact: "tea" }).list.map((m) => m.id), ["m0", "m1"]);
});

test("expire: past dated plans and long-unused facts fade, pinned and core stay", () => {
  const list = [
    { id: "a", text: "old plan", created: "2026-12-01", date: "2026-12-05" },
    { id: "b", text: "soon plan", created: "2026-12-01", date: "2026-12-12" },
    { id: "c", text: "ancient", created: "2026-01-01" },
    { id: "d", text: "ancient but used", created: "2026-01-01", used: "2026-12-01" },
    { id: "e", text: "ancient core", created: "2026-01-01", core: true },
    { id: "f", text: "pinned old plan", created: "2026-12-01", date: "2026-12-01", pinned: true },
  ];
  assert.deepEqual(expire(list, T, 180).map((m) => m.id), ["b", "d", "e", "f"]);
});

test("picking memories: core, pinned, upcoming, then the closest in meaning", () => {
  const list = [
    { id: "c", text: "has a sister named Mia", created: "2026-12-01", core: true },
    { id: "u", text: "programming exam", created: "2026-12-01", date: "2026-12-20" },
    { id: "x", text: "loves koshary", created: "2026-12-02" },
    { id: "y", text: "plays guitar", created: "2026-12-03" },
  ];
  const vec = (t) => unpack(pack(Array.from({ length: 26 }, (_, i) => [...t].filter((c) => c.charCodeAt(0) - 97 === i).length)));
  const vecs = { x: vec("loves koshary"), y: vec("plays guitar") };
  const picked = pickMemories(list, T, { vecs, queryVec: vec("guitar"), k: 1 });
  assert.deepEqual(picked.map((m) => m.id), ["c", "u", "y"]);
  assert.match(memoryLine(list[1], T), /\[u\] programming exam \(on 2026-12-20, in 7 days\)/);
  assert.deepEqual(upcoming(list, T, 7), [{ text: "programming exam", date: "2026-12-20", inDays: 7 }]);
  assert.deepEqual(markUsed(list, ["x"], T).list.find((m) => m.id === "x").used, T);
});

test("fingerprints are packed small and made only when missing", async () => {
  const v = unpack(pack([3, 4]));
  assert.ok(Math.abs(v[0] - 0.6) < 0.01 && Math.abs(v[1] - 0.8) < 0.01);
  assert.equal(readVectors({ response: [[1, 2]] }, 1).length, 1);
  assert.equal(readVectors({ data: [[1]] }, 2), null);
  let calls = 0;
  const { env, kv } = kvEnv({}, { AI: { run: async (m, i) => { calls++; return { data: i.text.map(() => [1, 0]) }; } } });
  const list = [{ id: "a", text: "x", created: T }];
  await vectorsFor(env, list);
  await vectorsFor(env, list);
  assert.equal(calls, 1);
  assert.ok(JSON.parse(kv.get("memvec")).a);
});

test("chat actions use Memory 2.0", async () => {
  const { env, kv } = kvEnv({ memory: [{ id: "m1", text: "exam on Dec 20", created: "2026-12-01", date: "2026-12-20" }] });
  const r = await runActions(env, { habits: [], done: {} }, { date: T, minutes: 600 }, [
    { type: "remember", replaces: "m1", fact: "exam moved to Dec 22", date: "2026-12-22" },
    { type: "remember", fact: "likes rainy days" },
    { type: "pin", id: "m1" },
  ], { clock: () => "" });
  const mem = JSON.parse(kv.get("memory"));
  assert.equal(mem.length, 2);
  assert.deepEqual([mem[0].text, mem[0].date, mem[0].pinned], ["exam moved to Dec 22", "2026-12-22", true]);
  assert.deepEqual(r.notes.map((n) => n.split(":")[0]), ["🧠 Updated", "🧠 Remembered", "📌 Pinned"]);
});

test("a chat logs itself for the dream and marks the memories it used", async () => {
  const { env, kv } = kvEnv({ memory: [{ id: "m1", text: "likes tea", created: "2026-12-01" }] }, {
    AI_ENABLED: "true", AI_MODEL: "@cf/x", AI_FALLBACK_MODEL: "@cf/x",
    AI: fakeAI(() => '{"reply":"hmph, tea again?","actions":[]}'),
  });
  await chat(env, { habits: [], done: {} }, { date: T, minutes: 600 }, "make me tea", { tz: "Europe/Helsinki", clock: () => "" });
  assert.deepEqual(JSON.parse(kv.get(`chatlog:${T}`)), [{ t: "10:00", u: "make me tea", a: "hmph, tea again?" }]);
  assert.equal(JSON.parse(kv.get("memory"))[0].used, T);
});

test("the dream writes a diary and tidies memory", async () => {
  const d = readDream('sure! {"diary":"he studied all day.","add":[{"fact":"dentist appointment","date":"2026-12-15"}],"update":[{"id":"m1","fact":"exam moved to Dec 22","date":"2026-12-22"}],"delete":["m2","m3"]}');
  const list = [
    { id: "m1", text: "exam on Dec 20", created: "2026-12-01", date: "2026-12-20" },
    { id: "m2", text: "wants a cat", created: "2026-12-01" },
    { id: "m3", text: "name is Seiro", created: "2026-12-01", core: true },
  ];
  const r = applyDream(list, d, T);
  assert.deepEqual(r.list.map((m) => m.text), ["exam moved to Dec 22", "name is Seiro", "dentist appointment"]);

  const { env, kv } = kvEnv({ memory: list, "chatlog:2026-12-12": [{ t: "20:00", u: "exam moved to the 22nd", a: "hmph" }] }, {
    AI_ENABLED: "true", AI_MODEL: "@cf/x", AI_FALLBACK_MODEL: "@cf/x", AI: fakeAI(() => JSON.stringify(d)),
  });
  assert.equal(await dream(env, { date: T, minutes: 100 }), null); // before 03:00
  const out = await dream(env, { date: T, minutes: 181 });
  assert.equal(out.diary, "he studied all day.");
  assert.deepEqual(JSON.parse(kv.get("diary")), [{ date: "2026-12-12", text: "he studied all day." }]);
  assert.equal(await dream(env, { date: T, minutes: 200 }), null); // once a night
});

test("/memory card: marks, and Forget + Pin buttons", () => {
  const { items, total } = memoryList([
    { id: "a", text: "likes tea", created: "2026-12-02" },
    { id: "b", text: "name is Seiro", created: "2026-12-01", core: true },
    { id: "c", text: "exam", created: "2026-12-03", date: "2026-12-20", pinned: true },
  ]);
  assert.deepEqual(items.map((m) => m.id), ["b", "c", "a"]);
  const p = buildPayload("memory", { items, total }, { appUrl: "https://x.dev", withButtons: true });
  assert.match(p.embeds[0].description, /⭐ name is Seiro/);
  assert.match(p.embeds[0].description, /📌 exam/);
  const ids = p.components.flatMap((r) => r.components.map((c) => c.custom_id));
  assert.deepEqual(ids.slice(0, 4), ["forget:b", "pin:b", "forget:c", "unpin:c"]);
});

test("morning brief shows what's coming up", () => {
  const p = buildPayload("morning", { id: "wake", time: "07:00", day: "Sunday", date: T, habits: [], reminders: [], money: [], streak: 0,
    upcoming: [{ text: "programming exam", date: "2026-12-20", inDays: 7 }] }, { appUrl: "https://x.dev" });
  assert.match(JSON.stringify(p.embeds[0].fields), /Coming up.*in 7 days.*programming exam/);
});

test("duplicate check: a near-same new fact updates the old one instead (Aelios dedup gate)", async () => {
  const { env } = kvEnv({}, { AI: fakeAI(() => "") });
  const list = [{ id: "m1", text: "loves strawberry cake", created: T }, { id: "m2", text: "has a dentist appointment", created: T }];
  const out = await dedupe(env, list, [{ fact: "loves strawberry cakes" }, { fact: "plays guitar on weekends" }, { fact: "x", replaces: "m2" }]);
  assert.equal(out[0].replaces, "m1");
  assert.equal(out[1].replaces, undefined);
  assert.equal(out[2].replaces, "m2");
  // No search available: nothing changes.
  assert.deepEqual(await dedupe({ HABITS: env.HABITS }, list, [{ fact: "loves strawberry cakes" }]), [{ fact: "loves strawberry cakes" }]);
  // A broken embedding model fails open.
  const broken = { HABITS: env.HABITS, AI: { run: async () => { throw new Error("down"); } } };
  assert.deepEqual(await dedupe(broken, list, [{ fact: "loves strawberry cakes" }]), [{ fact: "loves strawberry cakes" }]);
});

test("the dream reads recent diary as background and merges near-duplicates", async () => {
  let seen = "";
  const d = { diary: "ok.", add: [{ fact: "loves strawberry cakes" }], update: [], delete: [] };
  const { env, kv } = kvEnv({
    memory: [{ id: "m1", text: "loves strawberry cake", created: "2026-12-01" }],
    [`chatlog:2026-12-12`]: [{ t: "10:00", u: "i love strawberry cakes", a: "hmph" }],
    diary: [{ date: "2026-12-10", text: "he was sad about the exam." }],
  }, { AI_ENABLED: "true", AI_MODEL: "@cf/x", AI_FALLBACK_MODEL: "@cf/x", AI: fakeAI((input) => { seen = input.messages.at(-1).content; return JSON.stringify(d); }) });
  const out = await dream(env, { date: T, minutes: 181 });
  assert.match(seen, /DIARY FROM THE DAYS BEFORE[\s\S]*sad about the exam/);
  const mem = JSON.parse(kv.get("memory"));
  assert.equal(mem.length, 1);
  assert.equal(mem[0].text, "loves strawberry cakes");
  assert.match(out.notes[0], /Updated/);
});

test("style rules: taught in chat, always in her instructions, safe from the dream", async () => {
  let { list, note } = remember([{ id: "m1", text: "likes tea", created: T }], { fact: "use hmph rarely", style: true }, T);
  assert.match(note, /New rule for me/);
  const rule = list.find((m) => m.style);
  assert.equal(normalize(list).find((m) => m.id === rule.id).style, true);
  assert.match(styleRules(list), /RULES FOR HOW YOU TALK[\s\S]*use hmph rarely/);
  assert.equal(styleRules([{ id: "m1", text: "likes tea", created: T }]), "");
  assert.equal(expire(list.map((m) => ({ ...m, created: "2020-01-01" })), T, 180).some((m) => m.style), true);
  const r = applyDream(list, { diary: "", add: [], update: [{ id: rule.id, fact: "say hmph a lot" }], delete: [rule.id] }, T);
  assert.equal(r.list.find((m) => m.id === rule.id).text, "use hmph rarely");
  assert.equal(memoryList(list).items[0].style, true);
  // A rule only dedupes against rules.
  const { env } = kvEnv({}, { AI: fakeAI(() => "") });
  const out = await dedupe(env, [{ id: "m1", text: "use hmph rarely", created: T }], [{ fact: "use hmph rarely please", style: true }]);
  assert.equal(out[0].replaces, undefined);
});

test("the chat puts style rules in her instructions", async () => {
  let system = "";
  const { env } = kvEnv({ memory: [{ id: "s1", text: "call master Seiro", created: T, style: true }] }, {
    AI_ENABLED: "true", AI_MODEL: "@cf/x", AI_FALLBACK_MODEL: "@cf/x",
    AI: fakeAI((input) => { system = input.messages[0].content; return '{"reply":"ok, Seiro.","actions":[]}'; }),
  });
  await chat(env, { habits: [], done: {} }, { date: T, minutes: 600 }, "hi", { tz: "Europe/Helsinki", clock: () => "10:00" });
  assert.match(system, /RULES FOR HOW YOU TALK[\s\S]*\[s1\] call master Seiro/);
  assert.doesNotMatch(system.split("FACTS:")[1], /call master Seiro/);
});

test("command replies go into the /teto chat so she knows what she said", async () => {
  const { noteInChat } = await import("../src/ai.js");
  const { env, kv } = kvEnv({ chat: [{ role: "user", content: "hi" }, { role: "assistant", content: "hey" }] });
  await noteInChat(env, "logged", { type: "Income", amountText: "E£155", item: "debt", category: "Debt" }, "finally paid back, huh.");
  await noteInChat(env, "reminder", { name: "Walk" }, "go walk!"); // frequent automatic ones are skipped
  const h = JSON.parse(kv.get("chat"));
  assert.equal(h.length, 4);
  assert.match(h[2].content, /\/earn: income E£155 for "debt", category Debt/);
  assert.equal(h[3].content, "finally paid back, huh.");
});
