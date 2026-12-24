'use strict';
// The catalogue of filter lists. Lists are downloaded by the user's own copy of the
// app and are never shipped inside it; each one keeps its own licence.
const UBO = 'https://raw.githubusercontent.com/uBlockOrigin/uAssetsCDN/main/';
const GPL = 'GPL-3.0';
const EASY = 'GPL-3.0 or CC BY-SA 3.0';

const LISTS = [
  { id: 'easylist', group: 'ads', name: 'EasyList', about: 'The main list of ads on websites worldwide.', url: UBO + 'thirdparties/easylist.txt', licence: EASY, on: true },
  { id: 'ubo-filters', group: 'ads', name: 'uBlock filters', about: 'Extra rules for difficult sites, including video ads.', url: UBO + 'filters/filters.min.txt', licence: GPL, on: true },
  { id: 'ubo-quick', group: 'ads', name: 'uBlock quick fixes', about: 'Fast updates when a site changes how it shows ads.', url: UBO + 'filters/quick-fixes.min.txt', licence: GPL, on: true },
  { id: 'ubo-unbreak', group: 'ads', name: 'uBlock unbreak', about: 'Keeps websites working when blocking would break them.', url: UBO + 'filters/unbreak.min.txt', licence: GPL, on: true },
  { id: 'easyprivacy', group: 'trackers', name: 'EasyPrivacy', about: 'Blocks trackers and hidden analytics.', url: UBO + 'thirdparties/easyprivacy.txt', licence: EASY, on: true },
  { id: 'ubo-privacy', group: 'trackers', name: 'uBlock privacy', about: 'Extra rules against tracking.', url: UBO + 'filters/privacy.min.txt', licence: GPL, on: true },
  { id: 'cookies', group: 'annoyances', name: 'Cookie notices', about: 'Hides "accept cookies" banners.', url: UBO + 'thirdparties/easylist-cookies.txt', licence: EASY, on: false },
  { id: 'social', group: 'annoyances', name: 'Social buttons', about: 'Hides like and share buttons.', url: UBO + 'thirdparties/easylist-social.txt', licence: EASY, on: false },
  { id: 'scam', group: 'threats', kind: 'hosts', name: 'Scam Blocklist', about: 'Warns before opening known scam sites.', url: 'https://raw.githubusercontent.com/durablenapkin/scamblocklist/master/hosts.txt', licence: 'MIT', on: true },
  { id: 'adult', group: 'adult', kind: 'hosts', name: 'Adult sites', about: 'Used by parental control.', url: 'https://raw.githubusercontent.com/StevenBlack/hosts/master/alternates/porn-only/hosts', licence: 'MIT', on: true },
];

const RESOURCES = {
  id: 'resources',
  url: 'https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets/ublock-origin/resources.json',
  licence: GPL,
};

function parseHosts(text) {
  const hosts = new Set();
  for (const line of text.split('\n')) {
    const parts = line.split('#')[0].trim().toLowerCase().split(/\s+/);
    const host = parts.length > 1 ? parts[1] : parts[0];
    if (host && host.includes('.') && !/^[\d.]+$/.test(host)) hosts.add(host);
  }
  return hosts;
}

// True when the host, or any parent domain of it, is in the set.
function hostInSet(set, host) {
  for (let h = host; h && h.includes('.'); h = h.slice(h.indexOf('.') + 1)) {
    if (set.has(h)) return true;
  }
  return false;
}

module.exports = { LISTS, RESOURCES, parseHosts, hostInSet };
