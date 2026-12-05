// Reads the public user counts of the extension on the three stores and sends a
// Telegram message when any of them changed since the last run.
//
// Env:   TELEGRAM_BOT_TOKEN  (required)
//        TELEGRAM_CHAT_ID    (optional: found from the bot's latest message if missing)
//        STATE_FILE          (default .stats/state.json; kept between runs by the workflow)
//        FORCE=1             (send the message even if nothing changed)
//        DRY_RUN=1           (only print the counts; no Telegram, no saved state)
// Node 18+ (uses the built-in fetch).

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

const STORES = {
  chrome: {
    label: "Chrome",
    page: "https://chromewebstore.google.com/detail/aljojhnahiiilgilinoijdlebiikompm",
    async users() {
      const html = await text(this.page + "?hl=en");
      // The count sits in its own tag: <span>12</span><span>users</span> (or "12 users" as text).
      const m = html.match(/>\s*([\d,]+)\s*<\/span>\s*<span[^>]*>\s*users?\s*</i) || html.match(/>\s*([\d,]+)\s+users?\s*</i);
      if (!m) throw new Error("user count not found on the page");
      return num(m[1]);
    },
  },
  edge: {
    label: "Edge",
    page: "https://microsoftedge.microsoft.com/addons/detail/pefbgplgcajhadapkhkikpoopcifloim",
    async users() {
      const j = await json("https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/pefbgplgcajhadapkhkikpoopcifloim");
      return num(j.activeInstallCount);
    },
  },
  firefox: {
    label: "Firefox",
    page: "https://addons.mozilla.org/firefox/addon/ai-token-tracker-for-claude/",
    async users() {
      const j = await json("https://addons.mozilla.org/api/v5/addons/addon/claude-usage@ai-token-tracker/");
      return num(j.average_daily_users);
    },
  },
};

const UA = { "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36", "accept-language": "en" };
const text = async (url) => { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); };
const json = async (url) => JSON.parse(await text(url));
const num = (v) => { const n = Number(String(v).replace(/,/g, "")); if (!Number.isFinite(n)) throw new Error(`bad number ${v}`); return n; };

const token = process.env.TELEGRAM_BOT_TOKEN;
const stateFile = process.env.STATE_FILE || ".stats/state.json";
const dry = process.env.DRY_RUN === "1";
if (!token && !dry) { console.error("TELEGRAM_BOT_TOKEN is not set"); process.exit(1); }

async function telegram(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(`Telegram ${method}: ${j.description}`);
  return j.result;
}

const state = await readFile(stateFile, "utf8").then(JSON.parse).catch(() => ({ counts: {} }));

if (dry) {
  for (const [key, store] of Object.entries(STORES)) {
    try { console.log(store.label + ":", await store.users()); }
    catch (e) { console.log(store.label + ": failed:", e.message); }
  }
  process.exit(0);
}

// Chat to write to: the secret, else the one remembered, else whoever last messaged the bot.
let chatId = process.env.TELEGRAM_CHAT_ID || state.chatId;
if (!chatId) {
  const updates = await telegram("getUpdates");
  const msg = updates.map((u) => u.message || u.channel_post).filter(Boolean).pop();
  if (!msg) { console.error("No chat yet: open your bot in Telegram, press Start, then run this again."); process.exit(1); }
  chatId = msg.chat.id;
  console.log("Found the chat from the bot's latest message.");
}

const now = {}, failed = [];
for (const [key, store] of Object.entries(STORES)) {
  try { now[key] = await store.users(); }
  catch (e) { failed.push(`${store.label}: ${e.message}`); }
}
console.log("counts:", JSON.stringify(now), failed.length ? "failed: " + failed.join("; ") : "");

const old = state.counts || {};
const changed = Object.keys(now).filter((k) => now[k] !== old[k]);
const first = !Object.keys(old).length;

if (changed.length || process.env.FORCE === "1") {
  const total = Object.keys(STORES).reduce((s, k) => s + (now[k] ?? old[k] ?? 0), 0);
  const oldTotal = Object.keys(STORES).reduce((s, k) => s + (old[k] ?? 0), 0);
  const delta = (a, b) => (b === undefined || a === b ? "" : ` (${a > b ? "+" : ""}${a - b})`);
  const day = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  const lines = Object.entries(STORES).map(([k, s]) => {
    const v = now[k] ?? old[k];
    return `<a href="${s.page}">${s.label}</a>: <b>${v ?? "?"}</b>${now[k] === undefined ? " (couldn't read)" : delta(now[k], old[k])}`;
  });
  const text =
    `📊 <b>AI Token Tracker</b> · ${day}\n\n` + lines.join("\n") +
    `\n\n<b>Total: ${total}</b>${first ? "" : delta(total, oldTotal)}`;
  await telegram("sendMessage", { chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true });
  console.log("Message sent.");
} else {
  console.log("No change, no message.");
}

// Keep the last good count of a store that couldn't be read this time.
state.counts = { ...old, ...now };
state.chatId = chatId;
state.checkedAt = new Date().toISOString();
await mkdir(dirname(stateFile), { recursive: true });
await writeFile(stateFile, JSON.stringify(state, null, 2));
if (failed.length) console.warn("::warning::Couldn't read " + failed.join("; "));
