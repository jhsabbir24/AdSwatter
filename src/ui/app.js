'use strict';
const $ = (s) => document.querySelector(s);
const MAC = window.still.mac;
if (MAC) document.documentElement.classList.add('mac');
const KEYS = MAC ? 'Option + Shift + X' : 'Alt + Shift + X';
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
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.300 9.300a2.700 2.700 0 1 1 4 2.400c-.9.500-1.300 1-1.300 2M12 16.800v.1"/>',
  settings: '<path d="M3 6h9M18 6h3M3 12h3M12 12h9M3 18h11M20 18h1"/><circle cx="15" cy="6" r="2.500"/><circle cx="9" cy="12" r="2.500"/><circle cx="17" cy="18" r="2.500"/>',
};
const PAGES = [['protection', 'Protection'], ['ads', 'Ad blocker'], ['tracking', 'Tracking'], ['safety', 'Safe browsing'], ['family', 'Family'], ['log', 'Activity'], ['settings', 'Settings'], ['help', 'Help']];
const icon = (id) => { const el = h('span', { className: 'icon', 'aria-hidden': true }); el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[id]}</svg>`; return el; }; // fixed text from this file
const SWATTER = 'M3.600 12h8.600M12.200 10.200q0-1.200 1.200-1.200h5q1.200 0 1.200 1.200v3.600q0 1.200-1.200 1.200h-5q-1.200 0-1.200-1.200z';
const shieldArt = () => { const el = h('div', { className: 'art' }); el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><path class="body" d="${SHIELD}"/><path class="edge" d="${SHIELD}"/><text x="13.900" y="18.300" text-anchor="middle">AD</text><g transform="translate(0 -1.500) rotate(-36 12 12)"><g class="swatter"><path class="back" d="${SWATTER}"/><path class="front" d="${SWATTER}"/><path class="holes" d="M14.700 9v6M17.100 9v6M12.200 12h7.400"/></g></g></svg>`; return el; }; // fixed text from this file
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
const group = (i, title, ...kids) => h('section', { className: 'section' + (title === 'Password' ? ' always' : '') }, h('h2', { className: 'group' }, title), h('div', { className: 'card rows' }, kids));
// Sites with a switch of their own. The rest are typed.
const AD_SITES = [['Facebook', 'facebook.com'], ['Instagram', 'instagram.com'], ['YouTube', 'youtube.com']];
const AD_BROWSERS = [...(window.still.mac ? [['Safari', 'safari']] : []), ['Google Chrome', 'chrome', 'Brave counts as Chrome.'], ['Microsoft Edge', 'edge'], ['Firefox', 'firefox'], ['Opera', 'opera']];
const member = (key, name, id, note) => row(name, note, toggle(S.config[key].includes(id), (v) => change({ [key]: v ? [...S.config[key], id] : S.config[key].filter((x) => x !== id) }), false, 'Show ads: ' + name));
function sites(key, placeholder, hidden = []) {
  const input = h('input', { type: 'text', placeholder, 'aria-label': placeholder });
  const add = () => { const v = input.value.trim(); if (!v) return; input.dirty = false; input.value = ''; change({ [key]: [...S.config[key], v] }); };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && add());
  return [h('div', { className: 'addrow' }, input, h('button', { className: 'pill', onclick: add }, 'Add')),
    S.config[key].some((s) => !hidden.includes(s)) ? h('div', { className: 'chips' }, S.config[key].filter((s) => !hidden.includes(s)).map((s) => h('span', { className: 'chip' }, s, h('button', { 'aria-label': 'Remove ' + s, onclick: () => change({ [key]: S.config[key].filter((x) => x !== s) }) }, '×')))) : null];
}

