# Maid Teto changelog

**How versions work in this project**
- Small fixes and tweaks (wording, bugs, settings) stay in the current version: they're added
  under the current version below as "Fixes", and the version number does not change.
- Only a big update (new features or a new phase) gets a new version number. A new mode for the Modes tab isn't one:
  it's added under the current version.
- Before a new version starts, the current one is saved as a frozen copy in `versions/<version>/`.

## v1.7 (2026-12-23)
The web app has a new look: a **study journal**.

- **Today** is a lined notebook page, one habit per line: time in the margin, red-pen ticks, the next habit highlighted,
  and your days in a row at the end of the line. Your score for today is circled at the top.
- **Teto** is a pinned photo on a corkboard (still 3D) and talks on a sticky note. On a laptop she stays beside the list.
- **Dark mode** turns the page into a chalkboard. It follows the light or dark setting of your device.
- **Month, Progress, Modes and Habits** are pages of the same notebook. Month uses a circle for done, a triangle for a late
  wake-up and a cross for missed.
- On a phone the tabs are at the bottom. The two test buttons are now only on the Habits tab.
- A reminder stays in view while you scroll.
- Only the look changed: your habits, history and settings are the same.
- To change colours: the `STUDY JOURNAL` part of the style block in `public/index.html`.

**Added: Teto looks after the Reading Log**
- Ask her in the web chat: "add a rating column", "give my last reading a 9", "rename the column Rating to Score",
  "rename Slefish Gene to Selfish Gene", "that was chapter 13, not 12". She changes it in Notion herself.
- She can't delete anything, and won't touch your notes or the columns she needs to save your readings.
- It adds about 200 tokens to a web chat message. The changes themselves use no AI.

**Added: settings for the GitHub version**
Settings you can really customize, with arrays and on/off switches. **Your old `wrangler.jsonc` keeps working as it is.**

- **Settings in groups** (`APP`, `AI_SETTINGS`, `MONEY`, `READING`, `REMINDERS`, `WAKE_UP`, `MEMORY`) with real `true`/`false`,
  numbers and lists. See `wrangler.example.jsonc`.
- **Any AI:** the `apis` array takes Claude, OpenAI, Gemini, Groq, OpenRouter, DeepSeek, Mistral or another service that works
  like OpenAI's. The list holds the name of the secret, never the key. An empty list means the free models.
- **Any currency:** `currencies` is an array too. `{ "code": "JPY" }` is enough; EGP and IDR work as before.
- Your own money categories.
- `npm run ai-test` gives any AI in your list Teto's exam. `npm run notion-setup` makes a tracker for each of your currencies.

**Added: one settings file, and a safer app (GitHub version)**
- **`config.js`** holds every setting and key, as simple lists with a comment on each line. `npm run deploy` does the rest: it makes the storage,
  sends the keys to Cloudflare as secrets and fills in your address. Mistakes are explained in plain words. Your own `wrangler.jsonc` still works.
- **Logging in:** five passcode tries a minute, then you wait. The passcode is no longer kept on your device, there's a Log out button, and
  changing the passcode logs every device out.
- **Discord:** the bot only listens to your own user id (`DISCORD_USER_ID` is needed now), and only you see her answers about money.
- **The page** may only load its own code, so text that sneaks in can't run or send your data away.
- **A check before each commit** stops keys and private files (`npm run check` looks at everything).
- **Customize her:** your name, her language, your own rules, who gets pinged, and an AI on your own PC (Ollama, LM Studio).
- `npm run notion-setup` also makes the Net and Month columns and four views.
- **Cheaper chats with Claude:** her rules, the same in every chat, are reused for 5 minutes at a tenth of the price.
- 3D Teto's code (850 KB) is only downloaded if you uploaded her model.
- **Easier 3D setup:** put the model in a folder called `teto-model`. `npm run teto-model` adds it online, `npm run teto-model-local` on your PC.
- The passcode can be 8 characters (it was 12), with a tip that longer is safer.
- **New README:** needed steps first, extras after, and help for backups, updates and common problems. GitHub also runs the automatic checks.

