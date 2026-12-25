// Adds Teto's 3D model to your app. It packs the model into one small file, teto-model.bin (not in git, never in public/),
// and saves that in your storage (KV), where only your passcode opens it.
//   npm run teto-model          for your online app
//   npm run teto-model-local    for npm run dev, on your PC
// It looks in the folder teto-model, inside this folder or next to it. Somewhere else? Add the path: npm run teto-model -- "C:\my\folder"
// Layout before gzip: [4 bytes: length of the list][list as JSON: { name: [start, size] }][all files]
import { readFile, writeFile } from "node:fs/promises";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { gzipSync } from "node:zlib";

export const MODEL = "Kasane Teto SV.pmx";

/** The folder with the model in it: the first of `places` that has it, also a few folders deep. null = not found. */
export function findModel(places) {
  for (const place of places) {
    if (!existsSync(place)) continue;
    if (existsSync(path.join(place, MODEL))) return place;
    const file = readdirSync(place, { recursive: true }).map(String).find((f) => path.basename(f) === MODEL);
    if (file) return path.join(place, path.dirname(file));
  }
  return null;
}

async function pack(folder) {
  const { MMDParser } = await import("three/addons/libs/mmdparser.module.js");
  const pmx = await readFile(path.join(folder, MODEL));
  const { textures } = new MMDParser.Parser().parsePmx(pmx.buffer.slice(pmx.byteOffset, pmx.byteOffset + pmx.length), true);
  const list = {}, parts = [];
  let at = 0;
  for (const name of ["teto.pmx", ...new Set(textures.map((t) => t.replaceAll("\\", "/")))]) {
    const data = name === "teto.pmx" ? pmx : await readFile(path.join(folder, name));
    list[name] = [at, data.length];
    parts.push(data);
    at += data.length;
  }
  const head = Buffer.from(JSON.stringify(list));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  const packed = gzipSync(Buffer.concat([size, head, ...parts]), { level: 9 });
  await writeFile("teto-model.bin", packed);
  console.log(`Packed ${parts.length} files: ${(packed.length / 1e6).toFixed(1)} MB`);
}

async function main() {
  const args = process.argv.slice(2), local = args.includes("--local"), given = args.find((a) => !a.startsWith("--"));
  const folder = findModel(given ? [given] : ["teto-model", "../teto-model"]);
  if (!folder) throw new Error(`I can't find "${MODEL}"${given ? ` in ${given}` : ""}. Unzip the model into a folder called teto-model, inside this folder, and run this again.`);
  if (!local && readFileSync("wrangler.jsonc", "utf8").includes("local-dev-placeholder")) {
    throw new Error("Your app isn't online yet. Run npm run deploy first, or use npm run teto-model-local to see her on your PC.");
  }
  await pack(folder);
  const save = ["kv", "key", "put", "teto-model", "--path", "teto-model.bin", "--binding", "HABITS", local ? "--local" : "--remote"];
  const r = spawnSync(process.execPath, [path.join("node_modules", "wrangler", "bin", "wrangler.js"), ...save], { stdio: "inherit" });
  if (r.status !== 0) throw new Error("The model couldn't be saved (see the message above).");
  console.log(local ? "\nDone! Start npm run dev and open the Today page." : "\nDone! Refresh your app and open the Today page. It can take a minute.");
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  try { await main(); } catch (e) { console.error("\n" + e.message + "\n"); process.exitCode = 1; }
}
