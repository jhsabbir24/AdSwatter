'use strict';
// The filter runs in its own process so that the window can never slow browsing down.
const { Core } = require('./proxy');

let core;
let queue = [];
let building = Promise.resolve();
const HOUR = 3600000;
const send = (type, data) => process.parentPort.postMessage({ type, data });
const listsKey = (c) => JSON.stringify([c.lists, c.customLists, c.rules, c.parental]);

function rebuild(maxAge) {
  building = building.catch(() => {}).then(async () => {
    send('busy', true);
    try {
      const { failed } = await core.filters.download(core.config, maxAge);
      await core.filters.build(core.config);
      return { failed, rules: core.filters.rules, lists: core.filters.status(core.config) };
    } finally { send('busy', false); }
  });
  return building;
}

const actions = {
  async start({ dir, config, ca, port, extraCAs }) {
    let isSafari = null;
    if (process.platform === 'darwin') try { isSafari = require('../mac/caller').isSafari; } catch (e) { send('log', 'caller ' + e.message); }
    core = new Core({ dir, config, ca, extraCAs, isSafari });
    core.on('request', (e) => queue.push(e));
    core.on('hide', (e) => send('hide', e));
    core.on('button', (e) => send('button', e));
    core.on('pinned', (h) => send('pinned', h));
    setInterval(() => { if (queue.length) { send('requests', queue); queue = []; } }, 500);
    // Lists that are already on disk are used at once; newer ones follow in the background.
    const opened = await core.start(port);
    const built = await rebuild(Infinity);
    // Without a connection it tries again after a few minutes, not hours.
    const refresh = () => rebuild(24 * HOUR).catch(() => null).then((r) => { if (r) send('lists', r); setTimeout(refresh, r && !r.failed.length ? 6 * HOUR : 5 * 60000); });
    setTimeout(refresh, 20000);
    return { port: opened, ...built };
  },
  async config(next) {
    const changed = listsKey(core.config) !== listsKey(next);
    core.config = next;
    return changed ? rebuild(24 * HOUR) : null;
  },
  update: () => rebuild(0),
};

process.parentPort.on('message', async ({ data: { id, action, data } }) => {
  try { process.parentPort.postMessage({ id, result: await actions[action](data) }); }
  catch (e) { process.parentPort.postMessage({ id, error: e.message }); }
});
process.on('uncaughtException', (e) => send('log', String(e && e.stack)));
process.on('unhandledRejection', (e) => send('log', String(e && e.stack)));
