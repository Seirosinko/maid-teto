// Tries Teto's tests on several AI models and saves the results in model-test-results.md.
// Run with:  npm run model-test        (deploy first; uses your free AI quota)
import { writeFileSync } from "node:fs";
import { loadSettings } from "./settings-file.mjs";

// Your own address (url in config.js), so your passcode only goes to your own app.
const URL_ = process.env.MODEL_TEST_URL || loadSettings()?.APP_URL;
if (!URL_) { console.error("Missing your app's address (url in config.js). npm run deploy fills it in."); process.exit(1); }
const MODELS = (process.env.MODELS || [
  "@cf/openai/gpt-oss-120b",                    // what Teto uses now (8/8 on 2026-12-11)
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/meta/llama-4-scout-17b-16e-instruct",
  "@cf/google/gemma-4-26b-a4b-it",
  "@cf/mistralai/mistral-small-3.1-24b-instruct",
  "@cf/zai-org/glm-4.7-flash",
  "@cf/openai/gpt-oss-120b",
].join(",")).split(",").map((m) => m.trim()).filter(Boolean);

const entry = await fetch(`${URL_}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode: process.env.APP_PASSWORD }) });
if (!entry.ok) { console.error("Couldn't log in:", (await entry.json().catch(() => ({}))).error || entry.status); process.exit(1); }
const Cookie = entry.headers.get("set-cookie").split(";")[0];
const all = [];
for (const model of MODELS) {
  process.stdout.write(`Testing ${model} ... `);
  try {
    const res = await fetch(`${URL_}/api/model-test`, {
      method: "POST",
      headers: { Cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ model }),
    });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error || res.status);
    all.push(r);
    console.log(`${r.score}/${r.of} passed`);
  } catch (e) {
    all.push({ model, score: 0, of: 0, error: e.message, results: [] });
    console.log(`failed: ${e.message}`);
  }
}

let md = `# Teto model test (${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC)\n\n| Model | Passed | Avg time |\n|---|---|---|\n`;
for (const r of all) {
  const avg = r.results.length ? Math.round(r.results.reduce((a, x) => a + x.ms, 0) / r.results.length / 100) / 10 : "-";
  md += `| ${r.model} | ${r.of ? `${r.score}/${r.of}` : "error: " + r.error} | ${avg}s |\n`;
}
for (const r of all) {
  md += `\n## ${r.model}\n`;
  for (const x of r.results) {
    md += `\n**${x.pass ? "✅" : "❌"} ${x.id}** (${(x.ms / 1000).toFixed(1)}s)\n`;
    md += x.error ? `> error: ${x.error}\n` : `> ${String(x.reply).replace(/\n/g, "\n> ")}\n`;
    if (x.actions?.length) md += `\nactions: \`${JSON.stringify(x.actions)}\`\n`;
  }
}
writeFileSync("model-test-results.md", md);
writeFileSync("model-test-results.json", JSON.stringify(all, null, 2));
console.log("\nSaved model-test-results.md (open it, or tell Claude it's done).");
