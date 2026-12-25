import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import * as example from "../config.example.js";
import { convert, readConfig, getValue, setValue } from "../scripts/config.mjs";
import { wranglerFile, devVars, varLine } from "../scripts/setup.mjs";
import { parseJsonc } from "../scripts/settings-file.mjs";
import { findSecrets, readText } from "../scripts/check-secrets.mjs";
import { storageIn } from "../scripts/deploy.mjs";
import { withSettings } from "../src/settings.js";
import { readyApis } from "../src/providers.js";
import { ownRules } from "../src/persona.js";

const file = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const text = file("config.example.js");
const N = "123456789012345678";
const HOOK = "https://discord.com/" + "api/webhooks/" + N + "/" + "a".repeat(68);
const full = { ...example,
  App: { ...example.App, passcode: "it's a $ecret #1 \\o/", yourName: "Sam", url: "https://maid-teto.sam.workers.dev/" },
  Discord: { ...example.Discord, webhookLink: HOOK, userId: N },
  Teto: { language: "Indonesian", extraRules: ["Never use emojis", " "], wikipediaPage: "" },
  AI: [{ provider: "claude", model: "claude-haiku-5-5", key: "" }, { provider: "Gemini", model: "g", key: "gem-key-value", pictures: true, price: { in: 1, out: "2" } },
    { provider: "ollama", url: "http://localhost:11434/v1/", model: "tiny", key: "" }],
  notionToken: "ntn_abc123" };

test("config: the example only misses a passcode", () => {
  assert.deepEqual(convert(example).problems, ["App.passcode is empty. Make one up, 8 characters or more"]);
  assert.doesNotMatch(text, /(key|Token|Link|passcode): "[^"]/);
});

test("config: settings and keys are split, and no key ends up in the settings", () => {
  const { settings, secrets, problems, name } = convert(full);
  assert.deepEqual(problems, []);
  assert.equal(name, "maid-teto");
  assert.deepEqual(secrets, { APP_PASSWORD: full.App.passcode, DISCORD_WEBHOOK_URL: HOOK, DISCORD_USER_ID: N, AI_KEY_2: "gem-key-value", NOTION_TOKEN: "ntn_abc123" });
  const made = wranglerFile(file("wrangler.example.jsonc"), convert(full));
  for (const v of Object.values(secrets)) assert.ok(!made.includes(v) && !made.includes(JSON.stringify(v).slice(1, -1)));
  const w = parseJsonc(made);
  assert.deepEqual([w.name, w.vars.APP.url, w.vars.AI_SETTINGS.apis[0].key, w.triggers.crons.length], ["maid-teto", "https://maid-teto.sam.workers.dev", "AI_KEY_2", 1]);
});

test("config: what the app gets in the end", () => {
  const { settings, secrets } = convert(full);
  const online = withSettings({ ...settings, ...secrets, NOTION_TOKEN: "ntn_abc123", DISCORD_BOT_TOKEN: "an old one", OPENAI_API_KEY: "old" });
  assert.deepEqual([online.APP_PASSWORD, online.DISCORD_BOT_TOKEN, online.OPENAI_API_KEY], [full.App.passcode, undefined, undefined]); // emptied keys stop working
  assert.deepEqual(readyApis(online).map((a) => [a.provider, a.key]), [["gemini", "AI_KEY_2"]]); // your PC can't be reached from online
  assert.deepEqual(readyApis({ ...online, LOCAL: "true" }).map((a) => a.model), ["g", "tiny"]);
  const rules = ownRules(online);
  for (const part of [/name is Sam/, /Indonesian/, /- Never use emojis/]) assert.match(rules, part);
  assert.equal(ownRules({}), "");
  assert.equal(online.LORE_PAGE, "");
});

test("config: mistakes are explained in plain words, without showing a key", () => {
  const { problems } = convert({ ...full, App: { ...full.App, name: "Maid Teto", timezone: "Mars/Base", url: "http://x" },
    Discord: { ...full.Discord, userId: 123, botToken: "short", ping: "all", privateMoney: "yes" }, AI: [{ provider: "claud", model: "m", key: "TOPSECRET1" }, { provider: "openai", model: "", key: "TOPSECRET2" }, { provider: "x", model: "y", key: "TOPSECRET3", url: "http://far.example" }],
    FreeAI: ["llama3"], Money: [{ code: "DOLLAR" }, { code: "USD" }, { code: "USD" }], defaultCurrency: "JPY", dailyLimit: "a lot", WakeUp: { time: "7am", nagMinutes: [0] } });
  for (const part of ["App.name", "Mars/Base", "App.url", "Discord.userId needs quotes", "botToken", "Discord.appId is empty", "Discord.ping", "privateMoney", "claud", "no model", "https://", "llama3", "three letters", "USD twice", "JPY", "dailyLimit", "WakeUp.time", "nagMinutes"]) {
    assert.ok(problems.some((p) => p.includes(part)), part);
  }
  assert.doesNotMatch(problems.join(), /TOPSECRET|short/);
  assert.ok(convert({ App: [], AI: {}, Discord: "x" }).problems.length >= 4); // wrong shapes don't crash
});

test("config: a typing mistake says where to look", async () => {
  const dir = mkdtempSync(join(tmpdir(), "teto-test-"));
  try {
    writeFileSync(join(dir, "package.json"), '{"type":"module"}');
    writeFileSync(join(dir, "config.js"), 'export const App = {\n  name: "a"\n  passcode: "b",\n}\n');
    await assert.rejects(readConfig(join(dir, "config.js")), /typing mistake around line 3: .*missing comma/s);
  } finally { rmSync(dir, { recursive: true }); }
});

