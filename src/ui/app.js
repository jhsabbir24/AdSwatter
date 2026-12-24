'use strict';
const $ = (s) => document.querySelector(s);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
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
  settings: '<path d="M3 6h9M18 6h3M3 12h3M12 12h9M3 18h11M20 18h1"/><circle cx="15" cy="6" r="2.500"/><circle cx="9" cy="12" r="2.500"/><circle cx="17" cy="18" r="2.500"/>',
};
const PAGES = [
  ['protection', 'Protection', { glow: '#2e46d8', warm: '#5a1c7c', top: '#1c0f4a', bottom: '#0c0630' }],
  ['ads', 'Ad blocker', { glow: '#0e7c86', warm: '#14508f', top: '#0a3a46', bottom: '#061528' }],
  ['tracking', 'Tracking', { glow: '#8c2a6b', warm: '#4a2391', top: '#3a0f3f', bottom: '#14062c' }],
  ['safety', 'Safety', { glow: '#a03c2c', warm: '#7a1c5e', top: '#451526', bottom: '#190620' }],
  ['family', 'Family', { glow: '#12745a', warm: '#1b5c86', top: '#0b3b36', bottom: '#051a22' }],
  ['log', 'Filtering log', { glow: '#7a1fc0', warm: '#8a1766', top: '#2c0d52', bottom: '#12052e' }],
  ['settings', 'Settings', { glow: '#4a3aa8', warm: '#3a2c6e', top: '#1c0f4a', bottom: '#0c0630' }],
];
const icon = (id) => { const el = h('span', { className: 'icon', 'aria-hidden': true }); el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="#d9d0ff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[id]}</svg>`; return el; }; // fixed text from this file
const SWATTER = 'M3.600 12h8.600M12.200 10.200q0-1.200 1.200-1.200h5q1.200 0 1.200 1.200v3.600q0 1.200-1.200 1.200h-5q-1.200 0-1.200-1.200z';
const mark = () => { const el = h('div', { className: 'mark' }); el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(0 -1.500) rotate(-36 12 12)"><path d="${SWATTER}" stroke="#4a2cb8" stroke-width="1.500"/><path d="${SWATTER}" stroke="#fff" stroke-width=".700"/><path d="M14.700 9v6M17.100 9v6M12.200 12h7.400" stroke="#fff" stroke-width=".320"/></g></svg>`; return el; }; // fixed text from this file
const KIND = { ads: 'Ad', trackers: 'Tracker', threats: 'Scam site', parental: 'Parental control' };
const fmt = (n) => (n >= 100000 ? Math.round(n / 1000).toLocaleString() + 'K' : n.toLocaleString());

let S; let page = 'protection'; let live = {}; let toastTimer;
function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 4200); }
async function call(name, args, again = true) {
  const r = await window.still[name](args);
  if (r.ok) return r.value;
  if (r.error === 'LOCKED' && again && await unlock()) return call(name, args, false);
  if (r.error !== 'LOCKED') toast(r.error);
  shownKey = ''; // a switch that was refused has to go back
  render();
  throw new Error(r.error);
}
const change = (patch) => call('change', { patch }).catch(() => {});

function ask({ title, text, fields = [], ok = 'OK', danger }) {
  return new Promise((resolve) => {
    const d = $('#dialog');
    const inputs = fields.map((f) => h(f.tag || 'input', { type: f.type || 'text', placeholder: f.placeholder, 'aria-label': f.placeholder, rows: f.rows, spellcheck: false }));
    const done = (v) => { d.onclose = null; d.close(); resolve(v); };
    d.replaceChildren(h('form', { onsubmit: (e) => { e.preventDefault(); done(inputs.length ? inputs.map((i) => i.value) : true); } },
      h('h2', {}, title), text && h('p', { className: 'soft' }, text), inputs,
      h('div', { className: 'end' }, h('button', { type: 'button', className: 'pill', onclick: () => done(null) }, 'Cancel'), h('button', { className: 'pill main' }, ok))));
    d.onclose = () => resolve(null);
    d.showModal();
  });
}
async function unlock() {
  const v = await ask({ title: 'Enter the family password', fields: [{ type: 'password', placeholder: 'Password' }], ok: 'Unlock' });
  if (!v) return false;
  const ok = (await window.still.unlock({ password: v[0] })).value;
  if (!ok) toast("That password isn't right.");
  return ok;
}

