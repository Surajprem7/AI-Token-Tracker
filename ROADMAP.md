# Roadmap

## v1.1 — ChatGPT and Gemini

**Features**

- ChatGPT (chatgpt.com): 5-hour and weekly limits with reset times, credits, and the open chat's length in tokens.
- Gemini (gemini.google.com): 5-hour and weekly limits with reset times, and the open chat's length in tokens.
- Popup tabs: **Claude | ChatGPT | Gemini**. The toolbar badge shows the fullest limit of the services that are on.
- ChatGPT and Gemini are **off by default**, each with its own switch. Site access is asked only when a user turns one on, so existing users get no new permission warning and the extension is never disabled by the update.
- Users find them through: a one-time "New: ChatGPT & Gemini" banner in the popup with a **Turn on** button, the tabs (an off tab shows a big **Turn on** button), and the new store name and screenshots.
- The usage addresses of chatgpt.com and gemini.google.com are unofficial; if they change, ship a fix.

**Store listing (to be found by more searches)**

Each store allows one name, and a second listing of the same extension is not allowed, so the search words go into these fields, written naturally (no keyword lists):

| Field | Text |
|---|---|
| Name | AI Token Tracker: Claude, ChatGPT & Gemini Usage |
| Short description | Token counter and usage limit tracker for Claude, ChatGPT and Gemini. See limits, reset times and messages left. |
| Full description | Use "token counter", "usage tracker", "usage limits", "messages left" naturally a few times. |
| Edge search terms (7) | claude usage, chatgpt usage, gemini usage, token counter, ai usage tracker, usage limits, ai token tracker |
| Firefox tags | token counter, claude, chatgpt, gemini, usage, productivity |
| Screenshots | One per service, plus the popup with the three tabs. |

More users and ratings rank the listing higher: the in-popup Rate link (v1.0.4) helps here.

**Website** (GitHub Pages, `docs/`): a landing page with screenshots and the three store buttons, so Google
has a page to rank. Turn on Pages (Settings → Pages → main, /docs) when v1.1 is live. Then share it on Reddit
(r/ClaudeAI, r/ChatGPT, r/GoogleGeminiAI), X, LinkedIn and Product Hunt.

## Later

- Count tokens **while typing** (the message about to be sent).
- **Grok** and **Perplexity** support.
- An approximate **API cost** estimate per chat.

- **Desktop tray app** (Windows first, then Mac): an icon near the clock showing session and weekly %, for people who use the Claude desktop app without a browser. Needs a safe sign-in.
- More AI services if users ask for them.
