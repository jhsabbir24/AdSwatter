'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { Core, createCA, isBrowser } = require('../src/core/proxy');
const { createWorld } = require('./world');
const defaults = require('../src/core/defaults');
const exe = process.env.CHROME || '/usr/bin/google-chrome';

const TIMEOUT = 8000;
let world, core, browser, ctx, events, dir;
const config = () => ({ ...structuredClone(defaults), upstreamProxy: world.proxy, rules: 'news.example.com##.zz:has(.q:matches-css-before(content:/^a$/))\nnews.example.com##.promo-box\n||threat-free.test^' });

test.before(async () => {
  world = await createWorld();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-'));
  core = new Core({ dir, config: config(), ca: await createCA(), extraCAs: [world.ca.cert] });
  events = [];
  core.on('request', (e) => events.push(e));
  const got = await core.filters.download(core.config);
  assert.deepEqual(got.failed, []);
  await core.filters.build(core.config);
  core.filters.threats.add('scam.example.org');
  core.filters.adult.add('adult.example.org');
  await core.start();
  browser = await chromium.launch({ executablePath: exe, args: [`--proxy-pac-url=http://127.0.0.1:${core.port}/proxy.pac`, '--no-sandbox', '--ignore-certificate-errors'] });
});
test.after(async () => { await browser?.close(); await core?.stop(); world?.close(); fs.rmSync(dir, { recursive: true, force: true }); });
test.beforeEach(async () => { core.config = config(); events.length = 0; world.log.length = 0; world.tunnels.length = 0; core.pinned.clear(); ctx = await browser.newContext(); ctx.setDefaultTimeout(TIMEOUT); });
test.afterEach(() => ctx.close());

const shown = (page, sel) => page.locator(sel).isVisible();

for (const p of ['/', '/gzip', '/br', ...(require('node:zlib').zstdCompressSync ? ['/zstd'] : [])]) {
  test('cleans the page at ' + p, async () => {
    const page = await ctx.newPage();
    await page.goto('https://news.example.com' + p);
    await page.waitForTimeout(900);
    assert.equal(await page.evaluate(() => document.compatMode), 'CSS1Compat');
    assert.equal(await page.textContent('#title'), 'বাংলা news é');
    assert.equal(await shown(page, '#ad1'), false, 'ad box hidden');
    assert.equal(await shown(page, '#promo'), false, 'custom rule applied');
    assert.equal(await shown(page, '#late'), false, 'late ad hidden');
    assert.equal(await shown(page, '.keep'), true);
    assert.deepEqual(await page.evaluate(() => window.loaded), ['cdn.example.com']);
    const hosts = world.log.map((l) => l.host);
    assert.ok(!hosts.some((h) => /doubleclick|analytics/.test(h)), 'ads never contacted');
    assert.ok(events.some((e) => e.action === 'blocked' && e.host.includes('doubleclick') && e.site === 'news.example.com'));
  });
}

test('works under a strict content security policy', async () => {
  const page = await ctx.newPage();
  await page.goto('https://news.example.com/csp');
  await page.waitForTimeout(900);
  assert.equal(await shown(page, '#ad1'), false);
  assert.equal(await shown(page, '#late'), false);
  assert.deepEqual(await page.evaluate(() => window.loaded), ['cdn.example.com']);
  assert.equal(await page.evaluate(() => { const s = document.createElement('script'); s.textContent = 'window.evil=1'; document.head.append(s); return window.evil; }), undefined);
});

test('an allowed site is left alone, encrypted end to end', async () => {
  core.config.allowedSites = ['example.com'];
  const page = await ctx.newPage();
  await page.goto('https://news.example.com/');
  await page.waitForTimeout(600);
  assert.equal(await shown(page, '#ad1'), true);
  assert.ok((await page.evaluate(() => window.loaded)).length === 3);
});

test('turning protection off stops all filtering', async () => {
  core.config.enabled = false;
  const page = await ctx.newPage();
  await page.goto('https://news.example.com/');
  await page.waitForTimeout(500);
  assert.equal(await shown(page, '#ad1'), true);
  assert.equal(events.length, 0);
});

