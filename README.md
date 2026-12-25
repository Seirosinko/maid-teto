# Maid Teto

A personal habit tracker with a tsundere maid persona (since Teto is tsundere canonically). Maid Teto reminds you about your daily habits on Discord, tracks
your streaks, keeps your reading log and money tracker in Notion, and chats in character. She also stands in the
web app in 3D. Everything runs on **Cloudflare Workers** (the free plan is enough), so it works with your PC off.

This is a hobby project made for one person: one passcode, one Discord server, one set of habits. To use it, you
run your own copy. Current version: **1.7** (see [CHANGELOG.md](CHANGELOG.md)).

![The Today page: Teto in 3D on a pinboard, next to a notebook page with today's habits](docs/images/today-light.png)

<details>
<summary>More pictures: dark mode, progress, and on a phone</summary>

![The Today page in dark mode, as a chalkboard](docs/images/today-dark.png)

![The Progress page, with a line for how many habits were done each week](docs/images/progress.png)

<img src="docs/images/phone.png" width="300" alt="The Today page on a phone">

</details>

The habits in these pictures are made up. Teto in 3D is [step 5](#step-5-teto-in-3d-optional); her model is by Jomo.

## What she does

- **Reminders on Discord** at each habit's time, and a grumpier second one if you ignore it.
- **Morning check-in:** a morning brief, then nags until you press "I'm awake". Your wake-up times are kept.
- **Web app** you can install on your phone: Today, Month, Progress, Modes and Habits, in a study journal look.
- **Chat** in the web app and in Discord. She can tick habits, set reminders and log money.
- **Memory:** she remembers facts about you, and tidies them at night in a "dream".
- **Modes:** a Study timer with breaks, and Reading mode, which saves what you read.
- **3D Teto** who moves the way you describe ("touch your nose, then clap twice").

## The steps

Do steps 1 and 2 first. The others are extras: do the ones you like, in any order, and skip the rest.

| Step | What you get | |
|---|---|---|
| [1. Run it on your PC](#step-1-run-it-on-your-pc) | The app, on your own PC only | needed |
| [2. Put it online](#step-2-put-it-online) | The app on your phone, and reminders with your PC off | needed |
| [3. Discord bot](#step-3-discord-bot-optional) | Buttons on reminders, and commands like `/teto` and `/today` | optional |
| [4. Notion](#step-4-notion-optional) | A money tracker, and a reading log in Notion | optional |
| [5. Teto in 3D](#step-5-teto-in-3d-optional) | Teto herself on the Today page | optional |
| [6. Choosing her AI](#step-6-choosing-her-ai-optional) | Your own AI, like Claude or Gemini, instead of the free one | optional |

You never have to change the code. Everything you set, keys included, is in one file: **`config.js`**. You make it in step 1, and each
line in it says what it does.

## Step 1: run it on your PC

These steps are for Windows.

**Get these three things first**

- **Node.js LTS**, from https://nodejs.org.
- **A free Cloudflare account**, from https://dash.cloudflare.com/sign-up.
- **A Discord webhook link**, so she can send you messages. In your own Discord server: Server Settings > Integrations >
  Webhooks > New Webhook, pick a channel, then **Copy Webhook URL**.

**Then set it up**

1. **Get the code.** On the GitHub page, press **Code** > **Download ZIP**, and unzip it.
2. **Open a Command Prompt in the folder.** Open the unzipped folder in File Explorer (the one with `package.json` in it), click
   the address bar, type `cmd` and press Enter.
3. **Install the tools.** You do this once, and it takes about a minute:
   ```
   npm install
   ```
4. **Make your settings file.** This copies the example, and the copy is yours to fill in:
   ```
   copy config.example.js config.js
   notepad config.js
   ```
   Fill in these two between the quotes, then save. The rest can wait.
   - `passcode`: make one up, 8 characters or more (12 is safer). You type it to open the app.
   - `webhookLink`: the link you copied from Discord.
5. **Log in to Cloudflare.** You do this once. It opens your browser, where you approve it:
   ```
   npx wrangler login
   ```
   Nothing new shows up in your Cloudflare dashboard yet. This only lets your PC use your account, because her free AI runs there.
6. **Start it:**
   ```
   npm run dev
   ```
   When you see `Ready on http://127.0.0.1:8787`, open **http://localhost:8787** in your browser and enter your passcode.

**The window stays busy, and that's normal.** The app runs for as long as that window is open. For other commands, open a second Command
Prompt in the same folder. To stop the app, press `x` or `Ctrl + C`.

**Try it**

- **Habits:** add a few in the Habits tab, and tick one on the Today page.
- **Discord:** in the Habits tab, click **Send a test to Discord**. A message should appear in your channel within seconds.
- **A reminder:** on your PC, reminders don't go out by themselves. To try one, set a habit's time to the current minute, and run this in a second Command Prompt:
  ```
  curl.exe "http://localhost:8787/__scheduled?cron=*+*+*+*+*"
  ```

After a change in `config.js`, stop the app and start it again.

## Step 2: put it online

1. **Choose your address.** It will be `https://maid-teto.<you>.workers.dev`. The first part is `name` in `config.js`, so change it now if you
   want another one. The `<you>` part belongs to your Cloudflare account, and all your apps there share it.
2. **Send it up:**
   ```
   npm run deploy
   ```
   It makes your storage, sends your keys to Cloudflare as secrets, and fills in `url` and `storageId` in `config.js`. At the end it shows your address.
3. **Open your address** on your phone and PC. A brand-new address can take a few minutes to work. In Chrome, choose **Install app** or
   **Add to Home screen**.

Your habits from step 1 stay on your PC, so add them again online. From now on reminders go out by themselves, also with your PC off.

**After every change in `config.js`,** run `npm run deploy` again.

## Step 3: Discord bot (optional)

With a bot, reminders get **✅ Done** and **⏰ Snooze** buttons, and you can type commands in Discord. She only listens to you.
Do step 2 first, because Discord needs your online address.

1. **Create the bot.** Go to https://discord.com/developers/applications, click **New Application**,
   name it (for example `Maid Teto`) and accept.
   - On **General Information**, upload the picture you want. Copy the **Application ID** into `appId` and
     the **Public Key** into `publicKey`.
   - On **Installation**, set **Install Link** to **None** and save. Then on **Bot**, turn **Public Bot** off, so only you can add it to a server.
   - Also on **Bot**, set the username and avatar, then click **Reset Token** and copy the token into `botToken`.
     It's shown only once, and it's a password for your bot: never paste it in a chat.
2. **Invite it to your server.** Open this link in your browser, after replacing `APP_ID` with your
   Application ID, pick your server and click Authorize:
   ```
   https://discord.com/oauth2/authorize?client_id=APP_ID&scope=bot+applications.commands&permissions=150528
   ```
   (That asks for: see the channel, send messages, embed links, mention @everyone.)
3. **Copy two ids.** In Discord, Settings > Advanced > turn on **Developer Mode**. Right-click the channel for the reminders >
   **Copy Channel ID**, for `channelId`. Right-click your own name > **Copy User ID**, for `userId`: she only listens to that person.
4. **Send it all up,** and tell Discord about the slash commands:
   ```
   npm run deploy
   npm run register
   ```
5. **Connect Discord to your app.** Back on the Developer Portal > **General Information**, paste your address with `/discord`
   behind it into **Interactions Endpoint URL** and click **Save Changes**:
   ```
   https://maid-teto.<you>.workers.dev/discord
   ```
   Discord tests the address when you save. If it says it couldn't verify it, check `publicKey`.
6. **Try it:** type `/today` in your server. From now on reminders come from the bot, with buttons.

Only you see her answers about money. Want your `/teto` chats private too? Set `privateChat` to `true`.
Without the bot values she goes back to the webhook (no buttons).

## Step 4: Notion (optional)

With Notion, Teto keeps your money tracker (`/spend`, `/earn`, `/money`) and saves what you read in Reading mode.

1. **Make an empty page** in Notion, with any name.
2. **Make a Notion integration.** Open https://www.notion.so/profile/integrations, click **New integration**,
   name it `Maid Teto`, pick your workspace, type **Internal**, and save. On its **Configuration** tab, copy the
   **Internal Integration Secret** (starts with `ntn_`) into `notionToken` in `config.js`. It's a password: never paste it in a chat.
3. **Let it see only that page.** Open your page, click **⋯** (top right) > **Connections**, and add `Maid Teto`.
   What's inside that page is included, and nothing else in your Notion is.
4. **Let Teto make the databases.** First put your currencies in `Money` and your categories in `Categories`. Then run this and
   paste the link of your page (in Notion: **Share** > **Copy link**):
   ```
   npm run notion-setup
   ```
   It makes a money tracker for each currency and a Reading Log, with these views, and fills in their ids in `config.js`:
   **By Month** and **Spending by Category** for money, **Journal** and **Books** for reading.
   Added a currency later? Run it again: it only makes the missing ones.
5. **Put it online:**
   ```
   npm run deploy
   ```
   With the Discord bot, also run `npm run register`, so `/spend` offers your currencies and categories. Do that each time you change them.
6. **Try it.** In the web app, tell her "spent 45 on lunch", or start Reading in the Modes tab. With the Discord bot
   (step 3), use `/spend amount:50k item:nasi goreng currency:IDR` and then `/money`.
   Amounts can be `45`, `50k`, `20rb`, `1,5jt`, `1.250.000`, or even words like `dua puluh ribu`.
   Each money entry has an **Undo** button.

If Notion says it can't see the database, check number 3 above.

You can rename the databases and add your own columns, but keep the names of the columns she made. Don't want one of the databases?
Delete it in Notion, and set `useReading` to `false` or remove that currency's line.
To use databases you already have, give them these columns and put their ids in `config.js` yourself (in the
database's settings: **Manage data sources** > **⋯** > **Copy data source ID**):

| In `config.js` | Columns |
|---|---|
| `notion` in a line of `Money` | `Item` (title), `Amount` (number), `Type` (select), `Category` (select), `Date` (date), `Notes` (text) |
| `readingNotion` | `Reading` (title), `Book` (select), `Volume` (number), `Chapter` (text), `Date` (date), `Minutes` (number) |

## Step 5: Teto in 3D (optional)

Her 3D model was made by Jomo (Jomomonogm), and it isn't ours to share, so you download it from the maker's page. You don't have to build or
change anything: it's one download and one command. The app works without it.

1. **Download the model** from https://bowlroll.net/file/303921 (press **Download**), and read the `readme.txt` that comes with it.
2. **Unpack it into a new folder called `teto-model`** inside this folder. It may be a few folders deep, as long as the file `Kasane Teto SV.pmx` is in there.
   It's a `.rar` file: an up-to-date Windows 11 can open it, and for older Windows you need a program like [7-Zip](https://www.7-zip.org).
3. **Add her to your app.** For your online app:
   ```
   npm run teto-model
   ```
   For the one on your PC, stop the app first, then run this and start it again:
   ```
   npm run teto-model-local
   ```
4. **Refresh the app.** She stands on the Today page. Online it can take a minute.

The model goes into your own storage, where only your passcode opens it. Git leaves the `teto-model` folder out.

## Step 6: choosing her AI (optional)

Without any key, Teto uses the free Cloudflare models in `FreeAI`, up to Cloudflare's free daily limit. To use your own, fill in its line in `AI`. She tries them from
top to bottom, then the free ones. A line without a key is skipped.

```js
{ provider: "gemini", model: "<model id>", key: "<your key>", pictures: true },
```

- **provider:** `claude`, `openai`, `gemini`, `groq`, `openrouter`, `deepseek` or `mistral`. For another service that works like
  OpenAI's API, choose any name and add its address: `url: "https://.../v1"`.
- **model:** the model's id, from the provider's website.
- **pictures:** `true` if the model can look at pictures.
- **price:** `{ in: 0.1, out: 0.5 }`, US dollars per million tokens. `dailyLimit` can only count an AI whose price it
  knows, and only Claude Haiku 5.5 is built in. For the others, add the price, and set a limit on the provider's website too.

Your chats and Teto's memories about you are sent to the AI you choose, so pick one you trust.

**`AI` or `FreeAI`?** `FreeAI` only takes Cloudflare's own models (their names start with `@cf/`). Everything else goes in `AI`,
also an AI on your own PC.

**An AI on your own PC** (Ollama, LM Studio) needs no key:

```js
{ provider: "ollama", url: "http://localhost:11434/v1", model: "<name from: ollama list>", key: "", pictures: false },
```

That works with `npm run dev`. The online app runs at Cloudflare, which can't see your PC, so there it's skipped and the next AI answers.
*Advanced:* to use it online too, your PC has to stay on, and you need a tunnel (like Cloudflare Tunnel) that gives your AI an `https://` address.
**Never open a tunnel straight to Ollama:** it has no password, so anyone who finds the address could use your PC. Put something in front that
asks for a key in the `Authorization: Bearer` header, then use the tunnel's address as `url` and that key as `key`.

**Test a model first:** `npm run ai-test` gives the first AI in your list Teto's exam from your PC, with pretend data, and
saves the answers in `claude-test-results.md`. For another one: `npm run ai-test -- <model id>`. Small models may chat well but
forget to tick habits. `npm run model-test` compares free Cloudflare models (deploy first; it uses your free daily allowance).

## Using Teto

**In the web app,** type to her on the Today page. She can tick or add habits, set reminders, log money and start a mode.

**In Discord,** with the bot from step 3:

| Command | What it does |
|---|---|
| `/today`, `/week`, `/month` | Show your habits and how you're doing |
| `/done`, `/undo` | Tick a habit, or take the tick back |
| `/add`, `/remove` | Add a habit, or delete one together with its history |
| `/remindme when:17:00 what:call mom` | A one-time reminder (`17:00`, `30m`, `2h`, `1h30m`) |
| `/reminders` | Your one-time reminders, with a Cancel button |
| `/teto message:...` | Talk to her, with a picture too. She remembers the last 10 messages (`new_topic: True` starts over) |
| `/memory` | What she remembers about you, with a Forget button |
| `/spend`, `/earn`, `/money` | The money tracker (step 4) |
| `/help` | All of this, in Discord |

**Good to know**

- Reminders go out at the habit's time. If a check is missed, up to 59 minutes after.
- If you ignore a reminder, a grumpier one comes after 30 minutes (`nagAfterMinutes`). Pressing Snooze skips it.
- When everything is done you get one "all done" message, and then quiet for the rest of the day.
- If the AI is slow, broken or out of free quota, she uses a ready-made line, so a reminder is never lost.

**Make her your own.** Her language and your own rules are under `Teto` in `config.js`, like `language: "Indonesian"` or `extraRules: ["Never use emojis"]`.
If you like changing code: her personality is in `src/persona.js`, and her ready-made lines are `LINES` in `src/messages.js`.

## Backups, updates and going back

**Make a backup** of your habits and what she remembers. Each command saves one file in this folder:

```
npx wrangler kv key get state --binding HABITS --remote > backup-habits.json
npx wrangler kv key get memory --binding HABITS --remote > backup-memory.json
```

Use Command Prompt for this, not PowerShell, which can save the file in a way that doesn't load again. The files are private.
If she hasn't saved a memory yet, the second command says it can't find anything.

**Put a backup back.** This replaces what's online now. Your habits are back within two minutes:

```
npx wrangler kv key put restore --path backup-habits.json --binding HABITS --remote
```

For her memory, use `memory` instead of `restore`, and `backup-memory.json`.

**Update to a newer version.** Make a backup, download the new version into a new folder, and copy your `config.js` into it. Then run `npm install` and
`npm run deploy`. Your habits stay, because they're in your storage at Cloudflare. If you use the bot, also run `npm run register`.

**An update broke something?** This puts the version before it back online, and leaves your habits as they are:

```
npx wrangler rollback
```

It can't go back to a version from before 26 December 2026, because the way your habits are saved changed then.

**Remove Teto.** `npx wrangler delete` takes the app offline. Your habits are still in your storage then: to delete those too, open
**Storage & databases** > **KV** in the Cloudflare dashboard, and delete the one that ends in `-habits`.

## When something doesn't work

| What you see | What to do |
|---|---|
| `npm` is not recognized | Install Node.js, then open a new Command Prompt. |
| npm can't find `package.json` | You're in the wrong folder. Open the one that has `package.json` in it. |
| `npm warn` lines during `npm install` | You can ignore them, as long as `npm run dev` works. |
| "Please fix this in config.js first" | The lines under it say what's wrong. Often it's a missing quote or comma. |
| `npm run dev` doesn't finish | It isn't supposed to. Open http://localhost:8787 while it runs. |
| `401` in the window | A wrong passcode. It's `passcode` in `config.js`. |
| A yellow warning about AI bindings | It says her free AI runs at Cloudflare. On the free plan it just stops at the daily limit. |
| "Too many tries" | Wait a minute, then log in again. |
| No Teto on the Today page | Refresh the page once. Still nothing? Do step 5: `/api/teto-model 404` in the window means there's no model yet. |
| No reminders while it runs on your PC | That's normal. They go out by themselves after step 2. |
| Your online app is empty | Habits on your PC and online are kept apart. Add them again online. |
| Discord can't verify the address | Check `publicKey`, run `npm run deploy`, and try again. |

## Keeping it safe

`config.js` is private. Git leaves it out, and it's never part of the app that goes online: your keys go to Cloudflare as *secrets*, which
nobody can read back. The scripts make two more private files from it, `wrangler.jsonc` and `.dev.vars`. Don't change those, they're made again each time.

- **Never share `config.js`**, or `.dev.vars` and `wrangler.jsonc`, which are made from it. Think of backups, screenshots, and chats with an AI too.
- **Putting your copy on GitHub?** Use Git, not drag and drop on the website, because only Git leaves your private files out. Your commits are
  checked too: one with a key, a backup, a copy of `config.js`, the 3D model or an email address in it is stopped. `npm run check` looks through
  everything. It knows many kinds of keys, but not all of them, so look at what you share yourself too.
- **Your email address** is in every commit you make. To hide it, turn on **Keep my email addresses private** at https://github.com/settings/emails
- **A key got out?** Make a new one on that website (Discord: **Reset Token**, or delete the webhook), put it in `config.js` and run `npm run deploy`.
  Deleting the file or the message isn't enough.
- **Lost a phone?** Change `passcode` and run `npm run deploy`. That logs out every device. To leave one device, use **Log out** on the Habits tab.
- The app allows five passcode tries a minute, and it never keeps the passcode on your device.
- Your habits, chats and memories are in your own Cloudflare account, so protect that account: turn on two-step login there.
- What you type to Teto goes to the AI you chose. Leave passwords and other people's private things out of it.

## For people who want to look inside

| File | What it does |
|---|---|
| `config.example.js` | Template for your settings and keys (`config.js`). |
| `public/` | The web app. `index.html` is the page, `app.js` what it does, `teto*.js` is 3D Teto and her moves. |
| `src/worker.js` | The "server": saves your habits, answers the app and Discord, checks for reminders every minute. |
| `src/keeper.js` | Keeps your habits in order when the app and Discord change them at the same moment. |
| `src/login.js` | Your passcode: logging in, and slowing down people who guess. |
| `src/habits.js` | The rules: which habit is due, streaks, progress. Plain JavaScript. |
| `src/discord.js`, `messages.js`, `commands.js` | Talking to Discord, how her messages look, the slash commands. |
| `src/persona.js` | Her personality, which the AI reads before writing her lines. |
| `src/chat.js`, `memory.js`, `dream.js`, `lore.js` | Chatting, long-term memory, the nightly dream, her life story. |
| `src/settings.js`, `currencies.js` | Reading your settings, currencies and categories. |
| `src/ai.js`, `providers.js`, `claude.js`, `vision.js` | The AI models, with free backups and a daily spending limit. |
| `src/money.js`, `modes.js`, `reading.js`, `readinglog.js`, `books.js` | Notion money tracker, Study mode, Reading mode. |
| `src/wake.js` | The morning check-in. |
| `scripts/` | Helpers: read `config.js`, put it online, set up Notion, look for keys before a commit, pack the 3D model, test AI models. |
| `test/` | Automatic checks (`npm test`). |
| `wrangler.example.jsonc` | Cloudflare's own settings. Nothing to change here. |
| `versions/v1.0/`, `index.html` | Old copies, kept for history. Not used by the app. |

`npm test` runs the automatic checks. GitHub runs them too, after every upload.

**Did you set up Teto before `config.js` existed?** Your own `wrangler.jsonc` keeps working as it is, as long as there's no `config.js`. To switch, copy
its values into `config.js`, then rename the old `wrangler.jsonc` and `.dev.vars`. Put your existing storage `id` in `storageId`,
or you start with an empty app. One thing is new for everyone: the bot only listens to `DISCORD_USER_ID`, so that one has to be set.

## License

This code is free software under the GNU Affero General Public License v3.0 (`LICENSE`), because parts of her
memory (the dream rules and the duplicate check in `src/memory.js`, `src/dream.js` and `src/persona.js`) are
adapted from [Aelios](https://github.com/wusaki0723/Aelios) by wusaki0723, which uses that license.
If you let other people use your Teto, you must offer them its source code too.

Other people's work used here is listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Kasane Teto is a character
of TWINDRILL. This is an unofficial fan project, not made or approved by TWINDRILL or AH-Software.
