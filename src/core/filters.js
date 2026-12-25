'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Worker } = require('node:worker_threads');
const { FiltersEngine, Request } = require('@ghostery/adblocker');
const { LISTS, RESOURCES, parseHosts, hostInSet } = require('./lists');

const DAY = 86400000;

// The tracker lists name these too, but without them no ad appears where the person wants ads.
const SERVES_ADS = /^https?:\/\/([a-z0-9-]+\.)*(doubleclick\.net|googlesyndication\.com|googletagservices\.com|googleadservices\.com|adtrafficquality\.google|amazon-adsystem\.com|adnxs\.com|criteo\.(com|net)|rubiconproject\.com|pubmatic\.com|openx\.net|taboola\.com|outbrain\.com)[/:]/i;

class Filters {
  constructor(dir, log = () => {}) {
    this.dir = dir;
    this.log = log;
    this.engine = null;
    this.trackerIds = new Set();
    this.threats = new Set();
    this.adult = new Set();
    this.rules = 0;
    fs.mkdirSync(dir, { recursive: true });
  }

  file(id) { return path.join(this.dir, id + '.txt'); }
  custom(config) {
    return (config.customLists || []).map((l) => ({
      ...l, group: 'custom', id: 'user-' + crypto.createHash('sha1').update(l.url).digest('hex').slice(0, 12),
    }));
  }
  all(config) { return [...LISTS, ...this.custom(config)]; }
  enabled(config) {
    return this.all(config).filter((l) => {
      if (l.group === 'adult') return !!config.parental;
      return (config.lists || {})[l.id] ?? l.on ?? true;
    });
  }
  status(config) {
    const on = new Set(this.enabled(config).map((l) => l.id));
    return this.all(config).map((l) => {
      let updated = null;
      try { updated = fs.statSync(this.file(l.id)).mtimeMs; } catch {}
      return { id: l.id, group: l.group, name: l.name, about: l.about, url: l.url, licence: l.licence, enabled: on.has(l.id), updated };
    });
  }

  // Downloads what is missing or older than maxAge. A failed download keeps the old copy.
  async download(config, maxAge = DAY) {
    const wanted = [...this.enabled(config), RESOURCES];
    const failed = [];
    let changed = false;
    await Promise.all(wanted.map(async (l) => {
      const file = this.file(l.id);
      let age = Infinity;
      try { age = Date.now() - fs.statSync(file).mtimeMs; } catch {}
      if (age < maxAge) return;
      try {
        if (!/^https:\/\//.test(l.url)) throw new Error('only https:// addresses are allowed');
        // A busy server often answers a moment later.
        let res;
        for (let n = 0; ; n++) {
          try { res = await fetch(l.url, { signal: AbortSignal.timeout(60000) }); } catch (e) { if (n === 2) throw e; }
          if (n === 2 || (res && res.status < 500 && res.status !== 429)) break;
          res = null;
          await new Promise((r) => setTimeout(r, 1500 * (n + 1)));
        }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const text = await res.text();
        if (text.length < 20 || /^\s*<(!doctype|html)/i.test(text)) throw new Error('not a filter list');
        if (l.id === 'resources') JSON.parse(text);
        fs.writeFileSync(file + '.new', text);
        fs.renameSync(file + '.new', file);
        changed = true;
      } catch (e) {
        failed.push({ id: l.id, name: l.name || l.id, error: e.message });
        this.log('list failed', l.id, e.message);
      }
    }));
    return { changed, failed };
  }

  build(config) {
    const have = this.enabled(config).filter((l) => fs.existsSync(this.file(l.id)));
    const files = (...groups) => have.filter((l) => groups.includes(l.group) && l.kind !== 'hosts').map((l) => this.file(l.id));
    const resources = fs.existsSync(this.file('resources')) ? this.file('resources') : null;
    const worker = new Worker(path.join(__dirname, 'builder.js'), {
      workerData: { ads: files('ads', 'annoyances', 'custom'), trackers: files('trackers'), custom: config.rules || '', resources },
    });
    return new Promise((resolve, reject) => {
      worker.once('error', reject);
      worker.once('message', (m) => {
        this.engine = FiltersEngine.deserialize(m.engine);
        this.trackerIds = new Set(m.trackerIds);
        const hosts = (group) => {
          const set = new Set();
          for (const l of have) {
            if (l.group === group && l.kind === 'hosts') for (const h of parseHosts(fs.readFileSync(this.file(l.id), 'utf8'))) set.add(h);
          }
          return set;
        };
        this.threats = hosts('threats');
        this.adult = hosts('adult');
        this.rules = m.rules + this.threats.size + this.adult.size;
        resolve();
      });
    });
  }

  request(details) { return Request.fromRawDetails(details); }

  // Returns null, or { by: 'ads' | 'trackers', redirect, rewrite }.
  match(details, config = {}) {
    if (!this.engine) return null;
    const r = this.engine.match(this.request(details));
    if (r.rewrite && r.rewrite.url) return { rewrite: r.rewrite.url };
    if (!r.match) return null;
    // Opening a page is only stopped when its whole site is listed, not for a word in its address.
    if (details.type === 'main_frame' && !(r.filter && r.filter.isHostnameAnchor() && !r.filter.getFilter())) return null;
    const by = r.filter && this.trackerIds.has(r.filter.getId()) && !SERVES_ADS.test(details.url) ? 'trackers' : 'ads';
    if (by === 'ads' ? config.adBlocking === false : config.tracking === false) return null;
    return { by, redirect: r.redirect };
  }
  isThreat(host) { return hostInSet(this.threats, host); }
  isAdult(host) { return hostInSet(this.adult, host); }
}

module.exports = { Filters };
