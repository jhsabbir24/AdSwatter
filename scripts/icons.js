'use strict';
// Draws the app icon and tray icons. Needs Chrome: node scripts/icons.js /path/to/chrome
const { chromium } = require('playwright-core');
const path = require('node:path');
const SHIELD = 'M12 2.2c2.700 1.900 5.600 2.900 8.800 3.100v6.200c0 5-3.200 8.500-8.800 10.500-5.600-2-8.800-5.500-8.800-10.500V5.300C6.400 5.100 9.300 4.100 12 2.200z';
const icon = (on, small) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${small ? '2.200 1.200 19.600 21.800' : '1 1 22 22'}"><defs>
<linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${on ? '#5a49c8' : '#5b5870'}"/><stop offset="1" stop-color="${on ? '#1a0b4c' : '#2e2b40'}"/></linearGradient>
<linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${on ? '#4d9bff' : '#a5a2b8'}"/><stop offset=".5" stop-color="${on ? '#7a4ff0' : '#8e8ba2'}"/><stop offset="1" stop-color="${on ? '#d63fb4' : '#7a778e'}"/></linearGradient>
<clipPath id="c"><path d="${SHIELD}"/></clipPath></defs><path d="${SHIELD}" fill="url(#a)"/>
<g clip-path="url(#c)"><path d="M0 9c3-1.800 6-1.800 9 0s9 1.800 15 0v15H0z" fill="url(#b)"/></g>
<path d="${SHIELD}" fill="none" stroke="${on ? '#dcd4ff' : '#c4c1d2'}" stroke-width="${small ? 1.5 : .9}" stroke-linejoin="round"/>
${small ? '' : '<text x="12" y="14.200" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-weight="800" font-size="6.200" fill="#fff">ADS</text>'}
<path d="M6.200 16.400L17.800 7.600" stroke="${on ? '#5636c4' : '#6b6880'}" stroke-width="${small ? 0 : 1.700}" stroke-linecap="round"/><path d="M6.200 16.400L17.800 7.600" stroke="#fff" stroke-width="${small ? 2.600 : .8}" stroke-linecap="round"/></svg>`;
(async () => {
  const b = await chromium.launch({ executablePath: process.argv[2], args: ['--no-sandbox'] });
  for (const [name, size, on, plain] of [['icon', 512, true, false], ['tray-on', 32, true, true], ['tray-off', 32, false, true]]) {
    const p = await b.newPage({ viewport: { width: size, height: size } });
    await p.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${icon(on, plain)}`);
    await p.screenshot({ path: path.join(__dirname, '../build', name + '.png'), omitBackground: true });
  }
  await b.close();
})();
