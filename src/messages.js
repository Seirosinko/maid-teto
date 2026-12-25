// ─────────────────────────────────────────────────────────────────────────────
// ALL DISCORD MESSAGES LIVE HERE. Edit the words, emojis, colors and image freely.
//
// Each message is an "embed" card (like a bot notification in Discord):
//   title        bold heading at the top
//   description  main text (supports **bold**, *italic*, __underline__, `code`)
//   fields       small name/value boxes; inline: true puts them side by side
//   color        the bar on the left, as a hex number like 0x2F8F46
//   thumbnail    small picture top-right   image  large picture at the bottom
//   footer       small grey text at the bottom, timestamp shows the time
//
// Keep anything inside ${...} as it is: it is filled in with your habit's data.
//
// Teto's lines: each card picks a random line from LINES below. When the AI is on
// (see src/persona.js), she writes a fresh line instead, and LINES is the backup.
// After editing, run:  npm run deploy
// The slash command list itself (names and descriptions) is in src/commands.js.
// ─────────────────────────────────────────────────────────────────────────────
import { VERSION } from "./version.js";
import { fmt } from "./money.js";
import { lateText } from "./habits.js";

// Sender name and profile picture. Leave as null to use the name and picture you set
// on the webhook in Discord (channel settings > Integrations > Webhooks).
// Or set your own, e.g. "Habit Tracker" and "https://.../avatar.png".
const BOT_NAME = null;
const BOT_AVATAR = null;

// Small name at the bottom of every card (next to the little picture).
// Put one name for always the same, or several and one is picked at random each time.
const FOOTER_NAMES = [
  "Maid Teto",
  // "Maid Teto (not your maid!)",
  // "Teto, reluctantly",
];
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// ── Teto's lines. One is picked at random each time. Add as many as you like. ──
const LINES = {
  morning: [
    "Good morning. Up you get, the day won't start itself.",
    "Rise and shine… or just rise. Shining is optional.",
    "Morning! I made… nothing. Get up anyway.",
    "Wakey wakey. Don't make me pull the blanket off.",
  ],
  wakenag: [
    "Hey. HEY. You're late. Get up.",
    "Seriously?! I've been calling you. Out of bed. Now.",
    "Where ARE you?! …You're not sick, are you? Answer me!",
  ],
  awake: [
    "Finally. Took you long enough.",
    "Oh, you're up. Hmph, good.",
    "On time? Who are you and what did you do with my master?",
  ],
  reminder: [
    "It's time. Don't make me come over there.",
    "Hey. This one's waiting for you, you know.",
    "I'm not reminding you because I care. It's just my schedule.",
    "Get up and do it before I lose my patience.",
    "Your habit is calling. I'm only the messenger.",
    "Tick-tock. I'm watching.",
    "Do it now and I'll stop bothering you. Probably.",
    "If you skip this, I'm writing it in red ink.",
  ],
  nag: [
    "Still not done?! I reminded you half an hour ago!",
    "I'm not angry. I'm just… very disappointed. Go.",
    "Do I have to drag you there myself?",
    "Second warning. There won't be a third… okay, maybe there will.",
    "Hmph. I'll pretend I didn't see you ignoring me. Now go.",
    "Ignoring me won't make it go away, you know.",
  ],
  nudge: [
    "These are still waiting. Today isn't over yet.",
    "Before you sleep, you still have these.",
    "I counted. You're not done. Here's what's left:",
    "The day's almost gone and these are still open. Hmph.",
  ],
  summary: [
    "Progress report, since you clearly need one.",
    "Here's where you stand. Don't make that face.",
    "Checking in. Not because I worry or anything.",
    "Let's see how you're doing…",
  ],
  done: [
    "Nice work, if i must say that",
    "Hmph. Took you long enough… but fine, well done.",
    "Don't get the wrong idea, I'm only writing this down because it's my job.",
    "Oh? You actually did it. I'm… not impressed. Okay, a little.",
    "One more off the list. See, was that so hard?",
    "Good. Now don't slack off on the rest.",
    "Done already? Who are you and what did you do with my lazy master?",
    "Fine, I'll give you a gold star. Just one.",
    "Not bad. Keep this up and I might even smile.",
  ],
  alldone: [
    "well not bad for someone like you! 🌙",
    "Everything done… I guess I can rest too now.",
    "All of it? Today? …Fine. I'm a little proud. A LITTLE.",
    "Don't let it go to your head. But good job.",
    "Perfect day. Remember it, because I won't say it twice.",
  ],
  custom: [
    "You told me to remind you, so here I am.",
    "Don't say I never do anything for you.",
    "Reminder delivered. You're welcome.",
  ],
  logged: [
    "Written down. Don't make me write too many of these.",
    "Fine, it's in the book. I'm watching your wallet, you know.",
    "Noted. Your money doesn't grow on trees, hmph.",
  ],
  money: [
    "Here's your money. Try not to cry.",
    "I counted it for you. You're welcome.",
    "Your wallet report, since you asked so nicely.",
  ],
  test: [
    "dont think me as your maid! (although i'am a maid) but just don't!",
    "What? I'm working. Obviously.",
    "Yes, yes, I'm here. Happy now?",
  ],
};
/** Teto's line for a card: the AI's line if there is one, otherwise a random one from LINES. */
const say = (kind, d) => d.line || (kind === "wakenag" ? LINES.wakenag[Math.min(d.level || 1, 3) - 1] : pick(LINES[kind] || LINES.test));

