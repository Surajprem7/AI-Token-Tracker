# Privacy policy: AI Token Tracker

_Last updated: 6 December 2026_

AI Token Tracker is a browser extension that shows your AI usage limits on claude.ai and, only if you turn them on,
on chatgpt.com and gemini.google.com.

## What it reads

- Your usage limits from claude.ai (the same numbers as claude.ai → Settings → Usage).
- The chat you have open on claude.ai, to count its length in tokens.

It reads these from claude.ai with your existing login, only on claude.ai.

If you turn on **ChatGPT** or **Gemini** in the popup (they are off by default), the browser first asks you to allow
access to that site. After that, the same two things are read there, with your existing login:

- **chatgpt.com**: your usage limits and credits (the numbers of Codex's usage panel) and the open chat, to count its length.
- **gemini.google.com**: your usage limits, with the same data request Gemini's Usage page makes (its address is
  noted, in your browser only, the first time you open that page), and the open chat's text on the page, to count its length.

Turning a service off in the popup removes the access and deletes its stored numbers.

## What it stores

Your usage numbers, the open chat's token count and your settings are stored only in your browser
(`chrome.storage.local`). Nothing is stored anywhere else.

## What it sends

Nothing is sent to the developer or to any third party. There is no analytics or tracking.

If you installed the extension from a zip file (not from a browser store), it asks GitHub once a day for the
latest version number, so it can tell you about updates. This request contains no information about you or your use.

The one exception is optional: if you add your own Anthropic API key in the settings, the text of the
open chat is sent to Anthropic's token counting API (`api.anthropic.com`) to count tokens exactly.
Your key is stored only in your browser.

## Permissions

| Permission | Why |
|---|---|
| Access to claude.ai | To read your usage and the open chat, and to show the usage bars on the page |
| storage | To remember your settings and the last usage numbers |
| alarms | To refresh your usage every few minutes |
| notifications | To tell you when a limit resets |
| scripting | To run the ChatGPT or Gemini page script, only after you turn that service on |
| chatgpt.com (optional) | Only asked for when you turn on ChatGPT |
| gemini.google.com (optional) | Only asked for when you turn on Gemini |
| api.anthropic.com (optional) | Only asked for when you add an API key, for exact token counts |

## Contact

Questions: email surajtxglive@gmail.com, or open an issue at https://github.com/Surajprem7/AI-Token-Tracker/issues
