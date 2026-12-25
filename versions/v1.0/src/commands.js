// The slash commands your bot offers in Discord. After changing this file, run:
//   npm run register
// (that updates the list in Discord), then  npm run deploy

const habit = (description) => ({ type: 3, name: "habit", description, required: true, autocomplete: true });

export const COMMANDS = [
  { name: "today", description: "Show today's habits and what's done" },
  { name: "done", description: "Tick a habit for today", options: [habit("Which habit you finished")] },
  { name: "undo", description: "Untick a habit for today", options: [habit("Which habit to untick")] },
  {
    name: "add", description: "Add a new habit",
    options: [
      { type: 3, name: "name", description: "What the habit is, e.g. Drink water", required: true, max_length: 100 },
      { type: 3, name: "time", description: "Reminder time like 07:30. Leave empty for any time of day", required: false, max_length: 5 },
    ],
  },
  { name: "remove", description: "Delete a habit and its history", options: [habit("Which habit to delete")] },
  { name: "month", description: "This month's record and missed days" },
  {
    name: "remindme", description: "A one-time reminder",
    options: [
      { type: 3, name: "when", description: "A time like 17:00, or in a while like 30m, 2h, 1h30m", required: true, max_length: 12 },
      { type: 3, name: "what", description: "What to remind you about, e.g. call mom", required: true, max_length: 200 },
    ],
  },
  { name: "reminders", description: "See or cancel your one-time reminders" },
  {
    name: "teto", description: "Talk to Maid Teto",
    options: [
      { type: 3, name: "message", description: "What you want to say to her", required: true, max_length: 1000 },
      { type: 5, name: "new_topic", description: "Start fresh (she forgets this chat, but keeps her long-term memory)", required: false },
    ],
  },
  { name: "memory", description: "See what Teto remembers about you, and make her forget things" },
  { name: "help", description: "What this bot can do" },
].map((c) => ({
  ...c,
  type: 1,
  contexts: [0],                      // only inside servers, not in DMs
  integration_types: [0],             // installed to a server
  default_member_permissions: "32",   // only people who can Manage Server (you, the owner)
}));