test('each kind of protection has its own switch', async () => {
  const blocked = async (patch) => {
    core.config = { ...config(), ...patch };
    events.length = 0;
    const page = await ctx.newPage();
    await page.goto('https://news.example.com/');
    await page.waitForTimeout(500);
    const by = new Set(events.filter((e) => e.action === 'blocked').map((e) => e.by));
    const ad = await shown(page, '#ad1');
    const dnt = world.log.filter((l) => l.host === 'news.example.com' && l.url === '/').at(-1).headers.dnt;
    await page.close();
    return { by, ad, dnt };
  };
  const noAds = await blocked({ adBlocking: false });
  assert.equal(noAds.ad, true);
  assert.ok(!noAds.by.has('ads') && noAds.by.has('trackers'));
  assert.equal(noAds.dnt, '1');
  const noTracking = await blocked({ tracking: false });
  assert.equal(noTracking.ad, false);
  assert.ok(!noTracking.by.has('trackers'));
  assert.equal(noTracking.dnt, undefined);
});

test('ads show only on the sites the person chose, and trackers stay blocked', async () => {
  const visit = async (patch, url = 'https://news.example.com/adpage') => {
    core.config = { ...config(), ...patch }; core.adFrames.clear(); events.length = 0; world.log.length = 0;
    const page = await ctx.newPage();
    await page.goto(url);
    await page.waitForTimeout(900);
    const hosts = new Set(world.log.map((l) => l.host));
    return { page, ad: await shown(page, '#ad1'), late: await shown(page, '#late'), net: hosts.has('securepubads.g.doubleclick.net'), inside: hosts.has('pagead2.googlesyndication.com'), tracker: hosts.has('www.google-analytics.com') };
  };
  const all = { ad: true, late: true, net: true, inside: true, tracker: false };
  const none = { ad: false, late: false, net: false, inside: false, tracker: false };
  const look = ({ page, ...rest }) => rest;
  assert.deepEqual(look(await visit({})), none);
  const chosen = await visit({ adSites: ['example.com'] });
  assert.deepEqual(look(chosen), all);
  // The rest of the web keeps its filter, also right after.
  const other = await ctx.newPage();
  await other.goto('https://other.example.net/adpage');
  await other.waitForTimeout(600);
  assert.equal(await shown(other, '#ad1'), false);
  assert.ok(events.some((e) => e.action === 'blocked' && e.by === 'ads' && e.site === 'other.example.net' && e.type === 'sub_frame'));
  // A click on an ad arrives, and an ordinary link leads to a filtered page.
  await Promise.all([chosen.page.waitForURL(/doubleclick/), chosen.page.click('#click')]);
  assert.equal(await chosen.page.textContent('#title'), 'বাংলা news é');
  const again = await visit({ adSites: ['example.com'] });
  await Promise.all([again.page.waitForURL(/other/), again.page.click('#link')]);
  await again.page.waitForTimeout(500);
  assert.equal(await shown(again.page, '#ad1'), false);
  // By browser: this one is Chrome.
  assert.deepEqual(look(await visit({ adBrowsers: ['chrome'] })), all);
  assert.deepEqual(look(await visit({ adBrowsers: ['firefox', 'edge'] })), none);
});

