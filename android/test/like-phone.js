'use strict';
// Makes a normal Node.js 18 as limited as the one for phones, which is built without language tables.
const util = require('node:util');
delete globalThis.Intl;
const { TextDecoder } = util;
globalThis.TextDecoder = util.TextDecoder = class extends TextDecoder {
  constructor(encoding = 'utf-8', options = {}) {
    if (options.fatal) throw new Error('"fatal" option is not supported on Node.js compiled without ICU');
    if (!/^(utf-?8|utf-?16le)$/i.test(encoding)) throw new RangeError('The "' + encoding + '" encoding is not supported');
    super(encoding, options);
  }
};
