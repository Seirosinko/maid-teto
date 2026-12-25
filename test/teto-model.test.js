import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { cookieFor } from "./login-helper.mjs";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findModel, MODEL } from "../scripts/pack-teto.mjs";

const env = (model) => ({ APP_PASSWORD: "test", HABITS: { get: async (key) => (key === "teto-model" ? model : null) } });
const ask = async (pass, model) => worker.fetch(new Request("https://x/api/teto-model", { headers: await cookieFor(pass) }), env(model), {});

test("Teto's model needs the passcode", async () => {
  assert.equal((await ask(null, "data")).status, 401);
  assert.equal((await ask("nope", "data")).status, 401);
  const ok = await ask("test", "data");
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), "data");
  assert.match(ok.headers.get("Cache-Control"), /private/);
});

test("no model uploaded gives a clear 404", async () => {
  assert.equal((await ask("test", null)).status, 404);
});

test("the model is found inside the folder, however deep it was unzipped", () => {
  const dir = mkdtempSync(join(tmpdir(), "teto-find-"));
  try {
    const deep = join(dir, "teto-model", "download", "Kasane Teto SynthV");
    mkdirSync(deep, { recursive: true });
    assert.equal(findModel([join(dir, "nothing"), join(dir, "teto-model")]), null);
    writeFileSync(join(deep, MODEL), "x");
    assert.equal(findModel([join(dir, "nothing"), join(dir, "teto-model")]), deep);
    assert.equal(findModel([deep]), deep);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
