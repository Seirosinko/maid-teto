// The slash commands your bot offers in Discord. After changing this file, run:
//   npm run register
// (that updates the list in Discord), then  npm run deploy

import { currencies, categories } from "./currencies.js";

const habit = (description) => ({ type: 3, name: "habit", description, required: true, autocomplete: true });

/** The list for your currencies and categories (npm run register reads them from your settings). */
export function buildCommands() {
const CATEGORY_CHOICES = categories().slice(0, 25).map((c) => ({ name: c.slice(0, 100), value: c.slice(0, 100) })); // Discord allows 25
const CURRENCY_CHOICES = currencies().slice(0, 25).map((c) => ({ name: `${c.code} (${c.name})`.slice(0, 100), value: c.code }));
const WHICH = `Which currency: ${currencies().map((c) => c.code).join(", ")}`.slice(0, 100);
return [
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
  { name: "week", description: "This week as a colored grid, and how it compares to last week" },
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
      { type: 3, name: "message", description: "What you want to say to her", required: false, max_length: 1000 },
      { type: 11, name: "image", description: "A picture to show her (PNG, JPG, WEBP or GIF, under 5 MB)", required: false },
      { type: 5, name: "new_topic", description: "Start fresh (she forgets this chat, but keeps her long-term memory)", required: false },
    ],
  },
  { name: "memory", description: "See what Teto remembers about you, and make her forget things" },
  {
    name: "spend", description: "Log an expense in your Notion money tracker",
    options: [
      { type: 3, name: "currency", description: WHICH, required: true, choices: CURRENCY_CHOICES },
      { type: 3, name: "amount", description: "How much, e.g. 45, 50k, 20rb, 1,5jt, 1.250.000", required: true, max_length: 40 },
      { type: 3, name: "item", description: "What it was, e.g. lunch", required: true, max_length: 100 },
      { type: 3, name: "category", description: "Leave empty and Teto guesses from the item", required: false, choices: CATEGORY_CHOICES },
      { type: 3, name: "notes", description: "Anything to remember about it", required: false, max_length: 300 },
    ],
  },
  {
    name: "earn", description: "Log income in your Notion money tracker",
    options: [
      { type: 3, name: "currency", description: WHICH, required: true, choices: CURRENCY_CHOICES },
      { type: 3, name: "amount", description: "How much, e.g. 500, 2k, 500rb, 1,5jt", required: true, max_length: 40 },
      { type: 3, name: "item", description: "Where it came from, e.g. pocket money", required: true, max_length: 100 },
      { type: 3, name: "category", description: "Usually Other", required: false, choices: CATEGORY_CHOICES },
      { type: 3, name: "notes", description: "Anything to remember about it", required: false, max_length: 300 },
    ],
  },
  {
    name: "money", description: "Your balance and this month's spending (from Notion)",
    options: [{ type: 3, name: "currency", description: "Only one currency", required: false, choices: CURRENCY_CHOICES }],
  },
  { name: "help", description: "What this bot can do" },
].map((c) => ({
  ...c,
  type: 1,
  contexts: [0],                      // only inside servers, not in DMs
  integration_types: [0],             // installed to a server
  default_member_permissions: "32",   // only people who can Manage Server (you, the owner)
}));
}

export const COMMANDS = buildCommands();