**Fixes**
- **No more lost ticks.** A tick from Discord stays when a page that hasn't refreshed yet saves something else, and buttons pressed at the same moment
  all count. Only what you changed is saved now, one change at a time (`src/keeper.js`, a Cloudflare Durable Object, free). Changes you
  make without internet are also sent later if you closed the page meanwhile. Putting a backup back works differently now, see the README.
- **Reminders and clock changes:** "remind me at 08:00" rings at 08:00, also if the clocks change that night. A habit in the hour that's skipped isn't missed.
- **The check before a commit finds more:** copies of `config.js` and backups under any name, archives and 3D models, email addresses, folders with your
  name, more kinds of keys, and files PowerShell saved. It's switched on by `npm install` now.
- Asking her to forget something by a loose word no longer erases every memory with that word. If more than one fits, she keeps them and asks which.
- A habit you tick in the app while she's still thinking about a `/teto` message is no longer lost.
- `dailyLimit` now also counts other Claude models, with the `price` you give them.
- Broken data sent to the app gives a clear error instead of a crash.
- One reminder that can't be sent no longer repeats the others every minute. It's tried again for up to an hour.
- A `/remindme` or snooze you add while she's sending is no longer lost.
- On a laptop her sticky note sits over her body, so it no longer covers her face. On a phone a long answer shows more lines.
- The zoom buttons only show while you zoom, then fade away.
- Your own settings (`wrangler.jsonc`) are private now and stay on your PC. `wrangler.example.jsonc` is the template for others.
- `npm run notion-setup` makes the Notion databases for people who set up their own Teto.
- Ready for GitHub: new README, a list of other people's work (`THIRD-PARTY-NOTICES.md`), and `npm run model-test` now uses
  the address in `APP_URL`, so a copy of this project never sends its passcode to someone else's app.

**Added: Reading mode**, the second book in the Modes tab. Teto keeps your reading journal in Notion.

- Press Reading, write the title and the chapter, and read. Or tell her: "I'm going to read Atomic Habits chapter 3" / "mau baca buku".
- When you're done, write what you just read. She saves it as it is, without checking or judging it,
  and says one short thing about it.
- Names are tidied for you: "mushoku tensei vol 26 ch 12" is saved as `Mushoku Tensei / Vol 26 / Ch 12`. What you leave out stays out.
- Typos go to the right book: "slefish gene" is saved under Selfish Gene. The name shows on the page, and "Change the name" fixes it if it's wrong.
- Each reading is a note in the **Reading Log** in Notion: open it and your summary is the text. The **Journal** view shows them by date,
  the **Books** view by book, volume and chapter. They also show in the Modes tab, by book.
  If Notion can't be reached, it waits and is sent later.
- If you have one reading habit ("Read 20 pages"), it's ticked for you. Quran habits are never ticked this way.
- She remembers your last readings, so you can talk about them in the web chat.
- Removing an entry in the app moves its Notion row to the trash. Your draft is kept if you close the page.
- A book you already logged is matched without AI. A new book uses one tiny AI call to fix its spelling.
- Her reaction is one small AI call that only looks at the start of your notes. If the AI can't answer, she says a ready-made line.
- Notion setup, once: open Reading Log > ⋯ > Connections, and add your integration (the same one as the money tracker).

## v1.6 (2026-12-23)
Teto can **do things from the web chat**, and there's a new **Modes** tab with Study mode.

**Ask her in the web app**
- "just finished reading", "remind me at 20:00 to study", "add stretching at 7", "spent 45 on lunch": she ticks, reminds,
  adds and logs right there, like `/teto` in Discord. What she did shows under the chat box, with Undo for money.
- One-time reminders still arrive on Discord. Memories, balances and deleting habits stay where they were.
- The conversation itself is still not saved: close the tab and it's gone.

**Modes tab, starting with Study**
- The tab shows a button for each mode, only Study for now. Press it and Teto enters study mode: a focus timer with breaks
  (25 and 5 minutes), your study pages open, and she keeps you on task. Minutes and pages are under "Study settings".
