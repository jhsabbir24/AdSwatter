'use strict';
// The filter itself. Browsers connect to a small front server on this computer only.
// It decides, connection by connection, whether to filter, pass through, or refuse.
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const mockttp = require('mockttp');
const { Filters } = require('./filters');
const { createStep, StepLookup } = require('./step');
const R = require('./rules');

// Node gives each address only 250 ms by default, too short for far-away servers.
net.setDefaultAutoSelectFamilyAttemptTimeout(2500);

const HOST = '127.0.0.1';
const PRIVATE = /^(localhost|.*\.local|.*\.localhost|(10|127)(\.\d+){3}|(192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))(\.\d+){2}|\[?(::1|(f[cd]|fe80)[0-9a-f]*:.*)\]?)$/i;

// Real browsers only. Other programs often check certificates in their own way, so
// their encrypted traffic is never opened.
const isBrowser = (ua) => /^Mozilla\/5\.0/.test(ua || '') && /(Chrome|Firefox|Safari|Edg)\//.test(ua) && !/Electron\/|\b(Slack|Teams|Discord|Code|Postman|Claude)\//.test(ua);

class Core extends EventEmitter {
  constructor({ dir, config, ca, extraCAs = [], isSafari = null }) {
    super();
    this.isSafari = isSafari; // only on a Mac
    this.config = config;
    this.ca = ca;
    this.extraCAs = extraCAs;
    this.filters = new Filters(path.join(dir, 'lists'), (...a) => this.emit('log', a.join(' ')));
    this.secretPath = `/.${crypto.randomBytes(12).toString('hex')}/`;
    this.client = fs.readFileSync(path.join(__dirname, 'client.bundle.js'), 'utf8');
    this.threatPasses = new Set();
    this.tokens = new Map();
    this.buttons = new Map();
    this.blocks = [];
    this.adFrames = new Map(); // ad windows inside pages where the person wants ads, and when they opened
    this.pinned = new Set(); // sites whose client refused our certificate
    this.sockets = new Set();
  }

  clientScript(cfg) { return this.client.replace('__CFG__', () => JSON.stringify(cfg)); }
  record(entry) {
    const e = { time: Date.now(), ...entry };
    if (e.action === 'blocked') { this.blocks.push({ time: e.time, site: R.siteOf(e.site) }); if (this.blocks.length > 3000) this.blocks.splice(0, 1000); }
    this.emit('request', e);
  }
  // Belongs to one opened page: with it, that page's button may change the ads of its own site.
  buttonToken(host) {
    const t = crypto.randomBytes(16).toString('hex');
    this.buttons.set(t, host);
    if (this.buttons.size > 500) this.buttons.delete(this.buttons.keys().next().value);
    return t;
  }
  passToken(host) {
    const t = crypto.randomBytes(12).toString('hex');
    this.tokens.set(t, host);
    return t;
  }
  usePassToken(t, host) {
    if (this.tokens.get(t) !== host) return false;
    this.tokens.delete(t);
    this.threatPasses.add(host);
    return true;
  }

