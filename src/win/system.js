'use strict';
// Everything this app changes in Windows lives in this file:
//   1. the "use setup script" address in Windows proxy settings (this user only)
//   2. one certificate in this user's trusted list
// Both are undone when protection is turned off for good or the app is removed.
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const { X509Certificate } = require('node:crypto');
const run = promisify(execFile);

const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
const reg = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');

async function readValue(name) {
  try {
    const { stdout } = await run(reg, ['query', KEY, '/v', name], { windowsHide: true });
    const m = new RegExp(`${name}\\s+REG_\\w+\\s+(.*)`, 'i').exec(stdout);
    return m ? m[1].trim() : null;
  } catch { return null; }
}

let native;
let CertContext;
function load() {
  if (native) return native;
  const koffi = require('koffi');
  const wininet = koffi.load('wininet.dll');
  const crypt32 = koffi.load('crypt32.dll');
  CertContext = koffi.struct({ encoding: 'uint32', der: 'void *', length: 'uint32', info: 'void *', store: 'void *' });
  native = {
    setOption: wininet.func('int __stdcall InternetSetOptionW(void *h, uint32 option, void *buffer, uint32 length)'),
    open: crypt32.func('void * __stdcall CertOpenStore(uintptr provider, uint32 encoding, uintptr crypt, uint32 flags, str16 name)'),
    add: crypt32.func('int __stdcall CertAddEncodedCertificateToStore(void *store, uint32 encoding, _In_ uint8 *der, uint32 length, uint32 how, void *out)'),
    create: crypt32.func('void * __stdcall CertCreateCertificateContext(uint32 encoding, _In_ uint8 *der, uint32 length)'),
    find: crypt32.func('void * __stdcall CertFindCertificateInStore(void *store, uint32 encoding, uint32 flags, uint32 type, void *para, void *previous)'),
    next: crypt32.func('void * __stdcall CertEnumCertificatesInStore(void *store, void *previous)'),
    remove: crypt32.func('int __stdcall CertDeleteCertificateFromStore(void *cert)'),
    free: crypt32.func('int __stdcall CertFreeCertificateContext(void *cert)'),
    close: crypt32.func('int __stdcall CertCloseStore(void *store, uint32 flags)'),
  };
  return native;
}
const call = (fn, ...args) => new Promise((resolve, reject) => fn.async(...args, (e, r) => (e ? reject(e) : resolve(r))));

const X509 = 1;
const FIND_EXISTING = 13 << 16;
const openRoot = (readOnly) => {
  const store = load().open(10, 0, 0, 0x10000 | (readOnly ? 0x8000 : 0), 'Root');
  if (!store) throw new Error("Windows didn't open the certificate list");
  return store;
};
function findCert(store, der) {
  const n = load();
  const like = n.create(X509, der, der.length);
  if (!like) throw new Error('The certificate could not be read');
  const found = n.find(store, X509, 0, FIND_EXISTING, like, null);
  n.free(like);
  return found;
}

module.exports = {
  // Programs such as Chrome notice the new setting at once after this.
  announce() { const n = load(); n.setOption(null, 39, null, 0); n.setOption(null, 37, null, 0); },

  async readProxy() {
    const [pac, enabled, server] = await Promise.all(['AutoConfigURL', 'ProxyEnable', 'ProxyServer'].map(readValue));
    return { pac, manual: enabled && parseInt(enabled, 16) === 1 ? server : null };
  },
  async setPac(url) {
    if (url) await run(reg, ['add', KEY, '/v', 'AutoConfigURL', '/t', 'REG_SZ', '/d', url, '/f'], { windowsHide: true });
    else if ((await readValue('AutoConfigURL')) !== null) await run(reg, ['delete', KEY, '/v', 'AutoConfigURL', '/f'], { windowsHide: true });
    this.announce();
  },

  // Certificates that this computer trusts, for example from an antivirus or an office network.
  trustedRoots() {
    const n = load();
    const koffi = require('koffi');
    const store = openRoot(true);
    const out = [];
    try {
      for (let c = n.next(store, null); c; c = n.next(store, c)) {
        const x = koffi.decode(c, CertContext);
        const der = Buffer.from(koffi.decode(x.der, koffi.array('uint8', x.length, 'Typed')));
        out.push(`-----BEGIN CERTIFICATE-----\n${der.toString('base64').replace(/(.{64})/g, '$1\n').trim()}\n-----END CERTIFICATE-----\n`);
      }
    } finally { n.close(store, 0); }
    return out;
  },

  hasCert(pem) {
    const store = openRoot(true);
    try {
      const c = findCert(store, new X509Certificate(pem).raw);
      if (c) load().free(c);
      return !!c;
    } finally { load().close(store, 0); }
  },
  // Windows itself asks the person to confirm both of these.
  async addCert(pem) {
    const der = new X509Certificate(pem).raw;
    const store = openRoot();
    try { return !!(await call(load().add, store, X509, der, der.length, 3, null)); } finally { load().close(store, 0); }
  },
  async removeCert(pem) {
    const store = openRoot();
    try {
      const c = findCert(store, new X509Certificate(pem).raw);
      return c ? !!(await call(load().remove, c)) : true; // frees c as well
    } finally { load().close(store, 0); }
  },

  async otherBlocker() {
    try {
      const { stdout } = await run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tasklist.exe'), ['/fo', 'csv', '/nh'], { windowsHide: true, maxBuffer: 1 << 24 });
      return /"adguard(svc)?\.exe"/i.test(stdout) ? 'AdGuard' : null;
    } catch { return null; }
  },
};
