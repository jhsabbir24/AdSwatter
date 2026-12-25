'use strict';
// Reading 170,000 rules takes a phone a while and much memory, so the result is kept until a list changes.
require('./older-node');
const { workerData, parentPort } = require('node:worker_threads');
const fs = require('node:fs');
const path = require('node:path');
const v8 = require('node:v8');
const crypto = require('node:crypto');

const { ads, trackers, custom, resources } = workerData;
const files = [...ads, '|', ...trackers, '|', resources].filter(Boolean);
const about = files.map((f) => { try { const s = fs.statSync(f); return `${f} ${s.size} ${s.mtimeMs}`; } catch { return f; } });
const key = crypto.createHash('sha256').update(JSON.stringify([fs.statSync(__filename).size, about, custom])).digest('hex');
const dir = files.find((f) => f !== '|');
const cache = dir && path.join(path.dirname(dir), 'ready.bin');

let kept = null;
try { const c = v8.deserialize(fs.readFileSync(cache)); if (c.key === key) kept = c.result; } catch {}
if (kept) parentPort.postMessage({ ...kept, engine: Uint8Array.from(kept.engine), trackerIds: Uint32Array.from(kept.trackerIds) });
else {
  const send = parentPort.postMessage.bind(parentPort);
  parentPort.postMessage = (result) => {
    send(result);
    if (cache) try { fs.writeFileSync(cache + '.new', v8.serialize({ key, result })); fs.renameSync(cache + '.new', cache); } catch {}
  };
  require('../../src/core/builder');
}