const COLORS = {
  reminder: 0xf59e0b, // orange
  nag: 0xf97316,      // darker orange
  custom: 0x06b6d4,   // teal
  reminderset: 0x06b6d4,
  reminders: 0x06b6d4,
  memory: 0xec4899,   // pink
  nudge: 0x3b82f6,    // blue
  summary: 0x5865f2,  // Discord blurple
  done: 0x2f8f46,     // green
  alldone: 0xfacc15,  // gold
  test: 0x2f8f46,
  morning: 0xfbbf24,  // sunrise yellow
  wakenag: 0xef4444,  // red
  awake: 0xfbbf24,
  today: 0x5865f2,    // Discord blurple
  month: 0x8b5cf6,    // purple
  week: 0x8b5cf6,
  added: 0x2f8f46,
  removed: 0x6b7280,  // grey
  undone: 0x6b7280,
  snoozed: 0xf59e0b,
  help: 0x5865f2,
  oops: 0xef4444,     // red
  logged: 0x10b981,   // money green
  money: 0x10b981,
};

// Words on the buttons under reminders (bot mode only).
const BUTTONS = {
  done: { label: "Done", emoji: "✅" },
  awake: { label: "I'm awake", emoji: "☀️" },
  snooze: { label: (minutes) => `Snooze ${minutes} min`, emoji: "⏰" },
  cancel: { emoji: "✖️" },
  forget: { emoji: "🧹" },
  unlog: { emoji: "↩️" },
  pin: { emoji: "📌" },
  unpin: { emoji: "📍" },
};

/** A little progress bar made of squares, e.g. 🟩🟩⬛⬛ 50% */
function bar(done, total) {
  if (!total) return "";
  const filled = Math.round((done / total) * 8);
  return "🟩".repeat(filled) + "⬛".repeat(8 - filled) + `  ${Math.round((done / total) * 100)}%`;
}

const list = (names) => names.map((n) => `• ${n}`).join("\n") || "Nothing";

