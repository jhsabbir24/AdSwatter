'use strict';
const zlib = require('node:zlib');
const { Transform } = require('node:stream');
const { StreamingHtmlFilter } = require('./html-filter');

// Pages are handled as latin1 so every original byte survives. Anything added must
// therefore be plain ASCII.
const asciiJs = (s) => s.replace(/[\u0080-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const asciiCss = (s) => s.replace(/[^\x00-\x7f]/gu, (c) => '\\' + c.codePointAt(0).toString(16) + ' ');
const safeScript = (s) => asciiJs(s).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const safeStyle = (s) => asciiCss(s).replace(/<\/(style)/gi, '<\\/$1');

// Browsers drop a whole rule when one selector in it is wrong, so every selector gets a rule of
// its own. One with an open bracket or quote would swallow the rules after it: leave it out.
function closed(s) {
  const open = [];
  let quote = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') i++;
    else if (quote) { if (c === quote) quote = ''; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') open.push(c);
    else if ((c === ')' && open.pop() !== '(') || (c === ']' && open.pop() !== '[')) return false;
  }
  return !quote && !open.length;
}
const oneByOne = (styles) => styles.replace(/((?:[^\n]*,\n)+[^\n]*?)( \{[^{}\n]*\})(?=\n|$)/g, (_all, selectors, body) => selectors.split(',\n').filter(closed).map((s) => s + body).join('\n'));

function headMarkup({ nonce, styles, scripts, later = [] }) {
  const n = nonce ? ` nonce="${nonce}"` : '';
  // Each scriptlet gets its own function so one failure can't stop the next.
  const js = scripts.filter(Boolean).map((s) => `try{${s}\n}catch(e){}`).join('\n');
  const tag = (code) => `<script${n}>(function(){var s=document.currentScript;s&&s.remove()})();\n${safeScript(code)}</script>`;
  // Userscripts get a tag each: a typing mistake in one must not stop anything else.
  return (js ? tag(js) : '') +
    later.map((c) => tag(`addEventListener('DOMContentLoaded',()=>{(function(){${c}\n})()})`)).join('') +
    (styles ? `<style${n}>${safeStyle(styles)}</style>` : '');
}

// Browsers show a page that was cut short, so this must too.
const loose = { finishFlush: zlib.constants.Z_SYNC_FLUSH };
function decoder(encoding) {
  switch ((encoding || 'identity').trim().toLowerCase()) {
    case 'identity': case '': return null;
    case 'gzip': case 'x-gzip': return zlib.createGunzip(loose);
    case 'deflate': return zlib.createInflate(loose);
    case 'br': return zlib.createBrotliDecompress({ finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH });
    case 'zstd': return zlib.createZstdDecompress ? zlib.createZstdDecompress() : undefined;
    default: return undefined; // unknown: leave the page alone
  }
}

// Adds markup as early in the document as possible without losing the doctype.
class HtmlInjector extends Transform {
  constructor(markup, htmlFilters) {
    super();
    this.markup = markup;
    this.held = '';
    this.done = false;
    this.filter = htmlFilters && htmlFilters.length ? new StreamingHtmlFilter(htmlFilters) : null;
  }
  place(final) {
    const text = this.held.replace(/<!--[\s\S]*?-->/g, (c) => ' '.repeat(c.length));
    let m = /<head(\s[^>]*)?>/i.exec(text);
    if (!m && (final || text.length > 65536 || /<body[\s>]/i.test(text))) {
      m = /<html(\s[^>]*)?>/i.exec(text) || /<!doctype[^>]*>/i.exec(text) || { index: 0, 0: '' };
    }
    if (!m) return null;
    const at = m.index + m[0].length;
    const out = this.held.slice(0, at) + this.markup + this.held.slice(at);
    this.held = '';
    this.done = true;
    return out;
  }
  out(text) { if (text) this.push(Buffer.from(text, 'latin1')); }
  _transform(chunk, _enc, cb) {
    try {
      let text = chunk.toString('latin1');
      if (this.filter) text = this.filter.write(text);
      if (!this.done) { this.held += text; text = this.place(false); }
      this.out(text);
      cb();
    } catch (e) { cb(e); }
  }
  _flush(cb) {
    try {
      if (this.filter) {
        const rest = this.filter.flush();
        if (this.done) this.out(rest); else this.held += rest;
      }
      if (!this.done) this.out(this.held ? this.place(true) : '');
      cb();
    } catch (e) { cb(e); }
  }
}

// Lets our inline markup through a page's own Content-Security-Policy, and nothing else.
function relaxCsp(value, nonce, connectUrl) {
  return value.split(',').map((policy) => {
    const list = policy.split(';').map((d) => d.trim()).filter(Boolean).map((d) => d.split(/\s+/));
    const find = (...names) => names.map((n) => list.find((d) => d[0].toLowerCase() === n)).find(Boolean);
    const extend = (own, ...fallbacks) => {
      let d = find(own);
      if (!d) {
        const from = find(...fallbacks);
        if (!from) return null;
        d = [own, ...from.slice(1)];
        list.push(d);
      }
      return d;
    };
    const add = (d, source) => {
      if (d.length === 2 && d[1].toLowerCase() === "'none'") d.length = 1;
      d.push(source);
    };
    for (const kind of ['script', 'style']) {
      const current = find(`${kind}-src-elem`, `${kind}-src`, 'default-src');
      if (!current) continue;
      const src = current.slice(1).map((s) => s.toLowerCase());
      const strict = src.some((s) => /^'(nonce-|sha\d+-|strict-dynamic)/.test(s));
      if (src.includes("'unsafe-inline'") && !strict) continue; // already allowed
      add(find(`${kind}-src-elem`) || extend(`${kind}-src`, 'default-src'), `'nonce-${nonce}'`);
    }
    const connect = extend('connect-src', 'default-src');
    if (connect) add(connect, connectUrl);
    return list.map((d) => d.join(' ')).join('; ');
  }).join(', ');
}

module.exports = { oneByOne, headMarkup, HtmlInjector, decoder, relaxCsp };
