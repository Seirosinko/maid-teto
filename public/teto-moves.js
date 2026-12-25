// What Teto's body can do, as plain data. Used by the page (teto-body.js moves the bones) and by the
// server (src/chat.js checks what the AI wrote). No 3D code in here, so it can be tested with npm test.
//
// A move is a list of steps. Each step is a pose plus "t", the seconds she takes to get there. A step only says
// what changes; everything else stays as it was. After the last step she relaxes again.
// "right" and "left" are HER right and left. Lengths are in centimetres (she is about 160 cm), angles in degrees.

// Numbers a step can have: [lowest, highest].
export const NUMBERS = {
  turn: [-3600, 3600],   // whole body, + = to her left
  flip: [-720, 720],     // whole body over backwards (360 = a backflip), - = forwards
  roll: [-720, 720],     // whole body over sideways (360 = a cartwheel to her left)
  jump: [0, 60],         // height off the floor
  crouch: [0, 70],       // how far her hips go down, feet stay on the floor
  side: [-60, 60],       // walks sideways, + = to her left
  front: [-60, 60],      // walks towards you
  hips: [-14, 14],       // swings her hips, + = to her left
  bend: [-30, 100],      // bends forward, - = leans back
  lean: [-40, 40],       // upper body sideways, + = to her left
  twist: [-60, 60],      // upper body turns, + = to her left
  nod: [-40, 50],        // head, + = down
  look: [-75, 75],       // head turns, + = to her left
  tilt: [-35, 35],       // head tips to a shoulder, + = to her left
};
// Places a hand can go: [out from her middle on that hand's own side, height from the floor, in front of her],
// with the palm and finger direction that look natural there. `on` = the part of her it follows.
export const SPOTS = {
  down: null,
  hip: { p: [14, 101, 4], palm: "in", fingers: "indown" },
  belly: { p: [4, 107, 14], palm: "back", fingers: "in" },
  chest: { p: [5, 118, 15], palm: "back", fingers: "in" },
  heart: { p: [-3, 119, 15], palm: "back", fingers: "inup" },
  pray: { p: [1.5, 121, 20], palm: "in", fingers: "up" },
  othershoulder: { p: [-11, 124, 10], palm: "back", fingers: "in" },
  otherelbow: { p: [-13, 112, 15], palm: "back", fingers: "in" },
  back: { p: [4, 102, -15], palm: "back", fingers: "in" },
  side: { p: [58, 124, 4], palm: "down", fingers: "out" },
  front: { p: [12, 124, 50], palm: "down", fingers: "front" },
  up: { p: [16, 178, 4], palm: "front", fingers: "up" },
  wave: { p: [31, 143, 12], palm: "front", fingers: "up" },
  chin: { p: [2, 125, 12], palm: "in", fingers: "inup", on: "head" },
  mouth: { p: [1, 129, 14], palm: "back", fingers: "inup", on: "head" },
  cheek: { p: [9, 127, 9], palm: "in", fingers: "up", on: "head" },
  nose: { p: [0, 134, 13], palm: "back", fingers: "inup", on: "head" },
  eye: { p: [4, 138, 14], palm: "back", fingers: "inup", on: "head" },
  ear: { p: [13, 137, 3], palm: "in", fingers: "up", on: "head" },
  forehead: { p: [6, 146, 13], palm: "down", fingers: "in", on: "head" },
  head: { p: [6, 158, 4], palm: "down", fingers: "in", on: "head" },
  behindhead: { p: [6, 146, -15], palm: "front", fingers: "in", on: "head" },
  knee: { p: [9, 54, 12], palm: "back", fingers: "down", on: "leg" },
  toes: { p: [8, 10, 20], palm: "back", fingers: "down", on: "leg" },
};
export const DIRECTIONS = {
  in: [-1, 0, 0], out: [1, 0, 0], up: [0, 1, 0], down: [0, -1, 0], front: [0, 0, 1], back: [0, 0, -1],
  inup: [-1, 1, 0], indown: [-1, -1, 0.6], outup: [1, 1, 0], outdown: [1, -1, 0], frontup: [0, 1, 1], frontdown: [0, -1, 1],
};
// Hand shapes: how curled each finger is (0 straight, 1 closed): thumb, index, middle, ring, pinky.
export const SHAPES = {
  relaxed: [0.15, 0.15, 0.2, 0.25, 0.3], open: [0, 0, 0, 0, 0], fist: [0.9, 1, 1, 1, 1], point: [0.9, 0, 1, 1, 1],
  peace: [0.9, 0, 0, 1, 1], thumbsup: [-0.3, 1, 1, 1, 1], ok: [0.55, 0.6, 0, 0, 0], rock: [0.9, 0, 1, 1, 0],
  three: [0.9, 0, 0, 0, 1], four: [0.9, 0, 0, 0, 0], pinky: [0.9, 1, 1, 1, 0], gun: [-0.3, 0, 1, 1, 1],
  call: [-0.3, 1, 1, 1, 0], claw: [0.3, 0.45, 0.45, 0.45, 0.45], fingerheart: [0.45, 0.5, 1, 1, 1], halfheart: [0.1, 0.5, 0.5, 0.5, 0.5],
};
export const FACES = ["normal", "happy", "proud", "annoyed", "gentle", "shy", "worried", "surprised", "wink", "closed", "tongue", "pout", "love", "cry"];