/** Build the card for each kind of message. `data` comes from habits.js. */
const CARDS = {
  reminder: (d) => ({
    title: "⏰ hey dont mess up your day!",
    description: `## ${d.name}\n${say("reminder", d)}`,
    fields: [
      { name: "🕒 Time", value: d.time, inline: true },
      { name: "📊 Today", value: `${d.done} of ${d.total} done`, inline: true },
      ...(d.streak >= 2 ? [{ name: "🔥 Streak", value: `${d.streak} days, don't break it`, inline: true }] : []),
    ],
  }),

  nag: (d) => ({
    title: "😤 You're ignoring me, aren't you?",
    description: `## ${d.name}\n${say("nag", d)}`,
    fields: [
      { name: "🕒 Was due at", value: d.time, inline: true },
      ...(d.streak >= 2 ? [{ name: "🔥 Streak at risk", value: `${d.streak} days`, inline: true }] : []),
    ],
  }),

  nudge: (d) => ({
    title: "📝 Still open today",
    description: `${say("nudge", d)}\n${list(d.open)}`,
    fields: [{ name: "📊 Today", value: `${d.done} of ${d.total} done`, inline: true }],
  }),

  summary: (d) => ({
    title: `📋 Progress check at ${d.time}`,
    description: `*${say("summary", d)}*\n\n` + d.items.map((x) => `${x.done ? "✅" : "⬜"} ${x.done ? `~~${x.name}~~` : `**${x.name}**`}${x.time ? `  \`${x.time}\`` : ""}`).join("\n"),
    fields: [{ name: `${d.done} of ${d.total} done`, value: bar(d.done, d.total) }],
  }),

  done: (d) => ({
    title: "✅ Habit done!",
    description: `## ${d.name}\n${say("done", d)}`,
    fields: [
      { name: "📊 Today", value: bar(d.done, d.total), inline: false },
      ...(d.streak >= 2 ? [{ name: "🔥 Streak", value: `${d.streak} days in a row` }] : []),
      { name: d.left.length ? "⏳ Still to do" : "🎉 Finished", value: d.left.length ? list(d.left) : "That's everything for today!" },
    ],
  }),

  alldone: (d) => ({
    title: "🎉 All habits done today!",
    description: `You finished all **${d.total}** habits. ${say("alldone", d)}`,
  }),

  custom: (d) => ({
    title: "🔔 Reminder",
    description: `## ${d.text}\n${say("custom", d)}`,
  }),

  // ── Replies to slash commands ──
  today: (d) => ({
    title: `📅 Today, ${d.date}`,
    description: d.items.length
      ? d.items.map((x) => `${x.done ? (x.late ? "⏰" : "✅") : "⬜"} ${x.done ? `~~${x.name}~~` : `**${x.name}**`}${x.time ? `  \`${x.time}\`` : ""}` +
        (x.woke ? `  · woke ${x.woke}${x.late ? ` (${lateText(x.late)} late)` : ""}` : "")).join("\n")
      : "No habits yet. Add one with `/add`.",
    fields: d.total ? [{ name: `${d.done} of ${d.total} done`, value: bar(d.done, d.total) }] : [],
  }),

  // A colored grid in an "ansi" code block: Discord shows the colors on desktop; on phones you still see the shapes.
  week: (d) => {
    const E = "\u001b[", C = { done: `${E}32m██`, late: `${E}33m▓▓`, miss: `${E}31m░░`, open: `${E}37m[]`, none: `${E}30m··` };
    const name = (n) => (n.length > 10 ? n.slice(0, 9) + "…" : n).padEnd(10);
    const head = "           " + ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((x, i) => (i === d.today ? `${E}1;37m${x}${E}0m` : x)).join(" ");
    const nums = "           " + d.days.map((k) => k.slice(8)).join(" ");
    const rows = d.items.slice(0, 20).map((x) => `${E}0m${name(x.name)} ` + x.marks.map((m) => C[m]).join(" ") + `${E}0m  ${x.done}/${x.days}`);
    const trend = d.pct == null ? "" : d.last == null ? "" :
      d.pct > d.last ? `  ·  📈 up from ${d.last}% last week` : d.pct < d.last ? `  ·  📉 down from ${d.last}% last week` : `  ·  same as last week`;
    const fmtDay = (k) => new Date(k + "T00:00:00Z").toLocaleString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    return {
      title: `📆 This week, ${fmtDay(d.from)} – ${fmtDay(d.to)}`,
      description: d.items.length
        ? `**${d.pct ?? 0}%** done so far${trend}\n\`\`\`ansi\n${head}\n${nums}\n${rows.join("\n")}\n\`\`\`\n` +
          "-# ██ done  ▓▓ woke up late  ░░ missed  [] today, still open"
        : "No habits yet. Add one with `/add`.",
    };
  },

  month: (d) => ({
    title: `🗓️ ${d.month}`,
    description: d.total ? `**${Math.round((d.done / d.total) * 100)}%** of all habit-days done so far.` : "No habits yet. Add one with `/add`.",
    fields: d.items.slice(0, 25).map((x) => ({
      name: x.name,
      value: `✅ ${x.done} of ${x.days} days${x.late ? " on time" : ""}` +
        (x.onTime?.length ? `: ${x.onTime.map((l) => `${d.monthShort} ${l.day} ${l.at}`).join(", ")}` : "") +
        (x.late?.length ? `\n⏰ Late ${x.late.length} ${x.late.length === 1 ? "day" : "days"}: ${x.late.map((l) => `${d.monthShort} ${l.day} ${l.at}`).join(", ")}` : "") +
        (x.missed.length ? `\n❌ Missed ${x.missed.length} ${x.missed.length === 1 ? "day" : "days"}: ${x.missed.map((n) => `${d.monthShort} ${n}`).join(", ")}` : "\n🌟 No misses!") +
        (x.today ? "" : "\n⏳ Today: not yet"),
    })),
  }),

  added: (d) => ({
    title: "➕ Habit added",
    description: `## ${d.name}\n${d.time ? `I'll remind you every day at **${d.time}**.` : "Any time during the day."}`,
  }),

  removed: (d) => ({
    title: "🗑️ Habit removed",
    description: `## ${d.name}\nIts history is gone too.`,
  }),

  undone: (d) => ({
    title: "↩️ Unticked",
    description: `## ${d.name}\nMarked as not done today.`,
    fields: [{ name: "📊 Today", value: bar(d.done, d.total) || "Nothing" }],
  }),

  reminderset: (d) => ({
    title: "🔔 Reminder set",
    description: `I'll remind you about **${d.text}** at **${d.time}**${d.tomorrow ? " tomorrow" : ""}.`,
  }),

  reminders: (d) => ({
    title: "🔔 Your reminders",
    description: d.items.length
      ? d.items.map((x) => `\`${x.time}\`${x.tomorrow ? " (tomorrow)" : ""}  ${x.text}`).join("\n")
      : "Nothing coming up. Add one with `/remindme`.",
  }),

  memory: (d) => ({
    title: "🧠 What I remember about you",
    description: d.items.length
      ? d.items.map((x) => `${x.style ? "🎭" : x.core ? "⭐" : x.pinned ? "📌" : "•"} ${x.text}${x.date ? `  \`📅 ${x.date}\`` : ""}`).join("\n").slice(0, 3800) +
        `\n\n-# 🎭 rules you taught me · ⭐ about you (always on my mind) · 📌 pinned (never forgotten)` +
        (d.total > d.items.length ? ` · showing ${d.items.length} of ${d.total}` : "") +
        (d.items.length > 12 ? " · buttons for the first 12" : "")
      : "Nothing yet. Not that I'm curious or anything. Tell me things with `/teto`.",
  }),

  snoozed: (d) => ({
    title: "⏰ Snoozed",
    description: `I'll remind you about **${d.name}** again at **${d.time}**.`,
  }),

  help: () => ({
    title: `📖 What I can do (Maid Teto v${VERSION})`,
    description: [
      "`/today`  what's done and what's left today",
      "`/done`  tick a habit for today",
      "`/undo`  untick a habit for today",
      "`/add`  add a new habit (with a time, or any time)",
      "`/remove`  delete a habit",
      "`/week`  this week as a colored grid",
      "`/month`  this month's record and missed days",
      "`/remindme`  a one-time reminder, like 17:00 or 30m",
      "`/reminders`  see or cancel your one-time reminders",
      "`/teto`  talk to me (I can tick habits and set reminders for you)",
      "`/memory`  what I remember about you",
      "`/spend`  log an expense in your Notion money tracker",
      "`/earn`  log income in your Notion money tracker",
      "`/money`  your balance and this month's spending",
    ].join("\n"),
  }),

  logged: (d) => ({
    title: d.type === "Income" ? "💰 Income logged" : "💸 Expense logged",
    description: `## ${d.type === "Income" ? "+" : "-"}${d.amountText}  ${d.item}\n${say("logged", d)}`,
    fields: [
      { name: "🏷️ Category", value: d.category, inline: true },
      { name: "📅 Date", value: d.date, inline: true },
      ...(d.notes ? [{ name: "📝 Notes", value: d.notes.slice(0, 1000) }] : []),
    ],
  }),

  money: (d) => ({
    title: "👛 Your money",
    description: say("money", d),
    fields: (d.reports || []).flatMap((s) => {
      const f = (n) => fmt(n, s.currency);
      return [
        { name: `${s.currency} balance`, value: `**${f(s.balance)}**`, inline: true },
        { name: `📥 In this month`, value: f(s.income), inline: true },
        { name: `📤 Spent this month`, value: f(s.spent) + (s.today ? `\n(${f(s.today)} today)` : ""), inline: true },
        {
          name: `🏷️ ${s.currency} spending by category`,
          value: s.byCategory.length ? s.byCategory.slice(0, 6).map((c) => `${c.name}: ${f(c.amount)}`).join("\n") : "Nothing spent this month.",
        },
      ];
    }).slice(0, 25),
  }),

  oops: (d) => ({
    title: "⚠️ Hmm",
    description: d.text,
  }),

  // ── Morning wake-up check-in ──
  morning: (d) => ({
    title: `☀️ Good morning, it's ${d.day}!`,
    description: say("morning", d),
    fields: [
      { name: "📋 Today", value: d.habits.length ? d.habits.slice(0, 15).map((h) => `${h.time ? `\`${h.time}\`` : "`any time`"}  ${h.name}`).join("\n") : "No habits today." },
      ...(d.upcoming?.length ? [{ name: "📅 Coming up", value: d.upcoming.slice(0, 8).map((u) => `\`${u.inDays === 0 ? "today" : u.inDays === 1 ? "tomorrow" : `in ${u.inDays} days`}\`  ${u.text}`).join("\n") }] : []),
      ...(d.reminders.length ? [{ name: "🔔 Reminders", value: d.reminders.slice(0, 10).map((r) => `\`${r.time}\`  ${r.text}`).join("\n") }] : []),
      ...(d.money.length ? [{ name: "💸 Yesterday you spent", value: d.money.map((m) => `${m.yesterday}  (balance ${m.balance})`).join("\n") }] : []),
      ...(d.streak >= 2 ? [{ name: "🔥 Wake-up streak", value: `${d.streak} mornings on time`, inline: true }] : []),
    ],
  }),

  wakenag: (d) => ({
    title: ["😤 You're late!", "💢 GET. UP.", "😠 Where are you?!"][Math.min(d.level, 3) - 1],
    description: `${say("wakenag", d)}\n-# Wake-up time was ${d.time}. You're ${d.late} minutes late.`,
  }),

  awake: (d) => ({
    title: d.onTime ? `☀️ Awake at ${d.time}` : `⏰ Awake at ${d.time} (${d.late} min late)`,
    description: say("awake", d) + (d.onTime ? "" : "\n-# Tell her why with `/teto`."),
    fields: d.streak >= 2 ? [{ name: "🔥 Streak", value: `${d.streak} days`, inline: true }] : [],
  }),

  test: (d) => ({
    title: "why are you calling me for?!",
    description: say("test", d),
  }),
};

