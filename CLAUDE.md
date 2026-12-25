# Maid Teto (habit tracker)

Maid Teto is seiro's personal habit tracker and Discord bot. She reminds seiro about daily habits,
tracks streaks, and chats in character as a tsundere maid. Everything runs on **Cloudflare Workers**
(free plan), so it works even when the PC is off.

Current version: see `src/version.js` and `CHANGELOG.md`.

## About the owner

- seiro is learning to code. Explain changes in plain words, with short code snippets, and say
  exactly which commands to run (Windows, Command Prompt).
- seiro uses Windows. The project folder is `habit-tracker-cloudflare 2`. The GitHub repository is public:
  no real names, device paths or private details in files or commit messages.
- Don't change code that wasn't asked for. Ask before big redesigns.

## How it fits together

```
Discord (slash commands, buttons)   Web app (public/index.html)
            │ POST /discord                  │ /api/* (login cookie)
            ▼                                ▼
                src/worker.js  ◄── cron "* * * * *" (every minute: reminders, morning check-in)
                 ├─ discord.js   verify signature, owner check, commands, buttons, sending
                 ├─ habits.js    pure logic: due reminders, streaks, progress, month report, parseWhen
                 ├─ messages.js  how every Discord card looks + fallback LINES
                 ├─ chat.js      /teto chat: facts, history, memory, actions
                 ├─ claude.js    Claude (Anthropic API, ANTHROPIC_API_KEY) as a model: message conversion, cost
                 ├─ ai.js        Workers AI calls, main model + fallback model, cleanup
                 ├─ persona.js   Teto's personality (PERSONA_CORE, LINE_RULES, CHAT_RULES, ASK)
                 ├─ login.js     passcode → signed cookie, limits on guessing
                 ├─ settings.js  setting groups → the flat names the code reads (withSettings, once per request)
                 ├─ currencies.js  your currencies and categories (setMoney, currencies(), categories())
                 ├─ providers.js   other AIs from the "apis" array (OpenAI-style chat completions)
                 ├─ money.js     Notion money tracker (Notion API, NOTION_TOKEN)
                 ├─ vision.js    /teto pictures: check, download, send to VISION_MODEL (Haiku), Scout as backup
                 ├─ memory.js    Memory 2.0: facts, search (embeddings), pins, dates, forgetting
                 ├─ dream.js     nightly dream: diary + memory tidy-up from yesterday's chats
                 ├─ wake.js      morning check-in: brief data, wake-up log, "I'm awake" reaction
                 ├─ modeltest.js /api/model-test exam with pretend data
                 ├─ modes.js     Modes tab: Study mode's settings and start phrases
                 ├─ reading.js   Reading mode: reading log and its Notion rows
                 ├─ readinglog.js  Teto changes the Reading Log in Notion from the web chat (log_* actions)
                 ├─ books.js     tidy book names: volume, chapter, typos to the right book
                 └─ commands.js  slash command definitions (register with npm run register)
            KV namespace HABITS (binding env.HABITS)
```