test("config: values are filled in without touching anything else", () => {
  for (const where of [["app", "url"], ["app", "storageId"], ["money", "USD"], ["own", "readingNotion"]]) {
    assert.equal(getValue(text, where), "");
    const next = setValue(text, where, "abc");
    assert.equal(getValue(next, where), "abc");
    assert.equal(next.replace('"abc"', '""'), text);
  }
  assert.equal(getValue(text, ["money", "JPY"]), null); // only in a comment
  assert.equal(setValue(text, ["money", "JPY"], "abc"), text);
});

test("config: odd characters in a passcode survive .dev.vars", () => {
  for (const v of ["plain", "a b#c", "it's", 'say "hi"', "$HOME ${x}", "back\\slash\\n", "`tick`", "it's `x` = 5"]) {
    const read = parseEnv(varLine("X", v)).X;
    assert.equal(read, v);
  }
  assert.throws(() => varLine("X", "'\"`"), /quotes/);
  assert.match(devVars({ A: "1" }), /^# Made from config\.js/);
});

test("check: private files and keys are caught, and never shown", () => {
  for (const f of ["config.js", ".dev.vars", ".dev.vars.local", "wrangler.jsonc", "x/teto.pmx", ".env"]) assert.equal(findSecrets(f, "").length, 1, f);
  for (const f of ["config.example.js", ".dev.vars.example", "wrangler.example.jsonc", "scripts/config.mjs"]) assert.deepEqual(findSecrets(f, file(f === ".dev.vars.example" ? ".gitignore" : f)), [], f);
  const [found] = findSecrets("a.js", "one\nconst u = '" + HOOK + "'");
  assert.match(found, /a\.js line 2: .*webhook/);
  assert.ok(!found.includes("aaaa"));
  assert.match(findSecrets("a.js", "x = 'my-own-passcode'", [["your APP_PASSWORD", "my-own-passcode"]])[0], /your APP_PASSWORD$/);
});

test("check: copies of private files are caught under any name", () => {
  const example = file("config.example.js"), key = "ntn_" + "A1b2C3d4".repeat(5);
  const caught = (name, text) => assert.equal(findSecrets(name, text).length, 1, name);
  assert.deepEqual(findSecrets("config copy.js", example), []); // nothing filled in
  for (const [from, to] of [['passcode: ""', 'passcode: "old-one"'], ['userId: ""', 'userId: "123"'], ['model: "claude-haiku-5-5", key: ""', 'model: "claude-haiku-5-5", key: "x1"'], ['code: "USD", notion: ""', 'code: "USD", notion: "abc"']]) {
    assert.ok(example.includes(from), from);
    caught("config - Copy.js.txt", example.replace(from, to));
  }
  caught("vars.txt", devVars({ A: "1" }));
  caught("mine.json", '{"habits":[{"id":"a","name":"Read"}],"done":{}}');
  caught("mind.json", '[{"id":"m1","text":"likes tea","created":"2026-12-01"}]');
  for (const f of ["teto.zip", "Teto.RAR", "a/b.vrm", "x.7z"]) caught(f, "");
  for (const enc of ["utf-16le", "utf16be"]) {
    const bytes = Buffer.from("\ufeffkey " + key, "utf16le");
    caught("windows.txt", readText(enc === "utf16be" ? bytes.swap16() : bytes));
  }
  caught("windows.txt", readText(Buffer.from("key " + key, "utf16le"))); // no mark at the start
});

test("check: personal details and other services' keys are caught, examples are fine", () => {
  const a = "A1b2C3d4E5f6G7h8";
  for (const t of ["mail me: some.one@" + "gmail.com", "C:\\Users\\" + "Anna\\x", "/home/" + "anna/x", "AK" + "IA" + "ABCDEFGHIJKLMNOP", "xox" + "b-1234567890-abc", "sk_" + "live_" + a + a, "https://bob:" + "hunter22" + "@site.com/x", "eyJ" + a + "." + "eyJ" + a + "." + a])
    assert.equal(findSecrets("a.md", t).length, 1, t);
  for (const t of ["1+me@users.noreply.github.com", "noreply@anthropic.com", "me@mail.example", "a@example.com", "git@github.com:x/y.git", "actions/checkout@v7", "three@0.170.0", "C:\\Users\\<you>\\x", "https://x.com/a:b@c", "/home/runner/work"])
    assert.deepEqual(findSecrets("a.md", t), [], t);
});

test("the app and the page never read config.js, so keys can't end up in their code", () => {
  const all = (dir) => readdirSync(new URL("../" + dir, import.meta.url), { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? all(`${dir}/${d.name}`) : [`${dir}/${d.name}`]));
  for (const f of [...all("src"), ...all("public")].filter((f) => /\.(js|html)$/.test(f))) assert.doesNotMatch(file(f), /(from|import)\s*\(?\s*["'][^"']*config(\.example)?\.js/, f);
});

test("deploy: finds your storage in Cloudflare's answer", () => {
  assert.equal(storageIn('note\n[{"id":"1","title":"other"},{"id":"2","title":"maid-teto-habits"}]\n', "maid-teto-habits"), "2");
  assert.equal(storageIn("[]", "x"), null);
  assert.equal(storageIn("oops", "x"), null);
});
