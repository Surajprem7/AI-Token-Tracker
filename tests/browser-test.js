const path = require('path');
const fs = require('fs');
// Loads the extension in Chrome against the mock claude.ai and takes screenshots.
const { chromium } = require('playwright');

const EXT = process.argv[2];
const CHAT = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const out = (n) => path.join(__dirname, 'out', n);
fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });

let failed = 0;
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) failed++; };

(async () => {
  const profile = fs.mkdtempSync('/tmp/cut-profile-');
  const ctx = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    headless: false,
    viewport: { width: 1280, height: 800 },
    args: [
      '--headless=new',
      `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`,
      '--host-resolver-rules=MAP claude.ai:443 127.0.0.1:8443',
      '--ignore-certificate-errors', '--no-first-run', '--no-proxy-server',
    ],
  });
  const errors = [];
  let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = sw.url().split('/')[2];
  console.log('extension id', extId);

  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`https://claude.ai/chat/${CHAT}`);
  await page.waitForSelector('.cut-side .cut-row', { timeout: 15000 });
  await page.waitForFunction(() => /tokens/.test(document.querySelector('.cut-strip')?.textContent || ''), null, { timeout: 15000 });
  await page.screenshot({ path: out('1-chat.png') });
  console.log('sidebar:', (await page.textContent('.cut-side')).replace(/\s+/g, ' '));
  console.log('strip:', (await page.textContent('.cut-strip')).replace(/\s+/g, ' '));

  // Send messages so it learns "messages left".
  for (let i = 0; i < 3; i++) {
    await page.click('#send');
    await page.waitForTimeout(4500);
  }
  await page.waitForTimeout(1000);
  console.log('strip after sends:', (await page.textContent('.cut-strip')).replace(/\s+/g, ' '));
  await page.screenshot({ path: out('2-after-messages.png') });
  await page.locator('main').screenshot({ path: out('3-composer.png') });
  await page.locator('nav').screenshot({ path: out('4-sidebar.png') });

  // New features: compactions, context window of the model, weekly mark, peak badge.
  const strip = await page.textContent('.cut-strip');
  check(/Compacted 1×/.test(strip), 'compaction count shown');
  check(/\/ 1M tokens/.test(strip), 'context window of Opus 5.5 (1M)');
  check(await page.locator('.cut-strip .cut-mark').count() === 1, 'weekly mark on the session bar');
  check(await page.locator('.cut-side .cut-mark').count() === 1, 'weekly mark in the sidebar');
  check((await page.getAttribute('.cut-strip .cut-has-mark', 'title')).includes('Weekly · Opus'), 'mark is the Opus weekly limit');
  check(/workspace/.test(await page.getAttribute('.cut-strip-right > span', 'title')), 'workspace note in tooltip');
  check(await page.locator('.cut-peak').count() === (process.env.PEAK ? 2 : 0), 'peak badge ' + (process.env.PEAK ? 'shown' : 'hidden'));
  check(await page.evaluate(() => document.querySelector('.rounded-composer .cut-strip') !== null), 'line sits inside the message box');
  check(await page.evaluate(() => document.querySelector('.px-2.mt-4 > .cut-side') !== null), 'sidebar section in claude.ai\'s sidebar column');

  // Collapse the sidebar section.
  await page.click('.cut-side-head');
  await page.waitForTimeout(500);
  console.log('collapsed:', (await page.textContent('.cut-side')).replace(/\s+/g, ' '));
  await page.click('.cut-side-head');

  // Dark mode look.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addStyleTag({ content: 'body{background:#262624!important;color:#e8e6dc!important} nav{background:#1f1e1d!important;border-color:#333!important} fieldset{background:#30302e!important;border-color:#444!important} .bubble{background:#30302e!important}' });
  await page.waitForTimeout(300);
  await page.screenshot({ path: out('5-dark.png') });

  // claude.ai/code page.
  const code = await ctx.newPage();
  await code.goto('https://claude.ai/code');
  await code.waitForSelector('.cut-strip', { timeout: 10000 });
  check(/Session/.test(await code.textContent('.cut-strip')), 'session line on claude.ai/code');
  await code.screenshot({ path: out('8-code.png') });
  await code.close();

  // Popup.
  const pop = await ctx.newPage();
  pop.on('pageerror', (e) => errors.push('popup: ' + e));
  await pop.setViewportSize({ width: 300, height: 600 });
  await pop.goto(`chrome-extension://${extId}/popup.html`);
  await pop.waitForSelector('.limit', { timeout: 10000 });
  await pop.waitForTimeout(1200);
  await pop.screenshot({ path: out('6-popup.png'), fullPage: true });
  await pop.click('summary');
  await pop.waitForTimeout(300);
  await pop.screenshot({ path: out('7-popup-settings.png'), fullPage: true });
  console.log('popup:', (await pop.textContent('body')).replace(/\s+/g, ' ').slice(0, 400));
  check(!(await pop.isHidden('#orgRow')), 'account picker shown (2 accounts)');
  check(/1M/.test(await pop.textContent('#chatTokens')), 'popup shows the model context (1M)');
  check(await pop.locator('#lang option').count() === 11, '10 languages + automatic');
  await pop.click('summary');
  await pop.selectOption('#org', { label: 'Acme Team' });
  await pop.waitForTimeout(500);
  const acme = await pop.textContent('#limits');
  check(/8%/.test(acme) && /51%/.test(acme), 'second account usage shown');
  check(await pop.isHidden('#chatBox'), 'chat box hidden for the other account');
  await pop.screenshot({ path: out('9-popup-team.png'), fullPage: true });
  await pop.selectOption('#org', { label: 'Personal' });
  await pop.click('summary');

  // Update banner: a copy loaded from a folder is a "development" install, which checks GitHub.
  check((await sw.evaluate(() => chrome.management.getSelf())).installType === 'development', 'loaded copy is a development install');
  await sw.evaluate(() => chrome.storage.local.set({ update: { version: '9.9.9', page: 'https://github.com/Surajprem7/AI-Token-Tracker/releases/latest' } }));
  await pop.waitForTimeout(500);
  check(!(await pop.isHidden('#update')) && /9\.9\.9/.test(await pop.textContent('#update')), 'update banner shows a newer version');
  await pop.screenshot({ path: out('10-popup-update.png') });
  await sw.evaluate(() => chrome.storage.local.set({ update: null }));
  await pop.waitForTimeout(300);
  check(await pop.isHidden('#update'), 'no banner when up to date');

  // ChatGPT and Gemini start off: a "new" banner, and their tab offers to turn them on.
  check(!(await pop.isHidden('#newBox')), '"new: ChatGPT and Gemini" banner shown');
  check(!(await pop.isHidden('#pClaude')) && await pop.isHidden('#pSvc'), 'Claude tab open by default');
  await pop.click('.tabs [data-svc=chatgpt]');
  await pop.waitForTimeout(400);
  check(!(await pop.isHidden('#svcOn')) && /Turn on ChatGPT/.test(await pop.textContent('#svcOn')), 'ChatGPT tab offers "Turn on ChatGPT"');
  check(await pop.isHidden('#newBox'), 'banner gone after opening the tab');
  await pop.screenshot({ path: out('12-popup-chatgpt-off.png'), fullPage: true });
  await pop.click('.tabs [data-svc=claude]');
  await pop.waitForTimeout(400);

  // Rate us: never for a zip copy; for a store copy, a footer link always and the banner after a week.
  check(await pop.isHidden('#rateBox') && await pop.isHidden('#rateLink'), 'no rate prompt on a zip copy');
  const store = await ctx.newPage();
  store.on('pageerror', (e) => errors.push('store popup: ' + e));
  await store.setViewportSize({ width: 300, height: 600 });
  await store.addInitScript(() => { chrome.management.getSelf = async () => ({ installType: 'normal' }); });
  await sw.evaluate(() => chrome.storage.local.set({ rate: { since: Date.now() } }));
  await store.goto(`chrome-extension://${extId}/popup.html`);
  await store.waitForTimeout(800);
  check(!(await store.isHidden('#rateLink')) && await store.isHidden('#rateBox'), 'store copy: rate link, no banner in the first week');
  await sw.evaluate(() => chrome.storage.local.set({ rate: { since: Date.now() - 8 * 864e5 } }));
  await store.reload();
  await store.waitForTimeout(800);
  check(!(await store.isHidden('#rateBox')), 'store copy: banner after a week');
  check(/chromewebstore\.google\.com\/detail\/[a-p]{32}\/reviews/.test(await store.getAttribute('#rateYes', 'href')), 'banner links to this item\'s reviews');
  await store.screenshot({ path: out('11-popup-rate.png'), fullPage: true });
  await store.click('#rateNo');
  check(await store.isHidden('#rateBox'), '"Not now" hides the banner');
  const later = await sw.evaluate(async () => (await chrome.storage.local.get('rate')).rate.later);
  check(later > Date.now() + 29 * 864e5, '"Not now" asks again in a month');
  await store.close();

  // Hindi.
  await pop.selectOption('#lang', 'hi');
  await page.bringToFront();
  await page.waitForTimeout(800);
  console.log('hindi sidebar:', (await page.textContent('.cut-side')).replace(/\s+/g, ' ').slice(0, 120));

  // Badge text.
  const badge = await sw.evaluate(() => chrome.action.getBadgeText({}));
  console.log('badge:', badge);
  const stored = await sw.evaluate(() => chrome.storage.local.get(['learn', 'chat']));
  console.log('learned:', JSON.stringify(stored.learn), 'chat:', JSON.stringify(stored.chat));

  console.log('errors:', errors.length ? errors : 'none');
  console.log(failed ? `FAILED ${failed} check(s)` : 'ALL CHECKS PASSED');
  if (failed || errors.length) process.exitCode = 1;
  await ctx.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