| File | Role |
|---|---|
| `src/keeper.js` | The habit list. `Keeper` is a Durable Object (binding `KEEPER`) that holds `state` and saves one change at a time; it copies it to KV `state` 2 s later (backups only). Always save with `saveState(env, mine, base)`: `base` = the list before your change, only the difference is merged (`mergeState` in habits.js). Never write KV `state` yourself. Without the binding (tests, old wrangler.jsonc) it works straight on KV. KV `restore` = a backup to put back (checked by the cron). |
| `src/worker.js` | Entry point. `fetch` (Discord, `/api/*`, static app) and `scheduled` (every-minute reminders). |
| `src/habits.js` | Pure functions, no I/O. Easiest place to add logic and tests. |
| `src/discord.js` | All Discord I/O. Must answer interactions within 3 seconds; slow work (AI) uses a deferred reply + follow-up. |
| `src/messages.js` | Card layouts, colors, buttons, and the `LINES` fallback text per message kind. |
| `src/persona.js` | Who Teto is. Change personality here, not in code. |
| `src/ai.js` | Since v1.4 `DEFAULT_MODEL` is `claude-haiku-5-5`; `DEFAULT_FALLBACK` (comma list) is gpt-oss-120b then Llama 4 Scout. `runModel` sends `claude-*` models to claude.js. If every model fails, a line from `LINES` is used, so a message is never lost. |
| `src/chat.js` | `/teto`: builds facts, keeps last 10 messages, long-term memory (max 30 facts), runs actions. |
| `src/money.js` | Notion money tracker. Pure helpers (parse amount/category/currency, summarize) + Notion API calls (`Notion-Version: 2026-12-01`, data source query, create page, `in_trash`). |
| `src/claude.js` | Claude via `@anthropic-ai/sdk`. `runModel` in ai.js routes any `claude-*` model here. Haiku 5.5 rules: no `temperature`, no assistant prefill (conversation must end with the user), read text blocks by type (thinking can come first), `output_config.effort` (default `low`, `CLAUDE_EFFORT`), thinking counts toward `max_tokens`. `npm run claude-test` runs the Teto exam on Claude from the PC. Daily cap: spending is summed in KV `claude-spend:YYYY-MM-DD`; at `CLAUDE_DAILY_CAP_USD` (0.04) Claude throws and the free backups answer. |
| `src/vision.js` | `/teto` image option (attachment, type 11): `pickImage` checks type/size, `imageDataUrl` downloads it as a base64 data URL, `withImage` builds OpenAI-style content parts (`text` + `image_url`). Image chats use `visionModels`: `VISION_MODEL` (Haiku) then Llama 4 Scout; history stores a text description only. |
| `src/memory.js` | Memory 2.0. Facts `{ id, text, created, used?, date?, pinned?, core?, style? }` (max 300). `style` = a 🎭 rule seiro taught her about how she talks (`remember` with `style:true`); `styleRules(list)` puts them in the chat system prompt and in `aiLine`; never fade, never touched by the dream, dedupe only against other rules. Pure helpers `remember` (update via `replaces`, no duplicates), `forget`, `setPinned`, `expire`, `pickMemories` (core + pinned + dated within 30 days + 8 closest by meaning), `upcoming`. Embeddings: Workers AI `@cf/baai/bge-m3` (`EMBED_MODEL`), packed to int8 base64 in KV `memvec`, searched in code only when there are more than 12 facts. `dedupe` (from Aelios dedupGate, cosine >= `DEDUP_COSINE` 0.85) turns a near-duplicate new fact into an update of the old one; used by chat `remember` and the dream; fails open. |
| `src/lore.js` | Her Wikipedia page (`LORE_PAGE`, default `Kasane_Teto`) via the MediaWiki extracts API, trimmed to 4,000 chars, KV `lore` `{title,date,text}`, refreshed weekly from `dream()` (or on the first chat if missing); `loreBlock` adds it to the chat system prompt as "WHO YOU REALLY ARE". Never throws. |
| `src/dream.js` | Nightly at `DREAM_TIME` (cron): expire, then one AI call over `chatlog:<yesterday>` returning `{diary, add, update, delete}` (`DREAM_RULES` in persona.js); dreams never delete core/pinned facts. The last 7 diary entries go in as background. |
| `src/wake.js` | Morning check-in I/O: `morningData` (brief), `logWake` / `loadWakeLog` (KV `wakelog`), `awakeData`. The timing logic (`dueWake`, `ensureWakeHabit`) is pure, in `habits.js`. |
| `public/` | The installable web app (PWA). |
| `public/teto.js` | 3D Teto on the Today page: `LINES`, `MOODS`, drawing. `index.html` sends her `habit` events (`done`, `undo`, `remind`) and `teto-chat` (`{thinking}` or `{mood, text}`). Prayer habits always get the gentle lines. |
| `public/teto-moves.js` | Her moves as pure data, used by page **and** server: `SPOTS`, `SHAPES`, `NUMBERS` (limits), `FACES`, `MOVES` (ready-made), `cleanMove` (checks what the AI wrote), `keyPoses`, `roomFor` (camera), `askedMove` (safety net when the AI forgets the move). |
| `public/teto-body.js` | Turns a clean move into bone angles (inverse kinematics for arms and legs). `makeBody(mesh)` gives `play()` and `update()`. |
| `public/three-mmd.js` | Generated three.js bundle (`npm run build-three`). Don't edit. Keep `three` on 0.170.0: the MMD loader is removed in r172. |
| `scripts/` | `pack-teto.mjs` (finds the model in `teto-model/`, packs it, saves it online or with `--local` on the PC), `build-three.mjs`, `register-commands.mjs` (Discord commands), `model-test.mjs` (compare AI models). |
| `test/*.test.js` | Node's built-in test runner (`habits`, `money`, `wake`, `vision`, `claude`, `memory`). |
| `versions/v1.0/` | Frozen copy of v1.0. **Never edit.** |
| `config.example.js` | Template for `config.js`: every setting and key. `scripts/config.mjs` checks it and splits it into settings and secrets, `setup.mjs` writes `wrangler.jsonc` and `.dev.vars`, `deploy.mjs` uploads. Nothing in `src/` or `public/` may import it (a test checks). |
| `src/login.js` | `POST /api/login` is the only place a passcode is accepted. Cookie = expiry + random + HMAC with the passcode. `mayTry` counts tries here and with Cloudflare's rate limits. `fromThisSite` stops other websites. |
| `public/app.js` | What the page does (moved out of index.html so the page can forbid inline scripts). |
| `public/_headers` | Security headers. A new outside address or inline script needs a change here, or the browser blocks it. |
| `scripts/check-secrets.mjs` | Looks for keys before each commit (`.githooks/pre-commit`) and with `npm run check`. |
| `index.html` (root) | Old leftover copy of the web app. The real one is `public/index.html`. |

