// Turns config.js into the two files Cloudflare's tool reads: wrangler.jsonc (settings) and .dev.vars (keys, for running on your PC).
// It runs by itself before npm run dev, deploy, register and notion-setup. Both files are private and ignored by Git.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { parseJsonc } from "./settings-file.mjs";
import { CONFIG, hasConfig, readConfig, convert } from "./config.mjs";

const MADE = "Made from config.js by scripts/setup.mjs. Change config.js, not this file.";
const mine = (file) => !existsSync(file) || readFileSync(file, "utf8").includes(MADE);

/** wrangler.jsonc: Cloudflare's settings from the template, plus yours. */
export function wranglerFile(template, { name, storageId, settings }) {
  const w = parseJsonc(template);
  w.name = name;
  if (storageId) w.kv_namespaces.find((k) => k.binding === "HABITS").id = storageId;
  return `// ${MADE}\n${JSON.stringify({ ...w, vars: settings }, null, "\t")}\n`;
}

/** One line of .dev.vars. Quotes keep signs like # and $ as they are. */
export function varLine(name, value) {
  const q = ["'", "`", '"'].find((x) => !value.includes(x) && !(x === '"' && /[\\$]/.test(value)));
  if (!q) throw new Error(`${name} mixes too many kinds of quotes (' \` "). Leave one of them out.`);
  return `${name}=${q}${value}${q}`;
}
export const devVars = (secrets) => [`# ${MADE}`, "# Never share this file.", "LOCAL='true'", ...Object.entries(secrets).map(([k, v]) => varLine(k, v)), ""].join("\n");

/** Git checks every commit for keys (.githooks/pre-commit). Only switched on in your own copy, and only if you have no hooks yet. */
function guardCommits() {
  if (!existsSync(".git") || !existsSync(".githooks/pre-commit")) return;
  const git = (...a) => spawnSync("git", a, { encoding: "utf8" });
  if (git("config", "core.hooksPath").stdout?.trim()) return;
  git("config", "--local", "core.hooksPath", ".githooks");
}

/** Make both files. Returns the converted config, or null when you use your own wrangler.jsonc (the older way). Throws what to fix. */
export async function setup() {
  guardCommits();
  if (!hasConfig()) {
    if (existsSync("wrangler.jsonc") && !readFileSync("wrangler.jsonc", "utf8").includes(MADE)) return null;
    copyFileSync("config.example.js", CONFIG);
    throw new Error("I made config.js for you. Open it, fill in at least the passcode and a Discord webhookLink, save it, and run this again.");
  }
  const made = convert(await readConfig());
  if (made.problems.length) throw new Error("Please fix this in config.js first:\n" + made.problems.map((p) => "- " + p).join("\n"));
  for (const file of ["wrangler.jsonc", ".dev.vars"]) {
    if (!mine(file)) throw new Error(`You already have a ${file} that you made yourself. Copy its values into config.js, then rename or delete it, and run this again.`);
  }
  write(made);
  return made;
}
export function write(made) {
  writeFileSync("wrangler.jsonc", wranglerFile(readFileSync("wrangler.example.jsonc", "utf8"), made));
  writeFileSync(".dev.vars", devVars(made.secrets), { mode: 0o600 });
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href && process.argv.includes("--guard")) guardCommits(); // after npm install
else if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  try { await setup(); } catch (e) { console.error("\n" + e.message + "\n"); process.exitCode = 1; }
}
