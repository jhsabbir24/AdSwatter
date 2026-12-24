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
})(__CFG__);
