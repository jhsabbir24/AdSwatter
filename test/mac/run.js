'use strict';
// Installs the real disk image on a real Mac and uses the app like a person would.
// Only for a throwaway computer: it changes the proxy setting and the trusted certificates.
const { _electron, chromium } = require('playwright-core');
const { spawn, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
if (process.platform !== 'darwin' || !process.env.CI) throw new Error('Only for a throwaway Mac');
const dmg = path.resolve(process.argv[2]);
const bundle = '/Applications/AdSwatter.app';
const exe = bundle + '/Contents/MacOS/AdSwatter';
const data = path.join(process.env.HOME, 'Library/Application Support/adswatter');
const pem = path.join(data, 'certificate.pem');
const OLD = 'http://old.example/old.pac';
fs.mkdirSync('results', { recursive: true });
const cmd = (file, ...a) => { const r = spawnSync(file, a, { encoding: 'utf8', timeout: 90000 }); return { code: r.status, out: (r.stdout || '') + (r.stderr || '') + (r.error || '') }; };
const ok = (...a) => { const r = cmd(...a); assert.equal(r.code, 0, a.join(' ') + ': ' + r.out); return r.out; };
const names = ok('networksetup', '-listallnetworkservices').split('\n').slice(1).filter((s) => s && !s.startsWith('*'));
const proxyOf = (name) => { const t = ok('networksetup', '-getautoproxyurl', name); return /Enabled: Yes/.test(t) ? /URL: (.*)/.exec(t)[1] : null; };
const proxies = () => names.map(proxyOf);
const oursEverywhere = () => proxies().every((p) => /^http:\/\/127\.0\.0\.1:\d+\/proxy\.pac$/.test(p || ''));
const oldEverywhere = () => { const p = proxies(); return p[0] === OLD && p.slice(1).every((x) => x === null); };
// Looks for the certificate's number in the settings: the readable list leaves out a certificate that is no longer in a keychain.
let sha = '';
const certs = () => { try { sha = new (require('node:crypto').X509Certificate)(fs.readFileSync(pem)).fingerprint.replace(/:/g, ''); } catch {} if (!sha) return false; cmd('security', 'trust-settings-export', '-d', '/tmp/trust.plist'); return fs.existsSync('/tmp/trust.plist') && fs.readFileSync('/tmp/trust.plist', 'latin1').includes(sha); };
const inLogin = () => cmd('security', 'find-certificate', '-c', 'AdSwatter Personal Certificate', process.env.HOME + '/Library/Keychains/login.keychain-db').code === 0;
const running = () => cmd('pgrep', '-f', exe).code === 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await wait(500); } return false; };
const kill = async () => { cmd('pkill', '-9', '-f', bundle); await wait(1500); };
const shot = (name) => cmd('screencapture', '-x', `results/${name}.png`);
let bad = 0;
const ONLY = process.env.ONLY && new RegExp(process.env.ONLY);
async function step(name, f) {
  if (ONLY && !ONLY.test(name)) return;
  const t = Date.now();
  try { const note = await f(); console.log(`PASS ${name} (${Date.now() - t} ms)${note ? ': ' + note : ''}`); }
  catch (e) { bad++; console.log(`FAIL ${name}: ${e.message}`); shot('fail-' + bad); }
}
let app, page;
async function open() { app = await _electron.launch({ executablePath: exe, args: [] }); page = await app.firstWindow(); page.setDefaultTimeout(60000); page.on('pageerror', (e) => { bad++; console.log('FAIL window error', e.message); }); }
const still = (n, a) => page.evaluate(([x, y]) => window.still[x](y), [n, a]);
const lastId = async () => Math.max(0, ...(await still('recent', { after: 0 })).value.map((e) => e.id));
const since = async (id) => { const all = (await still('recent', { after: id })).value; return { opened: all.filter((e) => e.type !== 'connection').length, blocked: all.filter((e) => e.action === 'blocked').length, all }; };