// Small helpers for the dances below.
const flat = (x, z, y = 92) => ({ at: [x, y, z], shape: "fist", palm: "in" });
const floss = [{ t: 0.22, hips: -12, right: flat(-20, 18), left: flat(42, 8) }, { t: 0.22, hips: 12, right: flat(42, -6), left: flat(-16, -16) },
  { t: 0.22, hips: -12, right: flat(-16, -16), left: flat(42, -6) }, { t: 0.22, hips: 12, right: flat(42, 8), left: flat(-20, 18) }];
const reins = (up, foot) => ({ t: 0.2, crouch: up ? 6 : 14, right: { at: [-3, up ? 112 : 104, 30], shape: "fist", palm: "down" }, left: { at: [-1, up ? 108 : 100, 30], shape: "fist", palm: "down" }, [foot]: up ? [6, 14, 4] : [6, 0, 0] });
const lasso = (x, z, up, foot) => ({ t: 0.2, crouch: up ? 6 : 14, left: { at: [x, 172, z], shape: "fist" }, right: { at: [2, 108, 24], shape: "fist", palm: "back" }, [foot]: up ? [6, 14, 4] : [6, 0, 0] });
const wave = (x) => ({ t: 0.2, left: { at: [x, 143, 12], shape: "open", palm: "front", fingers: x > 32 ? "outup" : "up" } });
// ── Ready-made moves. Add your own here: the AI gets this list of names by itself. ──
// One-handed ones use her left hand, because on phones the speech bubble covers the right one.
export const MOVES = {
  wave: [{ ...wave(27), t: 0.4, tilt: 6 }, wave(38), wave(27), wave(38), wave(27), wave(38), wave(27)],
  spin: [{ t: 0.3, hands: { at: [34, 108, 6], shape: "open", palm: "down" } }, { t: 1.5, turn: 720 }],
  nod: [{ t: 0.2, nod: 20 }, { t: 0.2, nod: -4 }, { t: 0.2, nod: 20 }, { t: 0.2, nod: 0 }],
  shake: [{ t: 0.2, look: 28 }, { t: 0.3, look: -28 }, { t: 0.3, look: 28 }, { t: 0.3, look: -28 }, { t: 0.2, look: 0 }],
  bow: [{ t: 0.7, bend: 45, nod: 12, hands: { at: "belly" } }, { t: 0.7 }],
  jump: [{ t: 0.25, crouch: 16 }, { t: 0.25, crouch: 0, jump: 28, hands: { at: "up" } }, { t: 0.25, jump: 0, crouch: 14 }, { t: 0.25, crouch: 0, jump: 28 }, { t: 0.25, jump: 0, crouch: 10 }],
  dance: [
    { t: 0.35, hips: 9, lean: -6, tilt: 10, crouch: 4, right: { at: "up" }, left: { at: "hip" } }, { t: 0.35, hips: -9, lean: 6, tilt: -10 },
    { t: 0.35, hips: 9, lean: -6, tilt: 10, right: { at: "hip" }, left: { at: "up" } }, { t: 0.35, hips: -9, lean: 6, tilt: -10 },
    { t: 0.35, hips: 9, hands: { at: "wave", shape: "peace" } }, { t: 0.35, hips: -9, tilt: 10 }, { t: 0.8, hips: 0, turn: 360 },
    { t: 0.35, hips: 9, tilt: 10, right: { at: "eye", shape: "peace", palm: "front", fingers: "outup" }, left: { at: "hip" }, face: "wink" }, { t: 0.7 },
  ],
  peace: [{ t: 0.4, tilt: 8, left: { at: [16, 140, 16], shape: "peace", palm: "front", fingers: "up" }, face: "wink" }, { t: 1.6 }],
  thumbsup: [{ t: 0.4, left: { at: [16, 122, 32], shape: "thumbsup", palm: "in", fingers: "front" } }, { t: 1.5 }],
  heart: [{ t: 0.5, tilt: 6, hands: { at: [5, 119, 24], shape: "halfheart", palm: "in", fingers: "inup" }, face: "love" }, { t: 1.8 }],
  clap: [0, 1, 2, 3, 4].flatMap(() => [{ t: 0.16, hands: { at: [10, 120, 24], shape: "open", palm: "in", fingers: "frontup" } }, { t: 0.12, hands: { at: [1.5, 120, 24], shape: "open", palm: "in", fingers: "frontup" } }]),
  salute: [{ t: 0.35, right: { at: "forehead", shape: "open", palm: "down", fingers: "inup" } }, { t: 1.4 }],
  handsonhips: [{ t: 0.4, hands: { at: "hip" }, lean: 0, nod: -5 }, { t: 1.8 }],
  crossarms: [{ t: 0.5, right: { at: "otherelbow" }, left: { at: [-12, 108, 13], palm: "back", fingers: "in" }, look: 18, nod: -5 }, { t: 1.8 }],
  facepalm: [{ t: 0.4, left: { at: "eye", shape: "open" }, nod: 18, face: "closed" }, { t: 1.5 }],
  think: [{ t: 0.4, left: { at: "chin", shape: "point" }, right: { at: "otherelbow" }, tilt: 10, nod: -6 }, { t: 1.8 }],
  shrug: [{ t: 0.35, hands: { at: [34, 116, 16], shape: "open", palm: "up", fingers: "out" }, tilt: 12 }, { t: 1.1 }],
  stretch: [{ t: 0.8, hands: { at: [4, 180, 0], shape: "fist" }, bend: -10, nod: -12, face: "closed" }, { t: 0.6, lean: 12 }, { t: 0.7, lean: -12 }, { t: 0.4, lean: 0 }],
  cheer: [{ t: 0.3, hands: { at: "up", shape: "fist" }, jump: 14, face: "happy" }, { t: 0.22, jump: 0 }, { t: 0.22, jump: 14 }, { t: 0.22, jump: 0 }, { t: 0.4 }],
  blowkiss: [{ t: 0.4, left: { at: "mouth", shape: "open" }, face: "closed" }, { t: 0.4 }, { t: 0.5, left: { at: [16, 128, 46], shape: "open", palm: "up", fingers: "front" }, face: "wink" }, { t: 0.7 }],
  kick: [{ t: 0.35, hands: { at: [26, 118, 16], shape: "fist" }, rightfoot: [4, 14, -28] }, { t: 0.18, rightfoot: [4, 58, 58], bend: -12 }, { t: 0.35 }, { t: 0.4, rightfoot: [0, 0, 0], bend: 0 }],
  squat: [{ t: 0.6, crouch: 40, bend: 22, hands: { at: "front" } }, { t: 0.5, crouch: 0, bend: 0 }, { t: 0.6, crouch: 40, bend: 22 }, { t: 0.5, crouch: 0, bend: 0 }],
  march: [0, 1].flatMap(() => [
    { t: 0.3, rightfoot: [0, 28, 18], leftfoot: [0, 0, 0], left: { at: [16, 112, 26], shape: "fist" }, right: { at: [20, 96, -14], shape: "fist" } },
    { t: 0.3, rightfoot: [0, 0, 0], leftfoot: [0, 28, 18], right: { at: [16, 112, 26], shape: "fist" }, left: { at: [20, 96, -14], shape: "fist" } }]),
  sit: [{ t: 0.9, crouch: 66, rightfoot: [2, 3, -34], leftfoot: [2, 3, -34], hands: { at: [9, 52, 16], palm: "down", fingers: "front" } }, { t: 3 }],
  floss: [...floss, ...floss, ...floss],
  macarena: [
    { t: 0.3, hips: 5, right: { at: "front", shape: "open", palm: "down" } }, { t: 0.3, hips: -5, left: { at: "front", shape: "open", palm: "down" } },
    { t: 0.3, hips: 5, right: { at: "front", palm: "up" } }, { t: 0.3, hips: -5, left: { at: "front", palm: "up" } },
    { t: 0.3, hips: 5, right: { at: "othershoulder" } }, { t: 0.3, hips: -5, left: { at: "othershoulder" } },
    { t: 0.3, hips: 5, right: { at: "behindhead" } }, { t: 0.3, hips: -5, left: { at: "behindhead" } },
    { t: 0.3, hips: 5, right: { at: [-13, 100, 12], palm: "back", fingers: "indown" } }, { t: 0.3, hips: -5, left: { at: [-13, 100, 14], palm: "back", fingers: "indown" } },
    { t: 0.3, hips: 5, right: { at: "hip" } }, { t: 0.3, hips: -5, left: { at: "hip" } },
    { t: 0.3, hips: 13 }, { t: 0.3, hips: -13 }, { t: 0.3, hips: 13 }, { t: 0.3, hips: 0, jump: 12, turn: 90 }, { t: 0.2, jump: 0 },
  ],
  dab: [{ t: 0.3, crouch: 5, hands: { at: "chest", shape: "fist" } }, { t: 0.16, lean: -10, twist: -8, nod: 34, look: -32, tilt: -8, left: { at: [48, 162, 6], shape: "open", palm: "down", fingers: "outup" }, right: { at: [-6, 143, 20], shape: "open", palm: "back", fingers: "inup" } }, { t: 1.3 }],
  gangnam: [reins(true, "leftfoot"), reins(false, "leftfoot"), reins(true, "leftfoot"), reins(false, "leftfoot"), reins(true, "rightfoot"), reins(false, "rightfoot"), reins(true, "rightfoot"), reins(false, "rightfoot"),
    lasso(6, 10, true, "leftfoot"), lasso(18, 16, false, "leftfoot"), lasso(26, 4, true, "leftfoot"), lasso(14, -4, false, "leftfoot"), lasso(6, 10, true, "rightfoot"), lasso(18, 16, false, "rightfoot"), lasso(26, 4, true, "rightfoot"), lasso(14, -4, false, "rightfoot")],
  robot: [
    { t: 0.15, look: 30, right: { at: [20, 108, 36], shape: "open", palm: "in", fingers: "front" }, left: { at: [30, 84, 4], shape: "open", palm: "in", fingers: "down" }, face: "normal" }, { t: 0.35 },
    { t: 0.15, look: -30, twist: 20, right: { at: [30, 84, 4], palm: "in", fingers: "down" }, left: { at: [20, 108, 36], palm: "in", fingers: "front" } }, { t: 0.35 },
    { t: 0.15, look: 0, twist: 0, hands: { at: [40, 144, 4], palm: "front", fingers: "up" } }, { t: 0.35 }, { t: 0.15, tilt: 20, twist: -20, right: { at: [40, 102, 4], palm: "back", fingers: "down" } }, { t: 0.35 },
    { t: 0.15, tilt: -20, twist: 20, right: { at: [40, 144, 4], palm: "front", fingers: "up" }, left: { at: [40, 102, 4], palm: "back", fingers: "down" } }, { t: 0.35 }, { t: 0.15, tilt: 0, twist: 0, bend: 35, hands: { at: [30, 84, 14], palm: "in", fingers: "down" } }, { t: 0.4 },
  ],
  takethel: [0, 1, 2].flatMap(() => [{ t: 0.22, tilt: 10, jump: 5, left: { at: [5, 147, 14], shape: "gun", palm: "front", fingers: "up" }, right: { at: "hip" }, leftfoot: [24, 14, 4], rightfoot: [0, 0, 0], face: "tongue" }, { t: 0.18, jump: 0, leftfoot: [4, 0, 0] }, { t: 0.22, tilt: -10, jump: 5, rightfoot: [24, 14, 4] }, { t: 0.18, jump: 0, rightfoot: [4, 0, 0] }]),
  backflip: [{ t: 0.35, crouch: 32, bend: 20, hands: { at: [20, 92, -20], shape: "fist" } }, { t: 0.22, crouch: 0, bend: -12, jump: 34, flip: 60, hands: { at: "up", shape: "open" } }, { t: 0.42, jump: 58, flip: 270, crouch: 26, bend: 20, hands: { at: "knee" } }, { t: 0.2, jump: 0, flip: 360, crouch: 28, bend: 24, hands: { at: "front" } }, { t: 0.35, crouch: 0, bend: 0, hands: { at: "up", shape: "fist" }, face: "happy" }, { t: 0.8 }],
  cartwheel: [{ t: 0.35, hands: { at: "up", shape: "open" }, side: -45, rightfoot: [16, 0, 0], leftfoot: [16, 0, 0] }, { t: 0.9, roll: 360, side: 45, rightfoot: [30, 0, 0], leftfoot: [30, 0, 0] }, { t: 0.7, rightfoot: [6, 0, 0], leftfoot: [6, 0, 0], face: "happy" }],
  fidget: [{ t: 0.4, hands: { at: [1.5, 106, 20], shape: "point", palm: "back", fingers: "in" }, nod: 12, tilt: 6, face: "shy" }, { t: 0.3, hands: { at: [4, 106, 20], shape: "point", palm: "back", fingers: "in" } },
    { t: 0.3, hands: { at: [1.5, 106, 20], shape: "point", palm: "back", fingers: "in" } }, { t: 0.3, hands: { at: [4, 106, 20], shape: "point", palm: "back", fingers: "in" } }, { t: 0.8, hands: { at: [1.5, 106, 20], shape: "point", palm: "back", fingers: "in" } }],
};

