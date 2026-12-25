// Tries Teto's tests on one of your own AIs (any line with a key in AI in config.js) straight from your PC (Teto herself doesn't change).
// Run with:  npm run ai-test              (the first AI in your list; well under 1 US cent on Claude Haiku)
// Another model:  npm run ai-test -- <model id>
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { testModel } from "../src/modeltest.js";
import { runModel } from "../src/ai.js";
import { spent } from "../src/claude.js";
import { withImage } from "../src/vision.js";
import { isClaude } from "../src/claude.js";
import { readyApis } from "../src/providers.js";
import { loadSettings } from "./settings-file.mjs";

const env = { ...process.env, AI_APIS: loadSettings()?.AI_APIS || [], AI_ENABLED: "true" };
const mine = readyApis(env), model = process.argv[2] || mine[0]?.model || "claude-haiku-5-5";
if (!mine.some((a) => a.model === model) && !(isClaude(model) && env.ANTHROPIC_API_KEY)) {
  console.error(`Can't test ${model}: add it to AI in config.js, with its key.`);
  process.exit(1);
}

// A tiny made-up picture for the eyesight test: a red square on white.
function testPicture() {
  const size = 32, rows = [];
  for (let y = 0; y < size; y++) {
    const row = [0];
    for (let x = 0; x < size; x++) {
      const inside = x >= 8 && x < 24 && y >= 8 && y < 24;
      row.push(...(inside ? [220, 20, 30] : [255, 255, 255]));
    }
    rows.push(...row);
  }
  const crc = (buf) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => {
    const t = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(t));
    return Buffer.concat([len, t, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.from(rows))), chunk("IEND", Buffer.alloc(0))]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

console.log(`Testing ${model} with Teto's exam (her chat tests + 1 picture test) ...`);
const r = await testModel(env, model);
const t0 = Date.now();
try {
  const out = await runModel(env, model, { messages: [{ role: "user", content: withImage("What shape and color is in this picture? Answer in a few words.", testPicture()) }], max_tokens: 60 });
  const text = String(out.output);
  const pass = /red/i.test(text) && /square|rectangle|box/i.test(text);
  r.results.push({ id: "picture", pass, reply: text, ms: Date.now() - t0 });
  if (pass) r.score++;
} catch (e) {
  r.results.push({ id: "picture", pass: false, error: e.message, ms: Date.now() - t0 });
}
r.of = r.results.length;

const avg = Math.round(r.results.reduce((a, x) => a + x.ms, 0) / r.results.length / 100) / 10;
let md = `# Teto exam on ${model} (${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC)\n\n`;
md += `**${r.score}/${r.of} passed**, average ${avg}s per answer.\n\n`;
md += `Used ${spent.input} tokens in and ${spent.output} out over ${spent.calls} calls: about $${spent.usd.toFixed(4)}${spent.usd ? "" : " (price unknown)"}.\n`;
for (const x of r.results) {
  md += `\n**${x.pass ? "✅" : "❌"} ${x.id}** (${(x.ms / 1000).toFixed(1)}s)\n`;
  md += x.error ? `> error: ${x.error}\n` : `> ${String(x.reply).replace(/\n/g, "\n> ")}\n`;
  if (x.actions?.length) md += `\nactions: \`${JSON.stringify(x.actions)}\`\n`;
}
writeFileSync("claude-test-results.md", md);
for (const x of r.results) console.log(`${x.pass ? "PASS" : "FAIL"}  ${x.id}${x.error ? "  (" + x.error + ")" : ""}`);
console.log(`\n${r.score}/${r.of} passed, average ${avg}s, cost about $${spent.usd.toFixed(4)}`);
console.log("Saved claude-test-results.md (open it, or tell Claude it's done).");
