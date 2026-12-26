'use strict';
// The screens of the Android app. They look like the ones on Windows and Mac, laid out for a phone.
const $ = (s) => document.querySelector(s);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
// ---- the way to the app: MainActivity.Bridge ----
const still = { waiting: new Map(), next: 1, done(id, r) { const f = still.waiting.get(id); still.waiting.delete(id); f && f(r); }, ask: (name, args) => new Promise((resolve) => { const id = still.next++; still.waiting.set(id, resolve); window.phone.call(id, name, JSON.stringify(args || {})); }) };
window.still = still;
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('aria-') && v != null) { el.setAttribute(k, String(v)); continue; }
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [n, x] of Object.entries(v)) el.style.setProperty(n, x);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return el;
}
const SHIELD = 'M12 2.2c2.700 1.900 5.600 2.900 8.800 3.100v6.200c0 5-3.200 8.500-8.800 10.500-5.600-2-8.800-5.500-8.800-10.500V5.300C6.400 5.100 9.300 4.100 12 2.200z';
const ICONS = {
  protection: `<path d="${SHIELD}"/><path d="M4 13c2.700-1.900 5.300-1.900 8 0s5.300 1.900 8 0"/>`,
  ads: '<rect x="2.500" y="5" width="19" height="14" rx="3"/><path d="M6.500 15l2-6h.6l2 6M7.200 13.200h3.200M13.800 9v6h1.400a3 3 0 0 0 0-6zM3 21L21 3"/>',
  tracking: '<path d="M3 3l18 18M10 6.300A9.600 9.600 0 0 1 12 6c5.500 0 9 6 9 6a16 16 0 0 1-2.800 3.300M6.600 7.800A15.600 15.600 0 0 0 3 12s3.500 6 9 6c1.500 0 2.900-.4 4.100-1"/><path d="M9.900 10a3 3 0 0 0 4.100 4.200"/>',
  safety: '<path d="M12 3.500L22 20H2z"/><path d="M12 10v4.500M12 17.200v.1"/>',
  family: '<circle cx="8.500" cy="7.500" r="3.500"/><circle cx="17" cy="11" r="2.500"/><path d="M2.500 20c0-4 2.600-6.500 6-6.500s6 2.500 6 6.500M16.500 16c2.900 0 5 1.400 5 4"/>',
  log: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M7 9h.1M10.500 9H17M7 12.500h.1M10.500 12.500H17M7 16h.1M10.500 16H14"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.300 9.300a2.700 2.700 0 1 1 4 2.400c-.9.500-1.300 1-1.300 2M12 16.800v.1"/>',
  settings: '<path d="M3 6h9M18 6h3M3 12h3M12 12h9M3 18h11M20 18h1"/><circle cx="15" cy="6" r="2.500"/><circle cx="9" cy="12" r="2.500"/><circle cx="17" cy="18" r="2.500"/>',
  apps: '<rect x="3.500" y="3.500" width="7" height="7" rx="2"/><rect x="13.500" y="3.500" width="7" height="7" rx="2"/><rect x="3.500" y="13.500" width="7" height="7" rx="2"/><circle cx="17" cy="17" r="3.500"/>',
  web: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5.500 5 12.500 0 18M12 3c-5 5.500-5 12.500 0 18"/>',
  back: '<path d="M14.500 5.500L8 12l6.500 6.500"/>',
};
// Every page has a shade of its own between olive and teal, and one fades into the next.
const PAGES = {
  protection: { tab: 'Protection', glow: '#559322', warm: '#0c6a55', top: '#3b741d', bottom: '#053a30' },
  ads: { tab: 'Ad blocker', glow: '#0f8a72', warm: '#3f7a1f', top: '#0b5b4d', bottom: '#052b2a' },
  apps: { tab: 'Apps', glow: '#2c8a3e', warm: '#0b5a66', top: '#1d5c2f', bottom: '#06302f' },
  log: { tab: 'Activity', glow: '#0d7a78', warm: '#4a7f1e', top: '#07514f', bottom: '#04282a' },
  settings: { tab: 'Settings', glow: '#4d7d3a', warm: '#0c5f55', top: '#2f5a2b', bottom: '#08302a' },
  web: { from: 'protection', glow: '#3f9322', warm: '#0c6a6a', top: '#2b6d1f', bottom: '#053a3a' },
  tracking: { from: 'protection', glow: '#2c8a3e', warm: '#0b5a66', top: '#1d5c2f', bottom: '#06302f' },
  safety: { from: 'protection', glow: '#8a8a1c', warm: '#1f6b33', top: '#575f16', bottom: '#0c3324' },
  family: { from: 'protection', glow: '#1b9170', warm: '#0f6a68', top: '#0c5a4a', bottom: '#052c2f' },
  help: { from: 'settings', glow: '#6d9426', warm: '#0a6660', top: '#446b1b', bottom: '#073a34' },
  licences: { from: 'help', glow: '#4d7d3a', warm: '#0c5f55', top: '#2f5a2b', bottom: '#08302a' },
};
const icon = (id, extra = '') => { const el = h('span', { className: 'icon ' + extra, 'aria-hidden': true }); el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[id]}</svg>`; return el; }; // fixed text from this file
const SWATTER = 'M3.600 12h8.600M12.200 10.200q0-1.200 1.200-1.200h5q1.200 0 1.200 1.200v3.600q0 1.200-1.200 1.200h-5q-1.200 0-1.200-1.200z';
const shieldArt = () => { const el = h('div', { className: 'art' }); el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><text x="13.900" y="18.300" text-anchor="middle">AD</text><g transform="translate(0 -1.500) rotate(-36 12 12)"><g class="swatter"><path class="edge" d="${SWATTER}"/><path class="front" d="${SWATTER}"/><path class="holes" d="M14.700 9v6M17.100 9v6M12.200 12h7.400"/></g></g></svg>`; return el; }; // fixed text from this file
const KIND = { ads: 'Ad', trackers: 'Tracker', threats: 'Scam site', parental: 'Parental control' };
const fmt = (n) => (n >= 100000 ? Math.round(n / 1000).toLocaleString() + 'K' : n.toLocaleString());

