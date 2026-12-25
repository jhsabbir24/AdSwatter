'use strict';
const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, nativeImage, nativeTheme, safeStorage, shell, utilityProcess, Notification } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { Store, Stats } = require('./store');
const defaults = require('./core/defaults');
const MAC = process.platform === 'darwin';
const system = MAC ? require('./mac/system') : process.platform === 'win32' ? require('./win/system') : require('./win/system.pretend');
const OS = MAC ? 'macOS' : 'Windows';

const PORT = 18450;
const CLEANUP = process.argv.includes('--cleanup');
const HIDDEN = process.argv.includes('--hidden');
if (process.env.ADSWATTER_DATA) app.setPath('userData', process.env.ADSWATTER_DATA);
if (!CLEANUP && !app.requestSingleInstanceLock()) app.exit(0);
app.setAppUserModelId('app.adswatter.desktop');

const file = (name) => path.join(app.getPath('userData'), name);
let win, tray, core, stats, settings, state, quitting = false;
let unlockedUntil = 0;
const status = { ready: false, busy: false, rules: 0, lists: [], failed: [], port: 0, error: null, other: null, cert: false };

const config = () => ({ ...settings.data, enabled: settings.data.enabled && settings.data.setupDone });
const pacUrl = () => `http://127.0.0.1:${status.port}/proxy.pac`;
const isOurs = (url) => /^http:\/\/127\.0\.0\.1:\d+\/proxy\.pac$/.test(url || '');

// ---- what this app changes in Windows or macOS ----
// On a Mac every connection (Wi-Fi, Ethernet) has its own proxy setting.
const saveServices = (before) => { state.data.services = before; state.save(); };
async function connect() {
  if (MAC) return system.takeOver(pacUrl(), state.data.services, isOurs, saveServices);
  const now = await system.readProxy();
  if (!isOurs(now.pac)) { state.data.previousPac = now.pac; state.save(); }
  await system.setPac(pacUrl());
}
async function disconnect() {
  if (MAC) return system.giveBack(state.data.services, isOurs);
  const now = await system.readProxy();
  if (!isOurs(now.pac)) return; // someone else has changed it since: leave it alone
  await system.setPac(state.data.previousPac || null);
}
async function removeEverything() {
  await disconnect();
  let pem = null;
  try { pem = fs.readFileSync(file('certificate.pem'), 'utf8'); } catch {}
  let removed = true;
  if (pem) removed = await system.removeCert(pem);
  if (removed) for (const f of ['certificate.pem', 'certificate.key']) fs.rmSync(file(f), { force: true });
  if (MAC && removed) { system.forgetLock(); saveServices({}); }
  setStartup(false);
  return removed;
}

// ---- start at login ----
const setStartup = (on) => app.setLoginItemSettings(MAC ? { openAtLogin: on } : { openAtLogin: on, args: ['--hidden'] });
const getStartup = () => app.getLoginItemSettings(MAC ? {} : { args: ['--hidden'] }).openAtLogin;

// ---- this computer's own certificate ----
function readCA() {
  try {
    const locked = fs.readFileSync(file('certificate.key'));
    const key = MAC ? system.unprotect(locked) : safeStorage.decryptString(locked);
    return { cert: fs.readFileSync(file('certificate.pem'), 'utf8'), key };
  } catch { return null; }
}
async function ensureCA() {
  const have = readCA();
  if (have) return have;
  const { createCA } = require('./core/proxy');
  const ca = await createCA();
  // The key is locked to this Windows account, so another account can't read it.
  if (!MAC && !safeStorage.isEncryptionAvailable()) throw new Error("Windows can't protect the certificate key on this computer");
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(file('certificate.key'), MAC ? system.protect(ca.key) : safeStorage.encryptString(ca.key), { mode: 0o600 });
  fs.writeFileSync(file('certificate.pem'), ca.cert);
  return { cert: ca.cert, key: ca.key };
}

