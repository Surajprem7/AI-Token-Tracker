// ChatGPT and Gemini: loads a copy of the extension where both sites are already allowed
// (the real one asks in the popup) against mock_sites.py, checks the line under the
// message box and the popup tabs, and takes screenshots.
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const SRC = process.argv[2];
const GPT_CHAT = '6650a1b2-0000-4000-8000-1234567890ab';
const GEM_CHAT = 'a1b2c3d4e5f60789';
const out = (n) => path.join(__dirname, 'out', n);
fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });

let failed = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed++; };

(async () => {
  // Copy with the two sites granted up front (a test can't click Chrome's permission prompt).
  const EXT = fs.mkdtempSync('/tmp/cut-ext-sites-');
  fs.cpSync(SRC, EXT, { recursive: true });
  const mf = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json')));
  mf.host_permissions.push('https://chatgpt.com/*', 'https://gemini.google.com/*');
  fs.writeFileSync(path.join(EXT, 'manifest.json'), JSON.stringify(mf, null, 2));

  const profile = fs.mkdtempSync('/tmp/cut-profile-');
  const ctx = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    headless: false,
    viewport: { width: 1280, height: 800 },
    args: [
      '--headless=new',
      `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`,
      '--host-resolver-rules=MAP claude.ai:443 127.0.0.1:8443, MAP chatgpt.com:443 127.0.0.1:8444, MAP gemini.google.com:443 127.0.0.1:8444',
      '--ignore-certificate-errors', '--no-first-run', '--no-proxy-server',
    ],
  });
  const errors = [];
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = sw.url().split('/')[2];
  sw.on && sw.on('console', (m) => { if (m.type() === 'error') errors.push('sw: ' + m.text()); });
  await sw.evaluate(() => syncServices().then(refreshChatgpt));
  const reg = await sw.evaluate(() => chrome.scripting.getRegisteredContentScripts().then((r) => r.map((x) => x.id)));
  check(reg.includes('cut-chatgpt') && reg.includes('cut-gemini'), 'page scripts registered for both sites: ' + reg.join(', '));
  const bg = await sw.evaluate(async () => (await chrome.storage.local.get('svc')).svc);
  check(bg && bg.chatgpt && bg.chatgpt.limits.length === 2, 'ChatGPT usage read without a tab open');

  // ChatGPT
  const gpt = await ctx.newPage();
  gpt.on('pageerror', (e) => errors.push('chatgpt: ' + e));
  await gpt.goto(`https://chatgpt.com/c/${GPT_CHAT}`);
  await gpt.waitForFunction(() => /tokens/.test(document.querySelector('.cut-x-strip')?.textContent || ''), null, { timeout: 15000 });
  const gs = (await gpt.textContent('.cut-x-strip')).replace(/\s+/g, ' ');
  console.log('chatgpt line:', gs);
  check(/5-hour 23%/.test(gs) && /Weekly 41%/.test(gs), 'ChatGPT 5-hour and weekly limits');
  check(/Chat: \d[\d.]*k tokens/.test(gs) && !/≈/.test(gs), 'ChatGPT chat length (exact)');
  check(await gpt.evaluate(() => document.querySelector('form').nextElementSibling?.classList.contains('cut-x-strip')), 'line sits under the message box');
  await gpt.screenshot({ path: out('20-chatgpt.png') });

  // Gemini: first a chat (no usage address known yet: a hint), then its Usage page once, then the chat again.
  const gem = await ctx.newPage();
  gem.on('pageerror', (e) => errors.push('gemini: ' + e));
  await gem.goto(`https://gemini.google.com/app/${GEM_CHAT}`);
  await gem.waitForFunction(() => /Usage limits once/.test(document.querySelector('.cut-x-strip')?.textContent || ''), null, { timeout: 15000 });
  check(true, 'Gemini asks to open its Usage limits page once');
  await gem.goto('https://gemini.google.com/usage');
  await gem.waitForTimeout(2500);
  const saved = await sw.evaluate(async () => (await chrome.storage.local.get('geminiUsageUrl')).geminiUsageUrl);
  check(/executeQuery/.test(saved || ''), 'Usage page\'s data address noted');
  await gem.goto(`https://gemini.google.com/app/${GEM_CHAT}`);
  await gem.waitForFunction(() => /30%/.test(document.querySelector('.cut-x-strip')?.textContent || ''), null, { timeout: 15000 });
  const ms = (await gem.textContent('.cut-x-strip')).replace(/\s+/g, ' ');
  console.log('gemini line:', ms);
  check(/5-hour 12%/.test(ms) && /Weekly 30%/.test(ms), 'Gemini limits read from its Usage page');
  check(/≈/.test(ms), 'Gemini chat length marked as estimated');
  const gw = await sw.evaluate(async () => (await chrome.storage.local.get('svc')).svc.gemini.limits);
  const wk = gw.find((l) => l.key === 'weekly');
  check(wk && wk.resetsAt > Date.now() + 3 * 864e5 && wk.resetsAt < Date.now() + 5 * 864e5, 'Gemini weekly reset date parsed');
  await gem.screenshot({ path: out('21-gemini.png') });

  // Popup tabs
  const pop = await ctx.newPage();
  pop.on('pageerror', (e) => errors.push('popup: ' + e));
  await pop.setViewportSize({ width: 300, height: 600 });
  await sw.evaluate(() => chrome.storage.local.set({ popupTab: 'chatgpt' }));
  await pop.goto(`chrome-extension://${extId}/popup.html`);
  await pop.waitForTimeout(1200);
  const pt = (await pop.textContent('#pSvc')).replace(/\s+/g, ' ');
  console.log('popup chatgpt:', pt);
  check(/5-hour/.test(pt) && /Weekly/.test(pt) && /Plan: Plus/.test(pt) && /Credits: 120/.test(pt), 'popup ChatGPT tab: bars, plan, credits');
  check(/Launch plan/.test(pt), 'popup ChatGPT tab: this chat');
  check(await pop.isHidden('#newBox'), 'no "new" banner when both are on');
  check((await pop.getAttribute('#usageLink', 'href')).includes('chatgpt.com'), 'footer link goes to ChatGPT usage page');
  await pop.screenshot({ path: out('22-popup-chatgpt.png'), fullPage: true });
  await pop.click('.tabs [data-svc=gemini]');
  await pop.waitForTimeout(500);
  const pg = (await pop.textContent('#pSvc')).replace(/\s+/g, ' ');
  check(/12%/.test(pg) && /30%/.test(pg) && /Plan: AI Pro/.test(pg), 'popup Gemini tab (with plan)');
  await pop.screenshot({ path: out('23-popup-gemini.png'), fullPage: true });
  const badge = await sw.evaluate(() => chrome.action.getBadgeText({}));
  console.log('badge:', badge);

  console.log('errors:', errors.length ? errors.join('\n') : 'none');
  await ctx.close();
  console.log(failed || errors.length ? `${failed} CHECK(S) FAILED` : 'ALL CHECKS PASSED');
  process.exit(failed || errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