### KV keys (in `HABITS`)

- `state`: a copy for backups; the real one is in the Keeper. `{ habits: [{ id, name, time "HH:MM" or "", created "YYYY-MM-DD" }], done: { "YYYY-MM-DD": [ids] } }`
- `sent:YYYY-MM-DD`: reminder ids already sent today (expires after 2 days), so nothing is sent twice
- `snoozes`: `[{ id, at }]` from the Snooze button
- `modes`: your settings for the Modes tab, `{ study: { name, focus, rest, pages: [{ name, url }] } }`
- `readings`: reading log, newest first, max 200: `[{ id, date, title, volume, chapter, minutes, text, notion? }]`
- `oneoffs`: one-time reminders from `/remindme` or chat
- `memory`: long-term facts about seiro (Memory 2.0 shape, see memory.js)
- `memvec`: `{ id: base64 int8 vector }` meaning fingerprints of the facts
- `diary`: `[{ date, text }]` from the nightly dream, last 14 days
- `chatlog:YYYY-MM-DD`: that day's /teto exchanges for the dream (expires after 3 days)
- `dream:last`: date of the last dream
- `chat`: recent `/teto` chat history (Discord)
- `claude-spend:YYYY-MM-DD`: dollars spent on Claude that day (expires after 3 days)
- `teto-model`: her packed 3D model (gzip), served by `/api/teto-model` with the passcode. Never put the model files in `public/` or git
- `wakelog`: `{ "YYYY-MM-DD": minutes after midnight }`, first "I'm awake" of each day, kept 60 days

### Chat box in the web app

She can act here since v1.6 (seiro asked for it). `POST /api/chat` `{ message, history, session? }` calls `appChat()` (chat.js) with
`APP_RULES` (persona.js) instead of `CHAT_RULES`. Actions (`appActions`): `remind` and `money` run on the server through `runActions`;
`tick`, `untick`, `add_habit` come back as `changes` and `start_mode`/`stop_mode` as `mode`, and the page applies them (`doChanges`, `startMode`), so
there is one way to save habits. No memory actions. `notes` say what she did and are sent back with the history so she doesn't do it twice.
Undo for money: `POST /api/undo-money`. The conversation is **not saved**. The page keeps the chat in
sessionStorage (gone when the tab closes) and sends the last 10 messages along. Her answer shows in the bubble (`#tetoSay`);
the History button opens `#chatlog` with both names (`yourName` in config.js). Light on purpose: today's habits, core facts, style rules
and lore only. The answer has a `mood` (`MOODS` in persona.js, drawn by `MOODS` in `public/teto.js`; a test checks they match), an optional `zoom` (in/out/normal) and an
optional `move`: `{name, repeat, speed}` or `{steps: [...]}`. How to write one is explained to the AI in `MOVE_GUIDE` (persona.js), built from the lists in
`public/teto-moves.js`. To add a move: one line in `MOVES` there. Lengths are in cm (she is 160 tall); right/left are HER sides; her left = +x. The last move
goes back to the AI in the facts, so "again" and "faster" work.

