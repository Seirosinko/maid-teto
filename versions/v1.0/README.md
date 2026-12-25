# Habit Tracker (Cloudflare version)

Your habit tracker, running on Cloudflare: the app, your saved habits, and a check every
minute that sends a Discord reminder for any habit you haven't ticked yet. Habits you've
ticked are skipped, and once everything is done, Discord stays quiet.

## What's in this folder

| File | What it does |
|---|---|
| `public/index.html` | The app you open in the browser (Today, Month, Habits, alarm). |
| `src/worker.js` | The "server": saves your habits and sends Discord reminders. |
| `src/habits.js` | The reminder rules (which habit is due, what's done). Plain JavaScript, easy to move to another server later. |
| `src/messages.js` | Every Discord message: words, emojis, colors, buttons. |
| `src/discord.js` | Talks to Discord: sends messages, answers slash commands and button presses. |
| `src/commands.js` | The list of slash commands (`/today`, `/done`, ...). |
| `src/persona.js` | Maid Teto's personality, which the AI reads before writing her lines. |
| `src/ai.js` | Asks Cloudflare Workers AI for her lines, with a safe fallback. |
| `scripts/register-commands.mjs` | Sends that list to Discord (`npm run register`). |
| `wrangler.jsonc` | Settings: time zone, check every minute, evening nudge time. |
| `.dev.vars.example` | Template for your private passcode and Discord webhook. |
| `test/` | Automatic checks for the reminder rules (`npm test`). |

---

## Step 1: run it on your PC

You need: **Node.js LTS** installed, and your **Discord webhook URL**.

1. **Open a terminal in this folder.** In File Explorer, open the folder, click the address
   bar, type `cmd` and press Enter. A black Command Prompt window opens, already in the folder.
2. **Install the tools** (once, takes a minute; if you skip this, `npm run dev` says "wrangler is not recognized"):
   ```
   npm install
   ```
3. **Add your secrets.** Make a copy of `.dev.vars.example`, name it `.dev.vars`, and open it in
   Notepad or VS Code:
   - `APP_PASSWORD` = a passcode you make up. The app asks for it once per device.
   - `DISCORD_WEBHOOK_URL` = the webhook URL you copied from Discord.
   - `DISCORD_USER_ID` = optional, so reminders @mention you and your phone buzzes louder.
4. **Start it:**
   ```
   npm run dev
   ```
   When you see `Ready on http://localhost:8787`, open **http://localhost:8787** in your browser,
   enter your passcode, and add a few habits. Leave the Command Prompt window open while testing.
5. **Test Discord:** in the app, click **Send a test to Discord**. A message should appear in your
   channel within seconds.
6. **Test a real reminder without waiting:**
   - In the Habits tab, set one habit's time to the current minute (or one minute ago).
   - Open a *second* Command Prompt in the folder and run:
     ```
     curl.exe "http://localhost:8787/__scheduled?cron=*+*+*+*+*"
     ```
     That triggers the every-minute check right away. You should get a Discord message for that
     habit. Run it again: no second message (each reminder is sent once).
   - Tick the habit in the app, set another habit to the current minute, and trigger again: only
     the unticked one is sent.
7. **Stop it** with `Ctrl + C` in the first window.

While running on your PC, reminders only go out while `npm run dev` is running and you trigger
them (the real every-minute schedule starts in step 2).

## Step 2: put it online (later)

1. Create a free account at https://dash.cloudflare.com/sign-up.
2. `npx wrangler login` (opens the browser to approve).
3. `npx wrangler kv namespace create HABITS`. Copy the `id` it prints into `wrangler.jsonc`,
   replacing `local-dev-placeholder`.
4. Set your secrets online (it asks you to paste each value):
   ```
   npx wrangler secret put APP_PASSWORD
   npx wrangler secret put DISCORD_WEBHOOK_URL
   npx wrangler secret put DISCORD_USER_ID
   ```
5. `npm run deploy`. It prints your address, like `https://habit-tracker.<you>.workers.dev`.
   Open it on your phone and desktop; in Chrome use "Install app" / "Add to Home screen".

Your habits from step 1 stay on your PC; re-add them online (or ask Claude for an import button).

## Step 3: turn it into a Discord bot (slash commands and buttons)

With a bot you can type `/today`, `/done`, `/undo`, `/add`, `/remove`, `/month` and `/help` in
Discord, and reminders get **✅ Done** and **⏰ Snooze 10 min** buttons. Only people who can
manage the server (you) can use them.

1. **Create the bot.** Go to https://discord.com/developers/applications, click **New Application**,
   name it (for example `Maid Teto`) and accept.
   - On **General Information**, upload the picture you want and copy the **Application ID** and
     the **Public Key** into Notepad for now.
   - On the **Bot** tab, set the username and avatar (this is the name and picture people see
     on messages), then click **Reset Token** and copy the token. It is shown only once and it is
     a password for your bot: never paste it in a chat.
2. **Invite it to your server.** Open this link in your browser, after replacing `APP_ID` with your
   Application ID, pick your server and click Authorize:
   ```
   https://discord.com/oauth2/authorize?client_id=APP_ID&scope=bot+applications.commands&permissions=150528
   ```
   (That asks for: see the channel, send messages, embed links, mention @everyone.)
3. **Copy the channel ID** where reminders should go: in Discord, Settings > Advanced > turn on
   **Developer Mode**, then right-click the channel > **Copy Channel ID**.
4. **Add the slash commands to Discord.** Open `.dev.vars` and add two lines (your values):
   ```
   DISCORD_APP_ID=your application id
   DISCORD_BOT_TOKEN=your bot token
   ```
   Then in the terminal:
   ```
   npm run register
   ```
   It should say `Done! Registered 7 commands`.
5. **Give the bot's details to Cloudflare** (each one asks you to paste a value, then Enter):
   ```
   npx wrangler secret put DISCORD_PUBLIC_KEY
   npx wrangler secret put DISCORD_BOT_TOKEN
   npx wrangler secret put DISCORD_CHANNEL_ID
   npm run deploy
   ```
6. **Connect Discord to your Worker.** Back on the Developer Portal > **General Information**, paste
   this into **Interactions Endpoint URL** and click **Save Changes**:
   ```
   https://habit-tracker.<you>.workers.dev/discord
   ```
   Discord tests the address when you save. If it says it couldn't verify it, check the Public Key
   secret and that step 5's deploy finished.
7. **Try it:** type `/today` in your server. From now on reminders come from the bot, with buttons.

When the bot values are set, reminders are sent by the bot. If you remove them, it goes back to the
webhook (no buttons). The webhook URL secret can stay as a backup.

If you change `src/commands.js`, run `npm run register` again. If you only change wording in
`src/messages.js`, `npm run deploy` is enough.

## Step 4: Maid Teto's personality (varied lines, streaks, nags, AI)

What's new:
- **Varied lines.** Every card has a list of lines in `LINES` in `src/messages.js`, and one is
  picked at random each time. Add your own as you like.
- **AI lines.** With `AI_ENABLED` on, Teto writes a fresh line each time using Cloudflare
  Workers AI (free up to 10,000 "neurons" a day, which is far more than this needs). Her
  personality is in `src/persona.js`. If the AI is slow, broken or out of free quota, she uses
  a line from `LINES` instead, so a message is never lost.
- **Streaks:** "🔥 4 days in a row" on done messages and reminders.
- **Second nag:** if a reminder is ignored, a grumpier one comes `NAG_AFTER_MINUTES` after the habit's
  time (default 30). Pressing Snooze skips the nag.
- **`/remindme when:17:00 what:call mom`** for one-time reminders (`17:00`, `30m`, `2h`, `1h30m`),
  and **`/reminders`** to see them, with a Cancel button for each.

To turn it on (two new slash commands, so register again):
```
npm run register
npm run deploy
```
Then try `/done` on a habit, or the "Send a test to Discord" button in the app, and see what she says.

## Step 5: talk to Maid Teto (`/teto`)

- **`/teto message:...`** and she answers in character. She knows today's habits, your streaks,
  this month's record and your reminders, and remembers the last 10 messages of the chat
  (forgotten after a week of silence, or right away with `new_topic: True`).
- She can **act** when you clearly ask, or say you did something: tick or untick a habit, add a habit,
  set a one-time reminder, remember or forget a fact about you. What she did shows in small grey
  text under her reply. She can't delete habits (use `/remove`).
- **Long-term memory:** facts she saves about you (up to 30), like "lives in Athens".
  See them with **`/memory`**, with a Forget button for each.
- How she chats is set in `CHAT_RULES` in `src/persona.js`; her personality is `PERSONA_CORE`.

To turn it on (new commands, so register again):
```
npm run register
npm run deploy
```

## Settings you might change (`wrangler.jsonc`)

- `TIMEZONE`: `Asia/Jakarta` by default.
- `ANYTIME_NUDGE_TIME`: when Discord reminds you about "any time" habits still open
  (default `20:00`; `""` turns it off).
- Reminders go out at the habit's time, and if a check is missed, up to 59 minutes after.
- `SUMMARY_EVERY_HOURS`: a done / not-done progress message every N hours (default `3`;
  `""` turns it off), between `SUMMARY_START` and `SUMMARY_END` (default `07:00` to `22:00`).
  When everything is done you get one "all done" message and then quiet for the rest of the day.
- `NOTIFY_ON_DONE`: `"true"` sends "✅ Done: …" the moment you tick a habit; `"false"` turns it off.
- `DISCORD_MENTION`: `"everyone"` pings @everyone in each message; `"none"` sends without a ping.
- `SNOOZE_MINUTES`: how long the Snooze button waits (default `10`).
- `NAG_AFTER_MINUTES`: when the second, grumpier reminder comes (default `30`; `""` turns it off).
- `AI_ENABLED`: `"true"` lets Teto write her own lines; `"false"` uses only the lines in `src/messages.js`.
- `AI_MODEL`: which Workers AI model writes them (default Llama 3.3 70B).

After changing `wrangler.jsonc`, stop `npm run dev` with Ctrl + C and start it again.

## Keep private

Never share `.dev.vars`, your passcode, the bot token, or the webhook URL. `.gitignore` already keeps
`.dev.vars` out of Git.
