'use strict';
// Installs the real installer on a real Windows computer and uses it like a person would.
// Only for a throwaway computer: it changes the proxy setting and the trusted certificates.
const { _electron, chromium } = require('playwright-core');
const { spawn, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
if (process.platform !== 'win32' || !process.env.CI) throw new Error('Only for a throwaway Windows computer');
const installer = path.resolve(process.argv[2]);
const folder = path.join(process.env.LOCALAPPDATA, 'Programs', 'adswatter');
const exe = path.join(folder, 'AdSwatter.exe');
const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
const OLD = 'http://old.example/old.pac';
fs.mkdirSync('results', { recursive: true });
const cmd = (file, ...a) => { const r = spawnSync(file, a, { encoding: 'utf8', timeout: 180000 }); return { code: r.status, out: (r.stdout || '') + (r.stderr || '') + (r.error || '') }; };
const pac = () => (/AutoConfigURL\s+REG_SZ\s+(\S+)/.exec(cmd('reg', 'query', KEY, '/v', 'AutoConfigURL').out) || [])[1] || null;
const certs = () => (cmd('certutil', '-user', '-store', 'Root').out.match(/CN=AdSwatter Personal Certificate/g) || []).length > 0;
const running = () => /AdSwatter\.exe/i.test(cmd('tasklist', '/fi', 'imagename eq AdSwatter.exe').out);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await wait(500); } return false; };
const kill = async () => { cmd('taskkill', '/f', '/im', 'AdSwatter.exe', '/t'); await wait(1500); };
let bad = 0;
async function step(name, f) {
  const t = Date.now();
  try { const note = await f(); console.log(`PASS ${name} (${Date.now() - t} ms)${note ? ': ' + note : ''}`); }
  catch (e) { bad++; console.log(`FAIL ${name}: ${e.message}`); try { await page.screenshot({ path: `results/fail-${bad}.png` }); } catch {} }
}
let app, page;
async function open() { app = await _electron.launch({ executablePath: exe, args: [] }); page = await app.firstWindow(); page.setDefaultTimeout(60000); page.on('pageerror', (e) => { bad++; console.log('FAIL window error', e.message); }); }
const still = (n, a) => page.evaluate(([x, y]) => window.still[x](y), [n, a]);

