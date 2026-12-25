'use strict';
// Handles every request that the browser sends through the filter.
const crypto = require('node:crypto');
const { PassThrough } = require('node:stream');
const { finished } = require('node:stream/promises');
const steps = require('mockttp/dist/rules/requests/request-step-impls');
const { writeHead } = require('mockttp/dist/util/request-utils');
const { oneByOne, headMarkup, HtmlInjector, decoder, relaxCsp } = require('./inject');
const R = require('./rules');
const pages = require('./pages');

const DEST = {
  document: 'main_frame', iframe: 'sub_frame', frame: 'sub_frame', script: 'script', style: 'stylesheet', image: 'image',
  font: 'font', empty: 'xmlhttprequest', video: 'media', audio: 'media', track: 'media', object: 'object', embed: 'object',
  worker: 'script', sharedworker: 'script', serviceworker: 'script', manifest: 'other', report: 'csp_report',
};
const EXT = { js: 'script', mjs: 'script', css: 'stylesheet', png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', svg: 'image', avif: 'image', ico: 'image', woff: 'font', woff2: 'font', ttf: 'font', mp4: 'media', webm: 'media', m3u8: 'media', ts: 'media' };

function typeOf(headers, pathname) {
  if (headers['sec-fetch-dest'] in DEST) return DEST[headers['sec-fetch-dest']];
  if ((headers.accept || '').includes('text/html')) return headers.referer && headers['upgrade-insecure-requests'] === undefined ? 'sub_frame' : 'main_frame';
  return EXT[(/\.(\w+)$/.exec(pathname) || [])[1]] || 'xmlhttprequest';
}

// The filter could not agree on a safe connection with the site.
const UNSAFE = /CERT|SELF_SIGNED|UNABLE_TO|ALTNAME|^EPROTO$|^ERR_SSL/;

const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
function setHeader(raw, name, value) {
  for (let i = raw.length - 1; i >= 0; i--) if (raw[i][0].toLowerCase() === name.toLowerCase()) raw.splice(i, 1);
  if (value != null) raw.push([name, value]);
}
const first = (raw, name) => { const h = raw.find(([k]) => k.toLowerCase() === name); return h && h[1]; };

function createStep(core) {
  return class FilterStep extends steps.PassThroughStepImpl {
    static fromDefinition(defn) { return Object.assign(new FilterStep(), defn); }

    async handle(req, res, options) {
      let cfg = core.config;
      const url = new URL(req.url);
      const headers = req.headers;
      const type = typeOf(headers, url.pathname);
      const isDoc = type === 'main_frame' || type === 'sub_frame';
      const host = url.hostname;
      const referer = headers.referer || headers.origin;
      // A page can keep its address to itself. The browser still says that it is another site.
      const hidden = !referer || referer === 'null';
      const source = type === 'main_frame' || (hidden && headers['sec-fetch-site'] !== 'cross-site') ? url.href : hidden ? 'https://unknown.invalid/' : referer;
      const site = type === 'main_frame' || hidden ? host : R.hostOf(source) || host;
      const reply = async (status, body, extra = {}) => {
        req.body.dump && req.body.dump();
        writeHead(res, status, undefined, { 'cache-control': 'no-store', 'content-length': String(Buffer.byteLength(body)), ...extra });
        res.end(req.method === 'HEAD' ? '' : body);
      };
      const html = { 'content-type': 'text/html; charset=utf-8' };
      const redirect = (to) => reply(307, '', { location: to });

      if (url.pathname.startsWith(core.secretPath)) return this.internal(req, reply, url);

      const allowed = !cfg.enabled || R.listed(cfg.allowedSites, site) || R.listed(cfg.allowedSites, host);
      if (cfg.adBlocking) {
        // Where the person wants ads, only the ad part of the filter is off.
        const ua = headers['user-agent'];
        const isAd = () => core.filters.match({ url: url.href, sourceUrl: source, type }, cfg)?.by === 'ads';
        const wanted = R.wantsAds(cfg, source, ua);
        const inAd = !wanted && core.isAdFrame(R.hostOf(source));
        // A click on such an ad goes through the ad company. The page behind it is an ordinary page again.
        const click = !wanted && type === 'main_frame' && !hidden && (R.wantsAds(cfg, referer, ua) || core.isAdFrame(R.hostOf(referer))) && isAd();
        if (type === 'sub_frame' && (inAd || (wanted && isAd()))) core.adFrames.set(host, Date.now());
        if (wanted || inAd || click) cfg = { ...cfg, adBlocking: false };
      }
      const record = (action, by) => core.record({ url: url.href, host, site, type, action, by });

      const passLink = () => `${core.secretPath}pass?t=${core.passToken(host)}&u=${encodeURIComponent(url.pathname + url.search)}`;

      // Parental control and scam warnings apply to whole pages.
      if (cfg.parental && cfg.enabled) {
        if (R.listed(cfg.parentalAllow, host)) { /* the parent said yes */ }
        else if (core.filters.isAdult(host) || R.listed(cfg.parentalBlock, host)) {
          record('blocked', 'parental');
          return reply(403, isDoc ? pages.parental(host) : '', isDoc ? html : {});
        }
        if (cfg.safeSearch && isDoc && req.method === 'GET') {
          const to = R.safeSearch(url.href);
          if (to) return redirect(to);
        }
        if (cfg.safeSearch && /(^|\.)youtube(-nocookie)?\.com$/.test(host)) setHeader(req.rawHeaders, 'youtube-restrict', 'Strict');
        if (cfg.blockPrograms && R.isProgram(url.href)) { record('blocked', 'parental'); return reply(403, pages.download(), html); }
      }
      if (!allowed && cfg.browsingSecurity && core.filters.isThreat(host) && !core.threatPasses.has(host)) {
        record('blocked', 'threats');
        return reply(403, isDoc ? pages.threat(host, passLink()) : '', isDoc ? html : {});
      }

      if (!allowed) {
        const hit = core.filters.match({ url: url.href, sourceUrl: source, type }, cfg);
        if (hit && hit.by && !(type === 'main_frame' && core.threatPasses.has(host))) {
          record('blocked', hit.by);
          if (hit.redirect) return reply(200, hit.redirect.body, { 'content-type': hit.redirect.contentType, 'access-control-allow-origin': headers.origin || '*' });
          if (type === 'main_frame') return reply(403, pages.ad(host, passLink()), html);
          // Nothing to see, instead of the browser's broken picture or error page.
          if (type === 'sub_frame') return reply(200, '<!doctype html><title></title>', html);
          if (type === 'image') return reply(200, PIXEL, { 'content-type': 'image/gif' });
          return reply(403, '');
        }
        if (cfg.tracking && cfg.stripTracking && isDoc && req.method === 'GET') {
          const to = (hit && hit.rewrite) || R.stripTracking(url.href);
          if (to && to !== url.href) return redirect(to);
        }
        this.cleanRequest(req, { url, referer: headers.referer, isDoc });
      }
      record('allowed');

      const out = new PassThrough();
      let written = null;
      out.removeHeader = () => {};
      out.addTrailers = () => {};
      out.sendInformationalResponse = (...a) => res.sendInformationalResponse(...a);
      out.flushHeaders = () => {};
      out.tags = res.tags;
      out.writeHead = (status, ...rest) => {
        const flat = rest.pop() || [];
        const message = rest.pop();
        let raw = [];
        for (let i = 0; i < flat.length; i += 2) raw.push([flat[i], flat[i + 1]]);
        const body = out;
        let stages = [];
        if (cfg.parental && cfg.enabled && cfg.blockPrograms && R.isProgram(url.href, first(raw, 'content-disposition'))) {
          record('blocked', 'parental');
          out.resume();
          written = reply(403, pages.download(), html);
          return;
        }
        if (!allowed) {
          raw = this.cleanResponse(raw, { headers, isDoc });
          if (isDoc && status !== 204 && status !== 304 && req.method !== 'HEAD') stages = this.rewritePage(raw, { url, type, source, cfg, ua: headers['user-agent'] });
        }
        writeHead(res, status, message, raw);
        if (res.flushHeaders) res.flushHeaders();
        let last = body;
        for (const s of stages) { last.on('error', (e) => s.destroy(e)); last = last.pipe(s); }
        last.on('error', (e) => res.destroy(e));
        last.pipe(res);
        written = finished(res).catch(() => {});
      };
      const lost = () => { if (!out.writableFinished) out.destroy(); };
      res.once('close', lost);
      try {
        await super.handle(req, out, options);
        await written;
      } catch (e) {
        if (written || res.headersSent || e.code === 'E_DOWNSTREAM_ABORT') throw e;
        if (url.protocol === 'https:' && UNSAFE.test(e.code || '') && !core.pinned.has(host)) {
          // Stand aside: the browser connects by itself and judges the certificate. It can
          // fetch missing parts of a certificate, which this filter can't.
          core.pinned.add(host);
          if (isDoc && req.method === 'GET') {
            const session = req.stream && req.stream.session;
            res.once('finish', () => (session ? session.close() : req.socket.end()));
            return reply(307, '', { location: url.href, ...(session ? {} : { connection: 'close' }) });
          }
        }
        return reply(502, isDoc ? pages.failed(host, e) : '', isDoc ? html : {});
      }
    }

    cleanRequest(req, { url, referer, isDoc }) {
      const cfg = core.config;
      const raw = req.rawHeaders;
      if (isDoc) for (const h of ['if-none-match', 'if-modified-since']) setHeader(raw, h, null); // needs a full page to clean
      if (!cfg.tracking) return;
      if (cfg.sendDnt) { setHeader(raw, 'dnt', '1'); setHeader(raw, 'sec-gpc', '1'); }
      if (referer) {
        const third = R.siteOf(R.hostOf(referer)) !== R.siteOf(url.hostname);
        if (third && ((cfg.hideSearches && R.isSearchPage(referer)) || cfg.hideReferrer)) setHeader(raw, 'referer', new URL(referer).origin + '/');
      }
    }

    cleanResponse(raw, { headers, isDoc }) {
      const cfg = core.config;
      // Alt-Svc would invite the browser to skip the filter.
      let out = raw.filter(([k]) => k.toLowerCase() !== 'alt-svc');
      if (cfg.tracking && cfg.limitCookies && !isDoc && headers['sec-fetch-site'] === 'cross-site') {
        out = out.flatMap(([k, v]) => {
          if (k.toLowerCase() !== 'set-cookie') return [[k, v]];
          const limited = R.limitCookie(v, cfg.cookieMinutes);
          return limited ? [[k, limited]] : [];
        });
      }
      return out;
    }

    // Changes the headers in place and returns the streams the page must go through.
    rewritePage(raw, { url, type, source, cfg, ua }) {
      const contentType = first(raw, 'content-type') || '';
      if (!/^text\/html/i.test(contentType) || /utf-16/i.test(contentType)) return [];
      if (/attachment/i.test(first(raw, 'content-disposition') || '')) return [];
      const unpack = decoder(first(raw, 'content-encoding'));
      if (unpack === undefined || !core.filters.engine) return [];

      const engine = core.filters.engine;
      const cosmetic = cfg.adBlocking;
      const scripts = Object.keys(R.API_BLOCKS).filter((k) => cfg.tracking && cfg.block && cfg.block[k]).map((k) => R.API_BLOCKS[k]);
      let styles = '';
      let extended = [];
      let htmlFilters = [];
      if (cosmetic) {
        const c = engine.getCosmeticsFilters({ url: url.href, hostname: url.hostname, domain: R.siteOf(url.hostname), getRulesFromDOM: false });
        if (c.active !== false) { scripts.push(...c.scripts); styles = oneByOne(c.styles); extended = c.extended || []; }
        htmlFilters = engine.getHtmlFilters(core.filters.request({ url: url.href, sourceUrl: source, type }));
      }
      const later = [];
      for (const s of cfg.userscripts || []) {
        if (!s.enabled) continue;
        const meta = R.parseUserscript(s.code);
        if (meta.match.some((p) => R.matchesPattern(p, url.href)) && !meta.exclude.some((p) => R.matchesPattern(p, url.href))) later.push(s.code);
      }
      const secret = core.secretPath + 'page';
      scripts.push(core.clientScript({ path: secret, cosmetic, extended, button: type === 'main_frame' ? this.button(url, ua) : undefined }));

      const nonce = crypto.randomBytes(16).toString('hex');
      const csp = cosmetic ? engine.getCSPDirectives(core.filters.request({ url: url.href, sourceUrl: source, type })) : undefined;
      let nonced = false;
      for (const h of raw) {
        if (/^content-security-policy(-report-only)?$/i.test(h[0])) { h[1] = relaxCsp(h[1], nonce, url.origin + secret); nonced = true; }
      }
      if (csp) raw.push(['content-security-policy', relaxCsp(csp, nonce, url.origin + secret)]), nonced = true;
      setHeader(raw, 'content-encoding', null);
      setHeader(raw, 'content-length', null);
      setHeader(raw, 'etag', null);
      const stages = [new HtmlInjector(headMarkup({ nonce: nonced ? nonce : '', styles, scripts, later }), htmlFilters)];
      if (unpack) stages.unshift(unpack);
      return stages;
    }

    button(url, ua) {
      const cfg = core.config;
      if (!cfg.pageButton || R.listed(cfg.buttonHidden, url.hostname)) return undefined;
      const fixed = !cfg.adBlocking ? 'The ad blocker is off in AdSwatter.' : cfg.adBrowsers.includes(R.browserOf(ua || '')) ? 'AdSwatter shows the ads of every site in this browser.' : '';
      return { site: R.siteOf(url.hostname), shown: !cfg.adBlocking || R.wantsAds(cfg, url.href, ua), fixed, token: core.buttonToken(url.hostname) };
    }

    // Answers our own script inside the page.
    async internal(req, reply, url) {
      const name = url.pathname.slice(core.secretPath.length);
      if (name === 'pass') {
        if (core.usePassToken(url.searchParams.get('t'), url.hostname)) {
          const to = url.searchParams.get('u') || '/';
          return reply(307, '', { location: to.startsWith('/') && !to.startsWith('//') ? to : '/' });
        }
        return reply(403, '');
      }
      if (name !== 'page' || req.method !== 'POST') return reply(404, '');
      let msg;
      try { msg = JSON.parse(await req.body.asText()); } catch { return reply(400, ''); }
      const host = url.hostname;
      if (msg.type === 'hide' && typeof msg.selector === 'string' && msg.selector.length < 500 && !/[\n\r{}]/.test(msg.selector)) {
        core.emit('hide', { rule: `${host}##${msg.selector}` });
        return reply(200, '{}', { 'content-type': 'application/json' });
      }
      const json = (o) => reply(200, JSON.stringify(o), { 'content-type': 'application/json' });
      if (msg.type === 'count') {
        const since = Number(msg.since) || 0; const site = R.siteOf(host);
        return json({ count: core.blocks.filter((b) => b.site === site && b.time >= since).length });
      }
      if (msg.type === 'ads' || msg.type === 'nobutton') {
        if (typeof msg.token !== 'string' || core.buttons.get(msg.token) !== host) return reply(403, '');
        const site = R.siteOf(host); const page = `${url.origin}/`; const ua = req.headers['user-agent'];
        core.emit('button', msg.type === 'ads' ? { site, show: !!msg.show, search: R.isSearchPage(page) } : { site, hide: true });
        // The window's process saves it, or refuses when there is a password.
        const saved = () => (msg.type === 'ads' ? R.wantsAds(core.config, page, ua) === !!msg.show : R.listed(core.config.buttonHidden, host));
        for (let i = 0; i < 40 && !saved(); i++) await new Promise((r) => setTimeout(r, 50));
        return json({ ok: saved() });
      }
      if (msg.type !== 'dom' || !core.filters.engine) return reply(400, '');
      const strings = (a) => (Array.isArray(a) ? a.filter((s) => typeof s === 'string').slice(0, 5000) : []);
      const c = core.filters.engine.getCosmeticsFilters({
        url: `${url.origin}/`, hostname: host, domain: R.siteOf(host),
        classes: strings(msg.classes), ids: strings(msg.ids), hrefs: strings(msg.hrefs),
        getBaseRules: false, getInjectionRules: false, getExtendedRules: false, getRulesFromHostname: false, getRulesFromDOM: true,
      });
      return reply(200, JSON.stringify({ styles: oneByOne(c.styles) }), { 'content-type': 'application/json' });
    }
  };
}

module.exports = { createStep, StepLookup: steps.StepLookup, typeOf };
