'use strict';
const fs = require('node:fs');
const path = require('node:path');

// A JSON file that is written safely: a crash can't leave half a file behind.
class Store {
  constructor(file, fallback) {
    this.file = file;
    this.data = structuredClone(fallback);
    try { Object.assign(this.data, JSON.parse(fs.readFileSync(file, 'utf8'))); }
    catch (e) { if (e.code !== 'ENOENT') try { fs.renameSync(file, file + '.damaged'); } catch {} }
  }
  save() {
    clearTimeout(this.timer);
    this.timer = null;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.new', JSON.stringify(this.data));
    fs.renameSync(this.file + '.new', this.file);
  }
  saveSoon() { this.timer ??= setTimeout(() => this.save(), 5000); }
}

const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const KINDS = ['ads', 'trackers', 'threats', 'parental'];

// Counts only. The addresses people visit are never written to disk.
class Stats {
  constructor(file) { this.store = new Store(file, { since: today(), days: {}, hosts: {} }); this.recent = []; this.nextId = 1; }
  add(entries) {
    const d = this.store.data;
    for (const e of entries) {
      this.recent.push({ id: this.nextId++, ...e });
      if (e.action !== 'blocked') continue;
      const day = (d.days[today()] ??= { ads: 0, trackers: 0, threats: 0, parental: 0 });
      if (KINDS.includes(e.by)) day[e.by]++;
      if (e.by === 'ads' || e.by === 'trackers') d.hosts[e.host] = (d.hosts[e.host] || 0) + 1;
    }
    if (this.recent.length > 1000) this.recent.splice(0, this.recent.length - 1000);
    const hosts = Object.entries(d.hosts);
    if (hosts.length > 600) d.hosts = Object.fromEntries(hosts.sort((a, b) => b[1] - a[1]).slice(0, 400));
    this.store.saveSoon();
  }
  summary() {
    const d = this.store.data;
    const total = { ads: 0, trackers: 0, threats: 0, parental: 0 };
    for (const day of Object.values(d.days)) for (const k of KINDS) total[k] += day[k] || 0;
    const week = [...Array(7)].map((_, i) => { const t = new Date(); t.setDate(t.getDate() - 6 + i); const k = today(t); return { day: k, ...(d.days[k] || { ads: 0, trackers: 0, threats: 0, parental: 0 }) }; });
    const top = Object.entries(d.hosts).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([host, count]) => ({ host, count }));
    return { since: d.since, total, today: week[6], week, top };
  }
  reset() { this.store.data = { since: today(), days: {}, hosts: {} }; this.recent = []; this.store.save(); }
}
module.exports = { Store, Stats };