- Say "I'm going to study" (or "mau belajar") and she starts it for you. "Study for 50 minutes" works too, and "done studying" stops it.
- She tells you when it's break time and when to come back, with your ringtone. The time left shows in the browser tab.
- The timer survives a reload. Your minutes and pages are saved on your server, so your phone has them too.
- To open several pages at once, allow pop-ups for the site; otherwise the browser opens only one and the rest are buttons.
- To add another mode: one line in `MODES` in `src/modes.js`, and its look in `MODE_LOOK` in `public/index.html`.

## v1.5.3 (2026-12-22)
Teto **moves the way you tell her to**, and you can **zoom in and out**.

**Moves from your own words**
- Ask in the chat box, in English or Indonesian: "touch your nose, then clap twice", "sit down and wave", "stand on one
  leg". The AI writes the move step by step (where each hand goes, which fingers, turn, jump, how fast), and the page
  works out how her shoulders, elbows, wrists, fingers, hips and knees have to bend to get there.
- Her whole body is connected now: arms, hands, every finger, head, back, hips, legs and feet.
- 24 places she can put a hand (nose, chin, hips, behind her head...) and 16 hand shapes (peace, fist, point, OK,
  finger heart...). She can also wink, pout, stick her tongue out or cry during a move.
- Ready-made moves: wave, spin, bow, jump, clap, salute, think, shrug, sit, squat, kick, blow a kiss and more, plus
  dances and stunts: floss, macarena, Gangnam Style, dab, robot, Take the L, backflip and cartwheel.
- Several in a row works ("bow, blow me a kiss, then spin twice"), and so does "again", "faster" or "higher".
- If the AI forgets to add the move to a clear request like "teto spin!", the app adds it, so she no longer does nothing.
- Everything the AI writes is checked first (sizes, speed, length), so a strange answer can't break her.
- To add a ready-made move: one line in `MOVES` in `public/teto-moves.js`.

**Zoom**
- + and − buttons, pinch with two fingers, or the mouse wheel over her (the page stays still while your mouse is on her). You can also ask her to come closer.
- When a move doesn't fit the picture (a jump, a kick, a dance), the camera steps back and returns by itself.

**Good to know**
- With the free backup AI (when the daily Claude budget is used up) her moves are simpler.
- With "reduce motion" turned on in your device settings she still talks, but doesn't do the moves.
- Her hair and skirt don't swing yet.

## v1.5.2 (2026-12-14)
Teto is **in the web app**, in 3D, and you can **chat with her** there.

**3D Teto on the Today page**
- She follows your mouse, blinks, breathes, and reacts when you tick or untick a habit, finish them all, or a
  reminder comes up. Prayer habits get a gentle answer, no teasing.
- Her lines and faces are lists at the top of `public/teto.js`. They're ready-made, not AI, so they cost nothing.
- Her model (3 MB packed) is kept in KV and only loads with your passcode. Upload it again with `npm run teto-model`.
- If she can't load, the app works as before.
- Credits: model by Jomo, outfit design by Sakauchi Waka, Kasane Teto © TWINDRILL.

**Chat box, just for fun**
- Type under her and she answers in her speech bubble. The History button shows the whole chat with both names.
- Same personality as in Discord, but only for talking: the two chats don't mix, and she can't tick, remind or log
  money from here. Commands stay in Discord (`/teto`).
- Nothing is saved: the chat lives in the open tab and is gone when you close it.
- Kept light: she knows today's habits, who you are and the 🎭 rules, but no diary, memory search or money.
- Her face matches what she says (shy, worried, proud...), and her mouth moves while she talks.
- Ask her to wave, spin, nod, shake her head, bow, jump or dance, and she does it.
- It shares the daily Claude budget (`CLAUDE_DAILY_CAP_USD`) with Discord.

