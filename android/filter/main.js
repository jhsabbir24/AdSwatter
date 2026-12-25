'use strict';
// Runs the same filter as on Windows and Mac inside the Android app. The app starts this file with
// Node.js in a process of its own and talks to it over a socket that only the app can open.
const fs = require('node:fs');
const net = require('node:net');
const { EventEmitter } = require('node:events');

require('./older-node');

// ---- the same messages that process.js gets from Electron on a computer ----
const parent = new EventEmitter();
let app = null;
const early = [];
parent.postMessage = (m) => { const line = JSON.stringify(m) + '\n'; if (app) app.write(line); else if (early.length < 200) early.push(line); };
process.parentPort = parent;

// ---- what is different on a phone ----
// Some sites send a header twice that may only be there once. Browsers don't mind, but this version of
// Node.js then drops the whole answer.
const ONCE = new Set(['access-control-allow-credentials', 'access-control-max-age', 'age', 'content-encoding', 'content-language', 'content-length', 'content-location', 'content-range', 'content-type', 'date', 'etag', 'expires', 'last-modified', 'location', 'retry-after', 'x-content-type-options']);
const { Http2ServerResponse } = require('node:http2');
const { setHeader } = Http2ServerResponse.prototype;
Http2ServerResponse.prototype.setHeader = function (name, value) { return setHeader.call(this, name, Array.isArray(value) && ONCE.has(String(name).toLowerCase()) ? value[0] : value); };
const step = require('../../src/core/step');
const original = step.createStep;
step.createStep = (core) => class PhoneStep extends original(core) {
  static fromDefinition(defn) { return Object.assign(new PhoneStep(), defn); }
  cleanRequest(req, about) {
    super.cleanRequest(req, about);
    // This version of Node.js can't unpack zstd, and a page has to be unpacked to be cleaned.
    if (about.isDoc) for (const h of req.rawHeaders) if (h[0].toLowerCase() === 'accept-encoding') h[1] = 'gzip, deflate, br';
  }
};
// Every new connection to a website reads all certificates that the phone trusts again, a few hundred of them.
// That costs a phone much of a second, so connections with the same settings share the result.
const tls = require('node:tls');
const createSecureContext = tls.createSecureContext;
const contexts = new WeakMap(); // list of certificates -> settings -> result
tls.createSecureContext = (o = {}) => {
  if (!Array.isArray(o.ca) || o.cert || o.key || o.pfx || o.crl) return createSecureContext(o);
  const { ciphers, sigalgs, ecdhCurve, minVersion, maxVersion, secureOptions, secureProtocol, honorCipherOrder, dhparam, sessionIdContext, sessionTimeout, ticketKeys } = o;
  const key = JSON.stringify([ciphers, sigalgs, ecdhCurve, minVersion, maxVersion, secureOptions, secureProtocol, honorCipherOrder, dhparam, sessionIdContext, sessionTimeout, ticketKeys]);
  if (!contexts.has(o.ca)) contexts.set(o.ca, new Map());
  const known = contexts.get(o.ca);
  if (!known.has(key)) known.set(key, createSecureContext(o));
  return known.get(key);
};
// It also compares connections by the text of all those certificates, for every request. A number does the same.
const { Agent } = require('node:https');
const getName = Agent.prototype.getName;
const numbers = new WeakMap(); let lists = 0;
Agent.prototype.getName = function (o) {
  if (!Array.isArray(o?.ca)) return getName.call(this, o);
  if (!numbers.has(o.ca)) numbers.set(o.ca, ++lists);
  return getName.call(this, { ...o, ca: 'certificates ' + numbers.get(o.ca) });
};
// The server with the lists is sometimes busy, and some networks block it. This one has copies.
const get = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  const first = await get(url, options).catch((e) => e);
  const copy = String(url).replace(/^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\//, 'https://cdn.jsdelivr.net/gh/$1/$2@$3/');
  if (!first.ok && copy !== String(url)) {
    const second = await get(copy, { ...options, signal: AbortSignal.timeout(60000) }).catch(() => null);
    if (second?.ok) return second;
  }
  if (first instanceof Error) throw first;
  return first;
};
const { Core } = require('../../src/core/proxy');
// Apps show web pages in a part of Chrome that calls itself "wv" and doesn't accept this phone's own
// certificate. Firefox doesn't either. Their secure traffic is never opened.
const refuses = (ua) => /; wv\)/.test(ua || '') || /\bFirefox\//.test(ua || '');
const opens = Core.prototype.opens;
Core.prototype.opens = function (host, port, ua, allowed) { return !refuses(ua) && opens.call(this, host, port, ua, allowed); };

require('../../src/core/process');
// The app asks for this once. It keeps the key itself, locked by the phone.
async function certificate(id) {
  try { parent.postMessage({ id, result: await require('../../src/core/proxy').createCA() }); } catch (e) { parent.postMessage({ id, error: e.message }); }
}

const path = process.argv[2];
try { fs.unlinkSync(path); } catch {}
const server = net.createServer((socket) => {
  app = socket;
  for (const line of early.splice(0)) socket.write(line);
  let text = '';
  socket.setEncoding('utf8');
  socket.on('data', (d) => {
    text += d;
    for (let i; (i = text.indexOf('\n')) >= 0; text = text.slice(i + 1)) {
      const data = JSON.parse(text.slice(0, i));
      if (data.action === 'certificate') certificate(data.id); else parent.emit('message', { data });
    }
  });
  // The app is gone, so there is nobody left to filter for.
  const end = () => process.exit(0);
  socket.on('error', end);
  socket.on('close', end);
});
server.listen(path);
