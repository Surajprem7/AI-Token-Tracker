/* gemini.google.com: usage limits and the open chat's (approximate) length.
   Gemini loads its limits with a data request whose address carries a code that changes with
   Gemini's own updates. The extension notes that address the first time the Usage page is opened
   (Settings → Usage limits), keeps it, and reads the limits with it from then on.
   Runs only after the user turned Gemini on in the popup. */
(function () {
  "use strict";
  if (globalThis.__cutGemini || window.top !== window) return;
  globalThis.__cutGemini = true;

  const QUERY = "/_/BardChatUi/graphql/schemas/GEMINI_WEB_GRAPHQL/executeQuery";
  const POOLS = { GXU_FIVE_HOURLY: "session", GXU_WEEKLY: "weekly" };
  let usageUrl = null;

  /** The Usage page's own data request, if this page made one (it does when the Usage page opens). */
  function spotUsageRequest(entries) {
    for (const e of entries) {
      if (!e.name.includes(QUERY)) continue;
      try {
        const v = new URL(e.name).searchParams.get("variables") || "";
        if (!/includeUsageLimits/.test(v)) continue;
      } catch (x) { continue; }
      if (e.name !== usageUrl) {
        usageUrl = e.name;
        chrome.storage.local.set({ geminiUsageUrl: usageUrl });
        if (site) site.refreshUsage();
      }
    }
  }

  /** { pools: [{ poolType, percentageUsed, gxu: { windowRefreshesAt } }], subscriptionTier } anywhere in the answer. */
  CUT.parseGeminiPools = function (json) {
    let info = null;
    const walk = (o, d) => {
      if (info || !o || typeof o !== "object" || d > 12) return;
      if (Array.isArray(o.pools) && o.pools.some((p) => p && p.poolType)) { info = o; return; }
      for (const k in o) walk(o[k], d + 1);
    };
    walk(json, 0);
    if (!info) return null;
    const limits = [];
    for (const p of info.pools) {
      const key = POOLS[p.poolType];
      if (!key || typeof p.percentageUsed !== "number") continue;
      const at = p.gxu && Date.parse(p.gxu.windowRefreshesAt);
      limits.push({ key, name: key === "weekly" ? CUT.t("weekly") : CUT.t("sessionH", { h: 5 }),
        pct: Math.max(0, Math.min(100, p.percentageUsed)), resetsAt: at || null });
    }
    limits.sort((a, b) => (a.key === "session" ? -1 : 1) - (b.key === "session" ? -1 : 1));
    const tier = info.subscriptionTier;
    const plan = tier === "TIER0" ? "free" : tier === "TIER1" ? "AI Pro" : tier === "TIER2" ? "AI Ultra" : tier ? String(tier).toLowerCase() : null;
    return { limits, plan };
  };

  async function readUsage() {
    if (!usageUrl) {
      const r = await chrome.storage.local.get("geminiUsageUrl");
      usageUrl = r.geminiUsageUrl || null;
    }
    if (!usageUrl) return { limits: [], needsVisit: true };
    const res = await fetch(usageUrl, { credentials: "include" });
    if (!res.ok) throw new Error(String(res.status));
    const json = JSON.parse((await res.text()).replace(/^\)\]\}'\s*/, ""));
    const u = CUT.parseGeminiPools(json);
    // The code in the address went stale (Gemini updated): ask for one more visit to the Usage page.
    if (!u || !u.limits.length) { usageUrl = null; await chrome.storage.local.remove("geminiUsageUrl"); return { limits: [], needsVisit: true }; }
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

  const site = CUT.site({ id: "gemini", readUsage, readChat, composer, usageEvery: 2 * 60000,
    visit: { href: "/usage", text: () => "↗ " + CUT.t("geminiVisitShort") } });
  spotUsageRequest(performance.getEntriesByType("resource"));
  try { new PerformanceObserver((list) => spotUsageRequest(list.getEntries())).observe({ type: "resource", buffered: true }); } catch (e) { /* old browser */ }
})();
