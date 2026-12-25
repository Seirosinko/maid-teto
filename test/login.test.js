import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { makeToken, validToken, visitor, forgetTries } from "../src/login.js";

beforeEach(forgetTries);
const env = (more = {}) => ({ APP_PASSWORD: "correct horse battery", HABITS: { get: async () => null, put: async () => {} }, ...more });
const ask = (path, { method = "POST", headers = {}, body, e = env(), ip = "1.2.3.4" } = {}) => worker.fetch(new Request("https://x" + path, {
  method, headers: { "CF-Connecting-IP": ip, ...headers }, body: body ? JSON.stringify(body) : undefined }), e, { waitUntil() {} });
const tryPass = (passcode, more) => ask("/api/login", { body: { passcode }, ...more });

test("login: the right passcode gives a cookie the page can't read, and that cookie opens the app", async () => {
  const r = await tryPass("correct horse battery");
  assert.equal(r.status, 200);
  const cookie = r.headers.get("Set-Cookie");
  for (const part of ["__Host-teto=", "HttpOnly", "Secure", "SameSite=Strict", "Path=/"]) assert.ok(cookie.includes(part), part);
  assert.doesNotMatch(cookie, /horse/);
  assert.equal((await ask("/api/state", { method: "GET", headers: { Cookie: "a=b; " + cookie.split(";")[0] } })).status, 200);
  assert.equal((await ask("/api/state", { method: "GET" })).status, 401);
  assert.equal((await ask("/api/state", { method: "GET", headers: { Authorization: "Bearer correct horse battery" } })).status, 401);
});

test("login: guessing stops after five tries a minute, even for the right passcode", async () => {
  const got = [];
  for (let i = 0; i < 6; i++) got.push((await tryPass("guess" + i)).status);
  assert.deepEqual(got, [401, 401, 401, 401, 401, 429]);
  assert.equal((await tryPass("correct horse battery")).status, 429);
  assert.equal((await tryPass("correct horse battery", { ip: "5.6.7.8" })).status, 200);
});

test("login: many places guessing together are stopped too, and devices that are in stay in", async () => {
  const cookie = (await tryPass("correct horse battery")).headers.get("Set-Cookie").split(";")[0];
  let last;
  for (let i = 0; i < 40; i++) last = (await tryPass("x", { ip: `9.9.9.${i}` })).status;
  assert.equal(last, 429);
  assert.equal((await ask("/api/state", { method: "GET", headers: { Cookie: cookie } })).status, 200);
});

test("login: Cloudflare's own counter is used as well", async () => {
  const keys = [], limit = (ok) => ({ limit: async ({ key }) => { keys.push(key); return { success: ok }; } });
  assert.equal((await tryPass("correct horse battery", { e: env({ LOGIN_LIMIT: limit(true), LOGIN_LIMIT_ALL: limit(false) }) })).status, 429);
  assert.deepEqual(keys, ["1.2.3.4", "all"]);
});

test("login: made-up, changed and old cookies don't work, and a new passcode logs everyone out", async () => {
  const e = env(), t = await makeToken(e);
  assert.equal(await validToken(e, t), true);
  assert.equal(await validToken(e, t.slice(0, -1) + (t.endsWith("0") ? "1" : "0")), false);
  assert.equal(await validToken(e, t.replace(/^\d+/, (n) => String(Number(n) + 1))), false);
  assert.equal(await validToken(e, t, Date.now() + 181 * 86400_000), false);
  assert.equal(await validToken(env({ APP_PASSWORD: "another passcode" }), t), false);
  for (const bad of ["", undefined, "a.b.c", "9999999999999..", "undefined"]) assert.equal(await validToken(e, bad), false);
  assert.equal(await validToken({}, t), false);
});

test("login: without a passcode set, nobody gets in", async () => {
  for (const APP_PASSWORD of [undefined, ""]) {
    assert.equal((await tryPass("", { e: env({ APP_PASSWORD }), ip: "2.2.2." + String(APP_PASSWORD).length })).status, 503);
    assert.equal((await ask("/api/state", { method: "GET", e: env({ APP_PASSWORD }) })).status, 401);
  }
  for (const [i, passcode] of [null, 5, ["correct horse battery"], {}].entries()) assert.equal((await tryPass(passcode, { ip: `3.3.3.${i}` })).status, 401);
});

test("login: other websites can't use your cookie to change things", async () => {
  const Cookie = `__Host-teto=${await makeToken(env())}`, put = (h) => ask("/api/modes", { method: "PUT", body: {}, headers: { Cookie, ...h } }).then((r) => r.status);
  assert.equal(await put({ Origin: "https://evil.example" }), 403);
  assert.equal(await put({ Origin: "null" }), 403);
  assert.equal(await put({ "Sec-Fetch-Site": "cross-site" }), 403);
  assert.equal(await put({ Origin: "https://x" }), 200);
});

test("login: logging out clears the cookie, and private answers are never cached", async () => {
  const r = await ask("/api/logout");
  assert.match(r.headers.get("Set-Cookie"), /^__Host-teto=; .*Max-Age=0/);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
});

test("login: an IPv6 home counts as one visitor", () => {
  const who = (ip) => visitor(new Request("https://x", { headers: { "CF-Connecting-IP": ip } }));
  assert.equal(who("2001:db8:1:2:aaaa::1"), who("2001:0db8:0001:0002:bbbb:1:2:3"));
  assert.notEqual(who("2001:db8:1:2::1"), who("2001:db8:1:3::1"));
  assert.equal(who("2001:db8::1"), "2001:db8:0:0");
});
