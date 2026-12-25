'use strict';
// Everything this app changes on a Mac lives in this file:
//   1. the "automatic proxy configuration" address of each network connection (Wi-Fi, Ethernet)
//   2. one certificate in this user's keychain, trusted for secure web pages only
//   3. one keychain entry that locks the certificate's key
// All are undone by "Undo" in Settings.
const { execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const run = promisify(execFile);

const NETWORK = '/usr/sbin/networksetup';
const SECURITY = '/usr/bin/security';
const quote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

// ---- proxy ----
// One line per fact, for every connection that is in use: "name<TAB>address<TAB>Yes or No".
const LIST = `${NETWORK} -listallnetworkservices | /usr/bin/tail -n +2 | while IFS= read -r s; do case "$s" in "*"*) continue;; esac; ${NETWORK} -getautoproxyurl "$s" | /usr/bin/awk -v s="$s" '/^URL: /{u=substr($0,6)} /^Enabled: /{e=$2} END{print s "\\t" u "\\t" e}'; done`;
function parseServices(text) {
  const out = {};
  for (const line of text.split('\n')) {
    const [name, url, on] = line.split('\t');
    if (name && on) out[name] = { url: !url || url === '(null)' ? null : url, on: on === 'Yes' };
  }
  return out;
}
// The commands that point every connection to this app. `saved` is what each one had before.
function takePlan(now, saved, url, isOurs) {
  const before = { ...saved }; const commands = [];
  for (const [name, s] of Object.entries(now)) {
    if (!isOurs(s.url)) before[name] = s;
    else if (!before[name]) before[name] = { url: null, on: false };
    if (s.url !== url || !s.on) commands.push(`${NETWORK} -setautoproxyurl ${quote(name)} ${quote(url)}`);
  }
  return { before, commands };
}
// The commands that give each connection its old setting back, unless someone has changed it since.
function backPlan(now, saved, isOurs) {
  const commands = [];
  for (const [name, s] of Object.entries(now)) {
    if (!isOurs(s.url) || (!s.on && !saved[name]?.url)) continue;
    const old = saved[name] || { url: null, on: false };
    if (old.url) commands.push(`${NETWORK} -setautoproxyurl ${quote(name)} ${quote(old.url)}`);
    if (!old.url || !old.on) commands.push(`${NETWORK} -setautoproxystate ${quote(name)} off`);
  }
  return commands;
}
const services = async () => parseServices((await run('/bin/sh', ['-c', LIST])).stdout);
// Some Macs want an administrator's password for network settings. macOS asks for it itself.
async function apply(commands, done) {
  if (!commands.length) return;
  const script = commands.join(' && ');
  try { await run('/bin/sh', ['-c', script]); if (await done()) return; } catch {}
  try { await run('/usr/bin/osascript', ['-e', `do shell script ${JSON.stringify(script)} with prompt "AdSwatter wants to change the proxy setting." with administrator privileges`]); } catch {}
  if (!(await done())) throw new Error('macOS did not let AdSwatter change the proxy setting. Try again and enter your Mac password when macOS asks.');
}

// ---- certificate ----
const thumb = (pem) => new crypto.X509Certificate(pem).fingerprint.replace(/:/g, '');
const loginKeychain = () => execFileSync(SECURITY, ['login-keychain'], { encoding: 'utf8' }).trim().replace(/^"|"$/g, '');
function withFile(name, text, use) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adswatter-'));
  const f = path.join(dir, name);
  fs.writeFileSync(f, text);
  const clean = () => fs.rmSync(dir, { recursive: true, force: true });
  let r;
  try { r = use(f); } catch (e) { clean(); throw e; }
  if (r && r.finally) return r.finally(clean);
  clean();
  return r;
}
// Does this Mac trust it? Reads the settings of this user, then those of the whole Mac.
// "security verify-cert" would be simpler, but it goes on saying yes for minutes after the trust is gone.
function hasCert(pem) {
  return [[], ['-d']].some((domain) => withFile('trust.plist', '', (f) => {
    try { execFileSync(SECURITY, ['trust-settings-export', ...domain, f], { stdio: 'ignore' }); } catch { return false; } // no settings at all
    return fs.readFileSync(f, 'latin1').includes(thumb(pem));
  }));
}
const verifies = (pem) => withFile('check.pem', pem, (f) => { try { execFileSync(SECURITY, ['verify-cert', '-c', f, '-L', '-l', '-p', 'ssl'], { stdio: 'ignore' }); return true; } catch { return false; } });