/**
 * Turn a message into what Discord's webhook expects.
 * `appUrl` is your app's address (title link); `webhookAvatar` is the sender's picture (the bot's or the webhook's).
 */
export function buildPayload(kind, data, { appUrl, mention, webhookAvatar, withButtons, snoozeMinutes = 10 } = {}) {
  const card = (CARDS[kind] || CARDS.test)(data || {});
  // Picture in the card corner and footer: your webhook's profile picture from Discord.
  // If the webhook has none, it falls back to the app icon (public/icon.png).
  const icon = webhookAvatar || (appUrl ? `${appUrl}/icon.png` : undefined);
  const embed = {
    color: COLORS[kind] ?? COLORS.test,
    url: appUrl || undefined,
    ...card,
    thumbnail: icon ? { url: icon } : undefined,
    footer: { text: `${pick(FOOTER_NAMES) || "Habit Tracker"} v${VERSION}`, icon_url: icon },
    timestamp: new Date().toISOString(),
  };
  // Pings only work in the normal text above the card, not inside it.
  const ping = mention?.text ? `${mention.text}` : undefined;
  return {
    username: BOT_NAME || undefined,
    avatar_url: BOT_AVATAR || undefined,
    content: ping,
    embeds: [embed],
    allowed_mentions: mention?.allowed || { parse: [] },
    components: withButtons ? buttons(kind, data || {}, snoozeMinutes) : undefined,
  };
}