test('the button on a page changes the ads of its own site only', async () => {
  // Stands in for the window's process.
  const answer = (e) => setTimeout(() => { core.config = e.hide ? { ...core.config, buttonHidden: [e.site] } : { ...core.config, adSites: e.show ? [e.site] : [] }; }, 100);
  const asked = []; const listen = (e) => { asked.push(e); answer(e); };
  core.on('button', listen);
  try {
    const page = await ctx.newPage(); await page.setViewportSize({ width: 1000, height: 700 });
    const paths = []; const tokens = [];
    page.on('request', (r) => { if (r.url().endsWith('/page')) { paths.push(r.url()); const t = JSON.parse(r.postData()).token; if (t) tokens.push(t); } });
    for (const p of ['/', '/csp']) { // the second page forbids nearly everything
      core.config = config(); asked.length = 0;
      await page.goto('https://news.example.com' + p);
      await page.waitForTimeout(700);
      assert.equal(await shown(page, '#ad1'), false);
      await page.mouse.click(985, 583); // the tab
      await page.waitForTimeout(700);
      await page.screenshot({ path: `/tmp/button${p === '/' ? '' : '-csp'}.png` });
      await Promise.all([page.waitForEvent('load'), page.mouse.click(890, 468)]);
      assert.deepEqual(asked, [{ site: 'example.com', show: true, search: false }]);
      await page.waitForTimeout(700);
      assert.equal(await shown(page, '#ad1'), true, 'the ads are back');
    }
    // The page itself can't do it: no way in, a script's click doesn't count, and a used address without its key is refused.
    core.config = config(); asked.length = 0;
    const got = await page.evaluate(async (u) => {
      const inside = [...document.documentElement.children].at(-1).shadowRoot;
      document.elementFromPoint(985, 583).click();
      const codes = [];
      for (const token of [undefined, '', 'x'.repeat(32), {}]) codes.push((await fetch(u, { method: 'POST', body: JSON.stringify({ type: 'ads', show: true, token }) }).catch(() => ({ status: 0 }))).status);
      return { inside, codes };
    }, paths[0]);
    assert.equal(got.inside, null);
    assert.ok(got.codes.every((c) => c === 403 || c === 0), got.codes.join());
    // A key of one site is no use on another.
    const res = await ctx.request.post(paths[0].replace('news.example.com', 'other.example.net'), { data: JSON.stringify({ type: 'ads', show: true, token: tokens[0] }), ignoreHTTPSErrors: true }).catch(() => null);
    assert.ok(!res || res.status() !== 200);
    assert.deepEqual(asked, []);
    // Hidden, or turned off: nothing on the page.
    for (const patch of [{ buttonHidden: ['example.com'] }, { pageButton: false }]) {
      core.config = { ...config(), ...patch };
      await page.goto('https://news.example.com/'); await page.waitForTimeout(400);
      assert.equal(await page.evaluate(() => [...document.documentElement.children].length), 2);
    }
  } finally { core.off('button', listen); }
});

