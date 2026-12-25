'use strict';
// The Node.js for phones is an older one, built without its tables for the world's languages.
// This adds what the filter's libraries expect to find.
const util = require('node:util');
globalThis.crypto ??= require('node:crypto').webcrypto;
globalThis.File ??= require('node:buffer').File;

// Without those tables it refuses the option "fatal", which one library sets for text that it made itself.
if (!globalThis.Intl) {
  const { TextDecoder } = util;
  globalThis.TextDecoder = util.TextDecoder = class extends TextDecoder {
    constructor(encoding, options) { super(encoding, { ...options, fatal: false }); }
  };
}
