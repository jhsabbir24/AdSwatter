'use strict';
// A small pretend internet on this machine, so tests need no real websites.
const https = require('node:https');
const http = require('node:http');
const net = require('node:net');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const mockttp = require('mockttp');

const PAGE = (extra = '') => `<!doctype html><html><head><meta charset="utf-8"><title>News</title>
<script>window.early = typeof window.__none; window.adBox = 1</script>
<script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" onerror="window.adFailed=1"></script>
<script src="https://www.google-analytics.com/analytics.js"></script>
<script src="https://cdn.example.com/app.js"></script></head>
<body><h1 id="title">বাংলা news é</h1><ins class="adsbygoogle" data-ad-client="ca-pub-1" id="ad1" style="display:block;height:90px">AD</ins>
<div class="promo-box" id="promo">PROMO</div><div class="keep">Keep me</div>
<script>setTimeout(()=>{const d=document.createElement('div');d.className='ad-banner-top';d.id='late';d.style.height='50px';d.textContent='late ad';document.body.append(d)},200)</script>${extra}</body></html>`;

async function createWorld() {
  const ca = await mockttp.generateCACertificate({ bits: 2048 });
  const { getCA } = require('mockttp/dist/util/certificates');
  const maker = await getCA({ key: ca.key, cert: ca.cert });
  const contexts = new Map();
  const log = [];
  const handler = (req, res) => {
    const host = (req.headers.host || '').split(':')[0];
    log.push({ host, url: req.url, headers: req.headers });
    const html = (body, headers = {}) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...headers }); res.end(body); };
    if (req.url === '/gzip') return html(zlib.gzipSync(PAGE()), { 'content-encoding': 'gzip' });
    if (req.url === '/br') return html(zlib.brotliCompressSync(PAGE()), { 'content-encoding': 'br' });
    if (req.url === '/zstd') return html(zlib.zstdCompressSync(PAGE()), { 'content-encoding': 'zstd' });
    if (req.url === '/csp') return html(PAGE().replace(/<script>/g, '<script nonce="abc">'), { 'content-security-policy': "default-src 'none'; script-src 'nonce-abc' https://cdn.example.com; style-src 'self'; connect-src 'none'" });
    if (req.url === '/twice') { res.writeHead(200, ['content-type', 'text/html', 'x-content-type-options', 'nosniff', 'X-Content-Type-Options', 'nosniff', 'set-cookie', 'a=1', 'set-cookie', 'b=2']); return res.end(PAGE()); }
    if (req.url === '/nocharset') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><html><head><meta name="x" content="y"><meta charset="utf-8"><title>খবর</title></head><body><h1 id="title">বাংলা</h1></body></html>'); }
    if (req.url === '/emptygzip') { res.writeHead(302, { 'content-type': 'text/html', 'content-encoding': 'gzip', location: '/' }); return res.end(); }
    if (req.url === '/cut') { const z = zlib.gzipSync(PAGE()); return html(z.subarray(0, z.length - 9), { 'content-encoding': 'gzip' }); }
    if (req.url === '/base') return html(PAGE().replace('<head>', '<head><base href="https://other.example.net/">'));
    if (req.url === '/private') return html(PAGE(), { 'referrer-policy': 'no-referrer' });
    if (req.url === '/live') { res.writeHead(200, { 'content-type': 'text/event-stream' }); let n = 0; const t = setInterval(() => res.write(`data: ${++n}\n\n`), 300); return res.on('close', () => clearInterval(t)); }
    if (req.url === '/file.zip') { const b = crypto.createHash('sha256').update('x').digest(); res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename=file.zip', 'content-length': 32 * 200000 }); let i = 0; const go = () => { while (i++ < 200000) if (!res.write(b)) return res.once('drain', go); res.end(); }; return go(); }
    if (req.url === '/setup') { res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="setup.exe"' }); return res.end('MZ'); }
    if (req.url === '/frame') return html(PAGE('<img src="https://third.example.net/cookie.png">'));
    if (req.url === '/adpage') return html(PAGE('<iframe src="https://ads.doubleclick.net/adframe"></iframe><a id="click" href="https://ads.doubleclick.net/click">ad</a><a id="link" href="https://other.example.net/">link</a>'));
    if (req.url === '/adframe') return html('<!doctype html><script src="https://pagead2.googlesyndication.com/pagead/show_ads.js"></script>AD');
    if (req.url === '/echo') { let b = ''; req.on('data', (c) => (b += c)); return req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ got: b.length, headers: req.headers })); }); }
    if (req.url === '/cookie.png') { res.writeHead(200, { 'content-type': 'image/png', 'set-cookie': ['id=1; Expires=Fri, 01 Jan 2038 00:00:00 GMT; SameSite=None; Secure', 's=2; SameSite=None; Secure'] }); return res.end(); }
    if (req.url.endsWith('.js')) { res.writeHead(200, { 'content-type': 'text/javascript', 'alt-svc': 'h3=":443"' }); return res.end(`window.loaded=(window.loaded||[]).concat(${JSON.stringify(host)})`); }
    html(PAGE());
  };
  const secure = https.createServer({ SNICallback: async (name, cb) => {
    try {
      if (!contexts.has(name)) {
        const c = name.includes('badcert') ? await mockttp.generateCACertificate({ bits: 2048 }) : await maker.generateCertificate(name);
        contexts.set(name, require('node:tls').createSecureContext({ key: c.key, cert: c.cert, ca: c.ca }));
      }
      cb(null, contexts.get(name));
    } catch (e) { cb(e); }
  } }, handler);
  secure.on('upgrade', (req, s) => {
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    s.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    s.write(Buffer.from([0x81, 2, 0x68, 0x69]));
    s.on('error', () => {});
  });
  const plain = http.createServer(handler);
  await new Promise((r) => secure.listen(0, '127.0.0.1', r));
  await new Promise((r) => plain.listen(0, '127.0.0.1', r));
  // Every outgoing connection of the filter goes to this proxy, which sends all names here.
  const gate = http.createServer((req, res) => {
    const u = new URL(req.url);
    const up = http.request({ port: plain.address().port, host: '127.0.0.1', method: req.method, path: u.pathname + u.search, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    req.pipe(up);
  });
  const tunnels = [];
  gate.on('connect', (req, s) => {
    tunnels.push(req.url);
    const target = net.connect(req.url.endsWith(':80') ? plain.address().port : secure.address().port, '127.0.0.1', () => { s.write('HTTP/1.1 200 OK\r\n\r\n'); s.pipe(target); target.pipe(s); });
    target.on('error', () => s.destroy());
    s.on('error', () => target.destroy());
  });
  await new Promise((r) => gate.listen(0, '127.0.0.1', r));
  return { ca, log, tunnels, proxy: `http://127.0.0.1:${gate.address().port}`, close: () => { for (const s of [secure, plain, gate]) { s.close(); s.closeAllConnections(); } } };
}
module.exports = { createWorld };
