// Daily store check for the extension, reported to Telegram.
// Sends a message only when something changed since the last run:
//   • user counts on Chrome, Edge and Firefox
//   • new ratings (count and average)
//   • a new version going live on a store
//   • GitHub stars and zip downloads
//   • the text of each new written review (Firefox and Edge; Chrome shows only the rating count)
// and, on Sundays, a summary of the week.
//
// Env:   TELEGRAM_BOT_TOKEN  (required)
//        TELEGRAM_CHAT_ID    (optional: found from the bot's latest message if missing)
//        GITHUB_TOKEN        (optional: higher GitHub API limits)
//        STATE_FILE          (default .stats/state.json; kept between runs by the workflow)
//        FORCE=1             (send the current numbers even if nothing changed)
//        DRY_RUN=1           (only print what was read; no Telegram, no saved state)
// Node 18+ (uses the built-in fetch).

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

const REPO = "Surajprem7/AI-Token-Tracker";
const CHROME_ID = "aljojhnahiiilgilinoijdlebiikompm";
const EDGE_ID = "pefbgplgcajhadapkhkikpoopcifloim";
const FIREFOX_ID = "claude-usage@ai-token-tracker";

const UA = { "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36", "accept-language": "en" };
const text = async (url, headers = {}) => { const r = await fetch(url, { headers: { ...UA, ...headers } }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); };
const json = async (url, headers) => JSON.parse(await text(url, headers));
const num = (v) => { const n = Number(String(v).replace(/,/g, "")); if (!Number.isFinite(n)) throw new Error(`bad number ${v}`); return n; };

// Each store returns { users, version, ratings, rating }.
const STORES = {
  chrome: {
    label: "Chrome",
    page: `https://chromewebstore.google.com/detail/${CHROME_ID}`,
    async read() {
      const html = await text(this.page + "?hl=en");
      // <span>12</span><span>users</span>
      const u = html.match(/>\s*([\d,]+)\s*<\/span>\s*<span[^>]*>\s*users?\s*</i) || html.match(/>\s*([\d,]+)\s+users?\s*</i);
      if (!u) throw new Error("user count not found on the page");
      const v = html.match(/>Version<\/div>\s*<div[^>]*>\s*([\w.]+)\s*</);
      // The item's own rating block: "4.5 out of 5" heading, then "12 ratings" (or "No ratings").
      const at = html.indexOf(" out of 5<");
      const block = at > 0 ? html.slice(Math.max(0, at - 200), at + 4000) : "";
      const avg = block.match(/>\s*([\d.]+) out of 5</);
      const cnt = /No ratings/.test(block) ? ["", "0"] : block.match(/([\d,]+)\s+ratings?\b/);
      return {
        users: num(u[1]),
        version: v ? v[1] : undefined,
        ratings: cnt ? num(cnt[1]) : undefined,
        rating: avg ? num(avg[1]) : undefined,
      };
    },
  },
  edge: {
    label: "Edge",
    page: `https://microsoftedge.microsoft.com/addons/detail/${EDGE_ID}`,
    async read() {
      const j = await json(`https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/${EDGE_ID}`);
      return { users: num(j.activeInstallCount), version: j.version, ratings: num(j.ratingCount ?? 0), rating: num(j.averageRating ?? 0) };
    },
  },
  firefox: {
    label: "Firefox",
    page: "https://addons.mozilla.org/firefox/addon/ai-token-tracker-for-claude/",
    async read() {
      const j = await json(`https://addons.mozilla.org/api/v5/addons/addon/${FIREFOX_ID}/`);
      return {
        users: num(j.average_daily_users),
        version: j.current_version && j.current_version.version,
        ratings: num((j.ratings && j.ratings.count) ?? 0),
        rating: num((j.ratings && j.ratings.average) ?? 0),
      };
    },
  },
};