let S; let page = 'protection'; let live = {}; let toastTimer; let apps = null;
function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 4200); }
async function call(name, args, again = true) {
  const r = await still.ask(name, args);
  if (r.ok) return r.value;
  if (r.error === 'LOCKED' && again && await unlock()) return call(name, args, false);
  if (r.error !== 'LOCKED') toast(r.error);
  shownKey = ''; // a switch that was refused has to go back
  render();
  throw new Error(r.error);
}
const quiet = (p) => p.catch(() => {});
const change = (patch) => quiet(call('change', { patch }));
const open = (what) => quiet(call('open', { what }));
const power = (on) => (on ? quiet(call('turnOn')) : change({ enabled: false }));

function ask({ title, text, fields = [], ok = 'OK' }) {
  return new Promise((resolve) => {
    const d = $('#dialog');
    const inputs = fields.map((f) => h(f.tag || 'input', { type: f.type || 'text', placeholder: f.placeholder, 'aria-label': f.placeholder, rows: f.rows, spellcheck: false, autocapitalize: 'off' }));
    const done = (v) => { d.onclose = null; d.close(); resolve(v); };
    d.replaceChildren(h('form', { onsubmit: (e) => { e.preventDefault(); done(inputs.length ? inputs.map((i) => i.value) : true); } },
      h('h2', {}, title), h('p', { className: 'soft' }, text), inputs,
      h('div', { className: 'end' }, h('button', { type: 'button', className: 'pill', onclick: () => done(null) }, 'Cancel'), h('button', { className: 'pill main' }, ok))));
    d.onclose = () => resolve(null);
    d.showModal();
  });
}
async function unlock() {
  const v = await ask({ title: 'Enter the family password', fields: [{ type: 'password', placeholder: 'Password' }], ok: 'Unlock' });
  if (!v) return false;
  const ok = (await still.ask('unlock', { password: v[0] })).value;
  if (!ok) toast("That password isn't right.");
  return ok;
}

// ---- pieces ----
let ids = 0;
const toggle = (on, set, disabled, label) => h('input', { type: 'checkbox', 'aria-label': label, id: 'c' + ids++, className: 'switch', checked: on, disabled, onchange: (e) => set(e.target.checked) });
const text = (title, note) => [h('b', {}, title), note && h('p', { className: 'soft small' }, note)];
const row = (title, note, control) => h('div', { className: 'row' }, h('label', { className: 'text', htmlFor: control?.id }, text(title, note)), control);
const link = (title, note, onclick) => h('button', { className: 'row', onclick }, h('span', { className: 'text' }, text(title, note)), h('span', { className: 'chev', 'aria-hidden': true }));
const option = (key, title, note, disabled) => row(title, note, toggle(S.config[key], (v) => change({ [key]: v }), disabled));
const lead = (t) => h('p', { className: 'soft small lead' }, t);
const group = (i, title, ...kids) => h('section', { className: 'section rise' + (title === 'Password' ? ' always' : ''), style: { '--i': Math.min(i, 6) } }, h('h2', { className: 'group' }, title), h('div', { className: 'card rows' }, kids));
const backTo = () => { const from = PAGES[page].from; return from && h('button', { className: 'back', 'aria-label': 'Back', onclick: () => go(from) }, icon('back')); };
const head = (id, title, note, key) => [backTo(), h('div', { className: 'module' }, icon(id, 'tile'), h('div', {}, h('h1', {}, title)), key && toggle(S.config[key], (v) => change({ [key]: v }), false, title)), h('p', { className: 'soft' }, note)];
const dim = (key, ...kids) => h('div', { className: S.config[key] ? '' : 'dim' }, kids);
const when = (t) => (t ? 'Updated ' + new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + '.' : 'Not downloaded yet.');
function listGroup(i, title, g) {
  const mine = S.status.lists.filter((l) => l.group === g);
  return mine.length ? group(i, title, mine.map((l) => row(l.name, `${l.about} ${when(l.updated)}`, toggle(l.enabled, (v) => change(g === 'custom' && !v ? { customLists: S.config.customLists.filter((x) => x.url !== l.url) } : { lists: { ...S.config.lists, [l.id]: v } }))))) : null;
}
const AD_SITES = [['Facebook', 'facebook.com'], ['Instagram', 'instagram.com'], ['YouTube', 'youtube.com']];
const AD_BROWSERS = [['Google Chrome', 'chrome', 'Brave and Samsung Internet count as Chrome.'], ['Microsoft Edge', 'edge'], ['Opera', 'opera']];
const member = (key, name, id, note) => row(name, note, toggle(S.config[key].includes(id), (v) => change({ [key]: v ? [...S.config[key], id] : S.config[key].filter((x) => x !== id) }), false, 'Show ads: ' + name));
function sites(key, placeholder, hidden = []) {
  const input = h('input', { type: 'text', inputMode: 'url', autocapitalize: 'off', placeholder, 'aria-label': placeholder });
  const add = () => { const v = input.value.trim(); if (!v) return; input.dirty = false; input.value = ''; input.blur(); change({ [key]: [...S.config[key], v] }); };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && add());
  const mine = S.config[key].filter((s) => !hidden.includes(s));
  return [h('div', { className: 'addrow' }, input, h('button', { className: 'pill', onclick: add }, 'Add')),
    mine.length ? h('div', { className: 'chips' }, mine.map((s) => h('span', { className: 'chip' }, s, h('button', { 'aria-label': 'Remove ' + s, onclick: () => change({ [key]: S.config[key].filter((x) => x !== s) }) }, '\u00d7')))) : null];
}

