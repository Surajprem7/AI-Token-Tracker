/* gemini.google.com: usage limits and the open chat's (approximate) length.
   Gemini's Usage page (gemini.google.com/usage) carries the limits in its page code
   (getUsageInfo → pools: GXU_FIVE_HOURLY, GXU_WEEKLY). The extension loads that page's code
   now and then, in the background, and reads them. Runs only after the user turned Gemini on. */
(function () {
  "use strict";
  if (globalThis.__cutGemini || window.top !== window) return;
  globalThis.__cutGemini = true;

  const POOLS = { GXU_FIVE_HOURLY: "session", GXU_WEEKLY: "weekly" };
  const PLANS = { TIER0: "free", TIER1: "AI Pro", TIER2: "AI Ultra" };

  /** Limits from the Usage page's code (or any text that holds its getUsageInfo data). */
  CUT.parseGeminiUsage = function (text) {
    const t = String(text || "").replace(/\\+"/g, '"');   // the data sits in an escaped string
    const limits = [];
    const re = /"poolType"\s*:\s*"(GXU_[A-Z_]+)"\s*,\s*"percentageUsed"\s*:\s*([\d.]+)[^\]]{0,300}?"windowRefreshesAt"\s*:\s*"([^"]+)"/g;
    let m;
    while ((m = re.exec(t))) {
      const key = POOLS[m[1]];
      if (!key || limits.some((l) => l.key === key)) continue;
      limits.push({ key, name: key === "weekly" ? CUT.t("weekly") : CUT.t("sessionH", { h: 5 }),
        pct: Math.max(0, Math.min(100, parseFloat(m[2]))), resetsAt: Date.parse(m[3]) || null });
    }
    limits.sort((a, b) => (a.key === "session" ? -1 : 1) - (b.key === "session" ? -1 : 1));
    const tier = (/"subscriptionTier"\s*:\s*"(\w+)"/.exec(t) || [])[1];
    return { limits, plan: tier ? PLANS[tier] || tier.toLowerCase() : null };
  };

  async function readUsage() {
    const res = await fetch("/usage", { credentials: "include" });
    if (!res.ok) throw new Error(String(res.status));
    const u = CUT.parseGeminiUsage(await res.text());
    if (!u.limits.length) throw new Error("no limits on the page");   // keep the last numbers
    return u;
  }

  async function readChat() {
    const id = (/\/app\/([0-9a-f]{8,})/i.exec(location.pathname) || [])[1];
    if (!id) return null;
    const turns = document.querySelectorAll("user-query, model-response");
    let text = "";
    for (const t of turns) text += t.innerText + "\n";
    if (!text.trim()) return null;
    const title = document.title.replace(/\s*[-–|]\s*Google Gemini\s*$/i, "").replace(/^Google Gemini$/i, "");
    // Gemini uses its own tokenizer: this count (GPT's o200k) is close but not exact.
    return { id, title: (title || "").trim(), tokens: CUT_countTokens(text), estimated: true };
  }

  function composer() {
    const ed = document.querySelector("rich-textarea, .ql-editor[contenteditable='true'], [contenteditable='true'][role='textbox']");
    if (!ed) return null;
    return ed.closest("input-area-v2, .input-area-container, fieldset, form") || ed.parentElement && ed.parentElement.parentElement;
  }

  CUT.site({ id: "gemini", readUsage, readChat, composer, usageEvery: 3 * 60000 });
})();