// ---- pieces ----
const row = (title, note, control) => h('div', { className: 'row' }, h('label', { className: 'text', htmlFor: control?.id }, h('b', {}, title), note && h('p', { className: 'soft small' }, note)), control);
const when = (t) => (t ? 'Updated ' + new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'Not downloaded yet');
function listGroup(i, title, g) {
  const mine = S.status.lists.filter((l) => l.group === g);
  return mine.length ? group(i, title, mine.map((l) => {
    const r = row(l.name, `${l.about} ${when(l.updated)}.`, toggle(l.enabled, (v) => change(g === 'custom' && !v ? { customLists: S.config.customLists.filter((x) => x.url !== l.url) } : { lists: { ...S.config.lists, [l.id]: v } })));
    r.title = `${l.url}\nLicence: ${l.licence || 'see the list'}`;
    return r;
  })) : null;
}
let ids = 0;
// Every kind of protection opens with its name, what it does and its switch.
const moduleHead = (id, title, note, key) => h('div', { className: 'module' }, icon(id), h('div', {}, h('h1', {}, title), h('p', { className: 'soft' }, note)), key && toggle(S.config[key], (v) => change({ [key]: v }), false, title));
const toggle = (on, set, disabled, label) => h('input', { type: 'checkbox', 'aria-label': label, id: 'c' + ids++, className: 'switch', checked: on, disabled, onchange: (e) => set(e.target.checked) });
const dim = (key, ...kids) => h('div', { className: 'scroll' + (S.config[key] ? '' : ' dim') }, kids);
const option = (key, title, note, disabled) => row(title, note, toggle(S.config[key], (v) => change({ [key]: v }), disabled));
const group = (i, title, ...kids) => h('section', { className: 'section rise' + (title === 'Password' ? ' always' : ''), style: { '--i': i } }, h('h2', { className: 'group' }, title), h('div', { className: 'card rows' }, kids));
function sites(key, placeholder) {
  const input = h('input', { type: 'text', placeholder, 'aria-label': placeholder });
  const add = () => { const v = input.value.trim(); if (!v) return; input.dirty = false; input.value = ''; change({ [key]: [...S.config[key], v] }); };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && add());
  return [h('div', { className: 'addrow' }, input, h('button', { className: 'pill', onclick: add }, 'Add')),
    S.config[key].length ? h('div', { className: 'chips' }, S.config[key].map((s) => h('span', { className: 'chip' }, s, h('button', { 'aria-label': 'Remove ' + s, onclick: () => change({ [key]: S.config[key].filter((x) => x !== s) }) }, '×')))) : null];
}

