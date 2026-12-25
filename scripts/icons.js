'use strict';
// Draws the app icon and tray icons. Needs Chrome: node scripts/icons.js /path/to/chrome
const { chromium } = require('playwright-core');
const path = require('node:path');
const SHIELD = 'M12 2.2c2.700 1.900 5.600 2.900 8.800 3.100v6.200c0 5-3.200 8.500-8.800 10.500-5.600-2-8.800-5.500-8.800-10.500V5.300C6.400 5.100 9.300 4.100 12 2.200z';
// A fly swatter, drawn once wide in the edge colour and once in white.
const SWATTER = 'M3.600 12h8.600M12.200 10.200q0-1.200 1.200-1.200h5q1.200 0 1.200 1.200v3.600q0 1.200-1.200 1.200h-5q-1.200 0-1.200-1.200z';
const HOLES = 'M14.700 9v6M17.100 9v6M12.200 12h7.400';
const swatter = (edge, small) => `<g transform="translate(0 -1.2) rotate(-36 12 12)" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${SWATTER}" stroke="${edge}" stroke-width="${small ? 0 : 2}"/><path d="${SWATTER}" stroke="#ffffff" stroke-width="${small ? 2 : .95}" ${small ? 'fill="#ffffff"' : ''}/>${small ? '' : `<path d="${HOLES}" stroke="#ffffff" stroke-width=".45"/>`}</g>`;
const icon = (on, small) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${small ? '2.200 1.200 19.600 21.800' : '1 1 22 22'}"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#5f9f2c"/><stop offset=".5" stop-color="#22753c"/><stop offset="1" stop-color="#07584a"/></linearGradient></defs><path d="${SHIELD}" fill="${on ? 'url(#sky)' : '#8b958e'}" stroke="${on ? '#dcefc6' : '#dfe5e0'}" stroke-width="${small ? 1 : .6}" stroke-linejoin="round"/>
${small ? '' : '<text x="14" y="19" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-weight="800" font-size="5" fill="#ffffff">AD</text>'}
${swatter(on ? '#1b5c30' : '#59655e', small)}</svg>`;
(async () => {
  const b = await chromium.launch({ executablePath: process.argv[2], args: ['--no-sandbox'] });
  for (const [name, size, on, plain] of [['icon', 512, true, false], ['tray-on', 32, true, true], ['tray-off', 32, false, true]]) {
    const p = await b.newPage({ viewport: { width: size, height: size } });
    await p.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${icon(on, plain)}`);
    await p.screenshot({ path: path.join(__dirname, '../build', name + '.png'), omitBackground: true });
  }
  // Mac: a rounded tile for the Dock, and plain black shapes that macOS colours for the menu bar.
  const tile = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#175c45"/><stop offset="1" stop-color="#06281f"/></linearGradient></defs><rect x="100" y="100" width="824" height="824" rx="186" fill="url(#g)"/>${icon(true, false).replace('<svg ', '<svg x="222" y="222" width="580" height="580" ')}</svg>`;
  const bar = (on) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="1.500 1 21 22"><mask id="m"><rect width="24" height="24" fill="#fff"/><g transform="translate(0 -1.2) rotate(-36 12 12)" fill="#000" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${SWATTER}"/></g></mask>${on ? `<path d="${SHIELD}" mask="url(#m)"/>` : `<path d="${SHIELD}" fill="none" stroke="#000" stroke-width="1.700" stroke-linejoin="round"/><path d="M8.500 15.500l7-7" stroke="#000" stroke-width="1.700" stroke-linecap="round"/>`}</svg>`;
  for (const [name, size, svg] of [['icon-mac', 1024, tile], ...[true, false].flatMap((on) => [['', 18], ['@2x', 36]].map(([x, n]) => [`menubar-${on ? 'on' : 'off'}Template${x}`, n, bar(on)]))]) {
    const p = await b.newPage({ viewport: { width: size, height: size } });
    await p.setContent(`<style>*{margin:0}body>svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
    await p.screenshot({ path: path.join(__dirname, '../build', name + '.png'), omitBackground: true });
  }
  await b.close();
})();