test('browsers are told apart', () => {
  const { browserOf } = require('../src/core/rules');
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
  assert.deepEqual([chrome, chrome + ' Edg/143.0.0.0', chrome + ' OPR/125.0.0.0', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15', 'curl/8'].map(browserOf), ['chrome', 'edge', 'opera', 'firefox', 'safari', '']);
});

test('excluded hosts are never opened', async () => {
  core.config.excludedHosts = ['bank.example.com'];
  const page = await ctx.newPage();
  await page.goto('https://bank.example.com/');
  assert.ok(!events.some((e) => e.host === 'bank.example.com'));
  assert.ok(world.tunnels.includes('bank.example.com:443'));
});

test('a bad certificate is left for the browser to judge', async () => {
  const page = await ctx.newPage();
  const res = await page.goto('https://badcert.example.com/');
  // The browser is handed the untouched connection, so it gives its own warning. (This test's
  // browser ignores bad certificates, which is why the page opens here.)
  assert.equal(res.status(), 200);
  assert.ok(!events.some((e) => e.action === 'allowed' && e.type === 'image'));
  assert.ok(core.pinned.has('badcert.example.com'));
  assert.equal(world.tunnels.filter((t) => t.startsWith('badcert')).length, 2);
});

test('warns about scam sites and lets the person continue once', async () => {
  const page = await ctx.newPage();
  const res = await page.goto('https://scam.example.org/offer?x=1');
  assert.equal(res.status(), 403);
  assert.equal(world.log.length, 0);
  await page.click('text=Open it anyway');
  await page.waitForURL('https://scam.example.org/offer?x=1');
  assert.equal(await page.textContent('#title'), 'বাংলা news é');
  core.threatPasses.clear();
});

test('parental control: adult sites, own list, safe search, programs', async () => {
  Object.assign(core.config, { parental: true, parentalBlock: ['games.example.com'], blockPrograms: true });
  const page = await ctx.newPage();
  assert.equal((await page.goto('https://www.adult.example.org/')).status(), 403);
  assert.equal((await page.goto('https://games.example.com/')).status(), 403);
  assert.equal((await page.goto('https://news.example.com/setup')).status(), 403);
  await page.goto('https://www.google.com/search?q=cats');
  assert.match(page.url(), /safe=active/);
  core.config.parental = false;
  assert.equal((await page.goto('https://games.example.com/')).status(), 200);
});

test('privacy: headers, tracking parameters, search terms, cookies', async () => {
  core.config.stripTracking = true;
  const page = await ctx.newPage();
  await page.goto('https://news.example.com/frame?utm_source=a&id=5&fbclid=z');
  assert.equal(page.url(), 'https://news.example.com/frame?id=5');
  await page.goto('https://news.example.com/frame');
  await page.waitForTimeout(400);
  const sent = world.log.find((l) => l.url === '/frame');
  assert.equal(sent.headers.dnt, '1');
  assert.equal(sent.headers['sec-gpc'], '1');
  const cookies = await ctx.cookies('https://third.example.net');
  const now = Date.now() / 1000;
  assert.equal(cookies.length, 2);
  for (const c of cookies) assert.ok(c.expires > now && c.expires < now + 181 * 60, 'third-party cookie shortened');
});

test('large downloads stream and arrive whole; uploads and websockets work', async () => {
  const page = await ctx.newPage();
  await page.goto('https://news.example.com/');
  const size = await page.evaluate(async () => (await (await fetch('/file.zip')).arrayBuffer()).byteLength);
  assert.equal(size, 32 * 200000);
  const got = await page.evaluate(async () => (await (await fetch('/echo', { method: 'POST', body: 'x'.repeat(3e6) })).json()).got);
  assert.equal(got, 3e6);
  const hi = await page.evaluate(() => new Promise((r, j) => { const w = new WebSocket('wss://news.example.com/ws'); w.onmessage = (e) => r(e.data); w.onerror = () => j(new Error('ws')); }));
  assert.equal(hi, 'hi');
});

test('plain http pages are cleaned too', async () => {
  const page = await ctx.newPage();
  await page.goto('http://news.example.com/');
  await page.waitForTimeout(600);
  assert.equal(await shown(page, '#ad1'), false);
});

test('Alt+Shift+X hides the element that is clicked', async () => {
  const page = await ctx.newPage();
  const rule = new Promise((r) => core.once('hide', r));
  await page.goto('https://news.example.com/');
  await page.keyboard.press('Alt+Shift+KeyX');
  await page.hover('.keep');
  await page.click('.keep');
  assert.match((await rule).rule, /^news\.example\.com##.*keep/);
  assert.equal(await shown(page, '.keep'), false);
});

test('userscripts and blocked browser features', async () => {
  core.config.block = { webrtc: true, push: true, location: true };
  core.config.userscripts = [{ enabled: true, code: '// ==UserScript==\n// @name T\n// @match https://news.example.com/*\n// ==/UserScript==\ndocument.title="scripted"' }];
  const page = await ctx.newPage();
  await page.goto('https://news.example.com/');
  assert.equal(await page.title(), 'scripted');
  assert.equal(await page.evaluate(() => typeof RTCPeerConnection), 'undefined');
});

test('other programs: ads refused, everything else untouched', async () => {
  const net = require('node:net');
  const ask = (host) => new Promise((r) => { const s = net.connect(core.port, '127.0.0.1', () => s.write(`CONNECT ${host}:443 HTTP/1.1\r\nHost: ${host}:443\r\nUser-Agent: SomeApp/1.0\r\n\r\n`)); s.once('data', (d) => { r(d.toString().split(' ')[1]); s.destroy(); }); });
  assert.equal(await ask('securepubads.g.doubleclick.net'), '403');
  assert.equal(await ask('api.example.com'), '200');
  assert.ok(world.tunnels.includes('api.example.com:443'));
  assert.equal(await ask('192.168.0.1'), '403');
  assert.equal(isBrowser('Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Electron/38 Safari/537.36'), false);
});

test('addresses that only look private still open', async () => {
  for (const host of ['fcbarcelona.example', 'fda.example', 'fe80s.example', '10.minutes.example']) {
    const page = await ctx.newPage();
    assert.equal((await page.goto(`https://${host}/`)).status(), 200, host);
    await page.close();
  }
});

test('odd pages: no charset in the header, cut short, empty redirect, base address, private referrer', async () => {
  const page = await ctx.newPage();
  await page.goto('https://news.example.com/nocharset');
  assert.equal(await page.textContent('#title'), 'বাংলা');
  await page.goto('https://news.example.com/cut');
  assert.equal(await page.textContent('#title'), 'বাংলা news é');
  await page.goto('https://news.example.com/emptygzip');
  assert.equal(page.url(), 'https://news.example.com/');
  world.log.length = 0;
  await page.goto('https://news.example.com/base');
  await page.waitForTimeout(900);
  assert.equal(await shown(page, '#late'), false);
  assert.ok(!world.log.some((l) => l.url.includes(core.secretPath)), 'nothing about the page goes elsewhere');
  await page.goto('https://news.example.com/private');
  await page.waitForTimeout(500);
  assert.deepEqual(await page.evaluate(() => window.loaded), ['cdn.example.com']);
});

test('a link through an ad company explains itself and can be opened', async () => {
  const page = await ctx.newPage();
  assert.equal((await page.goto('https://ad.doubleclick.net/click?id=1')).status(), 403);
  assert.match(await page.textContent('h1'), /ad or tracking/);
  await page.click('text=Open it anyway');
  await page.waitForURL('https://ad.doubleclick.net/click?id=1');
  assert.equal(await page.textContent('#title'), 'বাংলা news é');
  core.threatPasses.clear();
});

test('ordinary addresses are not taken for ads', () => {
  const page = 'https://www.youtube.com/watch?v=a';
  for (const [url, type] of [
    ['https://www.google.com/search?q=best+laptop+deals', 'main_frame'], ['https://www.example.com/ads/adserver/banner_ad.html', 'main_frame'],
    ['https://www.youtube.com/s/desktop/9d8f/jsbin/desktop_polymer.vflset/desktop_polymer.js', 'script'],
    ['https://www.youtube.com/s/desktop/9d8f/cssbin/www-main-desktop-watch-page-skeleton.css', 'stylesheet'],
    ['https://en.wikipedia.org/w/load.php?modules=codex&skin=vector-2022&x=de', 'stylesheet'], ['https://example.org/default/index.js', 'script'],
  ]) assert.equal(core.filters.match({ url, sourceUrl: type === 'main_frame' ? url : page, type }, core.config), null, url);
});

test('a broken userscript breaks nothing else', async () => {
  core.config.userscripts = [{ enabled: true, code: '// ==UserScript==\n// @match <all_urls>\n// ==/UserScript==\nlet = = 1' }, { enabled: true, code: '// ==UserScript==\n// @match <all_urls>\n// ==/UserScript==\ndocument.title="second"' }];
  const page = await ctx.newPage();
  await page.goto('https://news.example.com/');
  await page.waitForTimeout(700);
  assert.equal(await page.title(), 'second');
  assert.equal(await shown(page, '#late'), false);
});

test('live updates arrive as they happen', async () => {
  const page = await ctx.newPage();
  await page.goto('https://news.example.com/');
  const ms = await page.evaluate(() => new Promise((r) => { const t = performance.now(); const s = new EventSource('/live'); s.onmessage = (e) => { if (e.data === '2') { s.close(); r(performance.now() - t); } }; }));
  assert.ok(ms < 1500, `took ${ms} ms`);
});

test('a slow reader gets the whole answer through a tunnel', async () => {
  const net = require('node:net');
  const size = 30e6;
  const far = net.createServer((s) => { s.on('error', () => {}); s.end(Buffer.alloc(size, 1)); });
  await new Promise((r) => far.listen(0, '127.0.0.1', r));
  const front = net.createServer({ allowHalfOpen: true }, (s) => core.join(s, null, '127.0.0.1', far.address().port, null));
  await new Promise((r) => front.listen(0, '127.0.0.1', r));
  let got = 0;
  await new Promise((resolve) => {
    const s = net.connect(front.address().port, '127.0.0.1');
    s.on('data', (d) => { got += d.length; s.pause(); setTimeout(() => s.resume(), 1); });
    s.on('close', resolve);
  });
  far.close(); front.close();
  assert.ok(got >= size, `${got} of ${size}`);
});

test('listens on this computer only', () => {
  assert.equal(core.front.address().address, '127.0.0.1');
  assert.equal(core.inner.server.address().address, '127.0.0.1');
});

test('the internet still works if the filter dies', async () => {
  // Same PAC file, but nothing is listening on the port that it names.
  const pac = core.pac().replace(/:\d+; DIRECT/, ':9; DIRECT');
  const http = require('node:http');
  const site = http.createServer((q, s) => s.end('direct ok'));
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const b = await chromium.launch({ executablePath: exe, args: ['--no-sandbox', '--host-resolver-rules=MAP plain.example.com 127.0.0.1', `--proxy-pac-url=data:application/x-ns-proxy-autoconfig;base64,${Buffer.from(pac).toString('base64')}`] });
  const page = await b.newPage();
  await page.goto(`http://plain.example.com:${site.address().port}/`);
  assert.equal(await page.textContent('body'), 'direct ok');
  await b.close();
  site.close();
});