// ---- the shield: it fills with water when protection is on ----
function fillShield(shield) {
  const canvas = h('canvas', { width: 480, height: 520 });
  const shape = new Path2D(); shape.addPath(new Path2D(SHIELD), new DOMMatrix([20, 0, 0, 20, 0, 19.6])); // the same place as the drawing on top
  shield.querySelector('.art').prepend(canvas);
  const g = canvas.getContext('2d');
  const top = 63; const bottom = 460;
  let level = 0; let speed = 0; let t = 0; let last = 0; let before = null;
  const wave = (offset, color, height, y) => {
    g.beginPath(); g.moveTo(0, 520);
    for (let x = 0; x <= 480; x += 10) g.lineTo(x, y + Math.sin(x / 76 + t * 1.1 + offset) * height + Math.sin(x / 38 - t * .8 + offset) * height * .35);
    g.lineTo(480, 520); g.fillStyle = color; g.fill();
  };
  const frame = (now) => {
    if (!canvas.isConnected) return;
    requestAnimationFrame(frame);
    if (document.hidden || now - last < 30) return;
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    const off = shield.classList.contains('off');
    if (before && !off && !calm) { shield.classList.add('swat'); setTimeout(() => shield.classList.remove('swat'), 700); }
    before = off;
    const target = off ? .14 : .84;
    speed += ((target - level) * 26 - speed * 6.5) * dt;
    level = calm ? target : level + speed * dt;
    if (!calm) t += dt;
    const swell = 4 + Math.min(24, Math.abs(speed) * 44);
    const y = bottom - (bottom - top) * level;
    g.clearRect(0, 0, 480, 520); g.save(); g.clip(shape);
    g.fillStyle = 'rgba(3,30,22,.72)'; g.fillRect(0, 0, 480, 520);
    wave(2, off ? 'rgba(210,220,212,.25)' : 'rgba(196,236,141,.4)', swell * 1.2, y - 10);
    const fill = g.createLinearGradient(0, y, 0, bottom);
    fill.addColorStop(0, off ? '#8d9991' : '#7db53c'); fill.addColorStop(.5, off ? '#6d7972' : '#3c9447'); fill.addColorStop(1, off ? '#59655e' : '#12795c');
    wave(0, fill, swell, y);
    g.restore(); g.lineWidth = 7; g.strokeStyle = off ? 'rgba(255,255,255,.6)' : '#f3f9ea'; g.stroke(shape);
  };
  requestAnimationFrame(frame);
}