// ---- the shield: it fills with water when protection is on ----
function fillShield(button) {
  const canvas = h('canvas', { width: 600, height: 652 });
  const shape = new Path2D(); shape.addPath(new Path2D(SHIELD), new DOMMatrix([31.6, 0, 0, 31.6, -79, -56]));
  button.prepend(canvas);
  const g = canvas.getContext('2d');
  let level = 0; let speed = 0; let t = 0; let last = 0;
  const wave = (offset, color, height, y) => {
    g.beginPath(); g.moveTo(0, 652);
    for (let x = 0; x <= 600; x += 12) g.lineTo(x, y + Math.sin(x / 95 + t * 1.1 + offset) * height + Math.sin(x / 47 - t * .8 + offset) * height * .35);
    g.lineTo(600, 652); g.fillStyle = color; g.fill();
  };
  const frame = (now) => {
    if (!canvas.isConnected) return;
    requestAnimationFrame(frame);
    if (document.hidden || now - last < 30) return;
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    const target = button.classList.contains('off') ? .16 : .78;
    speed += ((target - level) * 26 - speed * 6.5) * dt;
    level = calm ? target : level + speed * dt;
    if (!calm) t += dt;
    const h0 = 5 + Math.min(30, Math.abs(speed) * 55);
    g.clearRect(0, 0, 600, 652); g.save(); g.clip(shape);
    const back = g.createLinearGradient(0, 0, 0, 652); back.addColorStop(0, '#4a3aa8'); back.addColorStop(1, '#150a3e'); g.fillStyle = back; g.fillRect(0, 0, 600, 652);
    const y = 652 * (1 - level);
    wave(2, 'rgba(116,150,255,.35)', h0 * 1.2, y - 12);
    const fill = g.createLinearGradient(0, y, 0, 652);
    fill.addColorStop(0, '#3d7df2'); fill.addColorStop(.45, '#6a3fe0'); fill.addColorStop(1, '#9c2fb8');
    wave(0, fill, h0, y);
    g.restore(); g.lineWidth = 7; g.strokeStyle = 'rgba(214,204,255,.85)'; g.stroke(shape);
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
    if (!S.config.setupDone) return setup();
    const button = h('button', { id: 'shield', 'aria-label': 'Protection', onclick: () => change({ enabled: !S.config.enabled }) });
    button.append(mark());
    fillShield(button);
    const knob = toggle(S.config.enabled, (v) => change({ enabled: v }), false, 'Protection'); knob.classList.add('big-switch');
    const title = h('h1', { className: 'status' }); const sub = h('p', { className: 'soft' });
    const count = (kind, name, page_, i) => { const v = h('div', { className: 'big num' }, '0'); return [h('button', { className: 'card tilt count rise', style: { '--i': i }, onclick: () => go(page_) }, icon(page_), h('div', {}, v, h('p', { className: 'soft' }, name))), v]; };
    const [a, av] = count('ads', 'Blocked ads', 'ads', 1); const [b, bv] = count('trackers', 'Blocked trackers', 'tracking', 2); const [c, cv] = count('threats', 'Blocked threats', 'safety', 3);
    const modules = [['adBlocking', 'Ad blocker', 'ads'], ['tracking', 'Tracking protection', 'tracking'], ['browsingSecurity', 'Safe browsing', 'safety'], ['parental', 'Family', 'family']];
    const chips = h('div', { className: 'modules rise', style: { '--i': 0 } });
    const bars = h('div', { className: 'bars' }); const notices = h('div'); const since = h('span', { className: 'soft small' });
    live.stats = () => {
      const { total, week } = S.stats; const on = S.config.enabled && S.status.ready;
      button.classList.toggle('off', !on); button.setAttribute('aria-pressed', on); knob.checked = S.config.enabled;
      title.textContent = !S.config.enabled ? 'Protection is off' : S.status.ready ? 'Protection is on' : 'Starting protection';
      const lists = S.status.lists.filter((l) => l.enabled && l.group !== 'adult').length;
      sub.textContent = !S.config.enabled ? 'Ads and trackers can load on every site.' : S.status.busy ? 'Refreshing your filter lists.' : `${lists} filter lists, ${fmt(S.status.rules)} rules`;
      const look = modules.map(([k]) => S.config[k] && on).join();
      if (chips.dataset.look !== look) { chips.dataset.look = look; chips.replaceChildren(...modules.map(([k, name, p]) => h('button', { className: S.config[k] && on ? 'on' : '', onclick: () => go(p) }, h('i'), `${name} ${S.config[k] && on ? 'on' : 'off'}`))); }
      countUp(av, total.ads); countUp(bv, total.trackers); countUp(cv, total.threats);
      since.textContent = `Counting since ${new Date(S.stats.since + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}`;
      const sum = (x) => x.ads + x.trackers + x.threats; const most = Math.max(1, ...week.map(sum));
      if (!bars.children.length) bars.append(...week.map(() => h('div', {}, h('b', { className: 'num small' }), h('div', { className: 'stack' }, ['ads', 'trackers', 'threats'].map((k) => h('span', { style: { background: `var(--${k})` } }))), h('span', { className: 'soft small' }))));
      week.forEach((x, i) => {
        const [top, stack, day] = bars.children[i].children;
        top.textContent = sum(x) ? fmt(sum(x)) : '';
        stack.style.height = `calc((100% - 52px) * ${sum(x) / most})`; stack.classList.toggle('has', sum(x) > 0);
        ['ads', 'trackers', 'threats'].forEach((k, j) => { stack.children[j].style.flex = x[k]; stack.children[j].hidden = !x[k]; });
        day.textContent = i === 6 ? 'Today' : new Date(x.day + 'T00:00').toLocaleDateString(undefined, { weekday: 'short' });
        bars.children[i].title = `${fmt(x.ads)} ads, ${fmt(x.trackers)} trackers, ${fmt(x.threats)} threats`;
      });
      const text = S.status.error || (S.status.other && `${S.status.other} is also running. Turn off its protection so that pages aren't filtered twice.`) || (S.status.failed.length ? `Couldn't refresh ${S.status.failed.map((f) => f.name).join(', ')}. The last copy is still in use.` : '');
      if (notices.dataset.t !== text) { notices.dataset.t = text; notices.replaceChildren(...(text ? [h('div', { className: 'card notice' }, h('span', {}, text))] : [])); }
    };
    return [h('div', { className: 'hero' }, button, h('div', { className: 'says' }, h('div', { className: 'line' }, title, knob), sub, chips)), notices,
      h('div', { className: 'counts' }, a, b, c),
      h('div', { className: 'card week rise', style: { '--i': 5 } }, h('div', { className: 'head' }, h('h2', {}, 'Blocked this week'), since, h('div', { className: 'legend' }, [['ads', 'Ads'], ['trackers', 'Trackers'], ['threats', 'Threats']].map(([k, t]) => h('span', {}, h('i', { style: { background: `var(--${k})` } }), t)))), bars)];
  },

  log() {
    const list = h('div', { className: 'scroll' }); const field = h('div', { id: 'bubbles' });
    const search = h('input', { type: 'text', placeholder: 'Search sites', 'aria-label': 'Search sites', oninput: () => draw() });
    let entries = []; let only = 'blocked'; let after = 0;
    const seg = h('div', { className: 'seg' }, [['blocked', 'Blocked'], ['all', 'Everything']].map(([k, t]) => h('button', { 'aria-pressed': k === only, onclick: (e) => { only = k; for (const b of seg.children) b.setAttribute('aria-pressed', b === e.target); draw(); } }, t)));
    const draw = () => {
      const q = search.value.toLowerCase();
      const top = list.scrollTop;
      const shown = entries.filter((e) => (only === 'all' || e.action === 'blocked') && (!q || e.host.includes(q) || e.site.includes(q))).slice(-150).reverse();
      list.replaceChildren(...(shown.length ? shown.map((e) => h('div', { className: 'entry', title: e.url, onmouseenter: () => light(e.host, true), onmouseleave: () => light(e.host, false) },
        h('span', { className: 'tag', style: e.action === 'blocked' ? { '--c': `var(--${e.by})` } : {} }, e.action === 'blocked' ? 'Blocked' : 'Allowed'),
        h('div', {}, h('p', {}, e.host), h('p', { className: 'soft small' }, `${e.action === 'blocked' ? KIND[e.by] : 'Request'} ${e.type === 'connection' ? 'from another program' : 'on ' + e.site}, ${new Date(e.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`)),
        e.action === 'blocked' && ['ads', 'trackers'].includes(e.by) ? h('button', { className: 'pill', onclick: () => { change({ rules: [S.config.rules, `@@||${e.host}^`].filter(Boolean).join('\n') }); toast(`${e.host} is allowed from now on. You can undo this in Ad blocker, My rules.`); } }, 'Allow') : h('span')))
        : [h('div', { className: 'empty' }, entries.length ? 'Nothing matches.' : 'Open a website and what AdSwatter blocks shows up here.')]));
      list.scrollTop = top;
    };
    const light = (host, on) => { for (const b of field.children) if (host.endsWith(b.dataset.host || '\0')) b.classList.toggle('lit', on); };
    const load = async () => { const more = await call('recent', { after }); if (more.length) { entries = [...entries, ...more].slice(-1000); after = entries.at(-1).id; if (!list.matches(':hover') || list.scrollTop < 4) draw(); } };
    let last = '';
    live.stats = () => { load(); const key = S.stats.top.map((t) => t.host).join(); if (key !== last && field.clientWidth) { last = key; bubbles(field, S.stats.top); } };
    draw(); setTimeout(() => live.stats && live.stats(), 30);
    return [moduleHead('log', 'Filtering log', 'Every request your browsers make, and what AdSwatter did with it.'), h('div', { className: 'split' }, h('div', { className: 'card log rise' }, h('div', { className: 'tools' }, search, seg), list),
      h('div', { style: { display: 'flex', 'flex-direction': 'column', 'min-height': 0 }, className: 'rise' }, h('div', { style: { flex: 1, position: 'relative', display: 'grid' } }, field), h('p', { className: 'soft small' }, 'Who tries to follow you most. Bigger means blocked more often.')))];
  },

  ads() {
    const names = { ads: 'Ad filters', annoyances: 'Annoyances', custom: 'Added by you' };
    const rules = h('textarea', { rows: 6, spellcheck: false, value: S.config.rules, placeholder: 'example.com##.banner', 'aria-label': 'My rules' });
    return [moduleHead('ads', 'Ad blocker', 'Removes banners, pop-ups and video ads from the pages you visit.', 'adBlocking'),
    dim('adBlocking', h('div', { className: 'listbar' }, h('p', { className: 'soft' }, `${fmt(S.status.rules)} rules in use`), h('button', { className: 'pill', onclick: addList }, 'Add a filter'), h('button', { className: 'pill main', disabled: S.status.busy, onclick: () => call('update').then(() => toast(S.status.failed.length ? 'Some lists could not be updated.' : 'Your filters are up to date.')).catch(() => {}) }, S.status.busy ? 'Updating' : 'Check for updates')),
      group(0, 'Search', option('showSearchAds', 'Keep ads in search results', 'Leaves result pages on Google, Bing and others as they are.')),
      Object.entries(names).map(([g, t], i) => listGroup(i + 1, t, g)),
    group(5, 'My rules', h('p', { className: 'soft small', style: { padding: '13px 0 10px' } }, 'Press Alt + Shift + X on any web page, then click something to hide it. It is saved here, one rule per line.'), rules,
      h('div', { style: { padding: '10px 0 14px' } }, h('button', { className: 'pill', onclick: () => change({ rules: rules.value }).then(() => toast('Your rules are saved.')) }, 'Save rules'))),
    group(6, 'Allowed sites', h('p', { className: 'soft small', style: { padding: '13px 0 10px' } }, "AdSwatter leaves these sites alone. Use it to support a site, or if a page doesn't work."), sites('allowedSites', 'example.com')))];
  },

  tracking() {
    const minutes = h('input', { type: 'number', min: 0, max: 525600, value: S.config.cookieMinutes, style: { width: '90px' }, 'aria-label': 'Minutes', onchange: (e) => change({ cookieMinutes: +e.target.value }) });
    const block = (k, t, n) => row(t, n, toggle(S.config.block[k], (v) => change({ block: { ...S.config.block, [k]: v } })));
    return [moduleHead('tracking', 'Tracking protection', 'Stops companies from following you from site to site.', 'tracking'), dim('tracking', listGroup(0, 'Tracker filters', 'trackers'),
      group(1, 'Your identity', option('sendDnt', 'Ask sites not to track me', 'Sends the Do Not Track and Global Privacy Control signals.'),
        option('hideSearches', 'Hide what I searched for', "Sites you open from a search page can't see your search."),
        option('stripTracking', 'Remove tracking codes from links', 'Cuts utm, fbclid, gclid and similar codes. Leave this off if you test ad campaigns.'),
        option('hideReferrer', 'Hide which page I came from', 'Other sites only see their own address.')),
      group(1, 'Cookies from other companies', option('limitCookies', 'Make them expire early', "Cookies set by companies whose site you aren't visiting."), S.config.limitCookies && row('Expire after', 'In minutes. 0 blocks them completely.', minutes)),
      group(2, 'Browser features', block('webrtc', 'Block WebRTC', 'Stops it from revealing your real address behind a VPN. Video calls will stop working.'), block('push', 'Block notification requests', 'No more "allow notifications" questions.'), block('location', 'Block location', 'Sites are told that you said no.')))];
  },

  safety() {
    return [moduleHead('safety', 'Safe browsing', 'Warns you before a known scam site opens.', 'browsingSecurity'), dim('browsingSecurity',
      h('div', { className: 'card stat', style: { 'margin-bottom': '20px' } }, h('p', { className: 'soft small' }, 'Threats blocked'), h('div', { className: 'big num' }, fmt(S.stats.total.threats)), h('p', { className: 'soft small' }, 'You can still open a site from the warning page if you are sure about it.')),
      listGroup(1, 'Threat filters', 'threats'))];
  },

  family() {
    const off = !S.config.parental;
    return [moduleHead('family', 'Family', 'Blocks adult sites in every browser on this Windows account.', 'parental'), dim('parental',
      group(0, 'Parental control', option('safeSearch', 'Safe search', 'For Google, Bing, DuckDuckGo, Yahoo and YouTube.', off), option('blockPrograms', 'Block program downloads', 'Stops .exe, .msi and similar files.', off)),
      group(1, 'Sites to block', h('p', { className: 'soft small', style: { padding: '13px 0 10px' } }, 'These are blocked while parental control is on.'), sites('parentalBlock', 'games.example.com')),
      group(2, 'Sites that are always fine', h('div', { style: { height: '14px' } }), sites('parentalAllow', 'school.example.com')),
      group(3, 'Password', row(S.hasPassword ? 'A password protects these settings' : 'Protect these settings with a password', 'It is also needed to turn off protection.', h('div', { style: { display: 'flex', gap: '8px' } },
        S.hasPassword && h('button', { className: 'pill', onclick: () => call('password', { next: '' }).then(() => toast('The password is removed.')).catch(() => {}) }, 'Remove'),
        h('button', { className: 'pill', onclick: async () => { const v = await ask({ title: 'Choose a family password', fields: [{ type: 'password', placeholder: 'New password' }], ok: 'Save' }); if (v && v[0]) call('password', { next: v[0] }).then(() => toast('The password is saved.')).catch(() => {}); } }, S.hasPassword ? 'Change' : 'Set password')))))];
  },

  settings() {
    const scripts = S.config.userscripts;
    return [moduleHead('settings', 'Settings', 'How AdSwatter works on this computer.'), h('div', { className: 'scroll' },
      group(0, 'General', row('Start with Windows', 'Opens quietly in the tray.', toggle(S.startup, (on) => call('startup', { on })))),
      group(1, 'What gets filtered', option('filterHttps', 'Filter secure pages', 'Most of the web is secure, so ads come back if this is off.'), option('otherPrograms', 'Block ad servers in other programs', "Secure traffic of other programs is never opened. Turn this off if a program can't connect.")),
      group(2, 'Never open these sites', h('p', { className: 'soft small', style: { padding: '13px 0 10px' } }, 'Banks and sign-in pages. Their traffic goes straight through, unread.'), sites('excludedHosts', 'mybank.com')),
      group(3, 'Extensions', row('Userscripts', 'Small scripts that change how a site works. Only add scripts you trust.', h('button', { className: 'pill', onclick: addScript }, 'Add a script')),
        scripts.map((s, i) => row(s.name, null, h('div', { style: { display: 'flex', gap: '12px', 'align-items': 'center' } }, h('button', { className: 'pill', onclick: () => change({ userscripts: scripts.filter((_, j) => j !== i) }) }, 'Remove'), toggle(s.enabled, (v) => change({ userscripts: scripts.map((x, j) => (j === i ? { ...x, enabled: v } : x)) })))))),
      group(4, 'Your data', row('Settings file', 'Move your settings to another computer.', h('div', { style: { display: 'flex', gap: '8px' } }, h('button', { className: 'pill', onclick: () => call('importSettings').then((x) => x && toast('Your settings are loaded.')).catch(() => {}) }, 'Import'), h('button', { className: 'pill', onclick: () => call('exportSettings').then((x) => x && toast('Your settings are saved.')) }, 'Export'))),
        row('Statistics', 'Only counts are kept. The addresses you visit are never saved.', h('button', { className: 'pill', onclick: () => call('resetStats') }, 'Reset'))),
      group(5, 'Undo everything', row('Put Windows back as it was', 'Removes the certificate and the proxy setting. Protection stays off until you set it up again.', h('button', { className: 'pill', disabled: !S.config.setupDone, onclick: async () => { if (await ask({ title: 'Put Windows back as it was?', text: 'Windows will ask if you want to delete the AdSwatter certificate. Choose Yes. AdSwatter then restarts.', ok: 'Undo everything' })) call('undo').catch(() => {}); } }, 'Undo'))),
      h('p', { className: 'soft small' }, `AdSwatter ${S.version}. No account and no subscription. Filter lists by EasyList, uBlock Origin, Scam Blocklist and Steven Black, each under its own licence.`))];
  },
};