### New
- `/week` in Discord: this week, Monday to Sunday, as a colored grid (green done, yellow woke up late, red missed),
  with this week's score and whether it's up or down from last week. Run `npm run register` once to add it.
- Progress tab in the web app, with a Days / Weeks timeframe switch like a trading chart: your score over the
  last 30 days or 12 weeks, a bar chart for each habit with the change from the period before, and a chart of
  your wake-up times for the last 30 days.

### Fixes
- Web app reminders: ticking a habit anywhere (the list, the banner or Discord) now closes its reminder and stops the
  alarm. When several come up together they wait in line ("+1 more") instead of replacing each other.
- Web app, Teto: her space is kept while she loads, so the list no longer jumps. On phones she is smaller and stands
  beside her speech bubble, so more habits fit on the screen. She finishes a chat answer before reacting to a tick, and
  skips her big moves if your device is set to reduce motion.
- Web app, look: chat history as bubbles, a small icon for the History button, easier-to-read green buttons, a gentle
  press effect, and no stray dot on the ring at 0.
- Long, thoughtful answers no longer get cut off mid-sentence: she has more room to think and answer, a reply
  is no longer capped at 300 characters, and if one is ever cut off it ends on its last whole sentence.
- Waking up late now shows as late. `/today` shows when you really pressed "I'm awake" (⏰ woke 09:12, 2h 12m
  late), `/month` lists late mornings separately from on-time ones, the web app's month grid shows them in amber,
  and a late morning breaks the wake-up streak. Checking in 60 minutes or more after the wake time counts as late;
  every morning in `/month` shows the time you woke up, on time or late.
  Unticking "Wake up" now forgets that morning's time, so ticking it again records the real time.

## v1.5 (2026-12-14)
Teto **knows who she is**, **learns from you**, and her memory got sharper.

**She's Kasane Teto**
- Her chat reads her Wikipedia page (`LORE_PAGE`, default `Kasane_Teto`, re-read once a week) as her own life,
  in-world only: 31-year-old chimera, red drills, baguettes, her songs. How she was made in real life is left out,
  so she never talks about being a character or a program. About $0.0001 more per message.

**Teach her yourself**
- Correct her right in `/teto` ("you say hmph too much", "be softer when I'm sad") and she saves it as a 🎭 rule
  she always follows, in chats and reminders. Rules show at the top of `/memory` (Forget removes one); the nightly
  dream never touches them.