// ── Checking what the AI wrote: anything unknown is dropped, every number is kept inside its limits. ──
const CIRCLES = ["turn", "flip", "roll"];
const MAX_STEPS = 60, MAX_SECONDS = 25;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const number = (v) => (typeof v === "number" || (typeof v === "string" && v.trim())) && Number.isFinite(Number(v)) ? Number(v) : null;
const has = (o, k) => typeof k === "string" && Object.hasOwn(o, k);
const key = (v) => (typeof v === "string" ? v.toLowerCase().replace(/[^a-z]/g, "") : "");
const point = (v, lo, hi) => (Array.isArray(v) && v.length === 3 && v.every((n) => number(n) !== null) ? v.map((n, i) => clamp(Number(n), lo[i], hi[i])) : null);

function cleanHand(raw) {
  if (typeof raw === "string") raw = { at: raw };
  if (!raw || typeof raw !== "object") return null;
  const out = {}, at = point(raw.at, [-45, 0, -40], [75, 200, 75]);
  if (at) out.at = at; else if (has(SPOTS, key(raw.at))) out.at = key(raw.at);
  if (has(SHAPES, key(raw.shape))) out.shape = key(raw.shape);
  for (const k of ["palm", "fingers"]) if (has(DIRECTIONS, key(raw[k]))) out[k] = key(raw[k]);
  return Object.keys(out).length ? out : null;
}