function setup() {
  const button = h('div', { id: 'shield', className: 'off' }, mark());
  fillShield(button);
  const go = h('button', { className: 'pill main', style: { padding: '12px 24px', 'font-size': '15px' } }, 'Turn on protection');
  go.onclick = async () => { go.disabled = true; go.textContent = 'Waiting for Windows'; button.classList.remove('off'); try { await call('setup'); } catch { go.disabled = false; go.textContent = 'Turn on protection'; button.classList.add('off'); } };
  live.stats = () => { if (go.textContent !== 'Waiting for Windows') { go.disabled = !S.status.ready; go.textContent = S.status.ready ? 'Turn on protection' : 'Getting your filter lists'; } note.textContent = S.status.error || (S.status.other ? `${S.status.other} is running too. Turn off its protection first, so that pages aren't filtered twice.` : ''); };
  const note = h('p', { style: { 'margin-top': '14px' } });
  return h('div', { className: 'setup' }, button, h('div', {}, h('h1', {}, 'Block ads and trackers in every browser'), h('p', { className: 'soft', style: { 'margin-top': '6px' } }, 'To do this, AdSwatter changes two things in Windows. Both are undone if you turn it off in Settings or uninstall it.'),
    h('ol', {}, h('li', {}, h('b', {}, 'A certificate made on this computer'), h('p', { className: 'soft small' }, 'It lets AdSwatter remove ads from secure pages. Windows will show a security warning about it, and you choose Yes. The key never leaves this computer.')),
      h('li', {}, h('b', {}, 'The Windows proxy setting'), h('p', { className: 'soft small' }, 'It sends your browsers through AdSwatter. If AdSwatter is closed, they go straight to the internet as before.'))), go, note));
}
async function addList() {
  const v = await ask({ title: 'Add a filter list', text: 'Paste the address of a list. Only add lists you trust.', fields: [{ placeholder: 'Name' }, { placeholder: 'https://' }], ok: 'Add' });
  if (!v) return;
  if (!/^https:\/\/\S+$/.test(v[1].trim())) return toast('The address must start with https://');
  change({ customLists: [...S.config.customLists, { name: v[0].trim() || v[1].trim(), url: v[1].trim() }] });
}
async function addScript() {
  const v = await ask({ title: 'Add a userscript', text: 'Paste the whole script, including its ==UserScript== header.', fields: [{ tag: 'textarea', rows: 9, placeholder: '// ==UserScript==' }], ok: 'Add' });
  if (!v || !v[0].trim()) return;
  if (!/@(match|include)\s+\S/.test(v[0])) return toast('This script has no @match line, so it would never run.');
  change({ userscripts: [...S.config.userscripts, { enabled: true, name: (/@name\s+(.+)/.exec(v[0]) || [])[1]?.trim() || 'Untitled script', code: v[0] }] });
}

