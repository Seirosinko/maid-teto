import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanModes, cleanPage, cleanSession, askedMode, modeAction, modeFacts } from "../src/modes.js";

test("modes: strange settings fall back to safe ones", () => {
  assert.deepEqual({ study: cleanModes(null).study }, { study: { name: "Study", focus: 25, rest: 5, pages: [] } });
  const m = cleanModes({ study: { focus: 9999, rest: 0, pages: [{ url: "notion.so" }, { url: "javascript:alert(1)" }, { name: "Quran", url: "https://quran.com/1" }, null] }, evil: { focus: 1 } });
  assert.deepEqual({ study: m.study }, { study: { name: "Study", focus: 240, rest: 0, pages: [{ name: "notion.so", url: "https://notion.so/" }, { name: "Quran", url: "https://quran.com/1" }] } });
});

test("modes: pages must be web addresses", () => {
  assert.equal(cleanPage({ url: "data:text/html,x" }), null);
  assert.equal(cleanPage({ url: "file:///C:/x" }), null);
  assert.equal(cleanPage({ url: "localhost:3000/a" }).url, "https://localhost:3000/a");
});

test("modes: only a clear 'I'm studying now' starts it without the AI", () => {
  for (const yes of ["I'm going to study", "im going to study now", "ok teto, i’m gonna study!", "let's study", "aku mau belajar dulu", "mau belajar", "start study mode"])
    assert.deepEqual(askedMode(yes), { start: "study" }, yes);
  for (const no of ["I'm going to study tomorrow", "I'm not going to study", "i'm going to study abroad", "should i study?", "i studied already", "nggak mau belajar", "remind me at 8 to study"])
    assert.equal(askedMode(no), null, no);
});

test("modes: her start and stop are checked", () => {
  assert.deepEqual(modeAction({ type: "start_mode", mode: "Study", minutes: 50 }, null), { start: "study", minutes: 50 });
  assert.deepEqual(modeAction({ type: "start_mode", mode: "study" }, null), { start: "study" });
  assert.equal(modeAction({ type: "start_mode", mode: "constructor" }, null), null);
  assert.equal(modeAction({ type: "start_mode", mode: "study" }, { mode: "study" }), null);
  assert.equal(modeAction({ type: "stop_mode" }, null), null);
  assert.deepEqual(modeAction({ type: "stop_mode" }, { mode: "study" }), { stop: true });
});

test("modes: she knows what is running", () => {
  assert.equal(cleanSession({ mode: "evil", phase: "focus" }), null);
  const s = cleanSession({ mode: "study", phase: "focus", left: 12 });
  assert.match(modeFacts(cleanModes(null), s), /study mode is ON: focusing, 12 min left/);
  assert.match(modeFacts(cleanModes(null), null), /No mode is running/);
});
