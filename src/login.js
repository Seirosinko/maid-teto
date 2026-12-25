// Logging in to the web app. The passcode is only sent once, to /api/login. The browser then gets a cookie that the page's
// own code can't read, so the passcode itself is never kept on your device.
// The cookie is signed with your passcode: changing the passcode logs every device out.
const DAYS = 180;                  // log in again after this many days
const TRIES = 5, TRIES_ALL = 30;   // passcode tries per minute: from one place, and from everyone together

const text = new TextEncoder();
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const keyFrom = (secret) => crypto.subtle.importKey("raw", text.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
const sign = async (secret, message) => hex(await crypto.subtle.sign("HMAC", await keyFrom(secret), text.encode(message)));

/** Same text or not, always in the same time, so the time it takes says nothing about how close a guess was. */
async function same(a, b) {
  const key = hex(crypto.getRandomValues(new Uint8Array(32)));
  const [x, y] = await Promise.all([sign(key, a), sign(key, b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

// ── The cookie ───────────────────────────────────────────────────────────────
// "__Host-" makes browsers refuse the cookie unless it's https and only for this exact address. Plain http is only for testing on your PC.
const secure = (url) => url.protocol === "https:";
const cookieName = (url) => (secure(url) ? "__Host-teto" : "teto");
const cookie = (url, value, seconds) => `${cookieName(url)}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Strict${secure(url) ? "; Secure" : ""}`;

export async function makeToken(env, now = Date.now()) {
  const body = `${now + DAYS * 86400_000}.${hex(crypto.getRandomValues(new Uint8Array(16)))}`;
  return `${body}.${await sign(env.APP_PASSWORD, `teto-login.${body}`)}`;
}

export async function validToken(env, token, now = Date.now()) {
  const m = /^(\d{10,16})\.([0-9a-f]{32})\.([0-9a-f]{64})$/.exec(token || "");
  if (!m || !env.APP_PASSWORD || Number(m[1]) < now) return false;
  return same(m[3], await sign(env.APP_PASSWORD, `teto-login.${m[1]}.${m[2]}`));
}

/** Is this request from a browser that logged in? */
export async function loggedIn(request, env) {
  const url = new URL(request.url);
  const found = (request.headers.get("Cookie") || "").split(";").map((c) => c.trim().split("=")).find(([name]) => name === cookieName(url));
  return validToken(env, found?.[1]);
}

/** False when another website tries to make your browser change something here. */
export function fromThisSite(request) {
  if (request.method === "GET" || request.method === "HEAD") return true;
  const origin = request.headers.get("Origin"), site = request.headers.get("Sec-Fetch-Site");
  if (origin) return origin === new URL(request.url).origin;
  return !site || site === "same-origin" || site === "none";
}

// ── Slowing down guesses ─────────────────────────────────────────────────────
/** Who is trying. IPv6 homes own a whole block of addresses, so those count as one. */
export function visitor(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.toLowerCase().split("::"), left = head.split(":").filter(Boolean), right = tail.split(":").filter(Boolean);
  const all = ip.includes("::") ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return all.slice(0, 4).map((p) => p.replace(/^0+(?=.)/, "")).join(":");
}

const seen = new Map(); // counted here as well, in case Cloudflare's own counter isn't set up
function underLimit(key, max, now) {
  if (seen.size > 5000) seen.clear();
  const e = seen.get(key);
  if (!e || e.until <= now) { seen.set(key, { n: 1, until: now + 60_000 }); return true; }
  return ++e.n <= max;
}
export const forgetTries = () => seen.clear();

/** May this visitor try a passcode now? Every try counts, right or wrong; otherwise a guesser would notice the right one anyway. */
export async function mayTry(request, env, now = Date.now()) {
  const who = visitor(request);
  if (!underLimit(`one:${who}`, TRIES, now) || !underLimit("all", TRIES_ALL, now)) return false;
  for (const [limiter, key] of [[env.LOGIN_LIMIT, who], [env.LOGIN_LIMIT_ALL, "all"]]) {
    if (limiter && !(await limiter.limit({ key })).success) return false;
  }
  return true;
}

/** POST /api/login { passcode } → { status, body, cookie? } */
export async function login(request, env) {
  if (!env.APP_PASSWORD) return { status: 503, body: { error: "No passcode is set yet. Fill in \"passcode\" in config.js." } };
  if (!(await mayTry(request, env))) return { status: 429, body: { error: "Too many tries. Wait a minute, then try again." } };
  const { passcode } = (await request.json().catch(() => null)) || {};
  if (typeof passcode !== "string" || !(await same(passcode, env.APP_PASSWORD))) return { status: 401, body: { error: "wrong passcode" } };
  return { status: 200, body: { ok: true }, cookie: cookie(new URL(request.url), await makeToken(env), DAYS * 86400) };
}

export const logoutCookie = (request) => cookie(new URL(request.url), "", 0);