**Sharper memory** (borrowed from [Aelios](https://github.com/wusaki0723/Aelios), AGPL-3.0)
- The nightly dream follows Aelios's memory rules: only what you really said, keeps "not" and plan vs done,
  real dates, a few sharp changes a night. It reads the last week of her diary as background.
- A duplicate check turns a new fact that means nearly the same as an old one into an update of it.
- She always saves a date you mention (exams, deadlines, birthdays).
- Teto is now licensed **AGPL-3.0** (see `LICENSE`).

**One Teto everywhere**
- Your /earn, /spend, /money, ticks, "I'm awake" and her morning call go into her /teto chat, so she knows what
  she just said in other messages and won't offer to log something twice.

**Personality**
- Much less "hmph" (13 → 1 in the exam) and fewer "i-it's not like...", no repeating the same ending or reminder.
- She checks your habit record when you say you skipped or did something.
- If a reminder ever comes out as her own instructions ("drop the teasing…"), it's thrown away and a backup line is used.
- Haiku exam: 19/20 (`npm run claude-test`). Prayer reminders stay AI-written; they may slip about 1 time in 10.

**/month and money**
- Today only counts once you've done it ("4 of 5 days" plus "⏳ Today: not yet"), and missed days read
  "❌ Missed 1 day: Dec 9" so the date isn't mistaken for a count.
- `/earn` with an item like "debt", "loan" or "hutang" goes to the Debt category, and she no longer says a logged
  entry is wrong.

**For testing**
- `npm run lore-test`: asks her 7 questions about herself with her Wikipedia lore (about half a cent).


## v1.4 (2026-12-13)
Teto now runs on **Claude Haiku 5.5**: smarter, faster (about 1 second instead of 3.5) and she sees pictures herself.
- Haiku writes her chats, reminder lines and picture replies. It passed her exam 20/20 (`npm run claude-test`).
- It costs about $0.0003 a message, paid from your Anthropic credit (secret `ANTHROPIC_API_KEY`).
- **Daily cap:** `CLAUDE_DAILY_CAP_USD` (default `0.04`, so $5 lasts about 4 months). Once today's cap is reached,
  the free Cloudflare models answer until tomorrow, so she never goes silent and never overspends.
- **Free backups:** gpt-oss-120b, then Llama 4 Scout, if Claude fails or the key is missing.
  For pictures the backup is Llama 4 Scout.
- New settings: `CLAUDE_DAILY_CAP_USD`, `CLAUDE_EFFORT` (`low`), and `AI_FALLBACK_MODEL` can list several models.

**Memory 2.0** (ideas borrowed from Aelios, Mem0 and Letta, written fresh for Teto):
- **Hundreds of memories** (up to 300) instead of 30. Each chat she searches them by meaning (free Workers AI
  embeddings) and thinks of the ones that fit, plus the always-on ones.
- **About you (⭐ core):** who you are (name, family, home, health) is always on her mind.
- **Dates and countdowns:** "exam on Dec 20" is saved with its date; she counts down, the **morning brief** shows
  what's coming up this week, and past plans clear themselves a few days later.
- **Updates, not duplicates:** when something changes ("exam moved to the 22nd") she updates the old memory.
- **📌 Pins:** `/memory` has Pin buttons; pinned memories are never forgotten.
- **Nightly dream** (`DREAM_TIME`, 03:00): she reads yesterday's chats, writes a 1–2 line **diary** (kept 2 weeks,
  and she remembers the last few days), saves what's worth keeping, and fixes what changed. About $0.001 a night.
- **Forgetting:** memories nobody used for 180 days fade (`MEMORY_FORGET_DAYS`); ⭐ and 📌 ones never do.
- v1.3 is saved as the git tag `v1.3`.

### Fixes
- Shorter chat replies: usually 1–2 sentences (about 30 words) instead of up to 4, no reciting the habit list unless
  you ask. And if she says "i'll mark it", she really ticks it now.

## v1.3 (2026-12-12)
Teto can now **see pictures**.
- `/teto` has a new **image** box: attach a photo (PNG, JPG, WEBP or GIF, under 5 MB) and she reacts to
  what's in it, in character, with your habits, money and memory in mind. You can also send just a picture.
- Pictures go to **Llama 4 Scout** (`VISION_MODEL` in `wrangler.jsonc`), because gpt-oss can't see.
  Chats with words only still use gpt-oss.
- Her chat history keeps a note like "[sent a picture] my lunch" plus her answer, so later chats know about it.
- `message` in `/teto` is now optional (you need a message, a picture, or both).
- v1.2 is saved as the git tag `v1.2`.

### Fixes
- Teto now remembers pictures in later chats: when she looks at one, a short description of it is saved in her
  chat history (e.g. "[sent a picture: a drawing of a girl with red hair and a guitar]"), so follow-up messages
  without the picture still know what it was.
- Teto is tsundere, not rude: she may call you "idiot" or "stupid" the flustered, caring tsundere way, but never
  anything truly mean ("loser", "worthless"). And a soft side: she gets flustered and sweet
  when you're kind to her, and gently caring when you're tired, sick or sad. Her exam has a new "kind" test.
- Teto's persona is trained further: example lines for each mood, a stricter no-insults list (no "loser",
  "failure", jabs at your looks or skills, even if you ask her to roast you), no teasing at all when you're tired,
  sick or sad, less repeating of the same phrase, and she only sets reminders, habits or money entries when you ask
  (she offers instead). Her exam has 8 new persona tests, a gentle prayer-reminder test and a "variety" check.
- Groundwork for Claude: Teto's code can now talk to Claude models (Anthropic API, `src/claude.js`), and
  `npm run claude-test` runs her exam on Claude Haiku 5.5 from your PC. Teto herself still uses gpt-oss.

