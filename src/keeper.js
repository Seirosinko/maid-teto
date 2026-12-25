// Your habits and ticks, kept safe when two things change them at the same moment.
// The app, Discord and Teto all change the same list. If each one saved the whole list, the last one would wipe what the
// others just did. So everyone says what the list looked like before and after (saveState), and only the difference is saved
// (mergeState). The Keeper makes sure that happens one at a time: it's a Cloudflare "Durable Object", one small program
// that everybody talks to. It also puts a copy in your storage (KV "state") a moment later, for backups.
import { mergeState, validState } from "./habits.js";

const EMPTY = { habits: [], done: {} };
const COPY_AFTER = 2000; // storage allows one save a second per key, so quick changes go together

export class Keeper {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    // The first time, it starts from the habits you already had. Nothing else is answered until this is done.
    ctx.blockConcurrencyWhile(async () => {
      this.state = (await ctx.storage.get("state")) || (await env.HABITS.get("state", "json")) || EMPTY;
    });
  }

  async fetch(request) {
    const { base, mine, restore } = await request.json();
    const before = this.state;
    // No waiting between reading and changing this.state, so nobody can come in between.
    if (restore) this.state = restore;
    else if (mine) this.state = mergeState(base, mine, before);
    if (this.state !== before) {
      await this.ctx.storage.put("state", this.state);
      await this.ctx.storage.setAlarm(Date.now() + COPY_AFTER);
    }
    return Response.json({ before, after: this.state });
  }

  /** The copy in your storage. If this fails, Cloudflare tries it again by itself. */
  async alarm() { await this.env.HABITS.put("state", JSON.stringify(this.state)); }
}

const keeper = (env) => env.KEEPER.get(env.KEEPER.idFromName("habits"));
async function ask(env, message) {
  const res = await keeper(env).fetch("https://keeper/", { method: "POST", body: JSON.stringify(message) });
  if (!res.ok) throw new Error(`the habit keeper answered ${res.status}`);
  return res.json();
}

// Without a Keeper (the tests, or an older wrangler.jsonc of your own): one at a time here, straight in KV.
let line = Promise.resolve();
const inLine = (job) => { const p = line.then(job); line = p.catch(() => {}); return p; };
const readKv = async (env) => (await env.HABITS.get("state", "json")) || EMPTY;

export const loadState = async (env) => (env.KEEPER ? (await ask(env, {})).after : readKv(env));

/** Save what you changed: `base` is the list before your change, `mine` after it. Returns the real list { before, after } the change. */
export function changeState(env, mine, base) {
  if (env.KEEPER) return ask(env, { base, mine });
  return inLine(async () => {
    const before = await readKv(env), after = mergeState(base, mine, before);
    await env.HABITS.put("state", JSON.stringify(after));
    return { before, after };
  });
}
export const saveState = async (env, mine, base) => (await changeState(env, mine, base)).after;

/** A backup you put back: KV "restore" (README, "Put a backup back"). Checked every minute; replaces everything. */
export async function restoreBackup(env, now = Date.now()) {
  const backup = await env.HABITS.get("restore", "json").catch(() => null);
  if (!backup) return false;
  // Storage can keep showing a deleted key for a minute, so the same backup isn't put back twice in a row.
  const text = JSON.stringify(backup), last = await env.HABITS.get("restored", "json");
  if (last?.text === text && now - last.at < 600_000) return false;
  await env.HABITS.put("restored", JSON.stringify({ text, at: now }), { expirationTtl: 3600 });
  await env.HABITS.delete("restore");
  if (!validState(backup)) { console.log("the backup in \"restore\" isn't a list of habits, so I left everything as it is"); return false; }
  const restore = { habits: backup.habits, done: backup.done || {} };
  if (env.KEEPER) await ask(env, { restore }); else await env.HABITS.put("state", JSON.stringify(restore));
  return true;
}