// ---- the filter process ----
const waiting = new Map();
let nextCall = 1;
function ask(action, data) {
  return new Promise((resolve, reject) => {
    if (!core) return reject(new Error('The filter is not running'));
    const id = nextCall++;
    waiting.set(id, { resolve, reject });
    core.postMessage({ id, action, data });
  });
}
let restarts = 0;
async function startCore() {
  const ca = await ensureCA();
  const before = await system.readProxy();
  const upstream = before.manual ? upstreamFrom(before.manual) : '';
  settings.data.upstreamProxy = upstream;
  core = utilityProcess.fork(path.join(__dirname, 'core', 'process.js'), [], { serviceName: 'AdSwatter filter', stdio: 'pipe' });
  core.stdout.on('data', () => {});
  core.stderr.on('data', (d) => log(d));
  core.on('message', onCore);
  core.on('exit', (code) => {
    core = null;
    status.ready = false;
    for (const w of waiting.values()) w.reject(new Error('The filter stopped'));
    waiting.clear();
    if (quitting) return;
    log('filter exited ' + code);
    if (restarts++ < 5) setTimeout(() => startCore().catch(fail), 1000);
    else fail(new Error('The filter keeps stopping. Restart AdSwatter.'));
  });
  let roots = [];
  try { roots = system.trustedRoots().filter((pem) => pem.replace(/\s/g, '') !== ca.cert.replace(/\s/g, '')); } catch (e) { log(e); }
  const r = await ask('start', { dir: app.getPath('userData'), config: config(), ca, port: PORT, extraCAs: roots });
  status.port = r.port;
  applyLists(r);
  status.ready = true;
  status.error = null;
  if (config().enabled) await connect();
  if (MAC && !restarts) system.onNewConnection(() => state.data.services, () => { if (config().enabled && status.ready) connect().catch(fail); });
  setTimeout(() => { restarts = 0; }, 60000).unref?.();
  push();
}
// "http=host:port;https=host:port" or plain "host:port"
function upstreamFrom(server) {
  const parts = Object.fromEntries(server.split(';').map((p) => (p.includes('=') ? p.split('=') : ['all', p])));
  const host = parts.https || parts.all || parts.http;
  return host ? 'http://' + host.replace(/^\w+:\/\//, '') : '';
}
function applyLists(r) {
  if (!r) return;
  status.rules = r.rules;
  status.lists = r.lists;
  status.failed = r.failed;
}
function onCore(m) {
  if (m.id) {
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    if (w) m.error ? w.reject(new Error(m.error)) : w.resolve(m.result);
  } else if (m.type === 'requests') {
    stats.add(m.data);
    const threat = m.data.find((e) => e.by === 'threats' && e.type === 'main_frame');
    if (threat && Notification.isSupported()) new Notification({ title: 'Scam site stopped', body: threat.host }).show();
    pushStats();
  } else if (m.type === 'busy') { status.busy = m.data; push(); }
  else if (m.type === 'lists') { applyLists(m.data); push(); }
  else if (m.type === 'hide') {
    const lines = settings.data.rules.split('\n').filter(Boolean);
    if (!lines.includes(m.data.rule)) change({ rules: [...lines, m.data.rule].join('\n') }).catch(fail);
  } else if (m.type === 'button') {
    // From the button on a web page. With a password set, change() refuses and the page says so.
    const { site, show, search, hide } = m.data; const c = settings.data;
    const rest = c.adSites.filter((s) => s !== site && !s.endsWith('.' + site));
    change(hide ? { buttonHidden: [...c.buttonHidden, site] } : show ? { adSites: [...rest, site] } : { adSites: rest, ...(search && c.showSearchAds ? { showSearchAds: false } : {}) }).catch(() => {});
  } else if (m.type === 'log') log(m.data);
}
function log(text) { try { const f = file('log.txt'); if (fs.existsSync(f) && fs.statSync(f).size > 1e6) fs.rmSync(f); fs.appendFileSync(f, `${new Date().toISOString()} ${text}\n`); } catch {} }
function fail(e) { log(e.stack || e); status.error = e.message; push(); }

// ---- settings ----
const FAMILY = ['parental', 'safeSearch', 'blockPrograms', 'parentalBlock', 'parentalAllow'];
const locked = () => !!state.data.password && Date.now() > unlockedUntil;
function needsUnlock(patch) {
  return locked() && (Object.keys(patch).some((k) => FAMILY.includes(k)) || patch.enabled === false || 'allowedSites' in patch || 'adSites' in patch || 'adBrowsers' in patch || 'excludedHosts' in patch || ['filterHttps', 'adBlocking', 'tracking', 'browsingSecurity'].some((k) => patch[k] === false));
}
const cleanSite = (s) => { try { return new URL(/^\w+:\/\//.test(s) ? s : 'http://' + s).hostname.replace(/^(\*\.|www\.)+/, ''); } catch { return ''; } };
function checked(patch) {
  const out = {};
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in defaults) || k === 'upstreamProxy') continue;
    const d = defaults[k];
    if (Array.isArray(d) !== Array.isArray(v) || typeof d !== typeof v || v === null) continue;
    if (['allowedSites', 'adSites', 'buttonHidden', 'excludedHosts', 'parentalBlock', 'parentalAllow'].includes(k)) out[k] = [...new Set(v.map((s) => cleanSite(String(s))).filter(Boolean))];
    else if (k === 'customLists') out[k] = v.filter((l) => l && /^https:\/\/\S+$/.test(l.url)).map((l) => ({ url: l.url, name: String(l.name || l.url), about: 'Added by you.' }));
    else if (k === 'adBrowsers') out[k] = ['chrome', 'edge', 'firefox', 'opera', 'safari'].filter((b) => v.includes(b));
    else if (k === 'cookieMinutes') out[k] = Math.max(0, Math.min(525600, Math.round(v) || 0));
    else if (k === 'userscripts') out[k] = v.filter((s) => s && typeof s.code === 'string').map((s) => ({ enabled: !!s.enabled, name: String(s.name || 'Untitled script'), code: s.code }));
    else out[k] = v;
  }
  return out;
}
async function change(patch) {
  patch = checked(patch || {});
  if (needsUnlock(patch)) throw new Error('LOCKED');
  Object.assign(settings.data, patch);
  settings.save();
  if ('enabled' in patch && settings.data.setupDone && status.ready) await (patch.enabled ? connect() : disconnect());
  push();
  if (core && status.ready) applyLists(await ask('config', config()));
  push();
}

const api = {
  get: () => snapshot(),
  change: ({ patch }) => change(patch),
  async setup() {
    if (!status.ready) throw new Error('Still getting ready. Try again in a moment.');
    if (!status.rules) { applyLists(await ask('update')); if (!status.rules) throw new Error("The filter lists didn't download. Check your internet connection and try again."); }
    const { cert } = readCA();
    if (!system.hasCert(cert)) await system.addCert(cert);
    status.cert = system.hasCert(cert);
    if (!status.cert) throw new Error(MAC ? 'macOS did not add the certificate. Try again and use Touch ID or your Mac password when macOS asks.' : 'Windows did not add the certificate. Try again and choose Yes when Windows asks.');
    settings.data.setupDone = true;
    settings.data.enabled = true;
    settings.save();
    await ask('config', config());
    await connect();
    if (app.isPackaged) setStartup(true);
    push();
  },
  async undo({ andDelete } = {}) {
    if (locked()) throw new Error('LOCKED');
    settings.data.setupDone = false;
    settings.save();
    const removed = await removeEverything();
    status.cert = !removed;
    if (core) await ask('config', config());
    push();
    if (!removed) throw new Error(MAC ? 'Proxy settings are back to normal, but macOS kept the certificate. Try again and use Touch ID or your Mac password.' : 'Proxy settings are back to normal, but Windows kept the certificate. Try again and choose Yes.');
    if (MAC && andDelete) {
      quitting = true;
      stats.store.save();
      core?.kill();
      if (app.isPackaged) await shell.trashItem(path.resolve(process.execPath, '../../..'));
      await shell.trashItem(app.getPath('userData')).catch(log);
      // Closing writes a few browser files into that folder again. This waits for the end and clears them.
      spawn('/bin/sh', ['-c', 'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; sleep 1; rm -rf "$2"', 'sh', String(process.pid), app.getPath('userData')], { detached: true, stdio: 'ignore' }).unref();
      return app.exit(0);
    }
    // A new certificate will be needed if protection is turned on again.
    app.relaunch(); quitting = true; app.exit(0);
  },
  update: async () => { applyLists(await ask('update')); push(); },
  recent: ({ after = 0 }) => stats.recent.filter((e) => e.id > after).slice(-300),
  startup: ({ on }) => { setStartup(!!on); push(); },
  resetStats: () => { stats.reset(); pushStats(); },
  async password({ next }) {
    if (locked()) throw new Error('LOCKED');
    if (!next) state.data.password = null;
    else { const salt = crypto.randomBytes(16); state.data.password = salt.toString('hex') + ':' + crypto.scryptSync(next, salt, 32).toString('hex'); }
    unlockedUntil = Date.now() + 300000;
    state.save(); push();
  },
  async unlock({ password }) {
    await new Promise((r) => setTimeout(r, 400));
    const [salt, hash] = state.data.password.split(':');
    const ok = crypto.timingSafeEqual(crypto.scryptSync(String(password), Buffer.from(salt, 'hex'), 32), Buffer.from(hash, 'hex'));
    if (ok) { unlockedUntil = Date.now() + 300000; push(); }
    return ok;
  },
  async exportSettings() {
    const r = await dialog.showSaveDialog(win, { defaultPath: 'AdSwatter settings.json', filters: [{ name: 'Settings', extensions: ['json'] }] });
    if (r.canceled) return false;
    const { setupDone, upstreamProxy, ...rest } = settings.data;
    fs.writeFileSync(r.filePath, JSON.stringify(rest, null, 2));
    return true;
  },
  async importSettings() {
    const r = await dialog.showOpenDialog(win, { filters: [{ name: 'Settings', extensions: ['json'] }], properties: ['openFile'] });
    if (r.canceled) return false;
    let data;
    try { data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); } catch { throw new Error('That file is not a AdSwatter settings file.'); }
    await change(data);
    return true;
  },
  async licences() {
    // Notepad can't look inside the app's archive, so it gets a copy.
    const copy = file('Licences.txt');
    fs.writeFileSync(copy, fs.readFileSync(path.join(__dirname, '../THIRD-PARTY.txt')));
    await shell.openPath(copy);
  },
  async report() {
    const r = await dialog.showSaveDialog(win, { defaultPath: 'AdSwatter report.txt', filters: [{ name: 'Text', extensions: ['txt'] }] });
    if (r.canceled) return false;
    let lines = '';
    try { lines = fs.readFileSync(file('log.txt'), 'utf8').split('\n').slice(-150).join('\n'); } catch {}
    const { config: c, status: s } = snapshot();
    const switches = Object.entries(c).filter(([, v]) => typeof v === 'boolean').map(([k, v]) => `${k}: ${v}`).join('\n');
    const text = [`AdSwatter ${app.getVersion()}, ${OS} ${process.getSystemVersion()}, ${process.arch}`, `ready: ${s.ready}, rules: ${s.rules}, certificate: ${s.cert}, other blocker: ${s.other || 'none'}, error: ${s.error || 'none'}`,
      `lists: ${s.lists.filter((l) => l.enabled && l.group !== 'custom').map((l) => l.id).join(', ')}`, `failed lists: ${s.failed.map((f) => `${f.id} ${f.error}`).join(', ') || 'none'}`, '', switches, '', lines].join('\n');
    // No addresses of any kind: the person is told so.
    fs.writeFileSync(r.filePath, text.replace(/\w+:\/\/\S+/g, '[address]').replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b(?!\.?js)/gi, (m) => (/\.(js|json|txt|cjs|node|exe)$/i.test(m) ? m : '[address]')).replace(/([A-Z]:)?[\\/]+Users[\\/]+[^\\/\n]+/gi, '[user folder]'));
    return true;
  },
  window: ({ action }) => { if (action === 'close') win.close(); else if (action === 'minimize') win.minimize(); else if (action === 'maximize') win.isMaximized() ? win.unmaximize() : win.maximize(); },
};

