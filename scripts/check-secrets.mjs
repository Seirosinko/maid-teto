// Looks for keys, private files and personal details before they reach Git.
//   npm run check                    every file Git knows about
//   (by itself, before a commit)     only what you're about to commit (.githooks/pre-commit, switched on by npm install)
// Uploading a file on the GitHub website skips this check, so don't upload files there.
// It never shows a key, only the file and line where it found one.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const PRIVATE = /^(config\.js|wrangler\.jsonc)$|(^|\/)(\.dev\.vars(\.(?!example$).*)?|\.env(\..*)?|teto-model\.bin)$/i;
const MODEL = /\.(pmx|pmd|vmd|vrm|fbx|glb|blend|zip|rar|7z|t?gz)$/i; // her model isn't ours to share, and nobody can see what's inside an archive
const SHAPES = [
  ["a Discord webhook link", /discord(?:app)?\.com\/api\/webhooks\/\d{15,}\/[\w-]{40,}/],
  ["a Discord bot token", /\b[MNO][\w-]{22,}\.[\w-]{6}\.[\w-]{27,}/],
  ["a Notion secret", /\b(?:ntn_|secret_)[A-Za-z0-9]{30,}/],
  ["an AI key", /\b(?:sk-[\w-]{24,}|gsk_\w{30,}|AIza[\w-]{30,}|AQ\.[\w-]{30,})/],
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["a GitHub or Cloudflare token", /\b(?:gh[pousr]_\w{30,}|github_pat_\w{30,}|cfut_\w{30,})/],
  ["a key of another service", /\b(?:(?:AKIA|ASIA)[A-Z0-9]{16}\b|xox[abeoprs]-[\w-]{10,}|[sr]k_live_\w{16,}|npm_[A-Za-z0-9]{36}|hf_[A-Za-z0-9]{30,}|glpat-[\w-]{20,}|GOCSPX-[\w-]{20,}|xai-\w{30,}|SG\.[\w-]{16,}\.[\w-]{16,}|\d{8,10}:AA[\w-]{30,})/],
  ["a login token", /\beyJ[\w-]{15,}\.eyJ[\w-]{15,}\.[\w-]{15,}/],
  ["a link with a password in it", /\b[a-z][a-z0-9+.-]*:\/\/[^\s\/:@"'`<>{}$]+:[^\s\/@"'`<>{}$]{4,}@/i],
  ["a personal email address", /[\w.+-]+@(?!(?:[\w-]+\.)*(?:example\.\w+|noreply\.github\.com|\w*(?:example|invalid|test|localhost))\b)(?:[\w-]+\.)+[a-z]{2,}\b/i],
  ["a folder with someone's name", /(?:[a-z]:[\\/]+Users|(?<![\w.])\/(?:Users|home))[\\/]+(?!Public\b|runner\b)\w[^\\/\s"'`]*[\\/]/i],
];
const FINE = /\b(?:no-?reply@[\w.-]+|git@github\.com)/gi;

/** A file's text, also when a Windows program saved it as UTF-16 (PowerShell's > does). */
export function readText(bytes) {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  return bytes.toString("utf8").replaceAll("\0", "");
}

const FILLED = /\b(?:passcode|storageId|webhookLink|publicKey|botToken|userId|key|notionToken|readingNotion|notion)\s*[:=]\s*(["'`])(?!\1)/;
/** Copies of private files under any name: a filled-in config.js, the files made from it, and backups of your habits or her memory. */
function privateCopy(text) {
  if (/^export const App\b/m.test(text) && FILLED.test(text)) return "a filled-in copy of config.js";
  if (/^(?:#|\/\/) Made from config\.js by scripts/m.test(text)) return "a file made from config.js, with your settings or keys";
  if (/^\s*[[{]/.test(text)) {
    let data; try { data = JSON.parse(text); } catch { return null; }
    if (Array.isArray(data?.habits) && data.habits.length) return "a backup of your habits";
    if (Array.isArray(data) && data[0]?.created && typeof data[0].text === "string") return "a backup of her memory";
  }
  return null;
}

/** What's wrong with one file: [] when it's fine. `mine` = your own keys and ids as [where, value]. */
export function findSecrets(file, text, mine = []) {
  if (PRIVATE.test(file)) return [`${file}: this file is private and must stay out of Git`];
  if (MODEL.test(file)) return [`${file}: 3D models and archives stay out of Git`];
  const copy = privateCopy(text);
  if (copy) return [`${file}: this looks like ${copy}`];
  const found = [];
  text.split("\n").forEach((line, i) => {
    const what = mine.find(([, v]) => v.length >= 8 && line.includes(v))?.[0] || SHAPES.find(([, shape]) => shape.test(line.replace(FINE, "")))?.[0];
    if (what) found.push(`${file} line ${i + 1}: this looks like ${what}`);
  });
  return found;
}

const gitBytes = (...args) => spawnSync("git", args, { maxBuffer: 1 << 28 }).stdout || Buffer.alloc(0);
const git = (...args) => gitBytes(...args).toString("utf8");
async function main() {
  const staged = process.argv.includes("--staged");
  let mine = [];
  if (existsSync("config.js")) {
    try {
      const { readConfig, convert } = await import("./config.mjs"); // only now, so the check also works before npm install
      const { secrets, settings, storageId } = convert(await readConfig());
      const ids = [settings.READING.notion, storageId, ...settings.MONEY.currencies.map((c) => c.notion)].filter(Boolean);
      mine = [...Object.entries(secrets).map(([k, v]) => [`your ${k}`, v]), ...ids.map((v) => ["one of your own ids", v])];
    } catch { console.log("(config.js can't be read right now, so I only look for things shaped like keys)"); }
  }
  const files = git(...(staged ? ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"] : ["ls-files", "-z"])).split("\0").filter(Boolean);
  const problems = files.flatMap((f) => findSecrets(f, readText(staged ? gitBytes("show", `:${f}`) : (() => { try { return readFileSync(f); } catch { return Buffer.alloc(0); } })()), mine));
  // Git also puts your email address in every commit, and on GitHub everyone can read it.
  if (staged && !/@users\.noreply\.github\.com>/.test(git("var", "GIT_AUTHOR_IDENT"))) console.error("(Note: this commit shows your email address. GitHub has a private one for you: github.com/settings/emails)");
  if (!problems.length) return void (staged || console.log(`Checked ${files.length} files: no keys or private details found.`));
  console.error((staged ? "\nSTOPPED: this commit would share something private.\n" : "\nFound something private:\n") + problems.map((p) => "- " + p).join("\n") +
    (staged ? "\n\nTake it out of the file (keys belong in config.js), or leave the file out: git restore --staged <file>\n" : "\n"));
  process.exitCode = 1;
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) await main();