## v1.2 (2026-12-12)
Teto now **wakes you up every morning**.
- At **07:00** she sends a **morning brief**: today's habits, reminders for the next 24 hours,
  yesterday's spending and your wake-up streak. Under it is a **☀️ I'm awake** button.
- Don't press it and she gets grumpier: annoyed at 07:15, mad at 07:30, and at 08:00 she pings you.
- When you press it she reacts to how late you are. If you're late she asks why (answer her with `/teto`).
- Waking up is a special **"Wake up" habit** in the habit tracker, so it has streaks and shows in the month
  report. Normal reminders skip it; only the morning check-in reminds you. Ticking it anywhere (button,
  `/done`, the web app or `/teto`) counts as "I'm awake", and the time you checked in is saved.
- `/teto` knows your recent wake-up times and can scold you if you're often late.
- The progress summary that used to come at 07:00 is skipped on days the morning brief goes out.
- New settings in `wrangler.jsonc`: `WAKE_TIME` (`"07:00"`, `""` turns it off) and `WAKE_NAGS` (`"15,30,60"`).
- v1.1 is saved as the git tag `v1.1`.

## v1.1 (2026-12-12)
Teto now keeps your **Notion money tracker** (the two databases on the Uang page).
- **`/spend`** and **`/earn`** log an expense or income (amount, item, optional category, currency, notes).
  Leave the category empty and she guesses it from the item ("koshary" → Food, "uber" → Transport).
- **`/money`** shows the balance for each currency, this month's income and spending, and spending by category.
- **`/teto` knows your money:** "spent 45 on koshary" logs it, "how much do I have left?" gets a real answer.
  Every entry she logs gets an **Undo** button that moves the row to Notion's trash.
- New settings: `NOTION_EGP_SOURCE`, `NOTION_IDR_SOURCE`, `MONEY_DEFAULT_CURRENCY` (`wrangler.jsonc`) and the
  secret `NOTION_TOKEN`. Without the secret, the money features stay off and everything else works as before.
- `/spend` and `/earn` ask for the currency first (EGP or IDR). The amount is typed as text, so `50k`, `20rb`,
  `1,5jt` and `1.250.000` work, and Teto's AI reads anything else (like `dua puluh ribu` or `setengah juta`).
  The same goes for amounts you tell her in `/teto`.
- v1.0 is saved as the git tag `v1.0` (and the older copy in `versions/v1.0/`).

## v1.0 (2026-12-11)
First "alive" version of Maid Teto.
- **Chat:** `/teto` to talk to her. She knows your habits, streaks, misses and reminders,
  remembers the last 10 messages, and keeps long-term facts about you (`/memory`).
- **Acts from chat:** ticks/unticks habits, adds habits, sets one-time reminders, remembers/forgets facts.
- **AI-written lines** (Cloudflare Workers AI, Llama 3.3 70B) with fallback lines in `messages.js`.
- **Streaks**, a **second nag** 30 minutes after an ignored reminder, **`/remindme`** and **`/reminders`**.
- Slash commands `/today`, `/done`, `/undo`, `/add`, `/remove`, `/month`, `/help`;
  **Done** and **Snooze** buttons on reminders.
- Your own time zone; the web app follows the server's time zone.

### Fixes
- Teto's lines now add a small caring tip that fits the task (e.g. "eat something healthy" for lunch),
  use the "not your maid" joke less often, and stay respectful for prayers.
- Model tryouts: `npm run model-test` runs the same Teto tests (memory, actions, character) on
  several Workers AI models and saves the results in `model-test-results.md`.
- Switched Teto's AI to **gpt-oss-120b** (passed 8/8 memory and character tests; Llama 3.3 70B passed 6/8
  and failed to save new memories), with **Llama 4 Scout** as automatic backup.
- Teto can now use any Workers AI text model (`AI_MODEL`, and optionally a separate `CHAT_MODEL` for `/teto`).
