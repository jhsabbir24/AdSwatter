'use strict';
// Runs in a worker thread so that parsing 200,000 rules never stalls browsing.
const { workerData, parentPort } = require('node:worker_threads');
const fs = require('node:fs');
const { FiltersEngine } = require('@ghostery/adblocker');

const { ads, trackers, custom, resources } = workerData;
// The library can't use these options. When their value contains a "$" it even takes the whole
// line for a pattern, and one such line used to block every address that contains "de".
const UNUSABLE = /[$,](ipaddress|header|requestheader|responseheader|replace|urlskip|uritransform|permissions)=|[$,]\w+=~?\/.*\$/;
const usable = (text) => text.split('\n').filter((l) => !UNUSABLE.test(l) || /#[@$?^]*#/.test(l)).join('\n');
const read = (files) => usable(files.map((f) => fs.readFileSync(f, 'utf8')).join('\n'));
const options = { enableHtmlFiltering: true, loadExtendedSelectors: true, enableMutationObserver: true };

const trackerText = read(trackers);
const trackerIds = trackerText
  ? FiltersEngine.parse(trackerText, options).getFilters().networkFilters.map((f) => f.getId())
  : [];
const engine = FiltersEngine.parse([read(ads), trackerText, usable(custom)].join('\n'), options);
if (resources) engine.updateResources(fs.readFileSync(resources, 'utf8'), 'r' + fs.statSync(resources).size);
const { networkFilters, cosmeticFilters } = engine.getFilters();
parentPort.postMessage({
  engine: engine.serialize(),
  trackerIds: Uint32Array.from(trackerIds),
  rules: networkFilters.length + cosmeticFilters.length,
});