/** Buttons under a message: "Done" (and "Snooze" on reminders). Only works when sent by the bot. */
export function buttons(kind, d, snoozeMinutes = 10) {
  const btn = (action, id, label, style) =>
    ({ type: 2, style, label: label.slice(0, 80), emoji: { name: BUTTONS[action].emoji }, custom_id: `${action}:${id}` });
  let list = [];
  if (kind === "wakenag" || (kind === "morning" && !d.awake)) {
    list = [btn("awake", d.id, BUTTONS.awake.label, 3)];
  } else if (kind === "reminder" || kind === "nag") {
    list = [btn("done", d.id, BUTTONS.done.label, 3), btn("snooze", d.id, BUTTONS.snooze.label(snoozeMinutes), 2)];
  } else if (kind === "nudge") {
    list = (d.openIds || []).map((id, i) => btn("done", id, d.open[i], 3));
  } else if (kind === "summary") {
    list = (d.items || []).filter((x) => !x.done && x.id).map((x) => btn("done", x.id, x.name, 3));
  } else if (kind === "memory") {
    list = (d.items || []).slice(0, 12).flatMap((x) => [
      btn("forget", x.id, `Forget: ${x.text}`, 2),
      btn(x.pinned ? "unpin" : "pin", x.id, `${x.pinned ? "Unpin" : "Pin"}: ${x.text}`, x.pinned ? 2 : 1),
    ]).slice(0, 25);
  } else if (kind === "logged" && d.id) {
    list = [btn("unlog", d.id, "Undo", 2)];
  } else if (kind === "reminders") {
    list = (d.items || []).map((x) => btn("cancel", x.id, `Cancel: ${x.text}`, 4));
  }
  const rows = [];
  for (let i = 0; i < Math.min(list.length, 25); i += 5) rows.push({ type: 1, components: list.slice(i, i + 5) });
  return rows.length ? rows : undefined;
}