// Written reviews: { key, store, stars, author, title, text, date }.
const EDGE_STORE_ID = "0RDCKBHVX7NG";
async function readReviews() {
  const out = [];
  const ff = await json(`https://addons.mozilla.org/api/v5/ratings/rating/?addon=${FIREFOX_ID}&page_size=25`);
  for (const r of ff.results || []) {
    if (r.is_developer_reply) continue;
    out.push({ key: "firefox:" + r.id, store: "firefox", stars: r.score, author: (r.user && r.user.name) || "",
      title: "", text: r.body || "", date: r.created });
  }
  const ed = await json(`https://ratingsedge.rnr.microsoft.com/v1.0/ratingsedge/product/${EDGE_STORE_ID}?catalogId=1&callSiteId=3&pageSize=25&orderBy=1&skipItems=0`);
  for (const r of ed.Items || []) {
    if (r.IsTakenDown) continue;
    out.push({ key: "edge:" + r.ReviewId, store: "edge", stars: r.Rating, author: r.UserName || "",
      title: r.Title || "", text: r.ReviewText || "", date: r.SubmittedDateTime });
  }
  return out;
}

async function readGithub() {
  const h = { accept: "application/vnd.github+json", ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) };
  const repo = await json(`https://api.github.com/repos/${REPO}`, h);
  const rels = await json(`https://api.github.com/repos/${REPO}/releases?per_page=100`, h);
  const downloads = rels.reduce((s, r) => s + r.assets.reduce((a, x) => a + x.download_count, 0), 0);
  return { stars: repo.stargazers_count, downloads };
}

/* ------------------------------------------------------------ run */

const token = process.env.TELEGRAM_BOT_TOKEN;
const dry = process.env.DRY_RUN === "1";
const stateFile = process.env.STATE_FILE || ".stats/state.json";
if (!token && !dry) { console.error("TELEGRAM_BOT_TOKEN is not set"); process.exit(1); }

const now = {}, failed = [];
for (const [key, store] of Object.entries(STORES)) {
  try { now[key] = await store.read(); }
  catch (e) { failed.push(`${store.label}: ${e.message}`); }
}
let gh;
try { gh = await readGithub(); } catch (e) { failed.push(`GitHub: ${e.message}`); }
let reviews = null;
try { reviews = await readReviews(); } catch (e) { failed.push(`Reviews: ${e.message}`); }
console.log("read:", JSON.stringify({ ...now, github: gh, reviews: reviews && reviews.length }), failed.length ? "failed: " + failed.join("; ") : "");
if (dry) process.exit(0);

async function telegram(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(`Telegram ${method}: ${j.description}`);
  return j.result;
}

const state = await readFile(stateFile, "utf8").then(JSON.parse).catch(() => ({}));
// Older state kept only user counts: { counts: { chrome: 12, … } }.
const old = state.stores || Object.fromEntries(Object.entries(state.counts || {}).map(([k, users]) => [k, { users }]));
const oldGh = state.github;

// Chat to write to: the secret, else the one remembered, else whoever last messaged the bot.
let chatId = process.env.TELEGRAM_CHAT_ID || state.chatId;
if (!chatId) {
  const updates = await telegram("getUpdates");
  const msg = updates.map((u) => u.message || u.channel_post).filter(Boolean).pop();
  if (!msg) { console.error("No chat yet: open your bot in Telegram, press Start, then run this again."); process.exit(1); }
  chatId = msg.chat.id;
  console.log("Found the chat from the bot's latest message.");
}

const sign = (d) => (d > 0 ? `+${d}` : `${d}`);
const delta = (a, b) => (b === undefined || a === undefined || a === b ? "" : ` (${sign(a - b)})`);
const stars = (r) => (r ? `${Math.round(r * 10) / 10}★` : "");
const link = (k) => `<a href="${STORES[k].page}">${STORES[k].label}</a>`;
const usersOf = (src, k) => (src[k] && src[k].users) ?? 0;
const total = (src) => Object.keys(STORES).reduce((s, k) => s + usersOf(src, k), 0);

// Merge: keep the last good reading of a store that couldn't be read this time.
const cur = {};
for (const k of Object.keys(STORES)) cur[k] = { ...(old[k] || {}), ...(now[k] || {}) };

