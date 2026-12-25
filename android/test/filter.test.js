'use strict';
// Drives the packed filter the way the Android app does: in the Node.js version of the phone, over its socket.
// NODE18 is the path of a Node.js 18 program.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright-core');
const { createWorld } = require('../../test/world');
const defaults = require('../../src/core/defaults');

const PHONE = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
let world, dir, child, socket, browser, port, built; let next = 1;
const waiting = new Map(); const events = []; const messages = [];
const config = (more) => ({ ...structuredClone(defaults), upstreamProxy: world.proxy, pageButton: false, rules: 'news.example.com##.promo-box', ...more });
const ask = (action, data) => new Promise((resolve, reject) => { const id = next++; waiting.set(id, { resolve, reject }); socket.write(JSON.stringify({ id, action, data }) + '\n'); });
const open = (ua = PHONE) => browser.newContext({ userAgent: ua, viewport: { width: 400, height: 800 }, hasTouch: true, isMobile: true });

test.before(async () => {
  world = await createWorld();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-'));
  const at = path.join(dir, 'filter.sock');
  child = spawn(process.env.NODE18, ['--require', path.join(__dirname, 'like-phone.js'), path.join(__dirname, '../app/src/main/assets/filter/main.js'), at], { stdio: ['ignore', 'inherit', 'inherit'] });
  for (let i = 0; i < 100 && !socket; i++) { await new Promise((r) => setTimeout(r, 100)); if (fs.existsSync(at)) socket = net.connect(at); }
  let text = ''; socket.setEncoding('utf8');
  socket.on('error', () => {});
  socket.on('data', (d) => {
    text += d;
    for (let i; (i = text.indexOf('\n')) >= 0; text = text.slice(i + 1)) {
      const m = JSON.parse(text.slice(0, i));
      if (m.id) { m.error ? waiting.get(m.id).reject(new Error(m.error)) : waiting.get(m.id).resolve(m.result); } else if (m.type === 'requests') events.push(...m.data); else { messages.push(m); if (m.type === 'log') console.log(m.data); }
    }
  });
  const ca = await ask('certificate');
  built = await ask('start', { dir, config: config(), ca, port: 0, extraCAs: [world.ca.cert] });
  if (!built.rules) built = { ...built, ...(await ask('update')) };
  port = built.port;
  browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: [`--proxy-server=http://127.0.0.1:${port}`, '--no-sandbox', '--ignore-certificate-errors'] });
});
test.after(async () => { await browser?.close(); socket?.end(); child?.kill(); world?.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('loads the filter lists', () => { assert.ok(built.rules > 100000, String(built.rules)); console.log('rules', built.rules, 'memory', fs.readFileSync(`/proc/${child.pid}/status`, 'utf8').match(/VmRSS.*/)[0], 'peak', fs.readFileSync(`/proc/${child.pid}/status`, 'utf8').match(/VmHWM.*/)[0]); });

for (const at of ['/', '/gzip', '/br', '/csp', '/twice']) test('cleans ' + at + ' in Chrome', async () => {
  const ctx = await open(); const page = await ctx.newPage();
  world.log.length = 0;
  await page.goto('https://news.example.com' + at); await page.waitForTimeout(1200);
  for (const gone of ['#ad1', '#late']) assert.equal(await page.locator(gone).isVisible(), false, gone);
  assert.equal(await page.locator('.keep').isVisible(), true);
  assert.ok(!world.log.some((l) => /doubleclick|analytics/.test(l.host)));
  assert.doesNotMatch(world.log.find((l) => l.url === at).headers['accept-encoding'], /zstd/);
  if (at === '/twice') assert.equal(await page.evaluate(() => document.cookie.split('; ').length), 2);
  await ctx.close();
});

for (const [name, ua] of [['another app', PHONE.replace('; K)', '; K; wv)').replace('Chrome/', 'Version/4.0 Chrome/')], ['Firefox', 'Mozilla/5.0 (Android 14; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0']]) test('never opens secure pages of ' + name, async () => {
  // Chrome only sends its own name to a proxy, so this speaks to the proxy itself.
  const raw = (host) => new Promise((resolve, reject) => { const s = net.connect(port, '127.0.0.1', () => s.write(`CONNECT ${host}:443 HTTP/1.1\r\nHost: ${host}\r\nUser-Agent: ${ua}\r\n\r\n`)); s.once('data', (d) => { resolve(String(d)); s.destroy(); }); s.on('error', reject); });
  world.tunnels.length = 0; events.length = 0;
  assert.match(await raw('news.example.com'), /^HTTP\/1.1 200/);
  assert.ok(world.tunnels.length, 'goes straight through');
  assert.match(await raw('securepubads.g.doubleclick.net'), /^HTTP\/1.1 403/);
});

test('the button on a page shows its ads again', async () => {
  events.length = 0; messages.length = 0;
  await ask('config', config({ adSites: ['news.example.com'], pageButton: true }));
  const ctx = await open(); const page = await ctx.newPage();
  await page.goto('https://news.example.com/'); await page.waitForTimeout(1000);
  assert.equal(await page.locator('#ad1').isVisible(), true);
  await page.touchscreen.tap(392, 800 - 96 - 21); await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(os.tmpdir(), 'button.png') });
  await ctx.close(); await ask('config', config());
});
