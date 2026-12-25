// Looks for keys and private files before they reach Git.
//   npm run check                    every file Git knows about
//   (by itself, before a commit)     only what you're about to commit (.githooks/pre-commit)
// It never shows a key, only the file and line where it found one.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { hasConfig, readConfig, convert } from "./config.mjs";

const PRIVATE = /^(config\.js|wrangler\.jsonc)$|(^|\/)(\.dev\.vars(\.(?!example$).*)?|\.env(\..*)?|teto-model\.bin|.*\.(pmx|vmd))$/i;
const SHAPES = [
  ["a Discord webhook link", /discord(?:app)?\.com\/api\/webhooks\/\d{15,}\/[\w-]{40,}/],
  ["a Discord bot token", /\b[MNO][\w-]{22,}\.[\w-]{6}\.[\w-]{27,}/],
  ["a Notion secret", /\b(?:ntn_|secret_)[A-Za-z0-9]{30,}/],
  ["an AI key", /\b(?:sk-[\w-]{24,}|gsk_\w{30,}|AIza[\w-]{30,}|AQ\.[\w-]{30,})/],
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["a GitHub or Cloudflare token", /\b(?:gh[pousr]_\w{30,}|github_pat_\w{30,}|cfut_\w{30,})/],
];

/** What's wrong with one file: [] when it's fine. `mine` = your own keys and ids as [where, value]. */
export function findSecrets(file, text, mine = []) {
  if (PRIVATE.test(file)) return [`${file}: this file is private and must stay out of Git`];
  const found = [];
  text.split("\n").forEach((line, i) => {
    const what = mine.find(([, v]) => v.length >= 8 && line.includes(v))?.[0] || SHAPES.find(([, shape]) => shape.test(line))?.[0];
    if (what) found.push(`${file} line ${i + 1}: this looks like ${what}`);
  });
  return found;
}

const git = (...args) => spawnSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 }).stdout || "";
async function main() {
  const staged = process.argv.includes("--staged");
  let mine = [];
  if (hasConfig()) {
    try {
      const { secrets, settings, storageId } = convert(await readConfig());
      const ids = [settings.READING.notion, storageId, ...settings.MONEY.currencies.map((c) => c.notion)].filter(Boolean);
      mine = [...Object.entries(secrets).map(([k, v]) => [`your ${k}`, v]), ...ids.map((v) => ["one of your own ids", v])];
    } catch { console.log("(config.js can't be read right now, so I only look for things shaped like keys)"); }
  }
  const files = git(...(staged ? ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"] : ["ls-files", "-z"])).split("\0").filter(Boolean);
  const problems = files.flatMap((f) => findSecrets(f, staged ? git("show", `:${f}`) : (() => { try { return readFileSync(f, "utf8"); } catch { return ""; } })(), mine));
  if (!problems.length) return void (staged || console.log(`Checked ${files.length} files: no keys found.`));
  console.error((staged ? "\nSTOPPED: this commit would share something private.\n" : "\nFound something private:\n") + problems.map((p) => "- " + p).join("\n") +
    (staged ? "\n\nTake it out of the file (keys belong in config.js), or leave the file out: git restore --staged <file>\n" : "\n"));
  process.exitCode = 1;
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) await main();
