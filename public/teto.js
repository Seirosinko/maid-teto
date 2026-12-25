// Teto in the habit app: shows the 3D model and reacts to 'habit' events from index.html.
// app.js loads this file once you're logged in and the model (window.tetoModel, from /api/teto-model) is there.
import * as THREE from './three-mmd.js';
import { makeBody, CM } from './teto-body.js';           // turns a move into bone angles
import { cleanMove } from './teto-moves.js';             // her moves live here: add new ones there

const box = document.getElementById('teto'), bubble = document.getElementById('tetoSay');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pick = list => list[Math.floor(Math.random() * list.length)];

// ── What she says. Add as many lines as you like. ──
const LINES = {
  hello: ["You're here. Good. The list isn't going to tick itself.", "Hmph. I was only standing here because it's my shift."],
  done: ["Done already? …Not bad.", "Hmph. I knew you could do it. Not that I was watching.", "One less thing for me to nag you about."],
  all: ["Everything?! …Fine. I'm proud of you. Don't make it weird.", "All done. Go rest, you earned it."],
  undo: ["Eh? You took it back?", "Hey. I already wrote that one down."],
  remind: ["It's time. I'm not leaving until it's done."],
  prayerDone: ["May it be accepted.", "I'm glad you made time for it."],
  prayerRemind: ["It's time to pray. Take your time, everything else can wait."],
};
// ── Her faces. The names are the model's own Japanese expression names. ──
const MOODS = {
  normal: {},
  proud: { 'にやり': 0.9, 'じと目': 0.35, '真面目': 0.3 },
  happy: { 'にこり': 0.7, '笑い': 1, 'ワ': 0.6 },
  gentle: { 'にこり': 0.4, 'にんまり': 0.35 },
  annoyed: { 'じと目': 0.8, '怒り': 0.8, '∧': 0.8 },
  surprised: { 'びっくり': 0.8, 'お': 0.5 },
  shy: { '困る': 0.7, 'なごみ': 0.25, 'ω': 0.5 },
  worried: { '困る': 0.9, '∧': 0.5 },
  // Only used inside moves:
  wink: { 'ウィンク': 1, 'にこり': 0.5, 'ワ': 0.4 },
  closed: { 'まばたき': 1 },
  tongue: { 'ウィンク': 1, 'ぺろっ': 1 },
  pout: { '頬膨': 1, '不機嫌': 0.7 },
  love: { '笑い': 1, 'にこり': 0.6, 'ω': 0.7 },
  cry: { 'うるうる目': 1, '困る': 1, '∧': 0.7 },
};
const PRAYER = /\b(pray(er|ers|ing)?|salah|salat|sholat|shalat|fajr|dhuhr|zuhr|asr|maghrib|isha|isya|subuh|dzuhur|ashar|quran|qur'an)\b/i;

let mood = 'normal', moodUntil = 0, hopAt = -9, body, moveEnds = 0, talkUntil = 0, mesh, nextBlink = 2, bubbleTimer;
let chatUntil = 0, later = null, laterTimer; // while she's chatting, habit reactions wait their turn
const clock = new THREE.Clock();

function react(newMood, line, seconds = 5, hop = false) {
  mood = newMood;
  moodUntil = clock.elapsedTime + seconds;
  if (hop && !calm) hopAt = clock.elapsedTime;
  bubble.textContent = line;
  bubble.classList.add('on');
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => bubble.classList.remove('on'), seconds * 1000 + 1500);
}

addEventListener('habit', ({ detail }) => { later = detail; reactLater(); });

// Reacts right away, or once you've had time to read her chat answer. Only the newest event is kept.
function reactLater() {
  clearTimeout(laterTimer);
  if (!later || chatUntil === Infinity) return;          // still thinking: her answer calls this again
  const wait = chatUntil - performance.now();
  if (wait > 0) { laterTimer = setTimeout(reactLater, wait); return; }
  const event = later;
  later = null;
  habitReaction(event);
}

