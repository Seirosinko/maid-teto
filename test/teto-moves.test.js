import { test } from "node:test";
import assert from "node:assert/strict";
import { MOVES, NUMBERS, SPOTS, askedMove, cleanMove, keyPoses, roomFor } from "../public/teto-moves.js";

test("every ready-made move is valid and nothing in it is dropped", () => {
  for (const [name, steps] of Object.entries(MOVES)) {
    assert.deepEqual(cleanMove({ steps }).steps, steps, name);
    assert.ok(keyPoses(cleanMove(name)).every((p) => Object.values(p).every((v) => !Number.isNaN(v))), name);
  }
});

test("what the AI writes is checked: unknown things go, numbers stay in range", () => {
  const { steps, repeat, speed } = cleanMove({ steps: [
    { t: 99, crouch: 500, turn: "180", evil: 1, right: { at: "Behind Head", shape: "banana" }, left: { at: [1, 2] }, leftfoot: [0, 999, 0], face: "<b>" }, "junk", null,
  ], repeat: 1e9, speed: 50 });
  assert.deepEqual(steps, [{ t: 6, crouch: 70, turn: 180, right: { at: "behindhead" }, leftfoot: [0, 100, 0] }]);
  assert.ok(repeat <= 60 && speed === 3);
  for (const bad of [null, "", "none", "constructor", 5, {}, [], { steps: [] }, { name: "__proto__" }]) assert.equal(cleanMove(bad), null);
  assert.ok(keyPoses(cleanMove({ name: "wave", repeat: 999 })).reduce((s, p) => s + p.t, 0) < 30);
});

test("arms out: both sides count outwards", () => {
  const { steps } = cleanMove({ steps: [{ right: { at: [40, 126, 0] }, left: { at: [-40, 126, 0] } }] });
  assert.deepEqual([steps[0].right.at[0], steps[0].left.at[0]], [40, 40]);
});

test("steps build on each other, and she relaxes at the end", () => {
  const poses = keyPoses(cleanMove({ steps: [{ t: 0.4, left: { at: "nose", shape: "point" } }, { t: 1, turn: 360 }, { t: 0.2, left: { at: "down" } }], repeat: 2 }));
  assert.deepEqual(poses[1].left, { shape: "point", at: "nose" });
  assert.equal(poses[2].left.at, undefined);
  assert.equal(poses[4].turn, 720);          // the second round turns on, not back
  const end = poses.at(-1);
  assert.equal(end.turn % 360, 0);
  assert.ok(Object.keys(NUMBERS).every((k) => k === "turn" || end[k] === 0) && end.left === null);
});

test("ready-made moves can be chained inside a move", () => {
  const move = cleanMove({ steps: [{ do: "bow" }, { do: "spin" }, { do: "spin" }, { do: "nope", t: 1 }] });
  const poses = keyPoses(move);
  assert.equal(Math.max(...poses.map((p) => p.turn)), 1440);   // the second spin starts where the first ended
  assert.ok(poses.some((p) => p.bend === 45));
  assert.equal(poses.find((p) => p.turn > 0).bend, 0);         // she stands up again before spinning
});

test("the camera knows how much room a move needs", () => {
  const room = (m) => roomFor(keyPoses(cleanMove(m)));
  assert.equal(room("squat").feet, true);
  assert.equal(room("nod").feet, false);
  assert.ok(room("jump").top > room("nod").top);
  assert.ok(room({ steps: [{ left: { at: "side" } }] }).left > SPOTS.side.p[0]);
});

test("safety net: only clear requests, in English and Indonesian", () => {
  for (const [text, name] of [["teto spin!", "spin"], ["can you wave for me", "wave"], ["coba loncat dong", "jump"], ["joget dong", "dance"], ["duduk", "sit"]]) assert.equal(askedMove(text)?.name, name, text);
  for (const text of ["i went to a dance today", "don't jump", "jangan loncat", "hello", "my dog can sit"]) assert.equal(askedMove(text), null, text);
});