// Circles with areas in proportion to their counts, packed around the largest.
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
    field.append(h('div', { className: 'bubble', title: `${p.it.host}: ${fmt(p.it.count)} blocked`, 'data-host': p.it.host, style: { '--i': i, width: size + 'px', height: size + 'px', left: W / 2 + (p.x - (x0 + x1) / 2) * k + 'px', top: H / 2 + (p.y - (y0 + y1) / 2) * k + 'px' } },
      size > 74 && h('b', {}, short), size > 50 && h('span', { className: 'num small' }, fmt(p.it.count))));
  });
}

// ---- frame ----
let shownKey = '';
const keyOf = () => (page === 'protection' ? 'protection' + S.config.setupDone : page === 'log' ? 'log' : page + JSON.stringify([S.config, S.status.lists, S.status.busy, S.status.rules, S.startup, S.hasPassword, page === 'safety' && S.stats.total.threats]));
function render(move) {
  const key = keyOf();
  if (!move && key === shownKey) { live.stats && live.stats(); return; }
  // Never redraw under someone who is typing.
  if (!move && document.activeElement?.dirty) return;
  shownKey = key;
  const old = $('#stage').lastElementChild; const scroll = old?.querySelector('.scroll')?.scrollTop || 0; const focus = document.activeElement?.getAttribute('aria-label') || document.activeElement?.closest?.('.row')?.querySelector('b')?.textContent;
  live = {};
  const next = h('section', { className: 'page' + (move ? ' enter' : '') }, VIEWS[page]());
  if (move && old && !calm) { old.classList.remove('enter'); old.classList.add('leave'); old.onanimationend = (e) => e.target === old && old.remove(); setTimeout(() => old.remove(), 400); $('#stage').append(next); } else $('#stage').replaceChildren(next);
  if (!move) { const s = next.querySelector('.scroll'); if (s) s.scrollTop = scroll; if (focus) for (const b of next.querySelectorAll('.row')) if (b.querySelector('b')?.textContent === focus) b.querySelector('.switch')?.focus({ preventScroll: true }); }
  live.stats && live.stats();
}
function go(to) {
  if (to === page && shownKey) return;
  page = to;
  const i = PAGES.findIndex((p) => p[0] === to);
  $('#marker').style.transform = `translateY(${i * 72}px)`;
  [...$('#backdrops').children].forEach((d, j) => d.classList.toggle('on', i === j));
  $('#rail').querySelectorAll('button').forEach((b, j) => (i === j ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  render(true);
}
for (const [id, name, c] of PAGES) {
  $('#backdrops').append(h('div', { style: { '--glow': c.glow, '--warm': c.warm, '--top': c.top, '--bottom': c.bottom } }));
  const b = h('button', { onclick: () => go(id) }, icon(id), name);
  $('#rail').append(b);
}
document.addEventListener('input', (e) => { if (e.target.matches('textarea, input[type=text], input[type=number]')) e.target.dirty = true; });
document.addEventListener('change', (e) => { e.target.dirty = false; });
for (const b of document.querySelectorAll('[data-win]')) b.onclick = () => window.still.window({ action: b.dataset.win });

// light that follows the pointer
let gx = 0; let gy = 0; let tx = 0; let ty = 0; let running = false;
const glide = () => { gx += (tx - gx) * .16; gy += (ty - gy) * .16; $('#glow').style.transform = `translate(${gx}px,${gy}px)`; running = Math.abs(tx - gx) + Math.abs(ty - gy) > .5; if (running) requestAnimationFrame(glide); };
addEventListener('pointermove', (e) => {
  if ($('#glow').style.opacity !== '1') { gx = e.clientX; gy = e.clientY; $('#glow').style.opacity = 1; }
  tx = e.clientX; ty = e.clientY; if (!running) { running = true; requestAnimationFrame(glide); }
  const card = e.target.closest?.('.card'); if (!card) return;
  const r = card.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width; const y = (e.clientY - r.top) / r.height;
  for (const [k, v] of [['--x', x * 100 + '%'], ['--y', y * 100 + '%'], ['--tx', (x - .5) * 2], ['--ty', (.5 - y) * 2]]) card.style.setProperty(k, v);
});
document.addEventListener('pointerout', (e) => { const c = e.target.closest?.('.tilt'); if (c && !c.contains(e.relatedTarget)) { c.style.setProperty('--tx', 0); c.style.setProperty('--ty', 0); } });
document.documentElement.addEventListener('pointerleave', () => { $('#glow').style.opacity = 0; });

window.still.onState((s) => { S = s; render(); });
window.still.onStats((s) => { if (S) { S.stats = s; live.stats && live.stats(); } });
call('get').then((s) => { S = s; go('protection'); });