function cleanStep(raw) {
  if (!raw || typeof raw !== "object") return null;
  const out = { t: clamp(number(raw.t) ?? 0.5, 0.08, 6) };
  for (const [k, [lo, hi]] of Object.entries(NUMBERS)) { const n = number(raw[k]); if (n !== null) out[k] = clamp(n, lo, hi); }
  for (const k of ["hands", "right", "left"]) { const h = cleanHand(raw[k]); if (h) out[k] = h; }
  // "Arms out" sometimes comes as right [40,..] and left [-40,..], like on a map. Both should count outwards.
  const [r, l] = [out.right?.at, out.left?.at];
  if (Array.isArray(r) && Array.isArray(l) && Math.abs(r[0] + l[0]) < 6 && Math.abs(r[1] - l[1]) < 6 && Math.abs(r[0]) >= 12) for (const p of [r, l]) p[0] = Math.abs(p[0]);
  for (const k of ["rightfoot", "leftfoot"]) { const f = point(raw[k], [-25, 0, -60], [60, 100, 75]); if (f) out[k] = f; }
  if (FACES.includes(key(raw.face))) out.face = key(raw.face);
  return out;
}

/** Lets a move use ready-made ones inside it: the step { do: "bow" } becomes the steps of "bow", then back to standing. */
function unfold(steps) {
  const out = [], at = { turn: 0, flip: 0, roll: 0 };
  for (const step of steps) {
    const name = has(MOVES, key(step?.do)) ? key(step.do) : null, list = name ? MOVES[name] : [step];
    const start = { ...at }, used = {};
    for (const s of list) {
      const next = name ? { ...s } : s;
      for (const k of CIRCLES) if (number(next?.[k]) !== null) { if (name) next[k] += start[k]; at[k] = number(next[k]); }
      out.push(next); Object.assign(used, s);
    }
    if (!name) continue;
    const back = { t: 0.35 };
    for (const k of Object.keys(used)) {
      if (k === "right" || k === "left" || k === "hands") back[k] = "down";
      else if (k.endsWith("foot")) back[k] = [0, 0, 0];
      else if (k === "face") back.face = "normal";
      else if (k !== "t" && !CIRCLES.includes(k)) back[k] = 0;
    }
    out.push(back);
  }
  return out;
}