  async start(port = 0) {
    StepLookup.passthrough = createStep(this);
    this.inner = mockttp.getLocal({ https: { key: this.ca.key, cert: this.ca.cert, keyLength: 2048 }, http2: true, recordTraffic: false, suggestChanges: false });
    // The library listens on every network by default. This must stay on this computer.
    const listen = this.inner.listen.bind(this.inner);
    this.inner.listen = (server, p) => {
      const original = server.listen.bind(server);
      server.listen = (n, ...rest) => original(n, HOST, ...rest);
      return listen(server, p);
    };
    await this.inner.start();
    if (this.inner.server._httpServer) this.inner.server._httpServer.requestTimeout = 0;
    const pass = {
      additionalTrustedCAs: this.extraCAs.map((cert) => ({ cert })),
      proxyConfig: this.config.upstreamProxy ? { proxyUrl: this.config.upstreamProxy, noProxy: ['localhost', '127.0.0.1'] } : undefined,
      mirrorTlsFingerprint: !process.versions.electron,
      mirrorHttp2Fingerprint: true,
    };
    await this.inner.forAnyRequest().always().thenPassThrough(pass);
    await this.inner.forAnyWebSocket().matching((req) => this.blocksSocket(req)).always().thenRejectConnection(403);
    await this.inner.forAnyWebSocket().always().thenPassThrough(pass);
    await this.inner.on('tls-client-error', (e) => {
      const host = e.destination?.hostname || e.tlsMetadata?.sniHostname;
      if (host && e.failureCause === 'cert-rejected' && !this.pinned.has(host)) {
        this.pinned.add(host);
        this.emit('pinned', host);
      }
    });

    this.front = http.createServer((req, res) => this.onRequest(req, res));
    this.front.on('connect', (req, socket, head) => this.onConnect(req, socket, head));
    this.front.requestTimeout = 0; // a big upload may take hours
    this.front.on('clientError', (_e, s) => s.destroy());
    this.front.on('connection', (s) => { this.sockets.add(s); s.on('close', () => this.sockets.delete(s)); });
    await new Promise((resolve, reject) => {
      this.front.once('error', (e) => {
        if (e.code !== 'EADDRINUSE' || !port) return reject(e);
        this.front.once('error', reject);
        this.front.listen(0, HOST, resolve);
      });
      this.front.listen(port, HOST, resolve);
    });
    this.port = this.front.address().port;
    return this.port;
  }

  async stop() {
    this.front.close();
    for (const s of this.sockets) s.destroy();
    await this.inner.stop();
  }

  // What such a window loads names the window as its page, not the page around it.
  isAdFrame(host) { return Date.now() - (this.adFrames.get(host) || 0) < 10 * 60000; }

  blocksSocket(req) {
    const url = req.url.replace(/^ws/, 'http');
    const source = req.headers.origin && req.headers.origin !== 'null' ? req.headers.origin : url;
    const host = R.hostOf(url);
    const site = R.hostOf(source);
    if (!this.config.enabled || R.listed(this.config.allowedSites, site) || R.listed(this.config.allowedSites, host)) return false;
    const hit = this.filters.match({ url, sourceUrl: source, type: 'websocket' }, this.adConfig(source, req.headers['user-agent']));
    if (!hit || !hit.by) return false;
    this.record({ url: req.url, host, site, type: 'websocket', action: 'blocked', by: hit.by });
    return true;
  }

  adConfig(page, ua) { return R.wantsAds(this.config, page, ua) || this.isAdFrame(R.hostOf(page)) ? { ...this.config, adBlocking: false } : this.config; }

  // "DIRECT" at the end keeps the internet working if this app is ever not running.
  pac() {
    return `function FindProxyForURL(url, host) {
  if (isPlainHostName(host) || shExpMatch(host, "*.local") || /^((10|127)(\\.[0-9]+){3}|(192\\.168|169\\.254|172\\.(1[6-9]|2[0-9]|3[01]))(\\.[0-9]+){2})$/.test(host) || host.indexOf(":") >= 0) return "DIRECT";
  return "PROXY ${HOST}:${this.port}; DIRECT";
}
`;
  }

  onRequest(req, res) {
    if (req.url.startsWith('/')) {
      if (req.url.startsWith('/proxy.pac')) {
        res.writeHead(200, { 'content-type': 'application/x-ns-proxy-autoconfig', 'cache-control': 'no-store' });
        return res.end(this.pac());
      }
      res.writeHead(404);
      return res.end();
    }
    const host = R.hostOf(req.url);
    if (!host || PRIVATE.test(host)) { res.writeHead(403); return res.end(); }
    const up = http.request({ host: HOST, port: this.inner.port, method: req.method, path: req.url, headers: req.rawHeaders }, (r) => {
      res.writeHead(r.statusCode, r.statusMessage, r.rawHeaders);
      r.pipe(res);
      r.on('error', () => res.destroy());
    });
    up.on('error', () => (res.headersSent ? res.destroy() : (res.writeHead(502), res.end())));
    res.on('close', () => up.destroy());
    req.pipe(up);
  }

