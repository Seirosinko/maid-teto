// npm run deploy: puts Teto online, with the settings and keys from config.js. The first time it also makes your storage and
// fills in its id and your address in config.js.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setup, write } from "./setup.mjs";
import { saveValue } from "./config.mjs";

const WRANGLER = join("node_modules", "wrangler", "bin", "wrangler.js");
const run = (args, { env = {}, quiet = false } = {}) => {
  const r = spawnSync(process.execPath, [WRANGLER, ...args], { encoding: "utf8", stdio: quiet ? ["inherit", "pipe", "inherit"] : "inherit", env: { ...process.env, ...env } });
  if (r.status !== 0 && r.stdout) console.error(r.stdout);
  if (r.status !== 0) throw new Error("Cloudflare's tool stopped (see the message above). Not logged in yet? Run: npx wrangler login");
  return r.stdout || "";
};

/** The id of the storage called `title`, out of "wrangler kv namespace list". */
export const storageIn = (output, title) => { try { return JSON.parse(output.slice(output.indexOf("["), output.lastIndexOf("]") + 1)).find((n) => n.title === title)?.id || null; } catch { return null; } };

function storage(name) {
  const title = `${name}-habits`, find = () => storageIn(run(["kv", "namespace", "list"], { quiet: true }), title);
  let id = find();
  if (!id) { console.log(`Making your storage (${title}) ...`); run(["kv", "namespace", "create", title], { quiet: true }); id = find(); }
  if (!id) throw new Error("I couldn't make your storage. Run: npx wrangler kv namespace create HABITS   and copy the id it shows into storageId in config.js.");
  return id;
}

async function main() {
  const args = process.argv.slice(2), made = await setup();
  if (!made) return void run(["deploy", ...args]); // your own wrangler.jsonc, the older way
  if (made.secrets.APP_PASSWORD.length < 8) {
    throw new Error(`App.passcode in config.js is too short to go online: anyone can try to guess it. Use 8 characters or more.\nA random one, if you like: ${randomBytes(12).toString("base64url")}`);
  }
  if (made.secrets.APP_PASSWORD.length < 12) console.log("Tip: your passcode is short. Fine if it's random, but 12 characters or more is safer.\n");
  if (!args.includes("--dry-run") && !made.storageId) {
    made.storageId = storage(made.name);
    if (!saveValue(["app", "storageId"], made.storageId)) console.log(`Add this line to App in config.js: storageId: "${made.storageId}",`);
    write(made);
  }
  // The keys go to Cloudflare as secrets. The file with them only exists while uploading, outside this folder.
  const dir = mkdtempSync(join(tmpdir(), "teto-")), keys = join(dir, "keys.json"), out = join(dir, "out.txt");
  process.on("SIGINT", () => {}); // with Ctrl + C, still clean up below
  try {
    writeFileSync(keys, JSON.stringify(made.secrets), { mode: 0o600 });
    const upload = () => run(["deploy", "--secrets-file", keys, ...args], { env: { WRANGLER_OUTPUT_FILE_PATH: out } });
    upload();
    if (args.includes("--dry-run")) return;
    if (!made.settings.APP.url) {
      const url = readFileSync(out, "utf8").match(/https:\/\/[a-z0-9.-]+\.workers\.dev/)?.[0];
      if (url && saveValue(["app", "url"], url)) {
        console.log(`\nYour address is ${url}. I saved it in config.js; one more upload so Teto knows it too.\n`);
        made.settings.APP.url = url;
        write(made);
        upload();
      }
    }
    if (made.settings.APP.url) console.log(`\nDone! Teto lives at ${made.settings.APP.url}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
if (process.argv[1]?.endsWith("deploy.mjs")) await main().catch((e) => { console.error("\n" + e.message + "\n"); process.exitCode = 1; });