/**
 * Turns the AI's answer into a safe move: { name?, steps, repeat, speed }, or null when there's nothing to do.
 * Accepts "wave", { name: "wave", repeat: 2, speed: 1.5 } or { steps: [...], repeat, speed }.
 */
export function cleanMove(raw) {
  if (typeof raw === "string") raw = { name: raw };
  if (Array.isArray(raw)) raw = { steps: raw };
  if (!raw || typeof raw !== "object") return null;
  const steps = unfold((Array.isArray(raw.steps) ? raw.steps : []).slice(0, MAX_STEPS)).slice(0, MAX_STEPS).map(cleanStep).filter(Boolean);
  const name = has(MOVES, key(raw.name)) ? key(raw.name) : null;
  if (!steps.length && !name) return null;
  const speed = clamp(number(raw.speed) || 1, 0.3, 3), list = steps.length ? steps : MOVES[name];
  const once = list.reduce((s, x) => s + x.t, 0) / speed;
  const most = Math.max(1, Math.min(Math.floor(MAX_SECONDS / once), Math.floor(MAX_STEPS / list.length)));
  const repeat = clamp(Math.round(number(raw.repeat) || 1), 1, most);
  return { ...(steps.length ? { steps } : { name }), repeat, speed };
}

/**
 * A clean move as full poses, one for each step (repeats and speed worked out), ending with her relaxed.
 * Each pose has every number, both hands (null = arm hanging down) and both feet.
 */