function habitReaction({ type, name, all }) {
  const prayer = PRAYER.test(name);
  if (type === 'undo') return prayer ? react('normal', 'Okay, unticked.', 3) : react('surprised', pick(LINES.undo), 3);
  if (type === 'remind') return prayer ? react('gentle', pick(LINES.prayerRemind), 8) : react('annoyed', pick(LINES.remind), 8);
  if (prayer) return react('gentle', pick(LINES.prayerDone), 6);
  if (all) return react('happy', pick(LINES.all), 8, true);
  react('proud', pick(LINES.done), 5, true);
}

// Chat box (index.html): "…" while she thinks, then her answer. It stays in the bubble until she says something else.
addEventListener('teto-chat', ({ detail: { thinking, mood: newMood, move, zoom, text = '' } }) => {
  clearTimeout(bubbleTimer);
  bubble.textContent = thinking ? '…' : text;
  bubble.scrollTop = 0;
  bubble.classList.add('on');
  mood = thinking ? 'normal' : MOODS[newMood] ? newMood : 'normal';
  const talk = thinking ? 0 : Math.min(8, 1 + text.length * 0.05);
  talkUntil = clock.elapsedTime + talk;
  moodUntil = talkUntil + 4;
  chatUntil = thinking ? Infinity : performance.now() + 3000 + text.length * 50;
  reactLater();
  if (ZOOMS[zoom] !== undefined) setZoom(ZOOMS[zoom]);
  if (!calm && body && cleanMove(move)) startMove(cleanMove(move));
});

function startMove(move) {
  const { seconds, room } = body.play(move, clock.elapsedTime);
  moveEnds = clock.elapsedTime + seconds;
  moodUntil = Math.max(moodUntil, moveEnds + 1);
  moveZoom = fitZoom(room);                             // step back if the move doesn't fit the picture
}

let renderer;
try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
catch (e) { box.hidden = true; throw e; }               // no 3D on this device: give her space back
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
box.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 200);
// ── Zoom: 1 = her face, 0 = normal, -1 = head to toe. The buttons, a pinch or "zoom in" in the chat change it. ──
const ZOOMS = { in: 1, normal: 0, out: -1 };
let side = 0, zoom = 0, moveZoom = 0, shownZoom = 0;
function viewAt(z) {
  const [height, away] = z < 0 ? [10.4, 49] : [17.1, 11], k = Math.abs(z);
  return { height: 16.15 + (height - 16.15) * k, away: 22 * (away / 22) ** k };
}
const zoomButtons = document.getElementById('tetoZoom');
let zoomTimer;
function setZoom(z) {
  zoom = THREE.MathUtils.clamp(z, -1, 1); moveZoom = zoom;
  zoomButtons.classList.add('on');                                     // the buttons show while you zoom, then fade
  clearTimeout(zoomTimer);
  zoomTimer = setTimeout(() => zoomButtons.classList.remove('on'), 2000);
}
function fitZoom({ top, right, left, feet }) {
  let z = feet ? -1 : zoom;
  for (; z > -1.6; z -= 0.1) {
    const { height, away } = viewAt(z), half = away * Math.tan(13 * Math.PI / 180), wide = half * camera.aspect;
    if (height + half > top * CM && wide * (1 - 2 * side) > left * CM && wide * (1 + 2 * side) > right * CM) break;
  }
  return z;
}
zoomButtons.addEventListener('click', e => {
  const by = Number(e.target.dataset?.zoom);
  if (by) setZoom(zoom + by * 0.34);
});
// Pinch with two fingers, or the mouse wheel over her.
const touches = new Map();
const spread = () => { const [a, b] = [...touches.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
box.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
box.addEventListener('pointermove', e => {
  if (!touches.has(e.pointerId)) return;
  const before = touches.size === 2 ? spread() : 0;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (before) setZoom(zoom + (spread() - before) / 120);
});
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, e => touches.delete(e.pointerId));
box.addEventListener('wheel', e => {
  const say = e.target.closest('#tetoSay');
  if (say && say.scrollHeight > say.clientHeight) return;              // a long answer in her bubble scrolls instead
  e.preventDefault();                                                  // over her, the page itself never scrolls
  if (e.deltaY) setZoom(zoom - e.deltaY * (e.deltaMode ? 33 : 1) / 400);
}, { passive: false });
scene.add(new THREE.AmbientLight(0xffffff, 2.9));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(-8, 25, 20);
scene.add(sun);

// On phones she stands to the right, so her speech bubble fits beside her. 0 = middle.
const SIDE = 0.25;
new ResizeObserver(() => {
  const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  side = matchMedia('(max-width:600px)').matches ? SIDE : 0;
  camera.setViewOffset(w, h, -w * side, 0, w, h);
  camera.updateProjectionMatrix();
}).observe(box);

const mouse = { x: 0, y: 0 }, look = { x: 0, y: 0 };
addEventListener('pointermove', e => {
  const r = box.getBoundingClientRect();
  mouse.x = THREE.MathUtils.clamp((e.clientX - r.left - r.width * (0.5 + side)) / 400, -1, 1);
  mouse.y = THREE.MathUtils.clamp((e.clientY - r.top - r.height / 2) / 400, -1, 1);
});


// Downloads the packed model (made by scripts/pack-teto.mjs) and opens it into { file name: blob address }.
async function fetchModel() {
  const res = await window.tetoModel;
  const data = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const headSize = new DataView(data).getUint32(0, true), start = 4 + headSize;
  const list = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, headSize)));
  return Object.fromEntries(Object.entries(list).map(([name, [at, size]]) =>
    [name, URL.createObjectURL(new Blob([new Uint8Array(data, start + at, size)]))]));
}

