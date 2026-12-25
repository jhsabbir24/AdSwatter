'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { _electron } = require('playwright-core');
const root = process.env.APP || path.join(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-app-'));
const env = { ...process.env, ADSWATTER_DATA: path.join(dir, 'data'), ADSWATTER_PRETEND: path.join(dir, 'windows.json') };
const windowsNow = () => JSON.parse(fs.readFileSync(env.ADSWATTER_PRETEND, 'utf8'));
const args = [root, '--no-sandbox', '--password-store=basic'];
const shots = process.env.SHOTS;
let app, page;
async function open() {
  app = await _electron.launch({ executablePath: require('electron'), args, env });
  page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.errors = errors;
}
const still = (name, a) => page.evaluate(([n, x]) => window.still[n](x), [name, a]);

test('nothing in Windows changes before the person agrees, and everything is undone', async (t) => {
  fs.writeFileSync(env.ADSWATTER_PRETEND, JSON.stringify({ pac: 'http://office/old.pac', manual: null, certs: [] }));
  await open();
  await page.waitForSelector('button:has-text("Turn on protection"):enabled', { timeout: 40000 });
  if (shots) await page.screenshot({ path: shots + '/setup.png' });
  assert.deepEqual(windowsNow(), { pac: 'http://office/old.pac', manual: null, certs: [] });

  await t.test('setup adds both', async () => {
    await page.click('text=Turn on protection');
    await page.waitForSelector('text=Protection is on');
    assert.match(windowsNow().pac, /^http:\/\/127\.0\.0\.1:\d+\/proxy\.pac$/);
    assert.equal(windowsNow().certs.length, 1);
    const pac = await (await fetch(windowsNow().pac)).text();
    assert.match(pac, /PROXY 127\.0\.0\.1:\d+; DIRECT/);
  });
  await t.test('off and on again', async () => {
    await page.click('#shield');
    await page.waitForSelector('text=Protection is off');
    assert.equal(windowsNow().pac, 'http://office/old.pac');
    await page.click('#shield');
    await page.waitForSelector('text=Protection is on');
    assert.match(windowsNow().pac, /127\.0\.0\.1/);
  });
  await t.test('settings are checked before they are used', async () => {
    await still('change', { patch: { allowedSites: ['https://WWW.Example.com/page', ' '], cookieMinutes: -5, nonsense: 1, customLists: [{ url: 'http://bad' }] } });
    const { config } = (await still('get')).value;
    assert.deepEqual(config.allowedSites, ['example.com']);
    assert.equal(config.cookieMinutes, 0);
    assert.ok(!('nonsense' in config));
    assert.deepEqual(config.customLists, []);
    await still('change', { patch: { cookieMinutes: 180, allowedSites: [] } });
  });
  await t.test('every page opens', async () => {
    for (const name of ['Ad blocker', 'Tracking', 'Safe browsing', 'Family', 'Activity', 'Settings', 'Help', 'Protection']) {
      await page.click(`#rail button:has-text("${name}")`);
      await page.waitForTimeout(700);
      if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
    }
    assert.deepEqual(page.errors, []);
  });
  await t.test('a site can keep its ads', async () => {
    const config = async () => (await still('get')).value.config;
    await page.click('#rail button:has-text("Ad blocker")');
    await page.click('input[aria-label="Show ads: Facebook"]');
    await page.waitForFunction(() => window.still.get().then((r) => r.value.config.adSites.length === 1));
    await page.fill('.section:has-text("Show ads on these sites") input[type=text]', 'https://www.example.com/page');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.chip:has-text("example.com")');
    await page.click('input[aria-label="Show ads: Microsoft Edge"]');
    await page.waitForFunction(() => window.still.get().then((r) => r.value.config.adBrowsers[0] === 'edge'));
    assert.deepEqual((await config()).adSites, ['facebook.com', 'example.com']);
    await page.click('input[aria-label="Show ads: Facebook"]');
    await page.waitForFunction(() => window.still.get().then((r) => r.value.config.adSites.length === 1));
    assert.deepEqual((await config()).adSites, ['example.com']);
    await still('change', { patch: { adSites: [], adBrowsers: [] } });
  });
  await t.test('the report has no web addresses in it', async () => {
    const out = path.join(dir, 'report.txt');
    fs.appendFileSync(path.join(env.ADSWATTER_DATA, 'log.txt'), 'Error at https://secret.example.com/a?b=1 for private.example.org in C:\\Users\\Someone Else\\x.js\n');
    await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, out);
    assert.equal((await still('report')).value, true);
    const text = fs.readFileSync(out, 'utf8');
    assert.match(text, /AdSwatter \d+\.\d+\.\d+/);
    assert.match(text, /lists: .*easylist/);
    assert.doesNotMatch(text, /example\.|Someone|Else/);
  });
  await t.test('the family password guards the settings', async () => {
    await still('password', { next: 'secret' });
    await app.evaluate(() => { globalThis.realNow = Date.now; Date.now = () => globalThis.realNow() + 600000; });
    assert.equal((await still('change', { patch: { enabled: false } })).error, 'LOCKED');
    assert.equal((await still('undo')).error, 'LOCKED');
    await page.click('#rail button:has-text("Ad blocker")');
    const knob = page.locator('.page:last-child .module .switch');
    await knob.click();
    await page.click('#dialog button:has-text("Cancel")');
    await page.waitForTimeout(300);
    assert.equal(await knob.isChecked(), true, 'a refused switch goes back');
    assert.equal((await still('unlock', { password: 'wrong' })).value, false);
    assert.equal((await still('unlock', { password: 'secret' })).value, true);
    assert.equal((await still('password', { next: '' })).ok, true);
    await app.evaluate(() => { Date.now = globalThis.realNow; });
  });
  await t.test('quitting puts the old setting back', async () => {
    await app.evaluate(({ app: a }) => a.quit()).catch(() => {});
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(windowsNow().pac, 'http://office/old.pac');
  });
  await t.test('a crash is cleaned up at the next start', async () => {
    await open();
    await page.waitForSelector('text=Protection is on', { timeout: 40000 });
    app.process().kill('SIGKILL');
    await new Promise((r) => setTimeout(r, 800));
    assert.match(windowsNow().pac, /127\.0\.0\.1/); // still there, and harmless: the file ends in DIRECT
    const r = spawnSync(require('electron'), [...args, '--cleanup'], { env, timeout: 20000 });
    assert.equal(r.status, 0, String(r.stderr));
    assert.deepEqual(windowsNow(), { pac: 'http://office/old.pac', manual: null, certs: [] });
    assert.ok(!fs.existsSync(path.join(env.ADSWATTER_DATA, 'certificate.key')));
  });
});
test.after(async () => { try { await app?.close(); } catch {} });
