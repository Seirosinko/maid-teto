// Sends the slash command list (src/commands.js) to Discord.
// Run with:  npm run register
// Needs DISCORD_APP_ID and DISCORD_BOT_TOKEN in your .dev.vars file.
import { COMMANDS } from "../src/commands.js";

const appId = process.env.DISCORD_APP_ID, token = process.env.DISCORD_BOT_TOKEN;
if (!appId || !token) {
  console.error("Missing DISCORD_APP_ID or DISCORD_BOT_TOKEN in .dev.vars");
  process.exit(1);
}
const res = await fetch(`https://discord.com/api/v10/applications/${appId}/commands`, {
  method: "PUT",
  headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify(COMMANDS),
});
const body = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error(`Discord said ${res.status}:`, JSON.stringify(body, null, 2));
  process.exit(1);
}
console.log(`Done! Registered ${body.length} commands: ${body.map((c) => "/" + c.name).join(", ")}`);