async function load() {
  const files = await fetchModel();
  const manager = new THREE.LoadingManager(() => Object.values(files).forEach(URL.revokeObjectURL));
  manager.setURLModifier(url => files[url.replaceAll('\\', '/').replace(/^teto:/, '')] ?? url);
  const loaded = await new THREE.MMDLoader(manager).setResourcePath('teto:').loadAsync('teto:teto.pmx');
  mesh = loaded;
  body = makeBody(mesh);
  scene.add(mesh);
  box.classList.add('ready');
  if (!bubble.classList.contains('on')) react('normal', pick(LINES.hello), 4);
}
// If she can't load, her box is hidden and the app still works without her.
const start = () => {
  box.hidden = false;
  load().catch(e => { box.hidden = true; console.warn('Teto could not load:', e.message); });
};
start();

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1), t = clock.elapsedTime;
  if (!mesh || !box.clientWidth) return;       // nothing to draw while another tab is open
  const ease = 1 - Math.exp(-dt * 8), idle = calm ? 0 : 1;
  if (t > moodUntil) mood = 'normal';
  look.x += (mouse.x - look.x) * ease;
  look.y += (mouse.y - look.y) * ease;
  const breath = Math.sin(t * 1.8) * idle, sway = Math.sin(t * 0.7) * idle;
  const hop = (t - hopAt) / 0.45;
  const pose = body.update(t, { breath, sway, lookX: look.x, lookY: look.y });
  mesh.position.copy(pose.place);
  if (hop < 1) mesh.position.y += Math.sin(hop * Math.PI) * 0.6;
  mesh.quaternion.copy(pose.turn);
  shownZoom += ((t < moveEnds ? moveZoom : zoom) - shownZoom) * (1 - Math.exp(-dt * 5));
  const { height, away } = viewAt(shownZoom);
  camera.position.set(0, height + 0.25, away);
  camera.lookAt(0, height - 0.25, 0);

  if (t > nextBlink + 0.16) nextBlink = t + 2 + Math.random() * 3;
  const blink = t > nextBlink ? Math.sin((t - nextBlink) / 0.16 * Math.PI) : 0;
  const talking = t < talkUntil ? Math.abs(Math.sin(t * 9)) * 0.6 : 0;
  const face = MOODS[pose.face] ?? MOODS[mood], eyesShut = face['笑い'] || face['ウィンク'] || face['まばたき'];
  const values = mesh.morphTargetInfluences;
  for (const [name, i] of Object.entries(mesh.morphTargetDictionary)) {
    if (name === 'まばたき') values[i] = eyesShut ? values[i] + ((face[name] ?? 0) - values[i]) * ease : Math.max(0, blink);
    else if (name === 'あ' && talking) values[i] = talking;
    else values[i] += ((face[name] ?? 0) - values[i]) * ease;
  }
  renderer.render(scene, camera);
});
