'use strict';
// Packs the filter into a few files for the Android app.
const path = require('node:path');
const fs = require('node:fs');
const root = path.join(__dirname, '../..');
const out = path.join(root, 'android/app/src/main/assets/filter');
require('../../scripts/bundle.js');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const words = [ // the same pages and button, in words that fit a phone
  [/on this computer/g, 'on this phone'], [/Click what you want to hide\. Press Esc to cancel\./g, 'Tap what you want to hide.'],
];
// The phone's Node.js doesn't know which letters exist in other languages (see older-node.js). Taking all of them is fine here.
const letters = (text) => text.replace(/\\p\{ID_(Start|Continue)\}/g, (m, w) => (w === 'Start' ? '' : '0-9_') + 'a-zA-Z\\xAA-\\uFFFF');
const phone = (text) => words.reduce((t, [from, to]) => t.replace(from, to), text);
// The library keeps this class to itself, so the package needs its real address.
const inner = path.join(path.dirname(require.resolve('@ghostery/adblocker')), 'html-filtering.js');
const htmlFilter = { name: 'html-filter', setup: (b) => b.onLoad({ filter: /src.core.html-filter\.js$/ }, () => ({ contents: `module.exports = { StreamingHtmlFilter: require(${JSON.stringify(inner)}).default };`, resolveDir: root })) };
require('esbuild').build({
  plugins: [htmlFilter],
  entryPoints: { main: path.join(__dirname, 'main.js'), builder: path.join(__dirname, 'builder.js') },
  outdir: out, bundle: true, platform: 'node', target: 'node18', minifySyntax: true, minifyWhitespace: true, legalComments: 'none',
  external: ['tls-impersonate', 'bufferutil', 'utf-8-validate', 'koffi'], logLevel: 'warning', define: { 'process.versions.electron': 'undefined' },
}).then(() => {
  for (const f of ['main.js', 'builder.js']) {
    const text = letters(phone(fs.readFileSync(path.join(out, f), 'utf8')));
    if (/\\p\{/i.test(text)) throw new Error(f + ' has a pattern that the Node.js for phones can\'t read');
    fs.writeFileSync(path.join(out, f), text);
  }
  fs.writeFileSync(path.join(out, 'client.bundle.js'), phone(fs.readFileSync(path.join(root, 'src/core/client.bundle.js'), 'utf8')));
  // The app itself reads the same settings and the same list of filter lists.
  const defaults = require('../../src/core/defaults');
  fs.writeFileSync(path.join(out, 'defaults.json'), JSON.stringify({ ...defaults, enabled: false, adApps: [] }));
  const { LISTS } = require('../../src/core/lists');
  const dns = { id: 'dns', group: 'apps', dns: true, name: 'AdGuard DNS filter', about: 'Ad and tracking companies, for all apps.', url: 'https://raw.githubusercontent.com/AdguardTeam/AdGuardSDNSFilter/gh-pages/Filters/filter.txt', licence: 'GPL-3.0', on: true, mirror: 'https://adguardteam.github.io/AdGuardSDNSFilter/Filters/filter.txt' };
  fs.writeFileSync(path.join(out, 'lists.json'), JSON.stringify([dns, ...LISTS.map((l) => ({ ...l, dns: l.kind === 'hosts' || l.id === 'easyprivacy', ...(l.id === 'easyprivacy' ? { mirror: 'https://easylist.to/easylist/easyprivacy.txt' } : {}) }))]));
  const licences = fs.readFileSync(path.join(root, 'THIRD-PARTY.txt'), 'utf8') + '\n' + '='.repeat(70) + '\nNode.js 18.20.4 for mobile\n\n' + fs.readFileSync(path.join(__dirname, '../NODE-LICENSE.txt'), 'utf8');
  fs.writeFileSync(path.join(out, '../licences.txt'), licences);
});
