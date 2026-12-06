/* gemini.google.com: usage limits and the open chat's (approximate) length.
   Gemini has no public data address for its limits, so this reads its own Usage page
   (gemini.google.com/usage, in English) in a hidden frame now and then.
   Runs only after the user turned Gemini on in the popup. */
(function () {
  "use strict";
  if (globalThis.__cutGemini || window.top !== window) return;   // not inside our own hidden frame
  globalThis.__cutGemini = true;

  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

  /** "Resets at 3:44 PM" (today or tomorrow) / "Resets Dec 12 at 3:44 PM" -> ms. */
  CUT.geminiReset = function (s, now = new Date()) {
    const m = /resets\s+(?:(?:on\s+)?([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s*(\d{4}))?\s+)?at\s+(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m/i.exec(s || "");
    if (!m) return null;
    let h = Number(m[4]) % 12;
    if (m[6].toLowerCase() === "p") h += 12;
    const d = new Date(now);
    d.setSeconds(0, 0);
    d.setHours(h, Number(m[5] || 0));
    if (m[1]) {
      const mon = MONTHS.indexOf(m[1].toLowerCase());
      if (mon < 0) return null;
      d.setMonth(mon, Number(m[2]));
      if (m[3]) d.setFullYear(Number(m[3]));
      else if (d < now - 864e5) d.setFullYear(d.getFullYear() + 1);
    } else if (d < now) {
      d.setDate(d.getDate() + 1);
    }
    return d.getTime();
  };

  /** Reads the cards of the Usage page: each has "N% used" and "Resets …"; the weekly one says "Weekly". */
  CUT.parseGeminiUsage = function (root) {
    const limits = [];
    const resets = [...root.querySelectorAll("span, div, p")].filter((e) => e.childElementCount === 0 && /^\s*Resets\b/i.test(e.textContent));
    for (const r of resets) {
      let card = r.parentElement, guard = 0;
      while (card && guard++ < 8 && !/\d+(?:\.\d+)?%\s*used/i.test(card.textContent)) card = card.parentElement;
      if (!card) continue;
      const txt = card.textContent;
      const pcts = txt.match(/\d+(?:\.\d+)?%\s*used/gi) || [];
      if (pcts.length !== 1) continue;   // went up too far: this box holds more than one limit
      const key = /weekly/i.test(txt) ? "weekly" : "session";
      if (limits.some((l) => l.key === key)) continue;
      limits.push({ key, name: key === "weekly" ? CUT.t("weekly") : CUT.t("sessionH", { h: 5 }),
        pct: Math.min(100, parseFloat(pcts[0])), resetsAt: CUT.geminiReset(r.textContent) });
    }
    limits.sort((a, b) => (a.key === "session" ? -1 : 1) - (b.key === "session" ? -1 : 1));
    return limits;
  };

  function readUsage() {
    return new Promise((resolve) => {
      const f = document.createElement("iframe");
      f.src = "/usage?hl=en";
      f.setAttribute("aria-hidden", "true");
      f.tabIndex = -1;
      f.style.cssText = "position:fixed;width:900px;height:700px;left:-10000px;top:0;opacity:0;pointer-events:none;border:0";
      let tries = 0;
      const done = (v) => { clearInterval(timer); f.remove(); resolve(v); };
      const timer = setInterval(() => {
        try {
          const doc = f.contentDocument;
          const limits = doc && doc.body ? CUT.parseGeminiUsage(doc.body) : [];
          if (limits.length) return done({ limits });
        } catch (e) { return done(null); }
        if (++tries > 40) done(null);   // 20 s
      }, 500);
      document.body.appendChild(f);
    });
  }

  async function readChat() {
    const id = (/\/app\/([0-9a-f]{8,})/i.exec(location.pathname) || [])[1];
    if (!id) return null;
    const turns = document.querySelectorAll("user-query, model-response");
    let text = "";
    for (const t of turns) text += t.innerText + "\n";
    if (!text.trim()) return null;
    const title = (document.querySelector("[data-test-id='conversation-title'], .conversation-title") || {}).textContent || document.title;
    // Gemini uses its own tokenizer: this count (GPT's o200k) is close but not exact.
    return { id, title: (title || "").trim(), tokens: CUT_countTokens(text), estimated: true };
  }

  function composer() {
    const ed = document.querySelector("rich-textarea, .ql-editor[contenteditable='true'], [contenteditable='true'][role='textbox']");
    if (!ed) return null;
    return ed.closest("input-area-v2, .input-area-container, fieldset, form") || ed.parentElement && ed.parentElement.parentElement;
  }

  CUT.site({ id: "gemini", readUsage, readChat, composer, usageEvery: 5 * 60000 });
})();
