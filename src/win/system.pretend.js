'use strict';
// Stand-in used when the app is developed or tested on something other than Windows.
const fs = require('node:fs');
const FILE = process.env.ADSWATTER_PRETEND || require('node:path').join(require('node:os').tmpdir(), 'adswatter-pretend.json');
const read = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return { pac: null, manual: null, certs: [] }; } };
const write = (patch) => fs.writeFileSync(FILE, JSON.stringify({ ...read(), ...patch }));
module.exports = {
  readProxy: async () => ({ pac: read().pac, manual: read().manual }),
  setPac: async (pac) => write({ pac }),
  trustedRoots: () => [],
  hasCert: (pem) => read().certs.includes(pem),
  addCert: async (pem) => { write({ certs: [...read().certs, pem] }); return true; },
  removeCert: async (pem) => { write({ certs: read().certs.filter((c) => c !== pem) }); return true; },
  otherBlocker: async () => null,
};