### Look of the web app

Since v1.7 a study journal: `STUDY JOURNAL` at the end of the `<style>` block in `public/index.html`. Light = lined notebook page, dark = chalkboard,
both from the same `light-dark()` colours. seiro wants it calm and educational: text on lines, no boxes around everything, nothing noisy.
`#stage` is the pinboard (Teto + chat), `.col` is the page, `streak()` in the page mirrors `streak()` in habits.js. Font: Klee One.

### Modes tab

`src/modes.js`: `MODES` (defaults), `cleanModes`, `askedMode` (starts Study from clear phrases if the AI forgot), `modeFacts`. Settings
(minutes, pages) are in KV `modes`, sent with `GET /api/state`, saved with `PUT /api/modes`. The timer runs in the page (`session` in
index.html, kept in localStorage, ticked by a small worker so background tabs stay on time). New mode: a line in `MODES` plus `MODE_LOOK` in index.html.

### Reading mode

`src/reading.js`, a mode with `book: true` (no timer to beat). Page: title + chapter, a count-up clock, then a box for what was read, sent to
`POST /api/readings`. Teto only saves it (seiro's choice: she must NOT check, judge or quiz) and gives one short
reaction (`ASK.read`, one small call on the first 600 letters, ready-made line if it fails). It's kept in KV `readings` and as a row in Notion
(`NOTION_READING_SOURCE`, a note page: its text is what was read, columns Reading = "Vol 26, Chapter 12", Book = select, Volume, Chapter, Date, Minutes; views Journal and Books). Names are tidied by
`src/books.js` (split volume/chapter, match typos to logged books, one small AI spelling call for new ones) through `POST /api/readings/tidy`
when reading starts; the page shows the name and sends `tidy: true` so it's kept exactly. Rows without `notion` (page id) are
retried by `syncReadings` on the next save or app load. `readingHabit` ticks the one reading habit. `GET`/`DELETE /api/readings` list and remove.

She can change the log from the web chat (`src/readinglog.js`, `log_*` actions, `READING_LOG_RULES`): add or rename columns, fill in a cell,
fix a volume or chapter, rename a book. No deleting, and the columns in `OWN` keep their names. Entries with `moved` still need their new name
sent to Notion (`syncReadings`). Extra column names are remembered in KV `reading-columns` for her facts.

### Morning check-in (wake habit)

A habit with `wake: true` (id `wake`, name "Wake up") is created by the cron from `WAKE_TIME` and kept at that time.
`dueReminders` skips it. `dueWake` sends `morning` (id `wake-0`) at the wake time, then `wakenag` levels at each
`WAKE_NAGS` step (ids `wake-1`…), until it's ticked. Button `awake:wake`. Any tick of it (button, `/done`, web app,
`/teto`) calls `logWake` and sends the `awake` card instead of `done`. Deleting the habit just recreates it:
to turn the feature off, set `WAKE_TIME` to `""`.

### Notion money tracker

Two Notion databases on seiro's "Uang" page, same columns: `Item` (title), `Amount` (number), `Type`
(Income/Expense), `Category` (Food, Cafe & Snacks, Bills, Study & Printing, Debt, Transport, Shopping, Travel,
Cash Withdrawal, Other), `Date`, `Notes`, plus formulas `Net` and `Month` (read-only, not used by code).
Each currency's data source id is `NOTION_<CODE>_SOURCE` (flat) or `notion` in its `MONEY.currencies` line.
Balance is computed in code from Amount and Type. Commands: `/spend`, `/earn`, `/money`; Undo button `unlog:<page id>`.
Money features are off unless the secret `NOTION_TOKEN` is set.

### Teto's actions (from `/teto`)