const news = [];
let usersChanged = false;
for (const k of Object.keys(now)) {
  const a = now[k], b = old[k] || {};
  if (a.users !== b.users) usersChanged = true;
  if (b.version && a.version && a.version !== b.version) news.push(`✅ ${link(k)}: version <b>${a.version}</b> is now live`);
  if (b.ratings !== undefined && a.ratings !== undefined && a.ratings > b.ratings) {
    const n = a.ratings - b.ratings;
    news.push(`⭐ ${link(k)}: ${n} new rating${n > 1 ? "s" : ""}, now ${a.ratings} · average ${stars(a.rating) || "–"}`);
  }
}
if (gh && oldGh) {
  if (gh.stars > oldGh.stars) news.push(`🌟 GitHub: ${sign(gh.stars - oldGh.stars)} star${gh.stars - oldGh.stars > 1 ? "s" : ""}, now ${gh.stars}`);
  if (gh.downloads > oldGh.downloads) news.push(`⬇️ GitHub: ${sign(gh.downloads - oldGh.downloads)} zip download${gh.downloads - oldGh.downloads > 1 ? "s" : ""}, now ${gh.downloads}`);
}

const day = new Date().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const counts = () => Object.keys(STORES).map((k) => {
  const c = cur[k];
  const extra = [c.version && `v${c.version}`, c.ratings ? `${c.ratings} rating${c.ratings > 1 ? "s" : ""} ${stars(c.rating)}` : ""].filter(Boolean).join(" · ");
  return `${link(k)}: <b>${c.users ?? "?"}</b>${now[k] ? delta(now[k].users, (old[k] || {}).users) : " (couldn't read)"}${extra ? `  <i>${extra}</i>` : ""}`;
}).join("\n");

const messages = [];
if (usersChanged || news.length || process.env.FORCE === "1") {
  const hadOld = Object.keys(old).length > 0;
  messages.push(
    `📊 <b>AI Token Tracker</b> · ${day}\n\n` + counts() +
    `\n\n<b>Total: ${total(cur)}</b>${hadOld ? delta(total(cur), total(old)) : ""}` +
    (news.length ? "\n\n" + news.join("\n") : ""),
  );
}

// Sunday: the week in one message (compared with last Sunday's numbers).
const isSunday = new Date().toLocaleDateString("en-US", { weekday: "short", timeZone: "Asia/Kolkata" }) === "Sun";
const week = state.week;
if (isSunday && (!week || week.day !== day)) {
  if (week && week.stores) {
    const lines = Object.keys(STORES).map((k) => `${link(k)}: ${usersOf(cur, k)}${delta(usersOf(cur, k), usersOf(week.stores, k))}`);
    const ghLine = gh && week.github ? `\nGitHub: ${gh.stars} stars${delta(gh.stars, week.github.stars)} · ${gh.downloads} downloads${delta(gh.downloads, week.github.downloads)}` : "";
    messages.push(
      `🗓 <b>Week summary</b> · ${day}\n\n` + lines.join("\n") +
      `\n\n<b>Total: ${total(cur)}</b>${delta(total(cur), total(week.stores))} this week` + ghLine,
    );
  }
  state.week = { day, stores: cur, github: gh };
} else if (!week) {
  state.week = { day, stores: cur, github: gh }; // first run: start counting the week from now
}

// One message per new written review. The first run only remembers the existing ones.
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
if (reviews) {
  const seen = new Set(state.seenReviews || []);
  const first = !state.seenReviews;
  for (const r of reviews) {
    if (seen.has(r.key)) continue;
    seen.add(r.key);
    if (first) continue;
    const body = r.text.length > 700 ? r.text.slice(0, 700) + "…" : r.text;
    messages.push(
      `💬 <b>New review</b> on ${link(r.store)}\n` +
      `${"★".repeat(Math.max(0, Math.min(5, r.stars || 0)))}${"☆".repeat(Math.max(0, 5 - (r.stars || 0)))}` +
      (r.author ? ` · by ${esc(r.author)}` : "") + "\n" +
      (r.title ? `<b>${esc(r.title)}</b>\n` : "") +
      (body ? esc(body) : "<i>(no text, rating only)</i>"),
    );
  }
  state.seenReviews = [...seen];
}

for (const text of messages) {
  await telegram("sendMessage", { chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true });
}
console.log(messages.length ? `Sent ${messages.length} message(s).` : "No change, no message.");

state.stores = cur;
delete state.counts;
if (gh) state.github = gh;
state.chatId = chatId;
state.checkedAt = new Date().toISOString();
await mkdir(dirname(stateFile), { recursive: true });
await writeFile(stateFile, JSON.stringify(state, null, 2));
if (failed.length) console.warn("::warning::Couldn't read " + failed.join("; "));
