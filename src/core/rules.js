'use strict';
const { getDomain, getHostname } = require('tldts-experimental');

const siteOf = (host) => getDomain(host) || host;
const hostOf = (url) => { try { return new URL(url).hostname; } catch { return ''; } };
const listed = (list, host) => (list || []).some((s) => host === s || host.endsWith('.' + s));

const SEARCH = /^(www\.)?(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com|yandex\.[a-z.]+|ecosia\.org)$/;
const isSearchPage = (url) => { try { const u = new URL(url); return SEARCH.test(u.hostname) && /^\/(search|$)/.test(u.pathname); } catch { return false; } };

// Brave and others call themselves Chrome.
const browserOf = (ua) => (/\bEdgA?\//.test(ua) ? 'edge' : /\bOPR\//.test(ua) ? 'opera' : /\bFirefox\//.test(ua) ? 'firefox' : /Chrome\//.test(ua) ? 'chrome' : /\bSafari\//.test(ua) ? 'safari' : '');
// Did the person choose to see ads here? `page` is the address of the page that asks.
const wantsAds = (cfg, page, ua) => (cfg.adBrowsers || []).includes(browserOf(ua || '')) || listed(cfg.adSites, hostOf(page)) || !!(cfg.showSearchAds && isSearchPage(page));

const TRACKING = /^(utm_[a-z_]+|fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|yclid|twclid|ttclid|igshid|mc_cid|mc_eid|_hsenc|_hsmi|mkt_tok|oly_anon_id|oly_enc_id|vero_id|wickedid|s_cid|fb_action_ids|fb_action_types|fb_ref|fb_source)$/i;
function stripTracking(url) {
  const u = new URL(url);
  if (!u.search) return null;
  // Edited as text so the parameters that stay are not re-encoded.
  const kept = u.search.slice(1).split('&').filter((p) => !TRACKING.test(p.split('=')[0]));
  const search = kept.length ? '?' + kept.join('&') : '';
  if (search === u.search) return null;
  return u.origin + u.pathname + search;
}

function safeSearch(url) {
  const u = new URL(url);
  const want = /^(www\.)?google\./.test(u.hostname) && u.pathname === '/search' ? ['safe', 'active']
    : /(^|\.)bing\.com$/.test(u.hostname) && u.pathname.endsWith('/search') ? ['adlt', 'strict']
    : /(^|\.)duckduckgo\.com$/.test(u.hostname) && u.searchParams.has('q') ? ['kp', '1']
    : /(^|\.)search\.yahoo\.com$/.test(u.hostname) && u.searchParams.has('p') ? ['vm', 'r'] : null;
  if (!want || u.searchParams.get(want[0]) === want[1]) return null;
  u.searchParams.set(...want);
  return u.href;
}

const PROGRAM = /\.(exe|msi|msix|bat|cmd|com|scr|ps1|vbs|jar|apk|dmg|pkg)$/i;
const isProgram = (url, disposition) => {
  const name = /filename\*?=(?:utf-8'')?"?([^";]+)/i.exec(disposition || '');
  return PROGRAM.test(name ? name[1].trim() : '') || PROGRAM.test(hostOf(url) ? new URL(url).pathname.replace(/\.com$/i, '') : '');
};

// Caps how long a cookie may live. Returns null when it should be dropped.
function limitCookie(cookie, minutes) {
  const parts = cookie.split(';');
  const attrs = parts.slice(1).map((p) => p.trim());
  const maxAge = attrs.map((a) => /^max-age=(-?\d+)$/i.exec(a)).find(Boolean);
  const expires = attrs.map((a) => /^expires=(.+)$/i.exec(a)).find(Boolean);
  const life = maxAge ? +maxAge[1] : expires ? (Date.parse(expires[1]) - Date.now()) / 1000 : Infinity;
  if (life <= 0) return cookie; // the site is deleting it: let it
  if (minutes <= 0) return null;
  if (life <= minutes * 60) return cookie;
  return [parts[0], ...attrs.filter((a) => !/^(max-age|expires)=/i.test(a)), `Max-Age=${minutes * 60}`].join('; ');
}

const API_BLOCKS = {
  webrtc: "for(const k of ['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel'])try{delete window[k];Object.defineProperty(window,k,{value:undefined})}catch(e){}",
  push: "if(window.PushManager)PushManager.prototype.subscribe=()=>Promise.reject(new DOMException('Denied','NotAllowedError'));if(window.Notification)Notification.requestPermission=(f)=>{f&&f('denied');return Promise.resolve('denied')}",
  location: "if(window.Geolocation)for(const k of ['getCurrentPosition','watchPosition'])Geolocation.prototype[k]=(a,f)=>{f&&f({code:1,message:'Denied',PERMISSION_DENIED:1});return 0}",
};

function matchesPattern(pattern, url) {
  if (pattern.trim() === '<all_urls>') return /^https?:/.test(url);
  const rx = pattern.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp('^' + rx + '$').test(url);
}
function parseUserscript(code) {
  const head = /\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/.exec(code);
  const get = (key) => head ? [...head[1].matchAll(new RegExp(`^\\s*//\\s*@${key}\\s+(.+)$`, 'gm'))].map((m) => m[1].trim()) : [];
  return { name: get('name')[0] || 'Untitled script', match: [...get('match'), ...get('include')], exclude: get('exclude') };
}

module.exports = { siteOf, hostOf, getHostname, listed, isSearchPage, browserOf, wantsAds, stripTracking, safeSearch, isProgram, limitCookie, API_BLOCKS, matchesPattern, parseUserscript };