function snapshot() {
  const { upstreamProxy, ...rest } = settings.data;
  return {
    config: rest, status: { ...status }, stats: stats.summary(), version: app.getVersion(),
    startup: getStartup(), hasPassword: !!state.data.password, locked: locked(),
  };
}
const toWindow = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };
function push() { toWindow('state', snapshot()); drawTray(); }
let statsTimer;
function pushStats() { statsTimer ??= setTimeout(() => { statsTimer = null; toWindow('stats', stats.summary()); drawTray(); }, 400); }

// ---- window and tray ----
function createWindow() {
  win = new BrowserWindow({
    width: 1120, height: 720, minWidth: 960, minHeight: 620, show: false, ...(MAC ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 16, y: 12 } } : { frame: false }), backgroundColor: '#06281f', title: 'AdSwatter',
    icon: path.join(__dirname, '../build/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'ui/index.html'));
  win.once('ready-to-show', () => { if (!startsHidden() || !settings.data.setupDone) show(); });
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); if (MAC) app.dock.hide(); } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}
const startsHidden = () => (MAC ? app.getLoginItemSettings().wasOpenedAtLogin : HIDDEN);
const show = () => { if (!win || win.isDestroyed()) createWindow(); if (MAC) app.dock.show(); win.show(); win.focus(); if (MAC) app.focus({ steal: true }); };
const quit = () => (locked() ? show() : app.quit());
// Without this menu, copy and paste don't work on a Mac.
const macMenu = () => Menu.buildFromTemplate([
  { label: 'AdSwatter', submenu: [{ label: 'About AdSwatter', role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { label: 'Quit AdSwatter', accelerator: 'Cmd+Q', click: quit }] },
  { role: 'editMenu' },
  { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }] },
]);
// Opened from Downloads, macOS runs a hidden copy that can't start at login or be updated.
function moveToApplications() {
  if (!app.isPackaged || process.env.ADSWATTER_DATA || app.isInApplicationsFolder()) return false;
  const pick = dialog.showMessageBoxSync({ message: 'Move AdSwatter to Applications?', detail: 'It has to be there to start by itself and keep blocking ads.', buttons: ['Move to Applications', 'Quit'], defaultId: 0, cancelId: 1 });
  try { if (pick === 0 && app.moveToApplicationsFolder()) return true; } catch (e) { log(e); }
  if (pick === 0) dialog.showErrorBox("AdSwatter couldn't move itself", 'Drag AdSwatter into the Applications folder in Finder, then open it from there.');
  quitting = true;
  app.exit(0);
  return true;
}
const trayIcon = (on) => {
  if (!MAC) return nativeImage.createFromPath(path.join(__dirname, `../build/tray-${on ? 'on' : 'off'}.png`));
  const image = nativeImage.createFromPath(path.join(__dirname, `../build/menubar-${on ? 'on' : 'off'}Template.png`)); // the @2x file is found by itself
  image.setTemplateImage(true);
  return image;
};
let trayLook = '';
function drawTray() {
  if (!tray) return;
  const on = config().enabled && status.ready;
  const blocked = stats.summary().today;
  const count = blocked.ads + blocked.trackers;
  const look = `${on}|${count}|${settings.data.setupDone}`;
  if (look === trayLook) return;
  trayLook = look;
  tray.setImage(trayIcon(on));
  tray.setToolTip(on ? `AdSwatter is on. ${count.toLocaleString()} blocked today.` : 'AdSwatter is off');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open AdSwatter', click: show },
    { label: 'Protection', type: 'checkbox', checked: on, enabled: !!settings.data.setupDone, click: (i) => change({ enabled: i.checked }).catch(() => { trayLook = ''; drawTray(); show(); }) },
    { type: 'separator' },
    { label: 'Quit', click: quit },
  ]));
}