const VIEWS = {
  protection() {
    if (!S.config.setupDone) return setup();
    const button = h('button', { id: 'shield', 'aria-label': 'Protection', onclick: () => change({ enabled: !S.config.enabled }) }, shieldArt());
    const knob = toggle(S.config.enabled, (v) => change({ enabled: v }), false, 'Protection'); knob.classList.add('big-switch');
    const title = h('h1', { className: 'status' }); const sub = h('p', { className: 'soft' }); const notices = h('div');
    const parts = [['adBlocking', 'Ad blocker', 'ads', (t) => [t.ads, 'ad', 'ads']], ['tracking', 'Tracking protection', 'tracking', (t) => [t.trackers, 'tracker', 'trackers']],
      ['browsingSecurity', 'Safe browsing', 'safety', (t) => [t.threats, 'scam site', 'scam sites']], ['parental', 'Family', 'family', (t) => [t.parental, 'page', 'pages']]];
    const rows = parts.map(([key, name, to, count]) => {
      const note = h('p', { className: 'soft small' }); const state = toggle(S.config[key], (v) => change({ [key]: v }), false, name);
      return { key, count, note, state, el: h('div', { className: 'part' }, h('button', { className: 'open', onclick: () => go(to) }, icon(to), h('span', {}, h('b', {}, name), note)), state) };
    });
    live.stats = () => {
      const on = S.config.enabled && S.status.ready; const { total } = S.stats;
      button.classList.toggle('off', !on); button.setAttribute('aria-pressed', on); knob.checked = S.config.enabled;
      title.textContent = !S.config.enabled ? 'Protection is off' : S.status.ready ? 'Protection is on' : 'Starting protection';
      sub.textContent = !S.config.enabled ? 'Ads and trackers can load on every site.' : S.status.busy ? 'Getting the newest filters.' : S.status.ready ? 'Ads and trackers are blocked in all your browsers.' : 'This takes a few seconds.';
      for (const r of rows) {
        const [n, one, many] = r.count(total); r.state.checked = S.config[r.key]; r.el.classList.toggle('quiet', !on || !S.config[r.key]);
        r.note.textContent = !S.config[r.key] ? 'Off' : !on ? 'Waiting for protection to be turned on' : n ? `${fmt(n)} ${n === 1 ? one : many} blocked` : 'On';
      }
      const text = S.status.error || (S.status.other && `${S.status.other} is also running. Turn off its protection so that pages aren't filtered twice.`) || (S.status.failed.length ? `Couldn't refresh ${S.status.failed.map((f) => f.name).join(', ')}. AdSwatter will try again by itself.` : '');
      if (notices.dataset.t !== text) { notices.dataset.t = text; notices.replaceChildren(...(text ? [h('p', { className: 'notice' }, text)] : [])); }
    };
    return [h('div', { className: 'home' }, h('div', { className: 'hero' }, button, h('div', {}, title, sub), knob, notices), h('div', { className: 'parts' }, rows.map((r) => r.el)))];
  },

  log() {
    const list = h('div', { className: 'scroll' });
    const search = h('input', { type: 'text', placeholder: 'Search sites', 'aria-label': 'Search sites', oninput: () => draw() });
    let entries = []; let only = 'blocked'; let after = 0;
    const seg = h('div', { className: 'seg' }, [['blocked', 'Blocked'], ['all', 'Everything']].map(([k, t]) => h('button', { 'aria-pressed': k === only, onclick: (e) => { only = k; for (const b of seg.children) b.setAttribute('aria-pressed', b === e.target); draw(); } }, t)));
    const draw = () => {
      const q = search.value.toLowerCase();
      const top = list.scrollTop;
      const shown = entries.filter((e) => (only === 'all' || e.action === 'blocked') && (!q || e.host.includes(q) || e.site.includes(q))).slice(-150).reverse();
      list.replaceChildren(...(shown.length ? shown.map((e) => h('div', { className: 'entry', title: e.url },
        h('span', { className: 'tag ' + (e.action === 'blocked' ? e.by : '') }, e.action === 'blocked' ? 'Blocked' : 'Allowed'),
        h('div', {}, h('p', {}, e.host), h('p', { className: 'soft small' }, `${e.action === 'blocked' ? KIND[e.by] : 'Request'} ${e.type === 'connection' ? 'from another program' : 'on ' + e.site}, ${new Date(e.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`)),
        e.action === 'blocked' && ['ads', 'trackers'].includes(e.by) ? h('button', { className: 'pill', onclick: () => { change({ rules: [S.config.rules, `@@||${e.host}^`].filter(Boolean).join('\n') }); toast(`${e.host} is allowed from now on. You can undo this in Ad blocker, My rules.`); } }, 'Allow') : h('span')))
        : [h('div', { className: 'empty' }, entries.length ? 'Nothing matches.' : 'Open a website and what AdSwatter blocks shows up here.')]));
      list.scrollTop = top;
    };
    const load = async () => { const more = await call('recent', { after }); if (more.length) { entries = [...entries, ...more].slice(-1000); after = entries.at(-1).id; if (!list.matches(':hover') || list.scrollTop < 4) draw(); } };
    const bars = h('div', { className: 'bars' }); const most = h('div', { className: 'most' }); const since = h('p', { className: 'soft small' });
    live.stats = () => {
      load();
      const { week, top, total } = S.stats; const sum = (x) => x.ads + x.trackers + x.threats; const high = Math.max(1, ...week.map(sum));
      since.textContent = `${fmt(sum(total))} since ${new Date(S.stats.since + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}`;
      if (!bars.children.length) bars.append(...week.map(() => h('div', {}, h('b', { className: 'num small' }), h('span', { className: 'bar' }), h('span', { className: 'soft small' }))));
      week.forEach((x, i) => {
        const [n, bar, day] = bars.children[i].children; const v = sum(x);
        n.textContent = v ? fmt(v) : ''; bar.style.height = `calc((100% - 50px) * ${v / high})`; bar.classList.toggle('today', i === 6);
        day.textContent = i === 6 ? 'Today' : new Date(x.day + 'T00:00').toLocaleDateString(undefined, { weekday: 'short' });
        bars.children[i].title = `${fmt(x.ads)} ads, ${fmt(x.trackers)} trackers, ${fmt(x.threats)} scam sites`;
      });
      const key = JSON.stringify(top); if (most.dataset.k === key) return; most.dataset.k = key;
      most.replaceChildren(...(top.length ? top.slice(0, 6).map((t) => h('div', { title: t.host }, h('span', {}, t.host), h('b', { className: 'num' }, fmt(t.count)), h('i', { style: { width: Math.max(2, t.count / top[0].count * 100) + '%' } }))) : [h('p', { className: 'soft small' }, 'Nothing blocked yet.')]));
    };
    draw(); setTimeout(() => live.stats && live.stats(), 30);
    return [moduleHead('log', 'Activity', 'What AdSwatter blocked and what it let through.'), h('div', { className: 'split' }, h('div', { className: 'card log' }, h('div', { className: 'tools' }, search, seg), list),
      h('div', { className: 'side' }, h('div', { className: 'card week' }, h('div', { className: 'head' }, h('h2', {}, 'Blocked this week'), since), bars), h('div', { className: 'card top' }, h('h2', {}, 'Blocked most often'), most)))];
  },

  ads() {
    const names = { ads: 'Ad filters', annoyances: 'Annoyances', custom: 'Added by you' };
    const rules = h('textarea', { rows: 6, spellcheck: false, value: S.config.rules, placeholder: 'example.com##.banner', 'aria-label': 'My rules' });
    return [moduleHead('ads', 'Ad blocker', 'Removes banners, pop-ups and video ads from the pages you visit.', 'adBlocking'),
    dim('adBlocking', h('div', { className: 'listbar' }, h('p', { className: 'soft' }, `${fmt(S.status.rules)} rules in use`), h('button', { className: 'pill', onclick: addList }, 'Add a filter'), h('button', { className: 'pill main', disabled: S.status.busy, onclick: () => call('update').then(() => toast(S.status.failed.length ? 'Some lists could not be updated.' : 'Your filters are up to date.')).catch(() => {}) }, S.status.busy ? 'Updating' : 'Check for updates')),
      group(0, 'Show ads on these sites', h('p', { className: 'soft small lead' }, 'Turn on the sites where you want to see ads. Scam sites and other trackers stay blocked, but the companies that show the ads can see your visit. Reload the page after a change.'),
        AD_SITES.map(([name, id]) => member('adSites', name, id)), option('showSearchAds', 'Search results', 'Google, Bing and other search engines.'),
        row('Another site', 'Type its address.', null), sites('adSites', 'example.com', AD_SITES.map((s) => s[1]))),
      group(0, 'Show ads in these browsers', h('p', { className: 'soft small lead' }, 'Every site in that browser shows its ads.'), AD_BROWSERS.map(([name, id, note]) => member('adBrowsers', name, id, note))),
      Object.entries(names).map(([g, t], i) => listGroup(i + 1, t, g)),
    group(5, 'My rules', h('p', { className: 'soft small', style: { padding: '13px 0 10px' } }, `Press ${KEYS} on any web page, then click something to hide it. It is saved here, one rule per line.`), rules,
      h('div', { style: { padding: '10px 0 14px' } }, h('button', { className: 'pill', onclick: () => change({ rules: rules.value }).then(() => toast('Your rules are saved.')) }, 'Save rules'))),
    group(6, 'Allowed sites', h('p', { className: 'soft small', style: { padding: '13px 0 10px' } }, "AdSwatter does nothing at all on these sites, so trackers load too. Use it if a page doesn't work."), sites('allowedSites', 'example.com')))];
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
    const n = S.stats.total.threats;
    return [moduleHead('safety', 'Safe browsing', 'Warns you before a known scam site opens.', 'browsingSecurity'), dim('browsingSecurity',
      group(0, 'So far', row(n ? `${fmt(n)} scam ${n === 1 ? 'site' : 'sites'} stopped` : 'No scam sites met yet', 'You can still open a site from the warning page if you are sure about it.')),
      listGroup(1, 'Threat filters', 'threats'))];
  },

  family() {
    const off = !S.config.parental;
    return [moduleHead('family', 'Family', `Blocks adult sites in every browser on this ${MAC ? 'Mac' : 'Windows'} account.`, 'parental'), dim('parental',
      group(0, 'Parental control', option('safeSearch', 'Safe search', 'For Google, Bing, DuckDuckGo, Yahoo and YouTube.', off), option('blockPrograms', 'Block program downloads', MAC ? 'Stops .dmg, .pkg and similar files.' : 'Stops .exe, .msi and similar files.', off)),
      group(1, 'Sites to block', h('p', { className: 'soft small', style: { padding: '13px 0 10px' } }, 'These are blocked while parental control is on.'), sites('parentalBlock', 'games.example.com')),
      group(2, 'Sites that are always fine', h('div', { style: { height: '14px' } }), sites('parentalAllow', 'school.example.com')),
      group(3, 'Password', row(S.hasPassword ? 'A password protects these settings' : 'Protect these settings with a password', 'It is also needed to turn off protection.', h('div', { style: { display: 'flex', gap: '8px' } },
        S.hasPassword && h('button', { className: 'pill', onclick: () => call('password', { next: '' }).then(() => toast('The password is removed.')).catch(() => {}) }, 'Remove'),
        h('button', { className: 'pill', onclick: async () => { const v = await ask({ title: 'Choose a family password', fields: [{ type: 'password', placeholder: 'New password' }], ok: 'Save' }); if (v && v[0]) call('password', { next: v[0] }).then(() => toast('The password is saved.')).catch(() => {}); } }, S.hasPassword ? 'Change' : 'Set password')))))];
  },

  settings() {
    const scripts = S.config.userscripts;
    return [moduleHead('settings', 'Settings', 'How AdSwatter works on this computer.'), h('div', { className: 'scroll' },
      group(0, 'General', row(MAC ? 'Open at login' : 'Start with Windows', MAC ? 'Opens quietly in the menu bar.' : 'Opens quietly in the tray.', toggle(S.startup, (on) => call('startup', { on })))),
      group(1, 'What gets filtered', option('filterHttps', 'Filter secure pages', 'Most of the web is secure, so ads come back if this is off.'), option('otherPrograms', 'Block ad servers in other programs', "Secure traffic of other programs is never opened. Turn this off if a program can't connect.")),
      group(2, 'Never open these sites', h('p', { className: 'soft small', style: { padding: '13px 0 10px' } }, 'Banks and sign-in pages. Their traffic goes straight through, unread.'), sites('excludedHosts', 'mybank.com')),
      group(3, 'Extensions', row('Userscripts', 'Small scripts that change how a site works. Only add scripts you trust.', h('button', { className: 'pill', onclick: addScript }, 'Add a script')),
        scripts.map((s, i) => row(s.name, null, h('div', { style: { display: 'flex', gap: '12px', 'align-items': 'center' } }, h('button', { className: 'pill', onclick: () => change({ userscripts: scripts.filter((_, j) => j !== i) }) }, 'Remove'), toggle(s.enabled, (v) => change({ userscripts: scripts.map((x, j) => (j === i ? { ...x, enabled: v } : x)) })))))),
      group(4, 'Your data', row('Settings file', 'Move your settings to another computer.', h('div', { style: { display: 'flex', gap: '8px' } }, h('button', { className: 'pill', onclick: () => call('importSettings').then((x) => x && toast('Your settings are loaded.')).catch(() => {}) }, 'Import'), h('button', { className: 'pill', onclick: () => call('exportSettings').then((x) => x && toast('Your settings are saved.')) }, 'Export'))),
        row('Statistics', 'Only counts are kept. The addresses you visit are never saved.', h('button', { className: 'pill', onclick: () => call('resetStats') }, 'Reset'))),
      group(5, 'Undo everything', row(`Put ${MAC ? 'this Mac' : 'Windows'} back as it was`, 'Removes the certificate and the proxy setting. Protection stays off until you set it up again.', h('button', { className: 'pill', disabled: !S.config.setupDone, onclick: async () => { if (await ask({ title: `Put ${MAC ? 'this Mac' : 'Windows'} back as it was?`, text: MAC ? 'macOS asks for Touch ID or your Mac password to remove the certificate. AdSwatter then restarts.' : 'Windows will ask if you want to delete the AdSwatter certificate. Choose Yes. AdSwatter then restarts.', ok: 'Undo everything' })) call('undo').catch(() => {}); } }, 'Undo')),
        MAC && row('Remove AdSwatter', 'Undoes everything above, then moves the app and its settings to the Trash.', h('button', { className: 'pill', onclick: async () => { if (await ask({ title: 'Remove AdSwatter from this Mac?', text: 'macOS asks for Touch ID or your Mac password to remove the certificate. Your settings go to the Trash too.', ok: 'Remove AdSwatter' })) call('undo', { andDelete: true }).catch(() => {}); } }, 'Remove'))),
    )];
  },

  help() {
    const input = h('input', { type: 'text', placeholder: 'example.com', 'aria-label': 'Site that does not work' });
    const leave = () => { const v = input.value.trim(); if (!v) return; input.dirty = false; input.value = ''; change({ allowedSites: [...S.config.allowedSites, v] }).then(() => toast('AdSwatter now leaves that site alone. Reload the page.')); };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && leave());
    const answer = (q, a, control) => row(q, a, control);
    return [moduleHead('help', 'Help', 'Quick answers, and what AdSwatter does on this computer.'), h('div', { className: 'scroll' },
      group(0, 'A site does not work', h('p', { className: 'soft small lead' }, 'Type its address. AdSwatter then leaves that site alone, and you can undo it in Ad blocker, Allowed sites.'), h('div', { className: 'addrow' }, input, h('button', { className: 'pill main', onclick: leave }, 'Leave this site alone'))),
      group(1, 'Common questions',
        answer('I still see an ad', `Press ${KEYS} on the page, then click the ad. It stays hidden from then on.`),
        answer("A program can't connect", 'In Settings, turn off "Block ad servers in other programs".'),
        answer('Another ad blocker is running', 'Use one at a time. Two of them slow pages down and can break sites.'),
        answer('How do I remove AdSwatter?', MAC ? 'In Settings, press Remove at the bottom of the page. Dragging the app to the Trash leaves its certificate behind.' : 'Uninstall it in Windows Settings, Apps. This also removes its certificate and proxy setting.')),
      group(2, 'Your privacy',
        answer('Everything stays on this computer', 'Pages are filtered here. AdSwatter has no account and sends nothing about you to anyone.'),
        answer('What it saves', 'Only counts and the names of blocked ad companies. The pages you visit are never saved.'),
        answer('What it downloads', 'Filter lists, a few times a day, from the projects that make them.')),
      group(3, 'About', row(`AdSwatter ${S.version}`, 'Developed by Sabbir. Free to use, with no account and no subscription. Filter lists by EasyList, uBlock Origin, Scam Blocklist and Steven Black, each under its own licence.', h('button', { className: 'pill', onclick: () => call('licences').catch(() => {}) }, 'Licences')),
        row('Something is wrong?', 'Saves a small text file that you can send for help. It has no web addresses in it.', h('button', { className: 'pill', onclick: () => call('report').then((x) => x && toast('The report is saved.')).catch(() => {}) }, 'Save a report'))))];
  },
};