export function keyPoses(move) {
  const list = move.steps ?? MOVES[move.name], poses = [];
  let now = { ...Object.fromEntries(Object.keys(NUMBERS).map((k) => [k, 0])), right: null, left: null, rightfoot: [0, 0, 0], leftfoot: [0, 0, 0], face: null };
  for (let r = 0; r < move.repeat; r++) {
    const turned = now;                    // spins add up when a move repeats
    for (const { t, hands, right, left, ...rest } of list) {
      now = { ...now, ...rest, t: t / move.speed };
      for (const k of CIRCLES) if (rest[k] !== undefined) now[k] = turned[k] + rest[k];
      for (const [side, own] of [["right", right], ["left", left]]) {
        const change = { ...hands, ...own };
        if (!Object.keys(change).length) continue;
        // A new place brings its own natural palm and fingers; the hand shape stays until it's changed.
        const next = change.at !== undefined ? { shape: now[side]?.shape, ...change } : { ...now[side], ...change };
        now[side] = next.at === "down" ? { shape: next.shape } : next;
      }
      poses.push(now);
    }
  }
  const last = poses.at(-1);
  // Hold a pose the AI made for a moment, so you can see it before she relaxes.
  if (move.steps && Object.keys(list.at(-1)).length > 1) poses.push({ ...last, t: 0.9 });
  // Relax: arms down, and turn on to the nearest full circle so she faces you again.
  poses.push({ ...now, ...Object.fromEntries(Object.keys(NUMBERS).map((k) => [k, 0])), ...Object.fromEntries(CIRCLES.map((k) => [k, Math.round(last[k] / 360) * 360])), right: null, left: null, rightfoot: [0, 0, 0], leftfoot: [0, 0, 0], face: null, t: clamp(0.45 + Math.max(last.crouch, last.bend) / 120, 0.45, 1) });
  return poses;
}