// Nobody is here to type a password into macOS's question. So once the question is on the screen, the
// certificate is trusted for the whole Mac with sudo instead, and the question is closed.
async function answer() {
  assert.ok(await until(() => cmd('pgrep', '-f', 'security add-trusted-cert').code === 0), 'macOS was not asked');
  await wait(2500); shot('question');
  ok('sudo', 'security', 'add-trusted-cert', '-d', '-r', 'trustRoot', '-p', 'ssl', '-k', '/Library/Keychains/System.keychain', pem);
  cmd('osascript', '-e', 'tell application "System Events" to key code 53'); // Escape, so that no question stays behind
  if (!await until(() => cmd('pgrep', '-f', 'security add-trusted-cert').code !== 0, 5000)) { console.log('   Escape did not close the question'); cmd('pkill', '-f', 'security add-trusted-cert'); }
}
// macOS wants a password for taking trust back, even from sudo. So the app is told that the trust is
// gone, and does the rest for real. Only "security remove-trusted-cert" itself stays untested.
const distrust = () => app.evaluate(({ app: a }) => { process.getBuiltinModule('module').createRequire(a.getAppPath() + '/src/main.js')('./mac/system').hasCert = () => false; });

async function chrome(urls) {
  const b = await chromium.launch({ channel: 'chrome', headless: false });
  const plain = await chromium.launch({ channel: 'chrome', headless: false, args: ['--no-proxy-server'] });
  const notes = await Promise.all([0, 1, 2].map(async (lane) => {
    const out = [];
    for (const u of urls.filter((_, i) => i % 3 === lane)) {
      const see = async (browser, file) => {
        const ctx = await browser.newContext(); const p = await ctx.newPage(); let errors = 0; p.on('pageerror', () => errors++);
        try {
          const r = await p.goto(u, { waitUntil: 'domcontentloaded', timeout: 40000 }); await p.waitForTimeout(5000);
          const sec = await r.securityDetails();
          await p.screenshot({ path: `results/${file}.png` });
          return `${r.status()} cert by "${sec?.issuer}", text ${await p.evaluate(() => document.body.innerText.length)}, errors ${errors}`;
        } catch (e) { return 'ERROR ' + e.message.split('\n')[0]; } finally { await ctx.close(); }
      };
      const host = new URL(u).hostname;
      const [ours, direct] = await Promise.all([see(b, 'chrome-' + host), see(plain, 'chrome-' + host + '-direct')]);
      out.push({ ours, direct, text: `\n   ${u}\n      with ${ours}\n      without ${direct}` });
    }
    return out;
  }));
  await b.close(); await plain.close();
  const all = notes.flat(); const text = all.map((n) => n.text).join('');
  assert.ok(all.filter((n) => /ERROR/.test(n.ours) && !/ERROR/.test(n.direct)).length <= 1, text);
  assert.ok(all.some((n) => /cert by "AdSwatter/.test(n.ours)), 'not filtered:' + text);
  return text;
}

(async () => {
  ok('networksetup', '-setautoproxyurl', names[0], OLD);
  console.log('connections', names, proxies());

  await step('installs, and the signature is whole', async () => {
    ok('hdiutil', 'attach', '-nobrowse', '-mountpoint', '/tmp/adswatter-dmg', dmg);
    assert.ok(fs.existsSync('/tmp/adswatter-dmg/Applications'));
    ok('ditto', '/tmp/adswatter-dmg/AdSwatter.app', bundle); ok('hdiutil', 'detach', '/tmp/adswatter-dmg');
    ok('codesign', '--verify', '--deep', '--strict', bundle);
    const plist = (k) => ok('/usr/libexec/PlistBuddy', '-c', 'Print ' + k, bundle + '/Contents/Info.plist').trim();
    return `${plist('CFBundleShortVersionString')}, needs macOS ${plist('LSMinimumSystemVersion')}, ${cmd('lipo', '-archs', exe).out.trim()}`;
  });
  await step('the package holds what the Mac needs and nothing else', async () => {
    const files = require('@electron/asar').listPackage(bundle + '/Contents/Resources/app.asar', { isPack: false }).filter((f) => !/^\/node_modules(\/|$)/.test(f));
    console.log('   ' + files.join(' '));
    for (const f of ['/package.json', '/THIRD-PARTY.txt', '/src/main.js', '/src/mac/system.js', '/src/mac/caller.js', '/src/core/client.bundle.js', '/build/menubar-onTemplate.png', '/build/menubar-onTemplate@2x.png', '/build/menubar-offTemplate.png', '/build/menubar-offTemplate@2x.png']) assert.ok(files.includes(f), 'missing ' + f);
    assert.deepEqual(files.filter((f) => /^\/(test|scripts|installer|results|dist|\.github|README)|^\/src\/win|\.pretend\.js$|client\.js$|tray-/.test(f)), []);
  });
  await step('changes nothing before the person agrees', async () => {
    await open();
    await page.waitForSelector('button:has-text("Turn on protection"):enabled', { timeout: 120000 });
    await wait(1500); shot('setup');
    assert.ok(oldEverywhere(), String(proxies())); assert.equal(certs(), false);
  });
  await step('turns on', async () => {
    await page.click('text=Turn on protection'); await answer();
    await page.waitForSelector('text=Protection is on');
    assert.ok(oursEverywhere(), String(proxies())); assert.equal(certs(), true); assert.equal(inLogin(), true);
    const s = (await still('get')).value;
    assert.equal(s.startup, true, 'opens at login');
    await wait(1000); shot('on');
    return `${s.status.rules} rules, failed lists ${JSON.stringify(s.status.failed)}`;
  });
  await step('real sites in Chrome', () => chrome(['https://www.prothomalo.com/', 'https://www.thedailystar.net/', 'https://www.bbc.com/news', 'https://www.cnn.com/', 'https://www.forbes.com/', 'https://github.com/', 'https://en.wikipedia.org/wiki/Ad_blocking', 'https://www.speedtest.net/', 'https://www.daraz.com.bd/', 'https://stackoverflow.com/questions', 'https://www.espncricinfo.com/', 'https://www.fda.gov/']));
  await step('Safari', async () => {
    const id = await lastId();
    for (const u of ['https://www.thedailystar.net/', 'https://www.bbc.com/news']) { ok('open', '-a', 'Safari', u); await wait(12000); shot('safari-' + new URL(u).hostname); }
    const s = await since(id);
    cmd('pkill', '-x', 'Safari');
    assert.ok(s.opened > 20, `only ${s.opened} requests were filtered; ${JSON.stringify(s.all.slice(0, 5))}`);
    return `${s.opened} requests filtered, ${s.blocked} blocked`;
  });
  await step('Safari with its ads switched on, and Mail-like apps left alone', async () => {
    await still('change', { patch: { adBrowsers: ['safari'] } });
    let id = await lastId(); ok('open', '-a', 'Safari', 'https://www.thedailystar.net/'); await wait(12000); shot('safari-ads-on');
    const s = await since(id); cmd('pkill', '-x', 'Safari'); await still('change', { patch: { adBrowsers: [] } });
    assert.ok(s.opened > 20, `only ${s.opened} filtered`); assert.equal(s.all.filter((e) => e.action === 'blocked' && e.by === 'ads' && e.type !== 'connection').length, 0, 'ads still blocked');
    // A small app with a web view uses the same macOS helper as Safari.
    fs.writeFileSync('/tmp/view.swift', 'import WebKit\nimport AppKit\nlet a = NSApplication.shared\nlet w = WKWebView(frame: .init(x: 0, y: 0, width: 400, height: 400))\nw.load(URLRequest(url: URL(string: "https://www.example.org/")!))\nDispatchQueue.main.asyncAfter(deadline: .now() + 12) { print("title", w.title ?? "none"); exit(0) }\na.run()\n');
    id = await lastId(); const out = cmd('swift', '/tmp/view.swift').out; const v = await since(id);
    assert.match(out, /title Example/, out.slice(0, 300)); assert.equal(v.all.filter((e) => /example\.org/.test(e.host) && e.type !== 'connection').length, 0, 'the app was opened too');
    return `${s.opened} requests, ${s.blocked} trackers blocked`;
  });
  await step('the button on a page works in Safari', async () => {
    ok('sudo', 'safaridriver', '--enable');
    const driver = spawn('safaridriver', ['-p', '4455'], { stdio: 'ignore' });
    const call = async (method, where, body) => { const r = await fetch('http://127.0.0.1:4455' + where, { method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(45000) }); const { value } = await r.json(); if (!r.ok) throw new Error(where + ' ' + value.message); return value; };
    let at;
    try {
      assert.ok(await until(() => fetch('http://127.0.0.1:4455/status').then(() => true, () => false), 15000), 'safaridriver');
      at = '/session/' + (await call('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } })).sessionId;
      const picture = async (name) => fs.writeFileSync(`results/safari-button-${name}.png`, Buffer.from(await call('GET', at + '/screenshot'), 'base64'));
      const click = async (x, y) => { await call('POST', at + '/actions', { actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', duration: 100, x: Math.round(x), y: Math.round(y) }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }] }); await wait(1200); };
      const sites = async () => (await still('get')).value.config.adSites.join();
      await call('POST', at + '/url', { url: 'https://en.wikipedia.org/wiki/Ad_blocking' }); await wait(3000);
      const [w, high] = await call('POST', at + '/execute/sync', { script: 'return [document.documentElement.clientWidth, innerHeight]', args: [] });
      const flip = async (name) => { await click(w - 18, high - 117); await picture(name); await click(w - 204, high - 96 - 133); await wait(4000); };
      await flip('open'); assert.match(await sites(), /wikipedia/, 'ads were not switched on');
      await flip('on'); assert.equal(await sites(), '', 'ads were not switched off again');
    } finally { if (at) await call('DELETE', at).catch(() => {}); driver.kill(); await still('change', { patch: { adSites: [] } }); cmd('pkill', '-x', 'Safari'); }
  });
  await step('Firefox', async () => {
    const ff = '/Applications/Firefox.app/Contents/MacOS/firefox';
    if (!fs.existsSync(ff)) return 'not installed here';
    const id = await lastId(); fs.mkdirSync('ffprofile', { recursive: true });
    const r = cmd(ff, '--headless', '--no-remote', '--profile', path.resolve('ffprofile'), '--screenshot', path.resolve('results/firefox.png'), 'https://www.thedailystar.net/');
    await wait(1500); const s = await since(id);
    assert.ok(fs.existsSync('results/firefox.png'), r.out.slice(0, 300)); assert.ok(s.opened > 20, `only ${s.opened} filtered`);
    return `${s.opened} requests filtered, ${s.blocked} blocked`;
  });
  await step('Mac programs still connect', async () => {
    fs.writeFileSync('/tmp/get.swift', 'import Foundation\nlet s = DispatchSemaphore(value: 0)\nURLSession.shared.dataTask(with: URL(string: "https://www.apple.com/")!) { _, r, e in print((r as? HTTPURLResponse)?.statusCode ?? 0, e?.localizedDescription ?? ""); s.signal() }.resume()\ns.wait()\n');
    assert.match(cmd('swift', '/tmp/get.swift').out, /200/);
  });
  await step('a bad certificate still gives the browser warning', async () => {
    const b = await chromium.launch({ channel: 'chrome', headless: false }); const plain = await chromium.launch({ channel: 'chrome', headless: false, args: ['--no-proxy-server'] });
    const visit = async (x) => { const p = await x.newPage(); try { const r = await p.goto('https://expired.badssl.com/', { timeout: 30000 }); return 'opened ' + r.status(); } catch (e) { return (/net::(\w+)/.exec(e.message) || [0, 'timeout'])[1]; } finally { await p.close(); } };
    try {
      for (let n = 0; n < 4; n++) { const [ours, direct] = [await visit(b), await visit(plain)]; assert.notEqual(ours, 'opened 200'); if (/ERR_CERT/.test(ours)) return ours; if (n === 3) { assert.ok(!/ERR_CERT/.test(direct), `${ours}, without ${direct}`); return 'the test site did not answer'; } await wait(4000); }
    } finally { await b.close(); await plain.close(); }
  });
  await step('every page opens', async () => { for (const n of ['Ad blocker', 'Tracking', 'Safe browsing', 'Family', 'Activity', 'Settings', 'Help', 'Protection']) { await page.click(`#rail button:has-text("${n}")`); await wait(600); await page.screenshot({ path: `results/app-${n.replace(' ', '-')}.png` }); } });
  await step('closing the window keeps it running', async () => { await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); await wait(1500); assert.ok(running()); assert.ok(oursEverywhere()); shot('menu-bar'); cmd('open', bundle); await wait(1500); assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), true, 'opens again from the Dock or Finder'); });
  await step('off gives the old setting back, on takes it again', async () => {
    await page.click('#shield'); await page.waitForSelector('text=Protection is off'); assert.ok(await until(oldEverywhere, 8000), String(proxies()));
    await page.click('#shield'); await page.waitForSelector('text=Protection is on'); assert.ok(await until(oursEverywhere, 8000), String(proxies()));
  });
  await step('survives being killed', async () => { await kill(); assert.ok(oursEverywhere()); assert.match(cmd('curl', '-sI', 'https://www.apple.com/').out, /200/); await open(); await page.waitForSelector('text=Protection is on'); assert.ok(oursEverywhere()); });
  await step('quit gives the old setting back at once', async () => { await app.evaluate(({ app: a }) => a.quit()).catch(() => {}); assert.ok(await until(() => !running(), 15000), 'still running'); assert.ok(oldEverywhere(), String(proxies())); });
  await step('an update keeps the settings and asks for nothing', async () => {
    // A different signature, as in the next version.
    ok('/usr/libexec/PlistBuddy', '-c', 'Set CFBundleVersion 9.9.9', bundle + '/Contents/Info.plist'); ok('codesign', '--force', '--deep', '-s', '-', bundle);
    await open(); await page.waitForSelector('text=Protection is on'); assert.ok(await until(oursEverywhere, 15000)); assert.equal(certs(), true);
  });
  await step('Undo removes both', async () => {
    await distrust();
    await page.click('#rail button:has-text("Settings")'); await page.click('.page:last-child button:text-is("Undo")'); await page.click('#dialog button:has-text("Undo everything")');
    assert.ok(await until(oldEverywhere), 'proxy ' + proxies()); assert.ok(await until(() => !inLogin(), 8000), 'left in the keychain');
    await wait(4000); assert.ok(running(), 'opens again by itself'); await kill();
  });
  await step('sets up again, then Remove takes everything away', async () => {
    await open(); await page.waitForSelector('button:has-text("Turn on protection"):enabled', { timeout: 120000 });
    await page.click('text=Turn on protection'); await answer(); await page.waitForSelector('text=Protection is on'); assert.equal(certs(), true); await distrust();
    await page.click('#rail button:has-text("Settings")'); await page.click('.page:last-child button:text-is("Remove")'); await page.click('#dialog button:has-text("Remove AdSwatter")');
    assert.ok(await until(() => !fs.existsSync(bundle), 40000), 'app gone'); assert.ok(await until(() => !running(), 10000), 'closed'); assert.ok(await until(() => !fs.existsSync(data), 10000), 'settings gone'); await until(() => !running(), 10000);
    assert.ok(oldEverywhere(), String(proxies())); assert.equal(inLogin(), false); assert.notEqual(cmd('security', 'find-generic-password', '-a', 'AdSwatter', '-s', 'AdSwatter certificate key').code, 0, 'lock gone');
  });
  for (const f of [path.join(data, 'log.txt'), ...cmd('sh', '-c', 'ls -d ~/.Trash/adswatter*/log.txt').out.split('\n')]) if (fs.existsSync(f)) console.log('--- app log\n' + fs.readFileSync(f, 'utf8').slice(-5000));
  console.log(bad ? `${bad} FAILED` : 'ALL PASSED');
  process.exit(bad ? 1 : 0);
})();
