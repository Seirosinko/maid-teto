# Maid Teto changelog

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