/** How much room a move needs, in centimetres: how high, how far to her right and left, and whether her feet matter. */
export function roomFor(poses) {
  let top = 160, right = 25, left = 25, feet = false;
  for (const p of poses) {
    if (p.flip || p.roll) { feet = true; top = 230; if (p.roll) right = left = 110; }
    top = Math.max(top, 160 + p.jump);
    for (const [side, s] of [["right", -1], ["left", 1]]) {
      const at = Array.isArray(p[side]?.at) ? p[side].at : SPOTS[p[side]?.at]?.p, foot = p[side + "foot"];
      const reach = Math.max(at ? at[0] + 12 : 25, 12 + foot[0]) + p.side * s;
      if (s < 0) right = Math.max(right, reach); else left = Math.max(left, reach);
      if (at) top = Math.max(top, at[1] + 14 + p.jump);
      if (foot[1] > 8 || Math.abs(foot[2]) > 15 || Math.abs(foot[0]) > 15) feet = true;
    }
    if (p.crouch > 20) feet = true;
  }
  return { top, right, left, feet };
}

// ── Safety net: you clearly asked for a ready-made move, but the AI didn't send one. English and Indonesian. ──
const ASKED = {
  wave: /\b(wave|lambai\w*|melambai\w*|dadah)\b/, spin: /\b(spin|twirl|putar|berputar|muter)\b/, nod: /\b(nod|angguk\w*|mengangguk)\b/,
  shake: /\b(shake your head|geleng\w*|menggeleng)\b/, bow: /\b(bow|membungkuk|bungkuk)\b/, jump: /\b(jump|hop|lompat|loncat|melompat)\b/,
  dance: /\b(dance|joget|menari|nari)\b/, clap: /\b(clap|tepuk tangan)\b/, salute: /\b(salute|hormat)\b/, sit: /\b(sit|sit down|duduk)\b/,
  kick: /\b(kick|tendang|menendang)\b/, squat: /\b(squat|jongkok)\b/, stretch: /\b(stretch|peregangan)\b/, heart: /\b(heart sign|heart hands|make a heart|bikin hati|bentuk hati)\b/,
  peace: /\b(peace sign|peace)\b/, thumbsup: /\b(thumbs? up|jempol)\b/, shrug: /\bshrug\b/, floss: /\bfloss\b/, dab: /\bdab\b/, macarena: /\bmacarena\b/, gangnam: /\bgangnam\b/, robot: /\brobot dance\b/, backflip: /\b(backflip|salto)\b/, cartwheel: /\bcartwheel\b/, facepalm: /\bfacepalm\b/, crossarms: /\b(cross your arms|lipat tangan)\b/, march: /\b(march|walk in place|jalan di tempat)\b/,
};
export function askedMove(message) {
  const text = String(message).toLowerCase().trim();
  // Only short messages that read like a request: "teto spin!" yes, "my dog can jump really high" no.
  if (text.split(/\s+/).length > 8 || /\b(don'?t|do not|stop|never|jangan|i|my|we|aku|saya|gue)\b/.test(text.replace(/\bfor me\b/g, ""))) return null;
  const name = Object.keys(ASKED).find((n) => ASKED[n].test(text));
  return name ? cleanMove(name) : null;
}
