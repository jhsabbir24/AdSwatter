'use strict';
// Collects the licences of everything that ships inside the app.
const fs = require('node:fs'); const path = require('node:path'); const root = path.join(__dirname, '..');
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json')));
const out = ['AdSwatter includes the open source software below.', 'Filter lists are downloaded separately and keep their own licences.', ''];
const kinds = {};
for (const [dir, p] of Object.entries(lock.packages)) {
  if (!dir || p.dev && !/extended-selectors/.test(dir) || !fs.existsSync(path.join(root, dir))) continue;
  const licence = p.license || 'see text'; kinds[licence] = (kinds[licence] || 0) + 1;
  const f = fs.readdirSync(path.join(root, dir)).find((n) => /^(licen[sc]e|copying)/i.test(n));
  out.push('='.repeat(70), `${dir.replace(/.*node_modules\//, '')} ${p.version} (${licence})`, '', f ? fs.readFileSync(path.join(root, dir, f), 'utf8').trim() : '', '');
}
fs.writeFileSync(path.join(root, 'THIRD-PARTY.txt'), out.join('\n'));
console.log(kinds);
