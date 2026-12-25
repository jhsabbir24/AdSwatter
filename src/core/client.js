// Runs inside web pages. Bundled into client.bundle.js by scripts/bundle.js.
import { querySelectorAll, handlePseudoDirective } from '@ghostery/adblocker-extended-selectors';

(function (cfg) {
  const self = document.currentScript;
  if (self) self.remove();
  const doc = document;
  const seen = new Set();
  let sheet = null;
  let css = '';

  function addStyles(text) {
    if (!text) return;
    css += '\n' + text;
    try {
      if (!sheet) sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      if (!doc.adoptedStyleSheets.includes(sheet)) doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
    } catch (e) { /* the page's own rules win */ }
  }

  const post = (body) => fetch(location.origin + cfg.path, { method: 'POST', body: JSON.stringify(body), credentials: 'omit' });

  function collect() {
    const out = { classes: [], ids: [], hrefs: [] };
    const take = (kind, value) => {
      const key = kind + value;
      if (value && !seen.has(key)) { seen.add(key); out[kind].push(value); }
    };
    for (const el of doc.querySelectorAll('[class],[id],a[href]')) {
      if (el.id && typeof el.id === 'string') take('ids', el.id);
      for (const c of el.classList) take('classes', c);
      if (el.localName === 'a' && typeof el.href === 'string' && /^https?:/.test(el.href)) take('hrefs', el.href);
    }
    return out;
  }

  function hideExtended() {
    for (const rule of cfg.extended) {
      try {
        for (const el of querySelectorAll(doc.documentElement, rule.ast)) {
          if (rule.directive) handlePseudoDirective(el, rule.directive);
          else if (el.style.display !== 'none') el.style.setProperty('display', 'none', 'important');
        }
      } catch (e) { /* one bad rule must not stop the rest */ }
    }
  }

  let timer = 0;
  let delay = 50;
  function schedule() {
    if (timer) return;
    timer = setTimeout(async () => {
      timer = 0;
      delay = Math.min(delay * 1.5, 1000);
      hideExtended();
      const found = collect();
      if (found.classes.length + found.ids.length + found.hrefs.length === 0) return;
      try {
        const res = await post({ type: 'dom', url: location.href, ...found });
        if (res.ok) addStyles((await res.json()).styles);
      } catch (e) { /* offline or the page forbids it */ }
    }, delay);
  }
  if (cfg.cosmetic) {
    new MutationObserver(schedule).observe(doc, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'id'] });
    schedule();
  }

  // Alt+Shift+X: point at something on the page and hide it for good.
  function selectorFor(el) {
    const esc = CSS.escape;
    if (el.id && doc.querySelectorAll('#' + esc(el.id)).length === 1) return '#' + esc(el.id);
    const parts = [];
    for (let n = el; n && n !== doc.documentElement && parts.length < 5; n = n.parentElement) {
      let part = n.localName;
      if (n.id) { parts.unshift('#' + esc(n.id)); break; }
      const classes = [...n.classList].slice(0, 3).map((c) => '.' + esc(c)).join('');
      part += classes;
      if (!classes && n.parentElement) part += `:nth-child(${[...n.parentElement.children].indexOf(n) + 1})`;
      parts.unshift(part);
      if (doc.querySelectorAll(parts.join(' > ')).length === 1) break;
    }
    return parts.join(' > ');
  }
  function pick() {
    const host = doc.createElement('div');
    const root = host.attachShadow({ mode: 'closed' });
    const box = doc.createElement('div');
    const tip = doc.createElement('div');
    box.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #0d9488;background:rgba(13,148,136,.22);border-radius:4px';
    tip.style.cssText = 'position:fixed;z-index:2147483647;left:50%;bottom:24px;transform:translateX(-50%);pointer-events:none;background:#10201e;color:#fff;font:14px system-ui,sans-serif;padding:10px 16px;border-radius:10px';
    tip.textContent = 'Click what you want to hide. Press Esc to cancel.';
    root.append(box, tip);
    doc.documentElement.append(host);
    let target = null;
    const move = (e) => {
      target = doc.elementFromPoint(e.clientX, e.clientY);
      if (!target) return;
      const r = target.getBoundingClientRect();
      Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    };
    const stop = () => {
      host.remove();
      removeEventListener('mousemove', move, true);
      removeEventListener('click', click, true);
      removeEventListener('keydown', key, true);
    };
    const click = (e) => {
      if (!e.isTrusted) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      stop();
      if (!target || target === doc.body || target === doc.documentElement) return;
      const selector = selectorFor(target);
      addStyles(selector + '{display:none!important}');
      post({ type: 'hide', url: location.href, selector }).catch(() => {});
    };
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); stop(); } };
    addEventListener('mousemove', move, true);
    addEventListener('click', click, true);
    addEventListener('keydown', key, true);
  }
  addEventListener('keydown', (e) => {
    if (e.isTrusted && e.altKey && e.shiftKey && e.code === 'KeyX') { e.preventDefault(); pick(); }
  }, true);

  // The small button at the edge of a page. Its parts are in a closed shadow tree and only real
  // clicks count, so that a site can't choose for the person.
  function button(at) {
    const make = (tag, className, text) => { const el = doc.createElement(tag); if (className) el.className = className; if (text) el.textContent = text; return el; };
    const art = () => {
      const ns = 'http://www.w3.org/2000/svg'; const svg = doc.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 24 24');
      for (const [d, fill] of [['M12 2.2c2.7 1.9 5.6 2.9 8.8 3.100v6.200c0 5-3.200 8.500-8.800 10.500-5.600-2-8.800-5.500-8.800-10.500V5.300C6.400 5.100 9.300 4.100 12 2.200z', 1], ['M7.500 16.500l5.200-5.600M11.200 9.600l2.900-3 3.400 3.300-2.900 3zM12.700 8.100l3.400 3.300M15.800 8.200l-2.900 3', 0]]) {
        const path = doc.createElementNS(ns, 'path'); path.setAttribute('d', d); path.setAttribute('class', fill ? 'body' : 'net'); svg.append(path);
      }
      return svg;
    };
    const host = make('div');
    host.style.cssText = 'all:initial!important;position:fixed!important;right:0!important;bottom:96px!important;z-index:2147483646!important;display:block!important';
    const root = host.attachShadow({ mode: 'closed' });
    const look = new CSSStyleSheet();
    look.replaceSync(`*{box-sizing:border-box;margin:0;font:14px/1.45 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;color:#fff}button{background:none;border:0;padding:0;cursor:pointer;text-align:left}
:focus-visible{outline:2px solid #d6f5a8;outline-offset:2px}svg{display:block;width:24px;height:24px;fill:none;stroke-linecap:round;stroke-linejoin:round}.body{fill:rgba(255,255,255,.16);stroke:#fff;stroke-width:1.500}.net{stroke:#fff;stroke-width:1.300}
.tab{display:grid;place-items:center start;padding-left:8px;width:46px;height:42px;border-radius:14px 0 0 14px;background:linear-gradient(#4a8420,#07493a);box-shadow:0 2px 12px rgba(0,0,0,.3);opacity:.72;transform:translateX(8px);transition:transform .35s cubic-bezier(.2,1.2,.35,1),opacity .2s}.tab:hover,.tab:focus-visible,.open .tab{opacity:1;transform:none}
.box{position:absolute;right:56px;bottom:0;width:296px;padding:16px;border-radius:20px;background:linear-gradient(#437c1e,#1d5c2f 46%,#07493a 72%);box-shadow:0 14px 44px rgba(0,0,0,.4);transform-origin:100% 90%;visibility:hidden;opacity:0;transform:scale(.86) translateX(16px);transition:transform .38s cubic-bezier(.2,1.2,.35,1),opacity .18s,visibility 0s .2s}.open .box{visibility:visible;opacity:1;transform:none;transition-delay:0s}
.top{display:flex;align-items:center;gap:10px}.top b{flex:1;font-weight:600;font-size:15px}.x{width:28px;height:28px;border-radius:9px;text-align:center;font-size:18px;line-height:26px}.x:hover,.link:hover{background:rgba(255,255,255,.14)}
.site{margin-top:12px;font-size:19px;font-weight:600;line-height:1.25;overflow-wrap:anywhere}.soft{color:#e6f0df;font-size:13px}
.row{display:flex;align-items:center;gap:12px;margin:14px 0 6px;padding:12px 14px;border-radius:14px;background:rgba(3,26,20,.4);width:100%}.row span{flex:1;font-weight:600}.row:disabled{cursor:default;opacity:.6}
.row i{flex:none;position:relative;width:44px;height:25px;border-radius:13px;background:rgba(0,0,0,.34);border:1px solid rgba(255,255,255,.34);transition:background .25s}.row i::before{content:"";position:absolute;left:3px;top:3px;width:17px;height:17px;border-radius:9px;background:#e3ece2;transition:transform .35s cubic-bezier(.2,1.2,.35,1)}.row[aria-checked=true] i{background:#b5e07a;border-color:#b5e07a}.row[aria-checked=true] i::before{transform:translateX(19px);background:#0f4330}
.note{min-height:19px}.link{display:block;width:calc(100% + 16px);margin:2px -8px 0;padding:7px 8px;border-radius:9px;font-size:13px}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}@media print{:host{display:none!important}}`);
    root.adoptedStyleSheets = [look];
    const wrap = make('div'); const tab = make('button', 'tab'); tab.append(art()); tab.setAttribute('aria-label', 'AdSwatter'); tab.setAttribute('aria-expanded', 'false');
    const box = make('div', 'box'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'AdSwatter');
    const top = make('div', 'top'); const shut = make('button', 'x', '\u00d7'); shut.setAttribute('aria-label', 'Close'); top.append(art(), make('b', '', 'AdSwatter'), shut);
    const count = make('p', 'soft'); const row = make('button', 'row'); row.setAttribute('role', 'switch'); row.setAttribute('aria-checked', String(at.shown)); row.append(make('span', '', 'Show ads on this site'), make('i')); row.disabled = !!at.fixed;
    const note = make('p', 'soft note', at.fixed || (at.shown ? 'You see the ads here.' : 'Ads are blocked here.')); note.setAttribute('role', 'status');
    const hide = make('button', 'link', 'Hide something on this page'); const gone = make('button', 'link', 'Remove this button from this site');
    box.append(top, make('p', 'site', at.site), count, row, note, hide, gone); wrap.append(box, tab); root.append(wrap);
    const open = async (on) => {
      wrap.className = on ? 'open' : ''; tab.setAttribute('aria-expanded', String(on));
      if (!on) return;
      try { const n = (await (await post({ type: 'count', since: performance.timeOrigin })).json()).count; count.textContent = n === 1 ? '1 request blocked on this page' : `${n} requests blocked on this page`; } catch (e) { count.textContent = ''; }
    };
    const real = (el, f) => el.addEventListener('click', (e) => { e.stopPropagation(); if (e.isTrusted) f(); });
    const save = async (body) => { try { return (await (await post({ ...body, token: at.token })).json()).ok; } catch (e) { return false; } };
    const refused = "This wasn't saved. If AdSwatter has a password, change it in the app.";
    real(tab, () => open(!wrap.className)); real(shut, () => { open(false); tab.focus(); });
    real(row, async () => {
      const show = row.getAttribute('aria-checked') !== 'true';
      row.disabled = true; row.setAttribute('aria-checked', String(show)); note.textContent = 'Saving';
      if (await save({ type: 'ads', show })) { note.textContent = 'Loading the page again'; setTimeout(() => location.reload(), 350); return; }
      row.disabled = false; row.setAttribute('aria-checked', String(!show)); note.textContent = refused;
    });
    real(hide, () => { open(false); pick(); });
    real(gone, async () => { if (await save({ type: 'nobutton' })) host.remove(); else note.textContent = refused; });
    addEventListener('pointerdown', (e) => { if (wrap.className && e.target !== host) open(false); }, true);
    root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { open(false); tab.focus(); } });
    doc.documentElement.append(host);
  }
  if (cfg.button && window === window.top) {
    const add = () => { try { button(cfg.button); } catch (e) { /* an old browser: go without */ } };
    if (doc.readyState === 'loading') addEventListener('DOMContentLoaded', add, { once: true }); else add();
  }
})(__CFG__);
