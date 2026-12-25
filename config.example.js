// All of Teto's settings and keys, in one file.
// Copy this file, name the copy config.js, and fill it in there.
// config.js is PRIVATE: Git leaves it out, and you should never share it or upload it.
// After a change: npm run dev (on your PC) or npm run deploy (online).

// ------------------ App ------------------
export const App = {
    name: "maid-teto", // First part of your address: maid-teto.<you>.workers.dev
    passcode: "", // Passcode for the web app, 8 characters or more (12 is safer)
    yourName: "", // What Teto calls you | "" = master
    timezone: "", // Like "Europe/Berlin" or "Asia/Tokyo" | "" = same as this PC
    url: "", // Your app's address, filled in by itself on the first deploy
    storageId: "", // Where your habits are kept, also filled in by itself
}

// ------------------ Discord ------------------
export const Discord = {
    webhookLink: "", // Easy way: reminders only, no buttons
    appId: "", // Bot way: application id
    publicKey: "", // Bot way: public key
    botToken: "", // Bot way: bot token
    channelId: "", // Bot way: channel for the reminders
    userId: "", // Your Discord user id. The bot only listens to this person
    ping: "me", // Who a reminder pings: "me", "everyone" or "none"
    messageWhenDone: true, // Set false if you don't want a message for each tick
    privateMoney: true, // Only you see her answers to /money, /spend and /earn
    privateChat: false, // Set true if only you should see your /teto chats
}

// ------------------ Teto ------------------
export const Teto = {
    language: "English", // The language she writes in. Her ready-made lines stay English
    extraRules: [], // Your own rules for her, like ["Never use emojis", "Be softer in the morning"]
    wikipediaPage: "Kasane_Teto", // Her life story, from English Wikipedia | "" = off
}

// ------------------ AI ------------------
// Your own AIs. She tries them from top to bottom. No key = skipped. No keys at all = FreeAI below.
// provider: claude, gemini, openai, groq, openrouter, deepseek or mistral. model: the model's id, from their website.
// Any other AI works too if it speaks OpenAI's format: give it a name and a url, like this one on your own PC (no key needed):
//    { provider: "ollama", url: "http://localhost:11434/v1", model: "<name from: ollama list>", key: "", pictures: false },
// An AI on your PC only answers while you use npm run dev. See "Choosing her AI" in the README.
export const AI = [
    { provider: "claude", model: "claude-haiku-5-5", key: "", pictures: true },
    { provider: "gemini", model: "", key: "", pictures: true },
    { provider: "openai", model: "", key: "", pictures: true },
    { provider: "groq", model: "", key: "", pictures: false },
    { provider: "openrouter", model: "", key: "", pictures: false },
    { provider: "deepseek", model: "", key: "", pictures: false },
    { provider: "mistral", model: "", key: "", pictures: false },
] // pictures = true if the model can see pictures. Costs money? Add price: { in: 0.1, out: 0.5 } (dollars per million tokens)

// Free AI, also tried from top to bottom. Only Cloudflare's own models work here: their names start with @cf/
export const FreeAI = [
    "@cf/openai/gpt-oss-120b",
    "@cf/meta/llama-4-scout-17b-16e-instruct",
]

export const useAI = true // Set false for her ready-made lines only (no chat)
export const dailyLimit = 0.04 // Most your AI may cost per day in US dollars | 0 = no limit. Only counts an AI with a known price
export const thinking = "low" // How hard Claude thinks: "low", "medium" or "high"

// ------------------ Money and reading (Notion) ------------------
// npm run notion-setup makes the databases and fills in every empty notion: "" here.
export const notionToken = "" // Notion secret | "" = no Notion
export const useMoney = true // Set false to turn off the money tracker
export const defaultCurrency = "USD" // Used when you don't say a currency

export const Money = [
    { code: "USD", notion: "" },
] // Copy a line to add a currency, like { code: "JPY", notion: "" }. Then run npm run notion-setup again

export const Categories = ["Food", "Cafe & Snacks", "Bills", "Study & Printing", "Debt", "Transport", "Shopping", "Travel", "Cash Withdrawal", "Other"]

export const useReading = true // Set false to keep reading notes only in the app
export const readingNotion = "" // Reading Log database id

// ------------------ Reminders ------------------
export const WakeUp = {
    enabled: true, // Set false to turn off the morning check-in
    time: "07:00", // When Teto wakes you up
    nagMinutes: [15, 30, 60], // Minutes late before each nag
}

export const Reminders = {
    snoozeMinutes: 10, // How long the Snooze button waits
    nagAfterMinutes: 30, // Second, grumpier reminder | 0 = off
    anytimeNudge: "20:00", // Reminder for habits without a time | "" = off
}

export const Summary = {
    enabled: true, // Set false to turn off the progress message
    everyHours: 3, // One message every 3 hours
    from: "07:00", // First hour
    to: "22:00", // Last hour
}

// ------------------ Memory ------------------
export const Memory = {
    dream: true, // Set false to turn off her nightly diary and memory cleaning
    dreamTime: "03:00", // When she dreams
    forgetAfterDays: 180, // Unused memories fade after this many days
}
