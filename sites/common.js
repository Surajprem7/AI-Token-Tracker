/* Shared by the ChatGPT and Gemini page scripts: storage, the line under the message box,
   and the refresh loop. A site script calls CUT.site({...}) with its own readers. */
(function () {
  "use strict";
  const CUT = (globalThis.CUT = globalThis.CUT || {});

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  /**
   * opts: {
   *   id: "chatgpt" | "gemini",
   *   readUsage(): Promise<{ limits:[{key,name,pct,resetsAt,note?}], plan?, note? } | null>,
   *   readChat(): Promise<{ id, title, tokens, estimated?, max? } | null>,
   *   composer(): Element | null   // the element the line goes under
   *   usageEvery: ms between usage reads (default 60s)
   * }
   */
  CUT.site = function (opts) {
    const S = { usage: null, chat: null, settings: CUT.settings(), busy: false };
    let strip = null;

    chrome.storage.local.get(["settings", "svc"]).then((r) => {
      S.settings = CUT.settings(r.settings);
      CUT.setLang(S.settings.lang);
      S.usage = r.svc && r.svc[opts.id];
      render();
    });
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== "local") return;
      if (ch.settings) { S.settings = CUT.settings(ch.settings.newValue); CUT.setLang(S.settings.lang); render(); }
    });

    async function save(key, value) {
      const r = await chrome.storage.local.get(key);
      const all = r[key] || {};
      all[opts.id] = value;
      await chrome.storage.local.set({ [key]: all });
    }

    async function refreshUsage() {
      try {
        const u = await opts.readUsage();
        if (u && u.limits && (u.limits.length || u.needsVisit)) {
          S.usage = { ...u, fetchedAt: Date.now() };
          await save("svc", S.usage);
        }
      } catch (e) { /* signed out or the page changed: keep the last numbers */ }
      render();
    }

    async function refreshChat() {
      try {
        const c = await opts.readChat();
        S.chat = c;
        if (c) await save("svcChat", { ...c, at: Date.now() });
      } catch (e) { /* keep the last count */ }
      render();
    }

    function render() {
      const box = opts.composer();
      if (!S.settings.composer || !box) { if (strip) strip.remove(); return; }
      if (!strip) strip = el("div", "cut-x-strip");
      if (box.nextElementSibling !== strip) box.insertAdjacentElement("afterend", strip);
      strip.replaceChildren();
      if (S.chat && S.chat.tokens != null) {
        const c = el("span");
        c.append(CUT.t("chat") + ": ", el("b", null, (S.chat.estimated ? "≈" : "") + CUT.fmtTokens(S.chat.tokens)));
        c.append(" " + (S.chat.max ? "/ " + CUT.fmtTokens(S.chat.max) + " " : "") + CUT.t("tokens"));
        c.title = S.chat.estimated ? CUT.t("tipApprox") : "";
        strip.appendChild(c);
      }
      const limits = ((S.usage && S.usage.limits) || []).filter((l) => !S.settings.hidden.includes(opts.id + ":" + l.key));
      for (const l of limits) {
        const s = el("span", "cut-x-limit");
        const track = el("span", "cut-x-track");
        const fill = el("span", "cut-x-fill cut-x-" + CUT.color(l.pct));
        fill.style.width = Math.min(100, l.pct) + "%";
        track.appendChild(fill);
        s.append(l.name + " ", el("b", "cut-x-" + CUT.color(l.pct), Math.round(l.pct) + "%"), " ", track);
        if (l.resetsAt) {
          s.append(el("span", "cut-x-muted", " " + CUT.t("resetsIn", { t: CUT.untilText(l.resetsAt) })));
          s.title = new Date(l.resetsAt).toLocaleString();
        }
        strip.appendChild(s);
      }
      if (S.usage && S.usage.needsVisit && opts.visit) {
        const a = el("a", "cut-x-muted", opts.visit.text());
        a.href = opts.visit.href;
        a.style.color = "inherit";
        strip.appendChild(a);
      }
      strip.hidden = !strip.childElementCount;
    }

    // Usage every minute (or as set), the chat when the address changes and every 20 s while visible.
    let lastUrl = location.href;
    refreshChat();
    refreshUsage();
    setInterval(() => { if (!document.hidden) refreshUsage(); }, opts.usageEvery || 60000);
    setInterval(() => {
      if (location.href !== lastUrl) { lastUrl = location.href; S.chat = null; refreshChat(); }
      if (!(strip && strip.isConnected) || (opts.composer() && opts.composer().nextElementSibling !== strip)) render();
    }, 1000);
    setInterval(() => { if (!document.hidden) refreshChat(); }, 20000);
    setInterval(render, 30000);   // keep the "resets in" times current
    return { refreshUsage, refreshChat };
  };
})();
