// Moves Teto's bones. teto-moves.js says WHAT a pose is ("right hand on the hip"); this file works out the joint
// angles for it (inverse kinematics: shoulder and elbow are solved from where the hand should be).
import { Matrix4, Quaternion, Vector3 } from './three-mmd.js';
import { DIRECTIONS, SHAPES, SPOTS, keyPoses, roomFor } from './teto-moves.js';

export const CM = 0.129;                                   // model units in one centimetre
const RAD = Math.PI / 180, X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const quat = (axis, angle) => new Quaternion().setFromAxisAngle(axis, angle);
const between = (a, b) => new Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const smooth = p => p * p * (3 - 2 * p);
const SIDES = { right: ['右', -1], left: ['左', 1] };
const FINGERS = ['人指', '中指', '薬指', '小指'];

/** A rotation from "fingers point along f, palm faces p". */
function frame(f, p) {
  const x = f.clone().normalize(), z = p.clone().addScaledVector(x, -p.dot(x));
  if (z.lengthSq() < 1e-4) z.set(0, 1, 0.3).addScaledVector(x, -(x.y + 0.3 * x.z));
  z.normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z));
}

/** Where the elbow or knee goes: a + b are the lengths of the two parts, `pole` is the way the joint sticks out. */
function joint(from, to, a, b, pole) {
  const line = to.clone().sub(from), d = clamp(line.length(), Math.abs(a - b) + 0.05, (a + b) * 0.995);
  line.normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  const out = pole.clone().addScaledVector(line, -pole.dot(line)).normalize();
  return { mid: from.clone().addScaledVector(line, along).addScaledVector(out, Math.sqrt(Math.max(0, a * a - along * along))), end: from.clone().addScaledVector(line, d) };
}