app.on('second-instance', show);
if (MAC) app.on('activate', () => { if (settings) show(); });
app.on('window-all-closed', () => {});
app.on('before-quit', (e) => {
  if (quitting) return;
  quitting = true;
  stats?.store.save();
  if (MAC) {
    // Holding this back would cancel a shutdown or restart of the Mac.
    if (state && !CLEANUP) try { system.giveBackNow(state.data.services, isOurs); } catch (err) { log(err); }
    core?.kill();
    return;
  }
  e.preventDefault();
  Promise.resolve(CLEANUP ? null : disconnect()).catch(log).finally(() => { core?.kill(); app.exit(0); });
});

app.whenReady().then(async () => {
  if (MAC && !CLEANUP && moveToApplications()) return;
  if (MAC && startsHidden()) app.dock.hide();
  if (MAC) app.setAboutPanelOptions({ applicationName: 'AdSwatter', applicationVersion: app.getVersion(), version: '', credits: 'Developed by Sabbir', copyright: 'Copyright © 2026 Sabbir' });
  if (process.platform === 'linux') safeStorage.setUsePlainTextEncryption(true); // development only
  settings = new Store(file('settings.json'), { ...defaults, setupDone: false });
  state = new Store(file('state.json'), { previousPac: null, services: {}, password: null });
  if (CLEANUP) {
    await removeEverything().catch(log);
    quitting = true;
    return app.exit(0);
  }
  stats = new Stats(file('stats.json'));
  nativeTheme.themeSource = 'dark';
  Menu.setApplicationMenu(MAC ? macMenu() : null);
  // Left over from a crash: put the setting back before anything else.
  await disconnect().catch(log);
  for (const [name, fn] of Object.entries(api)) {
    ipcMain.handle(name, async (e, args = {}) => {
      if (e.senderFrame.url.split('#')[0].split('?')[0] !== require('node:url').pathToFileURL(path.join(__dirname, 'ui/index.html')).href) throw new Error('refused');
      try { return { ok: true, value: await fn(args) }; } catch (err) { return { ok: false, error: err.message }; }
    });
  }
  tray = new Tray(trayIcon(false));
  if (!MAC) tray.on('click', show); // on a Mac a click opens the menu
  createWindow();
  drawTray();
  system.otherBlocker().then((name) => { status.other = name; push(); });
  await startCore();
  status.cert = system.hasCert(readCA().cert);
  if (settings.data.setupDone && !status.cert) { settings.data.setupDone = false; settings.save(); await disconnect(); await ask('config', config()); }
  push();
}).catch(fail);