function countUp(el, to) {
  const from = +el.dataset.n || 0;
  el.dataset.n = to;
  if (calm || from === to) { el.textContent = fmt(to); return; }
  const start = performance.now();
  const step = (now) => { const k = Math.min(1, (now - start) / 600); if (+el.dataset.n !== to) return; el.textContent = fmt(Math.round(from + (to - from) * (1 - (1 - k) ** 3))); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

const VIEWS = {
  protection() {
    const button = h('button', { id: 'shield', 'aria-label': 'Protection', onclick: () => power(!S.config.enabled) }, shieldArt()); fillShield(button);
    const knob = toggle(S.config.enabled, power, false, 'Protection'); knob.classList.add('big-switch');
    const title = h('h1', { className: 'status' }); const sub = h('p', { className: 'soft' }); const notices = h('div');
    const parts = [['adBlocking', 'Ad blocker', 'ads', (t) => [t.ads, 'ad', 'ads']], ['tracking', 'Tracking protection', 'tracking', (t) => [t.trackers, 'tracker', 'trackers']],
      ['browsingSecurity', 'Safe browsing', 'safety', (t) => [t.threats, 'scam site', 'scam sites']], ['parental', 'Family', 'family', (t) => [t.parental, 'page', 'pages']]];
    const rows = parts.map(([key, name, to, count], i) => {
      const note = h('p', { className: 'soft small' }); const state = toggle(S.config[key], (v) => change({ [key]: v }), false, name);
      return { key, count, note, state, el: h('div', { className: 'card press part rise', style: { '--i': i + 1 } }, h('button', { className: 'open', onclick: () => go(to) }, icon(to, 'tile'), h('span', {}, h('b', {}, name), note)), state) };
    });
    live.stats = () => {
      const s = S.status; const want = S.config.enabled; const on = want && s.on && s.ready; const { total } = S.stats;
      button.classList.toggle('off', !on); button.setAttribute('aria-pressed', on); knob.checked = want;
      title.textContent = !want ? 'Protection is off' : on ? 'Protection is on' : s.privateDns ? 'Protection is paused' : 'Starting protection';
      sub.textContent = !want ? (S.stats.total.ads + S.stats.total.trackers ? 'Ads and trackers can load in every app.' : 'Turn it on, then tap OK when Android asks.') : !on ? s.privateDns ? 'Another setting of your phone is in the way.' : s.failed.length ? 'The filter lists didn\u2019t download, so nothing is blocked yet. It tries again every minute.' : 'Getting the filter lists. This takes a few seconds.' : s.web === 'on' ? 'Ads are blocked in your apps and removed from web pages.' : 'Ad and tracking companies are blocked in all your apps.';
      for (const r of rows) {
        const [n, one, many] = r.count(total); r.state.checked = S.config[r.key]; r.el.classList.toggle('quiet', !on || !S.config[r.key]);
        if (!(S.config[r.key] && on && n)) { r.note.textContent = !S.config[r.key] ? 'Off' : !on ? 'Waiting for protection' : 'On'; continue; }
        if (!r.note.firstElementChild) r.note.replaceChildren(h('span', { className: 'num' }), h('span', {}));
        countUp(r.note.firstElementChild, n); r.note.lastElementChild.textContent = ` ${n === 1 ? one : many} blocked`;
      }
      const all = [];
      if (s.taken) all.push(['Another VPN took over, so AdSwatter stopped. Android allows one VPN at a time.']);
      if (s.error) all.push([s.error]);
      if (want && s.lockdown) all.push(['"Block connections without VPN" is on in Android. It stops your internet while AdSwatter runs, so please turn it off.', 'Open VPN settings', () => open('vpn')]);
      if (want && s.privateDns) all.push([`Private DNS is set to ${s.privateDns}, and Android then asks only that server. Set it to Automatic or Off, and AdSwatter goes on by itself.`, 'Open network settings', () => open('network')]);
      if (want && s.failed.length) all.push([`Couldn't refresh ${s.failed.join(', ')}. AdSwatter will try again by itself.`]);
      const web = want && s.on && s.ready && S.config.filterHttps && s.web !== 'on' && (s.web === 'failed' ? 'failed' : s.trusted ? '' : 'new');
      const key = JSON.stringify([all.map((a) => a[0]), web, s.webError]);
      if (notices.dataset.key === key) return;
      notices.dataset.key = key;
      notices.replaceChildren(...all.map(([t, label, f]) => h('div', { className: 'notice' }, h('p', {}, t), label && h('button', { className: 'pill', onclick: f }, label))),
        ...(web === 'new' ? [h('div', { className: 'card next' }, h('b', {}, 'Also clean web pages in Chrome'), h('p', { className: 'soft small' }, 'This removes ads that come from the website itself, and the empty boxes they leave. It takes about a minute to set up.'), h('button', { className: 'pill main', onclick: () => go('web') }, 'Set up'))] : []),
        ...(web === 'failed' ? [h('div', { className: 'notice' }, h('p', {}, `Web pages aren't being cleaned right now. ${s.webError}`), h('button', { className: 'pill', onclick: () => quiet(call('checkCertificate')) }, 'Try again'))] : []));
    };
    return [h('div', { className: 'hero' }, button, h('div', {}, title, sub), knob), notices, h('div', { className: 'parts' }, rows.map((r) => r.el))];
  },

  web() {
    const s = S.status;
    const make = h('button', { className: 'pill main', onclick: async () => { make.disabled = true; make.textContent = 'Saving'; try { await call('certificate'); saved = true; toast('The certificate is in your Downloads folder.'); } catch { /* the message is already on screen */ } shownKey = ''; render(); } }, saved ? 'Save it again' : 'Save certificate');
    const step = (n, done, title, note, control) => h('li', { className: 'card rise' + (done ? ' done' : ''), style: { '--i': n } }, h('i', {}, done ? '\u2713' : n), h('div', {}, text(title, note), control));
    const intro = head('web', 'Clean web pages', 'Works in Chrome, Edge, Brave, Opera and Samsung Internet. Firefox and other apps don\u2019t accept such a certificate, so there only ad servers are blocked.', s.trusted && 'filterHttps');
    if (s.trusted) {
      return [intro, group(0, 'Now', row(!S.config.enabled ? 'Waiting for protection' : !S.config.filterHttps ? 'Off' : s.web === 'on' ? 'Web pages are being cleaned' : s.web === 'starting' ? 'Starting' : "It isn't working right now", s.webError || (s.web === 'on' ? 'Close Chrome and open it again if a page was already open.' : ''))),
        S.config.enabled && s.web === 'failed' && h('div', { className: 'section' }, h('button', { className: 'pill', onclick: () => quiet(call('checkCertificate')) }, 'Try again')),
        group(1, 'On web pages', option('pageButton', 'Small button on web pages', 'Sits at the right edge of a page. Tap it to show or hide the ads of that site, or to hide something yourself.'),
          S.config.buttonHidden.length ? row('Sites without the button', S.config.buttonHidden.join(', '), h('button', { className: 'pill', onclick: () => change({ buttonHidden: [] }) }, 'Show')) : null),
        group(2, 'Never open these sites', lead('Banks and sign-in pages. Their traffic goes straight through, unread.'), sites('excludedHosts', 'mybank.com')),
        group(3, 'Take it back', link('Remove the certificate', 'In the list that opens, tap AdSwatter, then Remove.', () => open('certificates')))];
    }
    return [intro, h('ol', { className: 'steps' },
      step(1, saved, 'Save the certificate', 'AdSwatter makes it on this phone, so that it can take ads out of secure pages. Its key is locked on this phone and never leaves it.', make),
      step(2, false, 'Open Android\u2019s settings', 'Search there for "CA certificate" and tap it. Android warns that your data could be read. That is about certificates in general: AdSwatter reads pages only on this phone. Tap "Install anyway".', h('button', { className: 'pill', disabled: !saved, onclick: () => open('certificate') }, 'Open settings')),
      step(3, false, 'Pick the file', 'Choose "AdSwatter certificate" in Downloads. Then come back here, and it starts by itself.')),
    group(4, 'Good to know', row('Android may show "Network may be monitored"', 'It shows this for every certificate that you add yourself.'), row('Your bank stays private', 'Bank and sign-in pages are never opened, and neither is the secure traffic of other apps.'))];
  },

  ads() {
    const rules = h('textarea', { rows: 5, spellcheck: false, autocapitalize: 'off', value: S.config.rules, placeholder: '||ads.example.com^', 'aria-label': 'My rules' });
    return [head('ads', 'Ad blocker', 'Blocks ad companies in your apps, and takes ads out of web pages.', 'adBlocking'), dim('adBlocking',
      group(0, 'Show ads on these sites', lead(S.status.trusted ? 'Turn on the sites where you want to see ads. Scam sites and other trackers stay blocked. Reload the page after a change.' : 'This works on web pages, once "Clean web pages" is set up. For whole apps, use Apps.'),
        AD_SITES.map(([name, id]) => member('adSites', name, id)), option('showSearchAds', 'Search results', 'Google, Bing and other search engines.'), h('div', { className: 'row stack' }, h('span', {}, text('Another site', 'Type its address.')), sites('adSites', 'example.com', AD_SITES.map((s) => s[1])))),
      group(1, 'Show ads in these browsers', AD_BROWSERS.map(([name, id, note]) => member('adBrowsers', name, id, note))),
      group(2, 'Filter lists', row(`${fmt(S.status.rules)} rules in use`, 'New ones are fetched every day.', h('button', { className: 'pill', disabled: S.status.busy, onclick: () => quiet(call('update').then(() => toast(S.status.failed.length ? 'Some lists could not be updated.' : 'Your filters are up to date.'))) }, S.status.busy ? 'Updating' : 'Update')),
        link('Add a list', 'Only add lists you trust.', addList)),
      listGroup(3, 'For all apps', 'apps'), listGroup(4, 'For web pages', 'ads'), listGroup(5, 'Annoyances on web pages', 'annoyances'), listGroup(5, 'Added by you', 'custom'),
      group(6, 'My rules', lead('One rule per line. What you hide or allow is saved here too.'), rules, h('div', { style: { padding: '12px 0 14px' } }, h('button', { className: 'pill', onclick: () => { rules.dirty = false; change({ rules: rules.value }).then(() => toast('Your rules are saved.')); } }, 'Save rules'))),
      group(6, 'Allowed sites', lead("AdSwatter does nothing at all on these sites. Use it if a page or an app doesn't work."), sites('allowedSites', 'example.com')))];
  },

  apps() {
    const list = h('div', { className: 'card rows' }); const search = h('input', { type: 'text', placeholder: 'Search apps', 'aria-label': 'Search apps', style: { width: '100%' }, oninput: () => draw() });
    const draw = () => {
      const q = search.value.toLowerCase(); const off = S.config.adApps;
      const shown = (apps || []).filter((a) => a.name.toLowerCase().includes(q)).sort((a, b) => first.includes(b.id) - first.includes(a.id));
      list.replaceChildren(...(shown.length ? shown.map((a) => { const t = toggle(!off.includes(a.id), (v) => change({ adApps: v ? S.config.adApps.filter((x) => x !== a.id) : [...S.config.adApps, a.id] }), false, a.name); return h('div', { className: 'row' }, h('img', { src: 'icon/' + a.id, alt: '', loading: 'lazy' }), h('label', { className: 'text', htmlFor: t.id }, text(a.name, off.includes(a.id) ? 'Shows its ads' : null)), t); }) : [h('p', { className: 'empty' }, apps ? 'No app has that name.' : 'Loading your apps')]));
    };
    const first = [...S.config.adApps];
    quiet(call('apps').then((a) => { apps = a; if (list.isConnected) draw(); }));
    draw();
    return [head('apps', 'Apps', 'Turn an app off here to see its ads, or if it doesn\u2019t work with AdSwatter.', 'otherPrograms'),
      group(0, 'What it can do in apps', row('Most games and free apps', 'Their ads come from ad companies, which are blocked.'), row('YouTube, Facebook and Instagram apps', 'Their ads come from the same servers as the videos and posts, so they stay. Only their websites in Chrome can be cleaned.')),
      h('section', { className: 'section rise ' + (S.config.otherPrograms ? '' : 'dim'), style: { '--i': 2 } }, h('div', { style: { 'margin-bottom': '10px' } }, search), list)];
  },

  log() {
    const list = h('div', {}); let entries = []; let only = 'blocked'; let after = 0; let hold = 0;
    const search = h('input', { type: 'text', placeholder: 'Search sites and apps', 'aria-label': 'Search sites and apps', autocapitalize: 'off', oninput: () => draw() });
    const seg = h('div', { className: 'seg' }, [['blocked', 'Blocked'], ['all', 'Everything']].map(([k, t]) => h('button', { 'aria-pressed': k === only, onclick: (e) => { only = k; for (const b of seg.children) b.setAttribute('aria-pressed', b === e.target); draw(); } }, t)));
    const where = (e) => (e.type === 'name' ? (e.app ? 'in ' + e.app : 'in an app') : e.type === 'connection' ? 'in an app' : 'on ' + e.site);
    const draw = () => {
      const q = search.value.toLowerCase();
      const shown = entries.filter((e) => (only === 'all' || e.action === 'blocked') && (!q || e.host.includes(q) || e.site.includes(q) || (e.app || '').toLowerCase().includes(q))).slice(-80).reverse();
      list.replaceChildren(...(shown.length ? shown.map((e) => h('button', { className: 'entry', onclick: () => detail(e) }, h('i', { className: e.action === 'blocked' ? e.by : '' }),
        h('span', {}, h('p', {}, e.host), h('p', { className: 'soft small' }, `${e.action === 'blocked' ? KIND[e.by] + ' blocked' : 'Allowed'} ${where(e)}, ${new Date(e.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`))))
        : [h('p', { className: 'empty' }, entries.length ? 'Nothing matches.' : 'Use an app or open a website, and what AdSwatter blocks shows up here.')]));
    };
    const detail = async (e) => {
      const can = e.action === 'blocked' && ['ads', 'trackers'].includes(e.by); const own = `@@||${e.host}^`;
      const yes = await ask({ title: e.host, text: `${e.action === 'blocked' ? KIND[e.by] + ' blocked' : 'Allowed'} ${where(e)}. ${can ? 'Allow it if something stopped working.' : e.action === 'blocked' ? '' : 'Block it if it looks like an ad.'}`, ok: can ? 'Allow it' : e.action === 'blocked' ? 'Close' : 'Block it' });
      if (!yes || (e.action === 'blocked' && !can)) return;
      const rest = S.config.rules.split('\n').filter((r) => r && r !== own && r !== `||${e.host}^`);
      change({ rules: [...rest, can ? own : `||${e.host}^`].join('\n') }).then(() => toast(`${e.host} is ${can ? 'allowed' : 'blocked'} from now on. You can undo this in Ad blocker, My rules.`));
    };
    // The list stands still while someone reads further down.
    const load = async () => { const more = await call('recent', { after }); if (!more.length) return; entries = [...entries, ...more].slice(-1000); after = entries[entries.length - 1].id; if (Date.now() > hold && list.getBoundingClientRect().top > -40) draw(); };
    list.addEventListener('pointerdown', () => { hold = Date.now() + 1500; });
    const bars = h('div', { className: 'bars' }); const field = h('div', { id: 'bubbles' }); let gathered = null; const since = h('p', { className: 'soft small' });
    live.stats = () => {
      quiet(load());
      const { week, top, total } = S.stats; const sum = (x) => x.ads + x.trackers + x.threats; const high = Math.max(1, ...week.map(sum));
      since.textContent = `${fmt(sum(total))} since ${new Date(S.stats.since + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}`;
      if (!bars.children.length) bars.append(...week.map(() => h('div', {}, h('b', { className: 'num' }), h('span', { className: 'bar' }), h('span', { className: 'soft' }))));
      week.forEach((x, i) => {
        const [n, bar, day] = bars.children[i].children; const v = sum(x);
        n.textContent = v ? fmt(v) : ''; bar.style.height = `calc((100% - 50px) * ${v / high})`; bar.classList.toggle('today', i === 6);
        day.textContent = i === 6 ? 'Today' : new Date(x.day + 'T00:00').toLocaleDateString(undefined, { weekday: 'short' });
      });
      const key = top.map((t) => t.host).join(); if (key !== gathered && field.clientWidth) { gathered = key; bubbles(field, top); }
    };
    draw(); setTimeout(() => live.stats && live.stats(), 30);
    return [head('log', 'Activity', 'What AdSwatter blocked and what it let through.'), h('div', { className: 'card week rise' }, h('div', { className: 'head' }, h('h2', {}, 'Blocked this week'), since), bars),
      h('section', { className: 'section rise', style: { '--i': 1 } }, h('h2', { className: 'group' }, 'Blocked most often'), field),
      h('section', { className: 'section rise', style: { '--i': 2 } }, h('h2', { className: 'group' }, 'Latest'), h('div', { className: 'card' }, h('div', { className: 'tools' }, search, seg), list))];
  },

  tracking() {
    const minutes = h('input', { type: 'number', min: 0, max: 525600, value: S.config.cookieMinutes, style: { width: '104px' }, 'aria-label': 'Minutes', onchange: (e) => change({ cookieMinutes: +e.target.value }) });
    const block = (k, t, n) => row(t, n, toggle(S.config.block[k], (v) => change({ block: { ...S.config.block, [k]: v } })));
    return [head('tracking', 'Tracking protection', 'Stops companies from following you from app to app and site to site.', 'tracking'), dim('tracking', !S.status.trusted && group(0, 'For all apps', row('Tracking companies are blocked', 'The settings below work on web pages, once "Clean web pages" is set up.')), listGroup(1, 'Tracker filters', 'trackers'),
      group(2, 'Your identity on web pages', option('sendDnt', 'Ask sites not to track me', 'Sends the Do Not Track and Global Privacy Control signals.'), option('hideSearches', 'Hide what I searched for', "Sites you open from a search page can't see your search."),
        option('stripTracking', 'Remove tracking codes from links', 'Cuts utm, fbclid, gclid and similar codes. Leave this off if you test ad campaigns.'), option('hideReferrer', 'Hide which page I came from', 'Other sites only see their own address.')),
      group(3, 'Cookies from other companies', option('limitCookies', 'Make them expire early', "Cookies set by companies whose site you aren't visiting."), S.config.limitCookies && row('Expire after', 'In minutes. 0 blocks them completely.', minutes)),
      group(4, 'Browser features', block('webrtc', 'Block WebRTC', 'Video calls in the browser will stop working.'), block('push', 'Block notification requests', 'No more "allow notifications" questions.'), block('location', 'Block location', 'Sites are told that you said no.')))];
  },

  safety() {
    const n = S.stats.total.threats;
    return [head('safety', 'Safe browsing', 'Stops known scam sites in every app and browser.', 'browsingSecurity'), dim('browsingSecurity', group(0, 'So far', row(n ? `${fmt(n)} scam ${n === 1 ? 'site' : 'sites'} stopped` : 'No scam sites met yet', S.status.trusted ? 'In Chrome you see a warning, and can still open the site if you are sure about it.' : 'The site does not open. If you are sure about it, add it to Allowed sites in Ad blocker.')), listGroup(1, 'Threat filters', 'threats'))];
  },

  family() {
    const off = !S.config.parental;
    return [head('family', 'Family', 'Blocks adult sites in every app on this phone.', 'parental'), dim('parental',
      group(0, 'On web pages', !S.status.trusted && lead('These two work once "Clean web pages" is set up.'), option('safeSearch', 'Safe search', 'For Google, Bing, DuckDuckGo, Yahoo and YouTube.', off), option('blockPrograms', 'Block app downloads', 'Stops .apk and similar files from websites.', off)),
      group(1, 'Sites to block', lead('These are blocked while Family is on.'), sites('parentalBlock', 'games.example.com')), group(2, 'Sites that are always fine', h('div', { style: { height: '14px' } }), sites('parentalAllow', 'school.example.com')),
      group(3, 'Password', h('div', { className: 'row stack' }, h('span', {}, text(S.hasPassword ? 'A password protects these settings' : 'Protect these settings with a password', 'It is also needed to turn off protection in AdSwatter. Android\u2019s own settings can still turn it off.')), h('div', { className: 'two' },
        h('button', { className: 'pill', onclick: async () => { const v = await ask({ title: 'Choose a family password', fields: [{ type: 'password', placeholder: 'New password' }], ok: 'Save' }); if (v && v[0]) quiet(call('password', { next: v[0] }).then(() => toast('The password is saved.'))); } }, S.hasPassword ? 'Change' : 'Set password'),
        S.hasPassword && h('button', { className: 'pill', onclick: () => quiet(call('password', { next: '' }).then(() => toast('The password is removed.'))) }, 'Remove')))))];
  },

  settings() {
    const scripts = S.config.userscripts; const s = S.status;
    return [head('settings', 'Settings', 'How AdSwatter works on this phone.'),
      group(0, 'In the background', s.unlimited && !s.restricted ? row('Runs in the background', 'It keeps going when you close the app, and starts with the phone.') : link('Let it run in the background', 'Some phones stop apps to save battery, and then ads come back. Tap here and choose Allow.', () => open('battery')),
        link('Always-on VPN', `${s.alwaysOn ? 'It is on.' : 'Android then starts AdSwatter by itself.'} Leave "Block connections without VPN" off.`, () => open('vpn'))),
      group(1, 'Web pages', link('Clean web pages', s.web === 'on' ? 'On' : s.trusted ? 'Off' : 'Not set up yet', () => go('web'))),
      group(2, 'Userscripts', link('Add a script', 'Small scripts that change how a site works. Only add scripts you trust.', addScript),
        scripts.map((x, i) => h('div', { className: 'row' }, h('span', { className: 'text' }, h('b', {}, x.name)), h('button', { className: 'pill', onclick: () => change({ userscripts: scripts.filter((_, j) => j !== i) }) }, 'Remove'), toggle(x.enabled, (v) => change({ userscripts: scripts.map((y, j) => (j === i ? { ...y, enabled: v } : y)) }), false, x.name)))),
      group(3, 'Your data', h('div', { className: 'row stack' }, h('span', {}, text('Settings file', 'Move your settings to another phone or a computer.')), h('div', { className: 'two' }, h('button', { className: 'pill', onclick: () => quiet(call('importSettings').then((x) => x && toast('Your settings are loaded.'))) }, 'Import'), h('button', { className: 'pill', onclick: () => quiet(call('exportSettings').then((x) => x && toast('Your settings are saved.'))) }, 'Export'))),
        row('Statistics', 'Only counts are kept. The addresses you visit are never saved.', h('button', { className: 'pill', onclick: () => quiet(call('resetStats').then(() => toast('The counts start again from zero.'))) }, 'Reset'))),
      group(4, 'More', link('Help', 'Quick answers', () => go('help')), row(`AdSwatter ${S.version}`, 'Developed by Sabbir'))];
  },

  help() {
    return [head('help', 'Help', 'Quick answers, and what AdSwatter does on this phone.'),
      group(0, 'An app or a site does not work', row('An app', 'Turn it off in Apps. AdSwatter then leaves it alone.'), h('div', { className: 'row stack' }, h('span', {}, text('A site', 'Type its address, and AdSwatter leaves it alone.')), sites('allowedSites', 'example.com'))),
      group(1, 'Common questions', row('I still see ads in YouTube or Facebook', 'Their apps get ads from the same servers as the videos and posts, so they can\u2019t be told apart from outside. Open the website in Chrome instead, with "Clean web pages" set up.'),
        row('I still see an ad on a web page', 'Tap the small AdSwatter button at the edge of the page, then "Hide something on this page".'), row('Why is there a key in the status bar?', 'Android shows it for every VPN. AdSwatter uses that way in only to see which addresses apps ask for. Your traffic isn\u2019t sent to any other server.'),
        row('Can I use another VPN too?', 'No. Android allows one at a time.'), link('How do I remove AdSwatter?', 'Uninstall it like any app. If you added its certificate, remove that here first.', () => open('certificates'))),
      group(2, 'Your privacy', row('Everything stays on this phone', 'AdSwatter has no account and sends nothing about you to anyone.'), row('What it saves', 'Only counts and the names of blocked companies. The pages you visit are never saved.'), row('What it downloads', 'Filter lists, once a day, from the projects that make them.')),
      group(3, 'About', row(`AdSwatter ${S.version}`, 'Developed by Sabbir. Free to use, with no account and no subscription. Filter lists by AdGuard, EasyList, uBlock Origin, Scam Blocklist and Steven Black, each under its own licence.'), link('Licences', null, () => go('licences')), link('Send a report', 'If something is wrong. It has no web addresses in it, and you choose who gets it.', () => quiet(call('report'))))];
  },

  licences() {
    const body = h('pre', { className: 'licences' }, 'Loading');
    quiet(call('licences').then((t) => { body.textContent = t; }));
    return [backTo(), h('h1', {}, 'Licences'), body];
  },
};

let saved = false;
async function addList() {
  const v = await ask({ title: 'Add a filter list', text: 'Paste the address of a list. Only add lists you trust.', fields: [{ placeholder: 'Name' }, { placeholder: 'https://' }], ok: 'Add' });
  if (!v) return;
  if (!/^https:\/\/\S+$/.test(v[1].trim())) { toast('The address must start with https://'); return; }
  change({ customLists: [...S.config.customLists, { name: v[0].trim() || v[1].trim(), url: v[1].trim() }] });
}
async function addScript() {
  const v = await ask({ title: 'Add a userscript', text: 'Paste the whole script. It can read and change the pages it runs on.', fields: [{ tag: 'textarea', rows: 7, placeholder: '// ==UserScript==' }], ok: 'Add' });
  if (!v || !v[0].trim()) return;
  if (!/\/\/\s*@(match|include)\s/.test(v[0])) { toast('The script needs a @match line that says where it runs.'); return; }
  change({ userscripts: [...S.config.userscripts, { enabled: true, name: (/@name\s+(.+)/.exec(v[0]) || [])[1] || 'Untitled script', code: v[0] }] });
}

function bubbles(field, items) {
  field.replaceChildren();
  if (!items.length) return field.append(h('div', { className: 'empty' }, 'The companies you block most will gather here.'));
  const gap = .07; const placed = []; const W = field.clientWidth; const H = field.clientHeight; const aspect = W / H;
  for (const it of items) {
    const r = Math.max(.24, Math.sqrt(it.count / items[0].count)); let best = { x: 0, y: 0, r };
    if (placed.length) {
      const spots = placed.length === 1 ? [...Array(24)].map((_, i) => ({ x: Math.cos(i / 12 * Math.PI) * (1 + r + gap), y: Math.sin(i / 12 * Math.PI) * (1 + r + gap), r })) : [];
      for (const a of placed) for (const b of placed) {
        if (a === b) continue;
        const ra = a.r + r + gap; const rb = b.r + r + gap; const dx = b.x - a.x; const dy = b.y - a.y; const d = Math.hypot(dx, dy);
        if (d > ra + rb) continue;
        const l = (ra * ra - rb * rb + d * d) / (2 * d); const c = Math.sqrt(Math.max(0, ra * ra - l * l));
        spots.push({ x: a.x + (l * dx - c * dy) / d, y: a.y + (l * dy + c * dx) / d, r });
      }
      const far = (s) => Math.hypot(s.x / aspect, s.y);
      best = spots.filter((s) => placed.every((p) => Math.hypot(s.x - p.x, s.y - p.y) >= s.r + p.r + gap - 1e-6)).sort((a, b) => far(a) - far(b))[0];
      if (!best) continue;
    }
    placed.push({ ...best, it });
  }
  const x0 = Math.min(...placed.map((p) => p.x - p.r)); const x1 = Math.max(...placed.map((p) => p.x + p.r));
  const y0 = Math.min(...placed.map((p) => p.y - p.r)); const y1 = Math.max(...placed.map((p) => p.y + p.r));
  const k = Math.min((W - 20) / (x1 - x0), (H - 20) / (y1 - y0), 110);
  placed.forEach((p, i) => {
    const size = p.r * k * 2; const short = p.it.host.split('.').slice(-2).join('.');
    field.append(h('div', { className: 'bubble', onclick: () => toast(`${p.it.host}: ${fmt(p.it.count)} blocked`), 'data-host': p.it.host, style: { '--i': i, width: size + 'px', height: size + 'px', left: W / 2 + (p.x - (x0 + x1) / 2) * k + 'px', top: H / 2 + (p.y - (y0 + y1) / 2) * k + 'px' } },
      size > 74 && h('b', {}, short), size > 50 && h('span', { className: 'num small' }, fmt(p.it.count))));
  });
}

// ---- moving between pages ----
let shownKey = '';
const keyOf = () => (['protection', 'log', 'licences'].includes(page) ? page : page === 'apps' ? page + S.config.otherPrograms + S.config.adApps : page + JSON.stringify([S.config, { ...S.status, on: 0 }, S.hasPassword, page === 'safety' && S.stats.total.threats]));
// A tap gets lost if the button under the finger is drawn anew, so news from the app waits until the finger is up.
let touching = false; let lifted = 0;
addEventListener('pointerdown', () => { clearTimeout(lifted); touching = true; }, true);
for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => { clearTimeout(lifted); lifted = setTimeout(() => { touching = false; render(); }, 350); }, true);

function render(move) {
  if (!S || (touching && !move)) return;
  document.body.classList.toggle('resting', !S.config.enabled && S.stats.total.ads + S.stats.total.trackers > 0);
  const key = keyOf();
  if (!move && key === shownKey) { live.stats && live.stats(); return; }
  // Never redraw under someone who is typing.
  if (!move && document.activeElement?.dirty) return;
  shownKey = key;
  const old = $('#stage').lastElementChild; const scroll = old?.scrollTop || 0;
  live = {};
  const next = h('section', { className: 'page' + (move ? ' enter' : '') }, VIEWS[page]());
  if (move && old && !calm) { for (const e of [...$('#stage').children]) if (e !== old) e.remove(); old.classList.remove('enter'); old.classList.add('leave'); setTimeout(() => old.remove(), 190); $('#stage').append(next); } else $('#stage').replaceChildren(next);
  if (!move) next.scrollTop = scroll;
  live.stats && live.stats();
}
const tabOf = (p) => (PAGES[p].tab ? p : tabOf(PAGES[p].from));
function go(to) {
  if (to === page && shownKey) { $('#stage').lastElementChild?.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  page = to;
  for (const b of $('#rail').querySelectorAll('button')) (b.dataset.to === tabOf(to) ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  for (const d of $('#backdrops').children) d.classList.toggle('on', d.dataset.of === to);
  place();
  render(true);
}
// Android's back gesture. False means that there is nothing left to go back to.
window.back = () => {
  if ($('#dialog').open) { $('#dialog').close(); return true; }
  if (page === 'protection') return false;
  go(PAGES[page].from || 'protection');
  return true;
};
const marker = h('div', { id: 'marker', 'aria-hidden': true }); $('#rail').append(marker);
const place = () => { const b = $('#rail [aria-current]'); if (b) { marker.style.width = b.offsetWidth + 'px'; marker.style.transform = `translateX(${b.offsetLeft}px)`; } };
addEventListener('resize', place);
for (const [id, c] of Object.entries(PAGES)) {
  $('#backdrops').append(h('div', { 'data-of': id, style: { '--glow': c.glow + 'bf', '--warm': c.warm + 'a6', '--from': c.top, '--to': c.bottom } }));
  if (c.tab) $('#rail').append(h('button', { 'data-to': id, onclick: () => go(id) }, icon(id), c.tab));
}
const typed = (e) => e.matches?.('textarea, input:not([type=checkbox])');
document.addEventListener('input', (e) => { if (typed(e.target) && !/^Search/.test(e.target.placeholder)) e.target.dirty = true; });
document.addEventListener('change', (e) => { e.target.dirty = false; });
document.addEventListener('focusin', (e) => { if (typed(e.target)) { document.body.classList.add('typing'); setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 350); } });
document.addEventListener('focusout', () => { document.body.classList.remove('typing'); if (S) setTimeout(() => render(), 50); });

still.get_state = (s) => { S = s; render(); };
still.get_stats = (s) => { if (S) { S.stats = s; live.stats && live.stats(); } };
quiet(call('get').then((s) => { S = s; go('protection'); }));