  decide(host, port, ua) {
    const cfg = this.config;
    if (!cfg.enabled) return 'tunnel';
    if (net.isIP(host)) return 'tunnel';
    const allowed = R.listed(cfg.allowedSites, host);
    if (cfg.parental && !R.listed(cfg.parentalAllow, host) && (this.filters.isAdult(host) || R.listed(cfg.parentalBlock, host))) return this.opens(host, port, ua, false) ? 'filter' : 'parental';
    if (this.opens(host, port, ua, allowed)) return 'filter';
    if (allowed) return 'tunnel';
    if (cfg.browsingSecurity && this.filters.isThreat(host) && !this.threatPasses.has(host)) return 'threats';
    if (!isBrowser(ua) && !cfg.otherPrograms) return 'tunnel';
    const hit = this.filters.match({ url: `https://${host}/`, sourceUrl: 'https://app.invalid/', type: 'xmlhttprequest' }, this.adConfig(`https://${host}/`, ua));
    return hit && hit.by ? hit.by : 'tunnel';
  }
  opens(host, port, ua, allowed) {
    const cfg = this.config;
    return cfg.filterHttps && !allowed && isBrowser(ua) && (port === 443 || port === 80) && !this.pinned.has(host) && !R.listed(cfg.excludedHosts, host);
  }

  // On a Mac, Safari leaves its name out here.
  agentOf(req, socket) {
    const ua = req.headers['user-agent'];
    if (ua || !this.isSafari) return ua;
    try { return this.isSafari(socket.remotePort, this.port) ? 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Safari/605.1.15' : ua; } catch (e) { this.emit('log', 'caller ' + e.message); return ua; }
  }

  onConnect(req, socket, head) {
    socket.on('error', () => socket.destroy());
    const m = /^\[?([^\]]+?)\]?:(\d+)$/.exec(req.url);
    if (!m) return socket.destroy();
    const host = m[1].toLowerCase();
    const port = +m[2];
    if (PRIVATE.test(host)) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    const what = this.decide(host, port, this.agentOf(req, socket));
    if (what === 'filter') return this.join(socket, head, HOST, this.inner.port, `${m[1]}:${port}`);
    if (what !== 'tunnel') {
      this.record({ url: `https://${host}/`, host, site: host, type: 'connection', action: 'blocked', by: what });
      return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    }
    const up = this.config.upstreamProxy && !this.config.upstreamProxy.startsWith('pac') ? new URL(this.config.upstreamProxy) : null;
    if (up && up.protocol === 'http:') return this.join(socket, head, up.hostname, +up.port || 80, `${m[1]}:${port}`);
    this.join(socket, head, m[1], port, null);
  }

  // Connects two sockets, asking a proxy at the far end for `target` first if there is one.
  join(socket, head, host, port, target) {
    const far = net.connect({ host, port });
    const drop = () => { socket.destroy(); far.destroy(); };
    let open = false;
    const ready = (extra) => {
      open = true;
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (extra && extra.length) socket.write(extra);
      if (head && head.length) far.write(head);
      socket.pipe(far);
      far.pipe(socket);
    };
    far.on('error', () => (open ? drop() : socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')));
    far.on('close', () => socket.destroySoon()); // what is still on its way must arrive first
    socket.on('close', () => far.destroy());
    far.on('connect', () => {
      far.setNoDelay(true);
      socket.setNoDelay(true);
      if (!target) return ready();
      far.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
      let answer = Buffer.alloc(0);
      const read = (chunk) => {
        answer = Buffer.concat([answer, chunk]);
        const end = answer.indexOf('\r\n\r\n');
        if (end < 0) return answer.length > 65536 ? drop() : undefined;
        far.off('data', read);
        if (!/^HTTP\/1\.[01] 200/.test(answer.toString('latin1'))) return socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        ready(answer.subarray(end + 4));
      };
      far.on('data', read);
    });
  }
}

const createCA = () => mockttp.generateCACertificate({
  subject: { commonName: 'AdSwatter Personal Certificate', organizationName: 'AdSwatter (made on this computer)' }, bits: 2048,
});

module.exports = { Core, createCA, isBrowser };