// ---- the lock on the certificate's key ----
const ITEM = ['-a', 'AdSwatter', '-s', 'AdSwatter certificate key'];
function readLock() {
  try { return Buffer.from(execFileSync(SECURITY, ['find-generic-password', ...ITEM, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(), 'hex'); } catch { return null; }
}
function makeLock() {
  const lock = crypto.randomBytes(32);
  // Goes in through stdin: other programs can see a command's arguments.
  execFileSync(SECURITY, ['-i'], { input: `add-generic-password -U -a AdSwatter -s "AdSwatter certificate key" -w ${lock.toString('hex')}\n`, stdio: ['pipe', 'ignore', 'ignore'] });
  if (!readLock()?.equals(lock)) throw new Error("The keychain can't protect the certificate key on this Mac");
  return lock;
}

module.exports = {
  parseServices, takePlan, backPlan, hasCert,

  // Another proxy that is already in use, for example at an office.
  async readProxy() {
    const { stdout } = await run('/usr/sbin/scutil', ['--proxy']);
    const v = (k) => (new RegExp(`\\b${k} : (\\S+)`).exec(stdout) || [])[1];
    const manual = v('HTTPSEnable') === '1' ? `${v('HTTPSProxy')}:${v('HTTPSPort') || 443}` : v('HTTPEnable') === '1' ? `${v('HTTPProxy')}:${v('HTTPPort') || 80}` : null;
    return { pac: v('ProxyAutoConfigEnable') === '1' ? v('ProxyAutoConfigURLString') : null, manual };
  },
  // `save` gets the old settings before anything is changed.
  async takeOver(url, saved, isOurs, save) {
    const { before, commands } = takePlan(await services(), saved, url, isOurs);
    save(before);
    await apply(commands, async () => Object.values(await services()).every((s) => s.on && s.url === url));
  },
  async giveBack(saved, isOurs) {
    await apply(backPlan(await services(), saved, isOurs), async () => !Object.values(await services()).some((s) => s.on && isOurs(s.url)));
  },
  // While macOS shuts down there is no time to wait or ask.
  giveBackNow(saved, isOurs) {
    const now = parseServices(execFileSync('/bin/sh', ['-c', LIST], { encoding: 'utf8', timeout: 5000 }));
    const commands = backPlan(now, saved, isOurs);
    if (commands.length) execFileSync('/bin/sh', ['-c', commands.join('; ')], { timeout: 5000, stdio: 'ignore' });
  },
  // A phone's hotspot or a new adapter is a new connection, without our setting.
  onNewConnection(saved, f) {
    fs.watchFile('/Library/Preferences/SystemConfiguration/preferences.plist', { interval: 5000 }, async () => {
      try { if (Object.keys(await services()).some((name) => !(name in saved()))) f(); } catch {}
    });
  },

  // Certificates that this Mac was told to trust, for example by an office or an antivirus.
  trustedRoots() {
    const out = [];
    for (const keychain of ['/Library/Keychains/System.keychain', loginKeychain()]) {
      let text = '';
      try { text = execFileSync(SECURITY, ['find-certificate', '-a', '-p', keychain], { encoding: 'utf8', maxBuffer: 1 << 25, stdio: ['ignore', 'pipe', 'ignore'] }); } catch {}
      for (const pem of text.match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g) || []) {
        try { const x = new crypto.X509Certificate(pem); if (x.ca && x.issuer === x.subject && verifies(pem)) out.push(pem + '\n'); } catch {} // not readable
      }
    }
    return out;
  },

  // macOS itself asks for a password or Touch ID for both of these.
  async addCert(pem) {
    const keychain = loginKeychain();
    try { await withFile('AdSwatter.pem', pem, (f) => run(SECURITY, ['add-trusted-cert', '-r', 'trustRoot', '-p', 'ssl', '-k', keychain, f])); } catch {
      if (!hasCert(pem)) await run(SECURITY, ['delete-certificate', '-Z', thumb(pem), keychain]).catch(() => {}); // it was added, but the person said no to trusting it
    }
    return hasCert(pem);
  },
  async removeCert(pem) {
    if (hasCert(pem)) await withFile('AdSwatter.pem', pem, (f) => run(SECURITY, ['remove-trusted-cert', f])).catch(() => {});
    if (hasCert(pem)) return false;
    await run(SECURITY, ['delete-certificate', '-Z', thumb(pem), loginKeychain()]).catch(() => {});
    return true;
  },

  // Electron's own keychain entry is tied to one build of an unsigned app, so macOS would ask
  // about it after every update. This entry belongs to macOS's own tool instead.
  protect(text) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', readLock() || makeLock(), iv);
    const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]);
  },
  unprotect(data) {
    const lock = readLock();
    if (!lock) throw new Error('The keychain entry is missing');
    const d = crypto.createDecipheriv('aes-256-gcm', lock, data.subarray(0, 12)).setAuthTag(data.subarray(12, 28));
    return Buffer.concat([d.update(data.subarray(28)), d.final()]).toString('utf8');
  },
  forgetLock() { try { execFileSync(SECURITY, ['delete-generic-password', ...ITEM], { stdio: 'ignore' }); } catch {} },

  async otherBlocker() {
    try { return /^(.*\/)?AdGuard$/m.test((await run('/bin/ps', ['-axo', 'comm='], { maxBuffer: 1 << 24 })).stdout) ? 'AdGuard' : null; } catch { return null; }
  },
};