async function browse(channel, urls) {
  const b = await chromium.launch({ channel, headless: false });
  const plain = await chromium.launch({ channel, headless: false, args: ['--no-proxy-server'] });
  const notes = [];
  for (const u of urls) {
    const ctx = await b.newContext(); const p = await ctx.newPage(); const errors = [];
    p.on('pageerror', (e) => errors.push(e.message.slice(0, 80)));
    let direct = 0;
    const other = (async () => { try { const c = await plain.newContext(); const q = await c.newPage(); await q.goto(u, { waitUntil: 'domcontentloaded', timeout: 45000 }); await q.waitForTimeout(6000); direct = await q.evaluate(() => document.body.innerText.length); await q.screenshot({ path: `results/${channel}-${new URL(u).hostname}-direct.png` }); await c.close(); } catch {} })();
    try {
      const id = Math.max(0, ...(await still('recent', { after: 0 })).value.map((e) => e.id));
      const before = (await still('get')).value.stats.total;
      const r = await p.goto(u, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await p.waitForTimeout(6000);
      const sec = await r.securityDetails();
      await other;
      const after = (await still('get')).value.stats.total;
      const name = `${channel}-${new URL(u).hostname}`;
      await p.screenshot({ path: `results/${name}.png` });
      notes.push(`\n   ${u} ${r.status()} cert by "${sec?.issuer}" blocked ads ${after.ads - before.ads} trackers ${after.trackers - before.trackers}; title "${(await p.title()).slice(0, 60)}"; text ${(await p.evaluate(() => document.body.innerText.length))}, without the filter ${direct}; errors ${errors.length} ${errors[0] || ''}\n      blocked: ${[...new Set((await still('recent', { after: id })).value.filter((e) => e.action === 'blocked').map((e) => e.type + ' ' + e.url.replace(/^https?:\/\//, '').split('?')[0].slice(0, 70)))].join(' ; ').slice(0, 2500)}`);
    } catch (e) { notes.push(`\n   ${u} ERROR ${e.message.split('\n')[0]}`); }
    await other;
    await ctx.close();
  }
  await b.close();
  await plain.close();
  const failed = notes.filter((n) => / ERROR /.test(n)).length;
  assert.ok(failed <= 1, notes.join(''));
  assert.ok(notes.some((n) => /cert by "AdSwatter/.test(n)), 'not filtered:' + notes.join(''));
  return notes.join('');
}

(async () => {
  const clicker = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'yes.ps1')], { stdio: 'inherit' });
  cmd('reg', 'add', KEY, '/v', 'AutoConfigURL', '/t', 'REG_SZ', '/d', OLD, '/f');
  await step('installs', async () => { const r = cmd(installer, '/S'); assert.equal(r.code, 0, r.out); assert.ok(await until(() => fs.existsSync(exe))); });
  await step('names Sabbir as the developer', async () => {
    const about = cmd('powershell', '-NoProfile', '-Command', `$v = (Get-Item '${exe}').VersionInfo; $v.CompanyName + '|' + $v.LegalCopyright; (Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' | Where-Object DisplayName -like 'AdSwatter*').Publisher`).out.trim();
    assert.match(about, /^Sabbir\|.*2026 Sabbir\s+Sabbir$/, about);
    return about.replace(/\s+/g, ' ');
  });
  await step('changes nothing before the person agrees', async () => {
    await open();
    await page.waitForSelector('button:has-text("Turn on protection"):enabled', { timeout: 120000 });
    await page.screenshot({ path: 'results/setup.png' });
    assert.equal(pac(), OLD); assert.equal(certs(), false);
  });
  await step('turns on', async () => {
    await page.click('text=Turn on protection');
    await page.waitForSelector('text=Protection is on');
    assert.match(pac(), /^http:\/\/127\.0\.0\.1:\d+\/proxy\.pac$/); assert.equal(certs(), true);
    const s = (await still('get')).value;
    assert.equal(s.startup, true, 'starts with Windows');
    return `${s.status.rules} rules, failed lists ${JSON.stringify(s.status.failed)}`;
  });
  const SITES = ['https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'https://www.google.com/search?q=best+laptop+deals', 'https://www.bing.com/search?q=buy+shoes', 'https://www.prothomalo.com/', 'https://www.thedailystar.net/', 'https://www.bbc.com/news', 'https://www.cnn.com/', 'https://www.forbes.com/', 'https://www.facebook.com/', 'https://github.com/', 'https://www.fda.gov/', 'https://www.speedtest.net/', 'https://en.wikipedia.org/wiki/Ad_blocking', 'https://www.amazon.com/', 'https://www.reddit.com/r/programming/', 'https://www.daraz.com.bd/', 'https://www.linkedin.com/', 'https://stackoverflow.com/questions', 'https://www.espncricinfo.com/', 'http://neverssl.com/'];
  await step('real sites in Chrome', () => browse('chrome', SITES));
  await step('real sites in Edge', () => browse('msedge', SITES.slice(0, 5)));
  await step('ads show where the person wants them', async () => {
    const u = 'https://www.thedailystar.net/'; const notes = [];
    const visit = async (channel, patch) => {
      await still('change', { patch: { adSites: [], adBrowsers: [], ...patch } }); await wait(1500);
      const b = await chromium.launch({ channel, headless: false });
      try {
        const id = Math.max(0, ...(await still('recent', { after: 0 })).value.map((e) => e.id));
        const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
        await p.goto(u, { waitUntil: 'domcontentloaded', timeout: 45000 }); await wait(12000);
        const seen = (await still('recent', { after: id })).value;
        // Google's own helper frames may still have their measuring blocked: only the page itself counts.
        const n = (by) => seen.filter((e) => e.action === 'blocked' && e.by === by && e.site === new URL(u).hostname).length;
        const got = { ads: n('ads'), trackers: n('trackers'), adServers: seen.filter((e) => e.action === 'allowed' && /doubleclick|googlesyndication/.test(e.host)).length };
        const name = Object.entries(patch).map(([k, v]) => k + '-' + v).join('') || 'none';
        await p.screenshot({ path: `results/ads-${channel}-${name}.png` });
        notes.push(`${channel} ${name} ${JSON.stringify(got)}`, ...seen.filter((e) => e.action === 'blocked' && e.by === 'ads').map((e) => `  blocked ${e.type} ${e.url.slice(0, 90)} on ${e.site}`)); return got;
      } finally { await b.close(); }
    };
    const none = await visit('chrome', {}); const site = await visit('chrome', { adSites: ['thedailystar.net'] });
    const edge = await visit('msedge', { adBrowsers: ['edge'] }); const chrome = await visit('chrome', { adBrowsers: ['edge'] });
    await still('change', { patch: { adSites: [], adBrowsers: [] } });
    console.log('   ' + notes.join('\n   '));
    assert.ok(none.ads > 0 && none.adServers === 0, 'blocked at first');
    assert.ok(site.ads === 0 && site.adServers > 0 && site.trackers > 0, 'by site');
    assert.ok(edge.ads === 0 && edge.adServers > 0, 'by browser');
    assert.ok(chrome.ads > 0 && chrome.adServers === 0, 'not in the other browser');
  });
  await step('the button on a page shows and hides its ads', async () => {
    const b = await chromium.launch({ channel: 'chrome', headless: false }); const notes = [];
    try {
      // The second and third are strict about scripts and styles. None of them is signed in.
      for (const u of ['https://www.thedailystar.net/', 'https://www.facebook.com/', 'https://github.com/', 'https://www.youtube.com/']) {
        const p = await b.newPage({ viewport: { width: 1280, height: 900 } }); const name = new URL(u).hostname; const site = name.replace('www.', '');
        await p.goto(u, { waitUntil: 'domcontentloaded', timeout: 45000 }); await wait(5000);
        for (const want of [[site], []]) {
          await p.mouse.click(1240, 783); await wait(1500);
          await p.screenshot({ path: `results/button-${name}-${want.length ? 'before' : 'after'}.png` });
          await Promise.all([p.waitForEvent('load', { timeout: 60000 }).catch(() => {}), p.mouse.click(1150, 668)]); await wait(5000);
          assert.deepEqual((await still('get')).value.config.adSites, want, `${u} ${want.length ? 'on' : 'off'}`);
        }
        notes.push(name); await p.close();
      }
    } finally { await still('change', { patch: { adSites: [] } }); await b.close(); }
    return notes.join(', ');
  });
  await step('a bad certificate still gives the browser warning', async () => {
    const b = await chromium.launch({ channel: 'chrome', headless: false });
    const plain = await chromium.launch({ channel: 'chrome', headless: false, args: ['--no-proxy-server'] });
    try {
      const visit = async (browser, u) => { const p = await browser.newPage(); try { const r = await p.goto(u, { timeout: 45000 }); return r.status() === 502 && /Can't reach this site/.test(await p.innerText('body')) ? "AdSwatter's own page: can't reach it" : 'opened'; } catch (e) { return (/net::(\w+)/.exec(e.message) || [0, e.message.split('\n')[0]])[1]; } finally { await p.close(); } };
      let judged = 0;
      for (const u of ['https://self-signed.badssl.com/', 'https://expired.badssl.com/']) {
        // These test sites drop connections at times. Only a visit that the same browser can also make without the filter counts.
        for (let n = 0; n < 6; n++) {
          const ours = await visit(b, u); const direct = await visit(plain, u);
          console.log(`   ${u} ${ours}, without the filter ${direct}`);
          assert.notEqual(ours, 'opened', u);
          if (/ERR_CERT/.test(ours)) { judged++; break; }
          assert.ok(n < 5 || !/ERR_CERT/.test(direct), `${u} ${ours}, but ${direct} without the filter`);
          await wait(10000);
        }
      }
      assert.ok(judged >= 1, 'neither site could be reached');
      const p = await b.newPage(); await p.goto('https://incomplete-chain.badssl.com/').catch((e) => console.log('   incomplete chain:', e.message.split('\n')[0])); console.log('   incomplete chain page:', p.url());
    } finally { await b.close(); await plain.close(); }
  });
  await step('Firefox', async () => {
    const ff = 'C:\\Program Files\\Mozilla Firefox\\firefox.exe';
    if (!fs.existsSync(ff)) return 'not installed here';
    const id = Math.max(0, ...(await still('recent', { after: 0 })).value.map((e) => e.id));
    fs.mkdirSync('ffprofile', { recursive: true });
    const r = cmd(ff, '--headless', '--no-remote', '--profile', path.resolve('ffprofile'), '--screenshot', path.resolve('results/firefox.png'), 'https://www.thedailystar.net/');
    await wait(1500);
    const seen = (await still('recent', { after: id })).value;
    assert.ok(fs.existsSync('results/firefox.png'), r.out.slice(0, 300));
    return `${seen.filter((e) => e.type !== 'connection').length} requests filtered, ${seen.filter((e) => e.action === 'blocked').length} blocked`;
  });
  await step('Windows programs still connect', async () => {
    const r = cmd('powershell', '-NoProfile', '-Command', "(Invoke-WebRequest -UseBasicParsing https://www.microsoft.com/ -TimeoutSec 40).StatusCode");
    assert.match(r.out, /200/, r.out.slice(0, 300));
  });
  await step('every page opens', async () => { for (const n of ['Ad blocker', 'Tracking', 'Safe browsing', 'Family', 'Activity', 'Settings', 'Help', 'Protection']) { await page.click(`#rail button:has-text("${n}")`); await wait(900); await page.screenshot({ path: `results/app-${n.replace(' ', '-')}.png` }); } });
  await step('off gives the old setting back, on takes it again', async () => {
    await page.click('#shield'); await page.waitForSelector('text=Protection is off'); assert.equal(pac(), OLD);
    await page.click('#shield'); await page.waitForSelector('text=Protection is on'); assert.match(pac(), /127\.0\.0\.1/);
  });
  await step('survives being killed', async () => {
    await kill(); assert.match(pac(), /127\.0\.0\.1/);
    await open(); await page.waitForSelector('text=Protection is on'); assert.match(pac(), /127\.0\.0\.1/);
  });
  await step('quit gives the old setting back', async () => { await app.evaluate(({ app: a }) => a.quit()).catch(() => {}); assert.ok(await until(() => !running())); assert.equal(pac(), OLD); });
  await step('installing over a running copy keeps the settings', async () => {
    await open(); await page.waitForSelector('text=Protection is on');
    const r = cmd(installer, '/S'); assert.equal(r.code, 0, r.out);
    assert.ok(fs.existsSync(exe)); assert.equal(certs(), true, 'certificate kept');
    await kill(); await open(); await page.waitForSelector('text=Protection is on'); assert.match(pac(), /127\.0\.0\.1/);
  });
  await step('Undo removes both', async () => {
    await page.click('#rail button:has-text("Settings")'); await page.click('.page:last-child button:text-is("Undo")'); await page.click('#dialog button:has-text("Undo everything")');
    assert.ok(await until(() => !certs()), 'certificate gone'); assert.ok(await until(() => pac() === OLD), 'proxy ' + pac());
    await wait(4000); assert.ok(running(), 'opens again by itself'); await kill();
  });
  await step('sets up again, then uninstall removes everything while it runs', async () => {
    await open(); await page.waitForSelector('button:has-text("Turn on protection"):enabled', { timeout: 120000 });
    await page.click('text=Turn on protection'); await page.waitForSelector('text=Protection is on'); assert.equal(certs(), true);
    const un = fs.readdirSync(folder).find((f) => /^Uninstall.*\.exe$/.test(f));
    cmd(path.join(folder, un), '/S');
    assert.ok(await until(() => !fs.existsSync(exe), 60000), 'files gone');
    assert.equal(pac(), OLD); assert.equal(certs(), false, 'certificate gone');
    const run = cmd('reg', 'query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run').out;
    assert.ok(!/adswatter/i.test(run), run);
  });
  try { fs.copyFileSync(path.join(process.env.APPDATA, 'adswatter', 'log.txt'), 'results/app-log.txt'); console.log('--- app log\n' + fs.readFileSync('results/app-log.txt', 'utf8').slice(-6000)); } catch (e) { console.log('no app log', e.message); }
  try { console.log('--- Windows questions\n' + fs.readFileSync('results/dialogs.txt', 'utf8').slice(0, 3000)); } catch {}
  clicker.kill();
  console.log(bad ? `${bad} FAILED` : 'ALL PASSED');
  process.exit(bad ? 1 : 0);
})();