function setup() {
  const waiting = `Waiting for ${MAC ? 'macOS' : 'Windows'}`;
  const art = h('div', { id: 'shield', className: 'off' }, shieldArt());
  const start = h('button', { className: 'pill main start' }, 'Turn on protection'); const note = h('p', { className: 'soft', role: 'status' });
  start.onclick = async () => { start.disabled = true; start.textContent = waiting; art.classList.remove('off'); try { await call('setup'); } catch { start.disabled = false; start.textContent = 'Turn on protection'; art.classList.add('off'); } };
  live.stats = () => { if (start.textContent !== waiting) { start.disabled = !S.status.ready; start.textContent = S.status.ready ? 'Turn on protection' : 'Getting ready'; } note.textContent = S.status.error || (S.status.other ? `${S.status.other} is running too. Turn off its protection first, so that pages aren't filtered twice.` : ''); };
  const step = (n, title, text) => h('li', {}, h('i', {}, n), h('div', {}, h('b', {}, title), h('p', { className: 'soft small' }, text)));
  return h('div', { className: 'setup' }, art, h('div', {}, h('h1', {}, 'Welcome to AdSwatter'), h('p', { className: 'soft' }, 'It blocks ads and trackers in every browser on this computer.'),
    h('ol', {}, step('1', 'Press the button below', 'AdSwatter makes a certificate on this computer, so that it can remove ads from secure pages. It never leaves this computer.'),
      MAC ? step('2', 'Use Touch ID or your Mac password', 'macOS asks because AdSwatter changes the certificate trust settings. This is expected.')
        : step('2', 'Choose Yes when Windows asks', 'Windows shows a security warning about the AdSwatter certificate. This is expected.'),
      step('3', 'Browse as usual', `AdSwatter also changes the ${MAC ? 'Mac' : 'Windows'} proxy setting, so that your browsers go through it. You can undo both in Settings at any time.`)), start, note));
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
  $('#rail').querySelectorAll('button').forEach((b, j) => (i === j ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  render(true);
}
for (const [id, name] of PAGES) {
  const b = h('button', { onclick: () => go(id) }, icon(id), name);
  $('#rail').append(b);
}
document.addEventListener('input', (e) => { if (e.target.matches('textarea, input[type=text], input[type=number]')) e.target.dirty = true; });
document.addEventListener('change', (e) => { e.target.dirty = false; });
for (const b of document.querySelectorAll('[data-win]')) b.onclick = () => window.still.window({ action: b.dataset.win });

window.still.onState((s) => { S = s; render(); });
window.still.onStats((s) => { if (S) { S.stats = s; live.stats && live.stats(); } });
call('get').then((s) => { S = s; go('protection'); });
