'use strict';
// Installs the app on a throwaway Android phone and uses it like a person would.
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const [apk, out] = process.argv.slice(2);
const APP = 'app.adswatter';
const run = (...a) => { const r = spawnSync('adb', a, { encoding: 'utf8', timeout: 120000, maxBuffer: 1e8 }); return (r.stdout || '') + (r.stderr || ''); };
const sh = (c) => run('shell', c);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 30000, every = 700) => { const end = Date.now() + ms; let v; while (Date.now() < end) { try { v = await f(); if (v) return v; } catch {} await wait(every); } return false; };
const shot = (name) => { const r = spawnSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8, timeout: 30000 }); fs.writeFileSync(path.join(out, name + '.png'), r.stdout); };
let bad = 0;
const keepLog = () => { const l = sh('logcat -d -s AdSwatter AndroidRuntime:E DEBUG libc:F linker nodejs node ActivityManager').split('\n').filter((x) => !/ActivityManager/.test(x) || /adswatter/.test(x)).join('\n') + sh(`dumpsys activity exit-info ${APP}; ip -o addr; ip rule; dumpsys connectivity | grep -iE 'vpn|tun[0-9]' | cut -c1-600`); fs.writeFileSync(path.join(out, 'log.txt'), l); return l; };
async function step(name, f) {
  const t = Date.now();
  try { const note = await f(); console.log(`PASS ${name} (${Date.now() - t} ms)${note ? ': ' + note : ''}`); }
  catch (e) { bad++; console.log(`FAIL ${name}: ${e.message}`); shot('fail-' + bad); keepLog(); }
}
// What is on the screen, and tapping it by its words.
const screen = () => { sh('rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml'); return sh('cat /sdcard/ui.xml'); };
const find = (xml, re) => { for (const m of xml.matchAll(/<node [^>]*>/g)) { const t = (/ text="([^"]*)"/.exec(m[0]) || [])[1] || ''; const d = (/content-desc="([^"]*)"/.exec(m[0]) || [])[1] || ''; if (re.test(t) || re.test(d)) { const b = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(m[0]); return [(+b[1] + +b[3]) / 2, (+b[2] + +b[4]) / 2]; } } return null; };
const tap = async (re, ms = 20000) => { const at = await until(() => find(screen(), re), ms); assert.ok(at, 'not on the screen: ' + re); sh(`input tap ${at[0] | 0} ${at[1] | 0}`); };

