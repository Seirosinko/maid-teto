import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { databases, pageId, readId, writeId, makeDatabases } from "../scripts/notion-setup.mjs";
import { makeEntry, toProperties } from "../src/money.js";
import { readingRow } from "../src/reading.js";

// config.js with the two currencies the app falls back to.
const template = readFileSync(new URL("../config.example.js", import.meta.url), "utf8").replaceAll("\r\n", "\n")
  .replace('{ code: "USD", notion: "" },', '{ code: "EGP", notion: "" },\n    { code: "IDR", notion: "" },');
const ID = "0123456789abcdef0123456789abcdef";

test("page id from the links Notion gives", () => {
  assert.equal(pageId(`https://www.notion.so/My-Money-${ID}?pvs=4`), ID);
  assert.equal(pageId(`https://app.notion.com/p/${ID}`), ID);
  assert.equal(pageId("01234567-89ab-cdef-0123-456789abcdef"), ID);
  assert.equal(pageId("https://www.notion.so/"), null);
  assert.equal(pageId(""), null);
});

const db = (code) => databases().find((d) => (code ? d.code === code : !d.code));

test("an id is filled in and the rest of the file stays the same, in config.js and in the older file", () => {
  const old = '{ "vars": {\n\t"NOTION_EGP_SOURCE": "",\n\t"NOTION_IDR_SOURCE": "mine",\n\t"NOTION_READING_SOURCE": ""\n} }';
  for (const text of [template, old]) for (const d of [db("EGP"), db()]) {
    assert.equal(readId(text, d), "");
    const next = writeId(text, d, "abc");
    assert.equal(readId(next, d), "abc");
    assert.equal(next.length, text.length + 3);
    assert.equal(next.replace('"abc"', '""'), text);
  }
  assert.equal(readId(old, db("IDR")), "mine");
  assert.equal(readId("{}", db("EGP")), null);
});

test("the databases have every column the app writes, with the same type", () => {
  const { entry } = makeEntry({ amount: 5, item: "tea", notes: "x" }, { date: "2026-12-24" });
  const rows = { NOTION_EGP_SOURCE: toProperties(entry), NOTION_IDR_SOURCE: toProperties(entry),
    NOTION_READING_SOURCE: readingRow({ title: "A", volume: "1", chapter: "2", date: "2026-12-24", minutes: 5 }) };
  for (const db of databases()) {
    const types = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Object.keys(v)[0]]).sort());
    const { Net, Month, ...filled } = db.properties; // these two are worked out by Notion
    assert.deepEqual(types(filled), types(rows[db.setting]), db.name);
  }
});

test("makes only the missing databases and saves each id", async (t) => {
  const calls = [], saved = {};
  t.mock.method(globalThis, "fetch", async (url, o) => {
    calls.push({ url, body: JSON.parse(o.body) });
    return new Response(JSON.stringify({ id: "db", data_sources: [{ id: `source-${calls.length}` }] }));
  });
  const text = writeId(template, db("IDR"), "mine");
  await makeDatabases({ NOTION_TOKEN: "t" }, ID, text, (d, v) => { saved[d.setting] = v; }, () => {});
  assert.deepEqual(saved, { NOTION_EGP_SOURCE: "source-1", NOTION_READING_SOURCE: "source-4" });
  assert.deepEqual(calls.map((c) => c.url.split("/v1/")[1]), ["databases", "views", "views", "databases", "views", "views"]);
  assert.deepEqual(calls[0].body.parent, { type: "page_id", page_id: ID });
  assert.ok(calls[3].body.initial_data_source.properties.Reading.title);
  assert.deepEqual([calls[5].body.database_id, calls[5].body.data_source_id, calls[5].body.name], ["db", "source-4", "Books"]);
});

test("a view Notion refuses doesn't stop the setup", async (t) => {
  const saved = [], said = [];
  t.mock.method(globalThis, "fetch", async (url) => (url.endsWith("/views") ? new Response('{"message":"no"}', { status: 400 }) : new Response(JSON.stringify({ id: "db", data_sources: [{ id: "s" }] }))));
  await makeDatabases({ NOTION_TOKEN: "t" }, ID, template, (d) => saved.push(d.setting), (s) => said.push(s));
  assert.equal(saved.length, 3);
  assert.equal(said.filter((s) => /couldn't add/.test(s)).length, 6);
});

test("views only use columns that exist", () => {
  for (const d of databases()) for (const v of d.views) {
    const used = [...JSON.stringify(v).matchAll(/"(?:property|property_id)":"(\w+)"/g)].map((m) => m[1]);
    assert.ok(used.length);
    for (const name of used) assert.ok(d.properties[name], `${v.name}: ${name}`);
  }
});