export function makeBody(mesh) {
  const bones = Object.fromEntries(mesh.skeleton.bones.map(b => [b.name, b]));
  // Where every bone is when she stands still. All her bones start unrotated, so these are also the directions.
  mesh.updateMatrixWorld(true);
  const home = {}, toMesh = mesh.matrixWorld.clone().invert();
  for (const [name, b] of Object.entries(bones)) home[name] = b.getWorldPosition(new Vector3()).applyMatrix4(toMesh);
  const groove = bones['グルーブ'], grooveHome = groove.position.clone();
  const span = (a, b) => home[b].clone().sub(home[a]);

  // ── Arms ──
  const arm = {};
  for (const [side, [J, s]] of Object.entries(SIDES)) {
    const along = span(J + '手首', J + '中指１').normalize();
    arm[side] = {
      J, s, upper: span(J + '腕', J + 'ひじ'), lower: span(J + 'ひじ', J + '手首'), hand: span(J + '手首', J + '中指１').length() * 1.15,
      // At rest the fingers point down and out, and the palm faces her leg.
      rest: frame(along, new Vector3(-s * -along.y, -Math.abs(along.x), 0)), palm: new Vector3(-s * -along.y, -Math.abs(along.x), 0).normalize(), along,
    };
  }

  /** The joint angles for one pose's upper body: { bone name: rotation }. */
  function solve(pose) {
    const out = {};
    const set = (name, q) => { out[name] = q; };
    // Bending is shared by the spine, so her back curves instead of folding.
    const spine = f => quat(Y, pose.twist * RAD * f).multiply(quat(X, pose.bend * RAD * f)).multiply(quat(Z, -pose.lean * RAD * f));
    set('上半身', spine(0.55)); set('上半身2', spine(0.45));
    // Bending far forward also tips the hips a little.
    set('下半身', quat(Z, pose.hips * 0.9 * RAD).multiply(quat(X, Math.max(0, pose.bend - 40) * 0.4 * RAD)));
    const head = f => quat(Y, pose.look * RAD * f).multiply(quat(X, pose.nod * RAD * f)).multiply(quat(Z, -pose.tilt * RAD * f));
    set('首', head(0.4)); set('頭', head(0.6));
    // Head compared with her chest: hands on her face follow it.
    const neck = q => v => v.clone().sub(home['首']).applyQuaternion(q).add(home['首']);
    const followHead = neck(out['首'].clone().multiply(out['頭']));
    const chestTurn = out['上半身'].clone().multiply(out['上半身2']);

    for (const side of ['right', 'left']) {
      const a = arm[side], { J, s } = a, hand = pose[side];
      const shape = SHAPES[hand?.shape] ?? SHAPES.relaxed;
      fingers(set, side, shape, hand?.shape);
      if (!hand?.at) {
        // Hanging down next to her body, and still hanging straight down when she bends.
        const hang = quat(Z, -s * 0.5), upright = new Quaternion().slerp(chestTurn.clone().invert(), 0.75);
        set(J + '肩', new Quaternion()); set(J + '腕', upright.multiply(hang)); set(J + 'ひじ', new Quaternion());
        set(J + '手捩', new Quaternion()); set(J + '手首', new Quaternion());
        continue;
      }
      const spot = Array.isArray(hand.at) ? { p: hand.at } : SPOTS[hand.at];
      const dir = name => { const [x, y, z] = DIRECTIONS[name]; return new Vector3(x * s, y, z).normalize(); };
      let target = new Vector3(spot.p[0] * s, spot.p[1], spot.p[2]).multiplyScalar(CM);
      if (spot.on === 'head') target = followHead(target);
      const toChest = chestTurn.clone().invert();
      if (spot.on === 'leg') target.sub(home['上半身']).applyQuaternion(toChest).add(home['上半身']);
      const wantF = hand.fingers ?? (hand.palm ? null : spot.fingers), wantP = hand.palm ?? spot.palm;
      // High hands lift the shoulder.
      const lift = clamp((target.y - home[J + '腕'].y) / 6, 0, 1) * 0.35;
      const shoulder = quat(Z, s * lift);
      const from = home[J + '腕'].clone().sub(home[J + '肩']).applyQuaternion(shoulder).add(home[J + '肩']);
      // Elbows point out and down; for hands behind her they point back.
      const pole = new Vector3(s * (target.y > from.y + 2 ? 1 : 0.75), target.y > from.y + 2 ? 0.1 : -0.7, target.z < -0.5 ? -1 : -0.45);
      // A pointing finger touches the target with its tip, anything else with the middle of the hand.
      const reach = hand.shape === 'point' ? 1.75 : 0.75;
      let f = wantF ? dir(wantF) : target.clone().sub(from).normalize(), bend;
      for (let i = 0; i < 3; i++) {                   // the wrist sits one hand length before the target
        bend = joint(from, target.clone().addScaledVector(f, -a.hand * reach), a.upper.length(), a.lower.length(), pole);
        if (!wantF) f = bend.end.clone().sub(bend.mid).normalize();
      }
      const fore = bend.end.clone().sub(bend.mid).normalize();
      const p = wantP ? dir(wantP) : new Vector3(0, -1, 0);
      const qUpper = between(a.upper, bend.mid.clone().sub(from));
      const qFore = qUpper.clone().multiply(between(a.lower, fore.clone().applyQuaternion(qUpper.clone().invert())));
      // Turn the forearm until the palm faces the right way, then bend the wrist for what's left (as far as a wrist goes).
      const palmNow = a.palm.clone().applyQuaternion(qFore), flat = p.clone().addScaledVector(fore, -p.dot(fore));
      let roll = 0;
      if (flat.lengthSq() > 0.02) roll = Math.atan2(new Vector3().crossVectors(palmNow, flat).dot(fore), palmNow.dot(flat));
      const qTwist = quat(fore, roll).multiply(qFore), qHand = frame(f, p).multiply(a.rest.clone().invert());
      const wrist = qTwist.clone().invert().multiply(qHand), angle = 2 * Math.acos(clamp(Math.abs(wrist.w), 0, 1));
      if (angle > 1.25) wrist.copy(new Quaternion().slerp(wrist, 1.25 / angle));
      set(J + '肩', shoulder);
      set(J + '腕', shoulder.clone().invert().multiply(qUpper));
      set(J + 'ひじ', qUpper.clone().invert().multiply(qFore));
      set(J + '手捩', qFore.clone().invert().multiply(qTwist));
      set(J + '手首', wrist);
    }
    return out;
  }

  function fingers(set, side, [thumb, ...curls], shape) {
    const { J, palm, along } = arm[side], curl = new Vector3().crossVectors(along, palm).normalize();
    FINGERS.forEach((name, i) => {
      const spread = shape === 'peace' ? [0.16, -0.16, 0, 0][i] : shape === 'open' || shape === 'claw' ? [0.1, 0.03, -0.05, -0.13][i] : 0;
      [1.35, 1.6, 1.0].forEach((most, k) => {
        const q = quat(curl, curls[i] * most);
        set(J + name + '１２３'[k], k ? q : quat(palm, spread * arm[side].s).multiply(q));
      });
    });
    // The thumb first swings across the palm, then curls.
    const s = arm[side].s, tip = span(J + '親指１', J + '親指２').normalize();
    const across = quat(along, s * Math.max(0, thumb) * 0.9), thumbCurl = new Vector3().crossVectors(tip, along.clone().negate().addScaledVector(palm, 0.6)).normalize();
    set(J + '親指０', across.multiply(quat(thumbCurl, thumb * 0.35))); set(J + '親指１', quat(thumbCurl, thumb * 0.7)); set(J + '親指２', quat(thumbCurl, thumb * 0.9));
  }

  // ── Legs: solved every frame, so her feet stay put while her hips move ──
  function legs(pose) {
    const hipTurn = bones['下半身'].quaternion;
    for (const [side, [J, s]] of Object.entries(SIDES)) {
      const [x, y, z] = pose[side + 'foot'];
      const from = home[J + '足'].clone().sub(home['下半身']).applyQuaternion(hipTurn).add(home['下半身']).add(groove.position).sub(grooveHome);
      const ankle = home[J + '足首'].clone().add(new Vector3(x * s, y, z).multiplyScalar(CM));
      const thigh = span(J + '足', J + 'ひざ'), shin = span(J + 'ひざ', J + '足首');
      const { mid, end } = joint(from, ankle, thigh.length(), shin.length(), new Vector3(s * 0.12, 0, 1));
      const qThigh = between(thigh, mid.clone().sub(from)), qShin = between(shin, end.clone().sub(mid));
      bones[J + '足'].quaternion.copy(hipTurn).invert().multiply(qThigh);
      bones[J + 'ひざ'].quaternion.copy(qThigh).invert().multiply(qShin);
      // The foot is flat on the floor, and hangs a little when it's in the air or behind her.
      const drop = clamp(Math.max(y / 40, -z / 25), 0, 1) * 0.9;
      bones[J + '足首'].quaternion.copy(qShin).invert().multiply(quat(X, drop));
    }
  }

  let keys = null, at = 0, startedAt = 0, still = null;
  const relaxed = () => keyPoses({ steps: [{ t: 0.1 }], repeat: 1, speed: 1 }).at(-1);
  const TWISTS = ['１', '２', '３'].map((_, i) => ['手捩' + (i + 1), (i + 1) / 4]);

  return {
    /** Start a clean move (see cleanMove). A move that's still running flows into the new one. */
    play(move, now) {
      const from = this.pose, first = { pose: from ?? relaxed(), angles: this.angles ?? solve(relaxed()), end: 0 };
      if (from) first.pose = { ...from, turn: from.turn % 360, flip: from.flip % 360, roll: from.roll % 360 };
      let end = 0;
      const poses = keyPoses(move);
      keys = [first, ...poses.map(pose => ({ pose, angles: solve(pose), end: end += pose.t }))];
      at = 1; startedAt = now;
      return { seconds: end, room: roomFor(poses) };
    },
    /** Put every bone in place for this moment. `idle` = { breath, sway, lookX, lookY }. Returns { turn, place, face, active }: how to turn and place the whole model. */
    update(now, idle) {
      still ??= { pose: relaxed(), angles: solve(relaxed()) };
      let pose = still.pose, angles = still.angles, active = false, face = null;
      if (keys) {
        const t = now - startedAt;
        while (at < keys.length && t >= keys[at].end) at++;
        if (at >= keys.length) keys = null;
        else {
          const a = keys[at - 1], b = keys[at], p = (t - a.end) / (b.end - a.end), e = smooth(p);
          active = true; face = (p > 0.3 || at === 1 ? b : a).pose.face;
          pose = { ...b.pose };
          for (const k of Object.keys(b.pose)) if (typeof b.pose[k] === 'number') pose[k] = a.pose[k] + (b.pose[k] - a.pose[k]) * (k === 'jump' ? (b.pose.jump > a.pose.jump ? 1 - (1 - p) ** 2 : p * p) : e);
          for (const k of ['rightfoot', 'leftfoot']) pose[k] = a.pose[k].map((n, i) => n + (b.pose[k][i] - n) * e);
          angles = {};
          for (const name of Object.keys(b.angles)) angles[name] = a.angles[name].clone().slerp(b.angles[name], e);
        }
      }
      this.pose = active ? pose : null; this.angles = active ? angles : null;
      for (const [name, q] of Object.entries(angles)) bones[name]?.quaternion.copy(q);
      for (const J of ['右', '左']) for (const [name, share] of TWISTS) bones[J + name]?.quaternion.identity().slerp(bones[J + '手捩'].quaternion, share);
      // Breathing, swaying and looking at the mouse go on top; the mouse counts less while she moves.
      const m = active ? 0.25 : 1, { breath, sway, lookX, lookY } = idle, add = (name, x, y, z) => bones[name].quaternion.multiply(quat(Y, y)).multiply(quat(X, x)).multiply(quat(Z, z));
      add('上半身', breath * 0.012, 0, sway * 0.015 * m);
      add('首', lookY * 0.1 * m, lookX * 0.2 * m, 0);
      add('頭', lookY * 0.15 * m, lookX * 0.3 * m, sway * 0.03 * m);
      if (!active) { add('左腕', 0, 0, breath * 0.01); add('右腕', 0, 0, -breath * 0.01); }
      groove.position.set(grooveHome.x + pose.hips * CM, grooveHome.y - pose.crouch * CM, grooveHome.z - Math.max(0, pose.bend) * 0.012);
      legs(pose);
      // The whole body turns around her hips (that matters for flips), then moves to its place.
      const turn = quat(Y, pose.turn * RAD).multiply(quat(Z, -pose.roll * RAD)).multiply(quat(X, -pose.flip * RAD));
      const middle = new Vector3(0, home['下半身'].y - pose.crouch * CM, 0), place = middle.clone().sub(middle.clone().applyQuaternion(turn));
      return { turn, place: place.add(new Vector3(pose.side, pose.jump, pose.front).multiplyScalar(CM)), face, active };
    },
  };
}