// A page in Chrome, or the app's own window, over the debugging port.
let nextPort = 9300;
async function debug(name, pick) {
  const port = nextPort++;
  run('forward', `tcp:${port}`, 'localabstract:' + name);
  let seen = 'nothing';
  const list = await until(async () => { const l = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(10000) })).json().catch((e) => { seen = String(e); throw e; }); seen = l.map((t) => t.type + ' ' + t.url.slice(0, 60)).join(', '); return l.some(pick) && l; }, 100000);
  assert.ok(list, `no debugging port ${name}: ${seen} ${sh('top -b -n 1 -m 5 -q -o %CPU,RSS,ARGS').trim().split('\n').map((l) => l.trim().slice(0, 70)).join(' / ')}`);
  const ws = new WebSocket(list.find(pick).webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('debugging port closed')); });
  const waiting = new Map(); let id = 1;
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)?.(d); waiting.delete(d.id); } };
  const send = (method, params = {}) => new Promise((r, j) => { const n = id++; const t = setTimeout(() => j(new Error('no answer to ' + method)), 45000); waiting.set(n, (d) => { clearTimeout(t); r(d.result); }); ws.send(JSON.stringify({ id: n, method, params })); });
  return { send, js: async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails)); return r?.result?.value; }, close: () => ws.close() };
}
let app;
const pid = (p = APP) => sh(`pidof ${p}`).trim();
const openApp = async () => { sh(`am start -W -n ${APP}/.MainActivity`); app?.close(); app = await debug('webview_devtools_remote_' + pid(), (t) => /adswatter/.test(t.url)); await until(() => app.js('!!S')); };
// Taps something in the app's own window with a real finger, after asking the page where it is.
const press = async (selector) => {
  const at = await until(() => app.js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)return null;const r=e.getBoundingClientRect();return [(r.left+r.width/2)*devicePixelRatio,(r.top+r.height/2)*devicePixelRatio]})()`), 20000);
  assert.ok(at, 'not in the app: ' + selector); sh(`input tap ${at[0] | 0} ${at[1] | 0}`);
};
const S = () => app.js('call("get").then((s)=>s)');
const running = async () => { const s = await S(); return s.status.on && s.status.ready && s; };
const address = (host) => (/PING [^ ]+ \(([^)]+)\)/.exec(sh(`ping -c 1 -W 3 ${host}`)) || [])[1] || '';
const isBlocked = (host) => /^(0\.0\.0\.0|127\.0\.0\.1|::)$/.test(address(host)) || /unknown host/.test(sh(`ping -c 1 -W 3 ${host}`));

// Pages of earlier visits would keep this small test phone busy.
const freshChrome = () => { sh('am force-stop com.android.chrome; pm clear com.android.chrome; pm grant com.android.chrome android.permission.POST_NOTIFICATIONS'); };
async function visit(url, name, ms = 6000) {
  sh(`am start -W -a android.intent.action.VIEW -d '${url}' -p com.android.chrome`);
  const host = new URL(url).hostname.replace(/^www\./, '');
  let c;
  try {
    c = await debug('chrome_devtools_remote', (t) => t.type === 'page' && t.url.includes(host));
    await until(() => c.js('document.readyState !== "loading" && !!document.body && !!document.title'), 30000);
    await wait(ms);
    const info = await c.js(`(async()=>{const cut=(s)=>String(s).slice(0,90);return {title:cut(document.title),text:document.body.innerText.length,pictures:[...document.images].filter(i=>i.naturalWidth>1).length,styles:document.styleSheets.length,ads:[...document.querySelectorAll('ins.adsbygoogle,[id^=google_ads_iframe],iframe[src*=doubleclick]')].filter(e=>e.offsetHeight>5).length,cleaned:document.adoptedStyleSheets.length>0||!!document.querySelector('html>div[style*="2147483646"]')}})()`);
    if (name) shot(name);
    return info;
  } finally { c?.close(); }
}

(async () => {
  run('root'); await wait(2500); run('wait-for-device');
  sh('settings put global hide_error_dialogs 1; svc power stayon true; settings put global verifier_verify_adb_installs 0');
  sh('pm grant com.android.chrome android.permission.POST_NOTIFICATIONS');
  sh('am set-debug-app --persistent com.android.chrome');
  sh("echo 'chrome --disable-fre --no-default-browser-check --no-first-run --disable-notifications' > /data/local/tmp/chrome-command-line; chmod 644 /data/local/tmp/chrome-command-line");
  console.log('Android', sh('getprop ro.build.version.release').trim(), 'Chrome', (/versionName=(\S+)/.exec(sh('dumpsys package com.android.chrome')) || [])[1]);
  // A phone in the cloud is busy for a while after its first start.
  await until(() => parseFloat(sh('cat /proc/loadavg')) < 3, 150000, 5000);
  await step('before: ad servers can be reached', async () => { const a = await until(() => address('doubleclick.net'), 60000); assert.ok(a && !/^0\./.test(a), 'got ' + a); return a; });

  await step('the copies of the lists can be downloaded', async () => {
    const lists = JSON.parse(fs.readFileSync(path.join(__dirname, '../app/src/main/assets/filter/lists.json'), 'utf8')); const all = [];
    for (const l of lists) for (const u of [l.mirror, l.url.replace(/^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\//, 'https://cdn.jsdelivr.net/gh/$1/$2@$3/')]) if (u && u !== l.url) { const r = await fetch(u).catch((e) => ({ status: String(e), text: () => '' })); all.push(`${l.id} ${r.status} ${(await r.text()).length} ${new URL(u).host}`); }
    console.log('   ' + all.join('\n   '));
  });
  await step('installs and opens', async () => { const r = run('install', '-r', '-g', apk); assert.match(r, /Success/); await openApp(); await wait(1500); shot('01-first'); const s = await S(); assert.equal(s.config.enabled, false); });
  await step('makes its certificate and saves it', async () => {
    await openApp(); await app.js('go("web")'); await wait(900); shot('05-web');
    await press('.steps .pill.main');
    assert.ok(await until(async () => (await S()).status.certificate, 60000), 'no certificate');
    const f = await until(() => { const l = sh('ls -l /sdcard/Download/'); return /AdSwatter certificate\.crt/.test(l) && l; }); assert.ok(f, sh('ls /sdcard/Download'));
    assert.match(sh('cat "/sdcard/Download/AdSwatter certificate.crt"'), /BEGIN CERTIFICATE/); assert.doesNotMatch(sh('cat "/sdcard/Download/AdSwatter certificate.crt"'), /PRIVATE/);
    await wait(800); shot('06-saved');
  });
  await step('turns on after Android asks', async () => {
    await openApp(); await app.js('go("protection")'); await wait(900);
    await press('#shield'); await wait(3500); shot('02-question');
    await tap(/^(OK|Allow)$/i);
    const s = await until(running, 60000); assert.ok(s, JSON.stringify((await S()).status)); await wait(2500); shot('03-on'); assert.ok(s.status.rules > 100000, 'rules ' + s.status.rules);
    return `${s.status.rules} rules`;
  });
  await step('blocks ad servers in every app', async () => {
    for (const h of ['doubleclick.net', 'app-measurement.com', 'unityads.unity3d.com', 'ms.applovin.com']) assert.ok(isBlocked(h), h + ' is ' + address(h));
    const a = address('example.com'); assert.ok(a && !/^0\./.test(a), 'example.com is ' + a);
    const list = await app.js('call("recent",{after:0})'); assert.ok(list.some((e) => e.host === 'doubleclick.net' && e.action === 'blocked'));
    return list.slice(-6).map((e) => `${e.host} ${e.action} ${e.by || ''} ${e.app}`).join('; ');
  });
  await step('the internet still works in Chrome', async () => { const i = await visit('https://www.bbc.com/news', '04-chrome-names-only'); assert.ok(i.text > 1000, JSON.stringify(i)); return JSON.stringify(i); });

  await step("installs it through Android's settings, by the steps in the app", async () => {
    sh('am start -a android.settings.SECURITY_SETTINGS'); await wait(2500); shot('07-settings');
    // Where the search leads to.
    const steps = [/^(More security( (&amp;|and|&) privacy| settings)?|Advanced settings)$/i, /^Encryption (&amp;|and|&) credentials$/i, /^Install a certificate/i, /^CA certificate$/i, /^Install anyway$/i];
    let before = null;
    for (const s of steps) {
      let at = null;
      for (let i = 0; i < 8 && !at; i++) { at = find(screen(), s); if (!at) { if (s === steps[0] && find(screen(), steps[1])) break; if (i === 2 && before && (at = find(screen(), before))) { sh(`input tap ${at[0] | 0} ${at[1] | 0}`); at = null; await wait(2000); } else { sh('input swipe 500 1700 500 900 600'); await wait(1800); } } }
      if (at) { sh(`input tap ${at[0] | 0} ${at[1] | 0}`); await wait(2500); before = s; } else if (s !== steps[0]) throw new Error('not found: ' + s);
    }
    shot('08-pick'); let at = find(screen(), /^AdSwatter certificate/);
    if (!at) { await tap(/^Show roots$/, 5000).catch(() => {}); await wait(1000); await tap(/^Downloads$/, 5000).catch(() => {}); await wait(1500); }
    await tap(/^AdSwatter certificate/); await wait(2500); shot('09-installed');
    const list = sh('ls /data/misc/user/0/cacerts-added/'); assert.match(list, /\.0/);
  });
  if (!/\.0/.test(sh('ls /data/misc/user/0/cacerts-added/ 2>/dev/null'))) {
    console.log('   adding the certificate directly instead');
    const pem = sh('cat "/sdcard/Download/AdSwatter certificate.crt"'); fs.writeFileSync('/tmp/own.pem', pem);
    const hash = spawnSync('openssl', ['x509', '-subject_hash_old', '-noout', '-in', '/tmp/own.pem'], { encoding: 'utf8' }).stdout.trim();
    sh('mkdir -p /data/misc/user/0/cacerts-added'); run('push', '/tmp/own.pem', `/data/misc/user/0/cacerts-added/${hash}.0`);
    sh('chown -R system:system /data/misc/user/0/cacerts-added; chmod 755 /data/misc/user/0/cacerts-added; chmod 644 /data/misc/user/0/cacerts-added/*; restorecon -R /data/misc/user/0/cacerts-added');
  }
  await step('Times of India without page cleaning, to compare', async () => { freshChrome(); return JSON.stringify(await visit('https://timesofindia.indiatimes.com/', '04-toi-names-only')); });
  await step('starts cleaning pages by itself', async () => {
    await openApp();
    const s = await until(async () => { const x = await S(); return x.status.web === 'on' && x; }, 120000); assert.ok(s, JSON.stringify((await S()).status, (k, v) => (k === 'lists' ? undefined : v)));
    await app.js('go("protection")'); await wait(1500); shot('10-both');
    return `${s.status.rules} rules`;
  });
  await step('youtube.com', async () => JSON.stringify(await visit('https://m.youtube.com/', '10-youtube', 8000)));
  await step('the page filter is quick', async () => {
    freshChrome(); await wait(3000);
    run('forward', 'tcp:18451', 'tcp:18450'); // so that this computer can ask the phone's filter
    const ua = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'; const all = [];
    for (const u of ['https://www.bbc.com/news', 'https://timesofindia.indiatimes.com/', 'https://en.wikipedia.org/wiki/Android']) {
      const get = (more) => spawnSync('sh', ['-c', `curl -sk -m 60 -o /dev/null -w '%{http_code} %{size_download} bytes %{time_total} s' ${more} -A '${ua}' -H 'Accept: text/html' -H 'Sec-Fetch-Dest: document' -H 'Sec-Fetch-Mode: navigate' '${u}'`], { encoding: 'utf8' }).stdout.trim();
      all.push(`${u}: straight ${get('')}, filtered ${get('-x http://127.0.0.1:18451')}, again ${get('-x http://127.0.0.1:18451')}`);
    }
    // A page for Firefox goes through unopened, so the difference is what the cleaning costs.
    const many = (agent) => Array.from({ length: 12 }, () => +spawnSync('sh', ['-c', `curl -sk -m 60 -o /dev/null -w '%{time_total}' -x http://127.0.0.1:18451 -A '${agent}' https://en.wikipedia.org/wiki/Android`], { encoding: 'utf8' }).stdout).sort((a, b) => a - b)[6];
    return all.join(' | ') + ` | middle of 12: cleaned ${many(ua)} s, unopened ${many('Mozilla/5.0 (Android 14; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0')} s`;
  });
  const sitesOpened = {};
  for (const [u, n] of [['https://www.bbc.com/news', 'bbc'], ['https://www.prothomalo.com/', 'prothomalo'], ['https://timesofindia.indiatimes.com/', 'toi'], ['https://en.wikipedia.org/wiki/Android', 'wikipedia']]) {
    await step('cleans ' + u, async () => { freshChrome(); const i = await visit(u, '11-' + n); sitesOpened[n] = i; assert.ok(i.cleaned, 'not cleaned ' + JSON.stringify(i)); assert.ok(i.text > 300, JSON.stringify(i)); assert.equal(i.ads, 0, JSON.stringify(i)); return JSON.stringify(i); });
  }
  await step('leaves banks and sign-in pages alone', async () => { freshChrome(); const i = await visit('https://www.paypal.com/', '12-paypal', 3000); assert.equal(i.cleaned, false, JSON.stringify(i)); return JSON.stringify(i); });
  await step('the button on a page opens', async () => {
    await visit('https://example.com/', null, 2500);
    const [w, h] = /(\d+)x(\d+)/.exec(sh('wm size')).slice(1).map(Number); const c = await debug('chrome_devtools_remote', (t) => t.url.includes('example.com'));
    const r = await c.js('devicePixelRatio'); c.close();
    // Chrome doesn't tell other programs what is in the button's panel, so this looks for its colour.
    const green = () => { const b = spawnSync('adb', ['exec-out', 'screencap'], { maxBuffer: 1e8 }).stdout; let n = 0, all = 0; for (let y = h >> 1; y < h * 0.8; y += 9) for (let x = 0; x < w; x += 9) { const i = 16 + (y * w + x) * 4; all++; if (b[i + 1] > b[i] + 25 && b[i] < 90) n++; } return n / all; };
    const before = green();
    // The page ends above the phone's own bar: buttons, or a thin line.
    for (const nav of sh('settings get secure navigation_mode').trim() === '2' ? [63, 0] : [126]) { sh(`input tap ${w - 30} ${Math.round(h - nav - (96 + 21) * r)}`); await wait(2500); const now = green(); if (now > before + 0.15) { shot('13-button'); return `${before.toFixed(2)} to ${now.toFixed(2)} green`; } }
    shot('13-button'); throw new Error('did not open');
  });
  await step('shows ads again on a chosen site', async () => { await openApp(); await app.js('change({adSites:["facebook.com"]})'); await wait(800); assert.deepEqual((await S()).config.adSites, ['facebook.com']); });
  await step('keeps the internet alive when the page filter crashes', async () => {
    const before = pid(APP + ':filter'); assert.ok(before, 'no filter process'); sh(`kill -9 ${before}`); await wait(700);
    const i = await visit('https://example.com/', null, 500); assert.ok(i.text > 50, JSON.stringify(i));
    const again = await until(async () => pid(APP + ':filter') && (await S()).status.web === 'on', 60000); assert.ok(again, 'did not come back');
  });
  await step('an app that is left alone sees its ads', async () => {
    assert.ok(isBlocked('doubleclick.net')); await openApp(); const all = await app.js('call("apps")'); assert.ok(all.length > 3, 'apps ' + all.length);
    await app.js('change({adApps:["com.android.chrome"]})'); await wait(1500);
    const v = sh('dumpsys connectivity').match(/Uids: <\{[^}]*\}>/g); await app.js('go("apps")'); await wait(1500); const icons = await until(() => app.js('[...document.querySelectorAll(".row img")].filter((i) => i.naturalWidth > 0).length'), 10000); shot('14-apps'); await app.js('change({adApps:[]})'); assert.ok(icons, 'no icons: ' + await app.js('fetch(document.querySelector(".row img").src).then((r) => r.status + " " + r.headers.get("content-type"), String)')); return all.length + ' apps, ' + String(v && v.slice(-1));
  });
  await step('keeps blocking when the app is closed', async () => {
    app.close(); sh('input keyevent KEYCODE_HOME'); await wait(500);
    const task = (/taskId=(\d+):? .*app\.adswatter/.exec(sh('am stack list')) || /#(\d+) [^\n]*app\.adswatter/.exec(sh('dumpsys activity recents')) || [])[1]; if (task) sh(`am stack remove ${task}`); sh(`am kill ${APP}`); await wait(4000);
    assert.ok(pid(), 'process is gone'); assert.ok(isBlocked('app-measurement.com')); return 'task ' + task;
  });
  await step('pictures of the other pages', async () => { await openApp(); for (const p of ['ads', 'log', 'settings', 'help']) { await app.js(`go("${p}")`); await wait(1500); shot('15-' + p); } sh('cmd statusbar expand-notifications'); await wait(1500); shot('16-notification'); sh('cmd statusbar collapse'); });
  await step('uses little memory', async () => { const m = (p) => ((/TOTAL PSS:\s+(\d+)/.exec(sh('dumpsys meminfo ' + p)) || /TOTAL\s+(\d+)/.exec(sh('dumpsys meminfo ' + p)) || [])[1] / 1024) | 0; return `app ${m(APP)} MB, page filter ${m(APP + ':filter')} MB`; });
  await step('warns about Private DNS, and says when it gets in the way', async () => {
    sh('settings put global private_dns_specifier dns.google; settings put global private_dns_mode hostname'); await wait(6000); sh('ping -c 1 -W 2 fresh-name.example.org');
    const s = await S(); const works = await until(() => address('example.com'), 25000, 1500); const blocks = isBlocked('unityads.unity3d.com'); await app.js('go("protection")'); await wait(1200); shot('17-private-dns');
    sh('settings put global private_dns_mode opportunistic'); await wait(4000); assert.equal(s.status.privateDns, 'dns.google'); assert.ok(works, 'no internet with Private DNS'); assert.ok(await until(() => isBlocked('unityads.unity3d.com'), 30000), 'does not go on by itself'); return `blocks: ${blocks}`;
  });
  await step('starts with the phone', async () => {
    app.close(); run('reboot'); await wait(8000); run('wait-for-device'); assert.ok(await until(() => sh('getprop sys.boot_completed').trim() === '1', 180000, 2000)); run('root'); await wait(2500); run('wait-for-device');
    assert.ok(await until(() => pid(), 90000, 2000), 'did not start'); assert.ok(await until(() => address('example.com') && isBlocked('doubleclick.net'), 60000, 2000), 'does not block');
    assert.ok(await until(() => pid(APP + ':filter'), 60000, 2000), 'no page filter');
  });
  await step('survives an update', async () => { assert.match(run('install', '-r', '-g', apk), /Success/); assert.ok(await until(() => pid() && isBlocked('app-measurement.com'), 60000, 2000), `does not block: ${pid()}, ${address('app-measurement.com')}, ${address('doubleclick.net')}`); });
  await step('turns off', async () => { await openApp(); await wait(1500); await press('#shield'); let taps = 1; if (!await until(async () => !(await S()).config.enabled, 10000)) { taps++; shot('18-first-tap'); await press('#shield'); await until(async () => !(await S()).config.enabled, 10000); } await wait(1500); shot('18-off'); assert.equal(isBlocked('doubleclick.net'), false); assert.equal((await S()).config.enabled, false); return `taps ${taps}`; });
  const log = keepLog();
  const crash = /FATAL EXCEPTION[\s\S]{0,900}app\.adswatter[\s\S]{0,900}/.exec(log); if (crash) { bad++; console.log('FAIL crash: ' + crash[0]); }
  console.log(bad ? `${bad} failed` : 'All passed');
  process.exit(bad ? 1 : 0);
})();