The AI answers with JSON `{"reply": "...", "actions": [...]}`. Actions: `tick`, `untick`, `add_habit`,
`remind`, `remember` (with `date`, `core`, or `replaces` an id), `forget` (by `id`), `pin`, `money` (logs a Notion row; rules in `moneyRules` in `persona.js`). She cannot delete habits (that's `/remove`). Action rules live in
`CHAT_RULES` in `persona.js`; they run in `runActions` in `chat.js`.

## Teto's character (keep consistent)

- Tsundere maid: acts annoyed, teases, but clearly cares and is secretly proud.
- Casual, short, lowercase ok, occasional "hmph". At most one emoji in a line, two in chat.
- Never cruel, never shaming. Uses the "I'm not your maid" joke rarely.
- Adds one small caring tip that fits the task (lunch: eat something healthy; water: a full glass).
- **Prayer reminders: gentle and respectful, no teasing.**
- **Never writes @everyone, @here or any @mention** in AI text (pings are added by code only).

## Commands (run in the project folder)

```
npm install          # once
npm test             # run the tests (do this after every change)
npm run check        # look for keys and private files before publishing
npm run dev          # local server at http://localhost:8787
npm run deploy       # put it online
npm run register     # only after changing src/commands.js
npm run notion-setup # for other people: makes the Notion databases and fills in their ids (seiro already has them)
npm run teto-model   # pack and upload Teto's 3D model (only if the model changes; also raise ?v= in teto.js)
npm run teto-model-local # the same, for npm run dev
npm run ai-test      # Teto's exam on an AI from "apis", from the PC
npm run model-test   # compare Workers AI models (deploy first; uses AI quota)
```

Test a reminder locally: `curl.exe "http://localhost:8787/__scheduled?cron=*+*+*+*+*"`

## Settings

All in `config.js` (private, not in git). Never commit it or copy its values into other files, and never print a key from it. The public template is
`config.example.js`: a new setting goes there, in `convert` (scripts/config.mjs), and in `flatSettings` (src/settings.js), which turns the
groups into the flat names the code reads (`TIMEZONE`, `WAKE_TIME`, `AI_APIS`...). `wrangler.jsonc` and `.dev.vars` are made from it.
A `wrangler.jsonc` someone made by hand (groups or flat names) still works when there's no `config.js`.
`TETO_LANGUAGE`, `OWNER_NAME` and `TETO_RULES` reach her prompts through `ownRules` (persona.js).

## Secrets (never commit, never print)

`convert` gives each key a secret name: `APP_PASSWORD`, `DISCORD_WEBHOOK_URL`, `DISCORD_APP_ID`, `DISCORD_PUBLIC_KEY`, `DISCORD_BOT_TOKEN`,
`DISCORD_CHANNEL_ID`, `DISCORD_USER_ID`, `NOTION_TOKEN`, and `AI_KEY_1`... for the AI list. `KEYS_IN_USE` lists the names in use, so a key
emptied in config.js stops working although Cloudflare still has it.

## Rules for changes

1. Keep logic in `habits.js` pure and add a test in `test/habits.test.js` for new logic.
2. Run `npm test` before saying a change is done.
3. Every new AI message kind needs an `ASK` entry in `persona.js` **and** fallback `LINES` in `messages.js`.
4. New or changed slash commands: edit `commands.js`, then tell seiro to run `npm run register` and `npm run deploy`.
5. Discord interactions must reply within 3 seconds. Use the existing deferred "thinking" pattern for AI work.
6. Versioning (from `CHANGELOG.md`): small fixes go under the current version's "Fixes" and the
   number stays (so does it for a new mode in the Modes tab: seiro asks Claude for one, no version bump). A big update gets a new version: first tag the last commit of the old version
   (`git tag v1.0`), then bump `src/version.js`, `package.json` and `CHANGELOG.md`.
   (`versions/v1.0/` is an older frozen copy from before git; don't add new folders there.)
7. Commit with git after each finished change, with a short clear message.

## License

AGPL-3.0-only (`LICENSE`). Other people's work is listed in `THIRD-PARTY-NOTICES.md`: update it when adding any. Code adapted from Aelios (https://github.com/wusaki0723/Aelios, AGPL-3.0) keeps its
credit comment at the top of the file or block. Keep those comments when editing.
