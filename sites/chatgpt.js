/* chatgpt.com: usage limits (the same numbers as Codex's usage panel) and the open chat's length.
   Runs only after the user turned ChatGPT on in the popup. */
(function () {
  "use strict";
  if (globalThis.__cutChatgpt) return;
  globalThis.__cutChatgpt = true;

  let token = null, tokenAt = 0;
  async function bearer() {
    if (token && Date.now() - tokenAt < 10 * 60000) return token;
    const s = await fetch("/api/auth/session", { credentials: "include" }).then((r) => r.json());
    token = s && s.accessToken;
    tokenAt = Date.now();
    if (!token) throw new Error("signed out");
    return token;
  }
  const api = async (path) => {
    const r = await fetch(path, { credentials: "include", headers: { authorization: "Bearer " + (await bearer()) } });
    if (r.status === 401) { token = null; throw new Error("401"); }
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  };

  async function readUsage() {
    return CUT.parseChatgpt(await api("/backend-api/wham/usage"));
  }

  const chatId = () => (/\/c\/([0-9a-f-]{20,})/i.exec(location.pathname) || [])[1];

  async function readChat() {
    const id = chatId();
    if (!id) return null;
    const conv = await api("/backend-api/conversation/" + id);
    const map = conv.mapping || {};
    let node = map[conv.current_node], text = "", model = null, guard = 0;
    while (node && guard++ < 5000) {
      const m = node.message;
      if (m && m.content) {
        const c = m.content;
        // text / multimodal_text: parts; code, execution_output: text; thoughts: summaries.
        const parts = Array.isArray(c.parts) ? c.parts : [];
        for (const p of parts) text += (typeof p === "string" ? p : p && typeof p.text === "string" ? p.text : "") + "\n";
        if (typeof c.text === "string") text += c.text + "\n";
        for (const th of Array.isArray(c.thoughts) ? c.thoughts : []) text += [th.summary, th.content].filter((x) => typeof x === "string").join("\n") + "\n";
        if (!model && m.author && m.author.role === "assistant" && m.metadata) model = m.metadata.model_slug || null;
      }
      node = node.parent ? map[node.parent] : null;
    }
    // Same tokenizer family (o200k) as GPT-4o and later, so the count matches closely.
    return { id, title: conv.title || "", tokens: CUT_countTokens(text), model };
  }

  function composer() {
    const ed = document.querySelector("#prompt-textarea, form [contenteditable='true']");
    return ed ? ed.closest("form") : null;
  }

  CUT.site({ id: "chatgpt", readUsage, readChat, composer });
})();
