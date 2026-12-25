// Modes for the web app's Modes tab. A mode is a focus timer with breaks plus the pages you need for it.
// `book: true` is different: no timer to beat, you name a book and write what you read (src/reading.js).
// To add one: a line in MODES (and its look in MODE_LOOK in public/index.html). Your own minutes and pages
// are changed in the app and kept in KV under "modes". The timer itself runs in the page.
export const MODES = {
  study: { name: "Study", focus: 25, rest: 5, pages: [] },
  reading: { name: "Reading", book: true, focus: 25, rest: 5, pages: [] },
};

const MAX_PAGES = 8;
const minutes = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return v !== "" && v != null && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** A page as { name, url }, or null if it isn't a normal web address. "notion.so" becomes "https://notion.so/". */
export function cleanPage(p) {
  const text = String(p?.url || "").trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text) ? text : "https://" + text);
    if (!/^https?:$/.test(url.protocol) || url.href.length > 1000) return null;
    return { name: String(p.name || "").trim().slice(0, 40) || url.hostname.replace(/^www\./, ""), url: url.href };
  } catch { return null; }
}

/** The settings of every mode, with anything missing or strange replaced by the defaults above. */
export function cleanModes(saved) {
  return Object.fromEntries(Object.entries(MODES).map(([id, d]) => {
    const s = saved?.[id] || {};
    return [id, {
      name: d.name,
      ...(d.book ? { book: true } : {}),
      focus: minutes(s.focus, 1, 240, d.focus),
      rest: minutes(s.rest, 0, 60, d.rest), // 0 = no breaks
      pages: (Array.isArray(s.pages) ? s.pages : d.pages).map(cleanPage).filter(Boolean).slice(0, MAX_PAGES),
    }];
  }));
}

export const loadModes = async (env) => cleanModes(await env.HABITS.get("modes", "json"));

const short = (v, n) => (typeof v === "string" || typeof v === "number" ? String(v).replace(/\s+/g, " ").trim().slice(0, n) : "");

/** What she decided about a mode, checked: { start, minutes? }, { start, title?, chapter? } for reading, { stop: true } or null. `running` = the page's timer is on. */
export function modeAction(a, running) {
  if (a.type === "stop_mode") return running ? { stop: true } : null;
  if (a.type !== "start_mode" || running) return null;
  const id = String(a.mode || "study").trim().toLowerCase();
  if (!Object.hasOwn(MODES, id)) return null;
  if (MODES[id].book) {
    const title = short(a.book, 120), chapter = short(a.chapter, 60);
    return { start: id, ...(title ? { title } : {}), ...(title && chapter ? { chapter } : {}) };
  }
  const focus = minutes(a.minutes || null, 1, 240, null);
  return { start: id, ...(focus ? { minutes: focus } : {}) };
}

// Clear ways to say you're starting now, in English or Indonesian, in case the AI forgets to start the mode.
// The whole message has to match, so "I'm going to study tomorrow" or "I'm not going to study" never starts it.
const STUDY_NOW = /^(?:(?:hey|hi|ok|okay|oke|alright|teto|so|well)[\s,!.]+)*(?:(?:i'?m|i am|im) (?:going to|gonna|about to|off to|starting to) (?:go )?study|(?:i'?m|i am|im) going to start studying|let'?s study|time to study|(?:start|launch|open|turn on) (?:the )?study(?: mode)?|study mode|(?:aku|saya|gw|gue|w)? ?(?:mau|mo|akan) belajar)(?: (?:now|right now|dulu|sekarang|teto|ya))*[\s.!]*$/i;
const READ_NOW = /^(?:(?:hey|hi|ok|okay|oke|alright|teto|so|well)[\s,!.]+)*(?:(?:i'?m|i am|im) (?:going to|gonna|about to) (?:read|start reading)(?: (?:a|my) book)?|let'?s read|time to read|(?:start|launch|open|turn on) (?:the )?reading(?: mode)?|reading mode|(?:aku|saya|gw|gue|w)? ?(?:mau|mo|akan) (?:mem)?baca(?: buku)?)(?: (?:now|right now|dulu|sekarang|teto|ya))*[\s.!]*$/i;
export function askedMode(message) {
  const text = String(message || "").trim().replace(/[’‘]/g, "'");
  return STUDY_NOW.test(text) ? { start: "study" } : READ_NOW.test(text) ? { start: "reading" } : null;
}

/** What she should know about the modes, as one line. `session` comes from the page: { mode, phase, left }. */
export function modeFacts(modes, session) {
  const list = Object.entries(modes).map(([id, m]) => m.book ? `${id} (they name a book and chapter, read, then write what it was about, saved to their Notion)` : `${id} (${m.focus} min focus${m.rest ? `, ${m.rest} min break` : ""}, opens ${m.pages.length} page${m.pages.length === 1 ? "" : "s"})`).join(", ");
  if (session && MODES[session.mode].book) {
    const book = `"${session.title}"${session.chapter ? `, ${session.chapter}` : ""}`;
    return `Modes: ${list}. ${session.mode} mode is ON: ${session.phase === "proof" ? `they finished ${book} and are writing about it in the box on the page, which saves it to their Notion. You never check or quiz them on it` : `they are reading ${book}, ${session.left} min so far. Keep replies extra short and send them back to the book if they only want to chat`}. Don't tick a reading habit now: that happens by itself when they save.`;
  }
  const now = session && `${session.mode} mode is ON: ${session.phase === "ready" ? "the break is over, waiting for them to start the next round" : `${session.phase === "rest" ? "on a break" : "focusing"}, ${session.left} min left`}.${session.phase === "focus" ? " You are in the mode with them: keep replies extra short, help if they ask about what they are working on, and if they only want to chat, nudge them back to it." : ""}`;
  return `Modes: ${list}. ${now || "No mode is running."}`;
}

/** The page's timer as sent along with a chat message, checked. */
export function cleanSession(s) {
  if (!s || !Object.hasOwn(MODES, s.mode)) return null;
  if (MODES[s.mode].book) {
    const title = short(s.title, 120);
    return title && ["read", "proof"].includes(s.phase) ? { mode: s.mode, phase: s.phase, left: minutes(s.left, 0, 1440, 0), title, chapter: short(s.chapter, 60) } : null;
  }
  if ( !["focus", "rest", "ready"].includes(s.phase)) return null;
  return { mode: s.mode, phase: s.phase, left: minutes(s.left, 0, 240, 0) };
}
