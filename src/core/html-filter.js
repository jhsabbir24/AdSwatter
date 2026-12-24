'use strict';
const path = require('node:path');
// The library does not export this class from its main entry point.
const main = require.resolve('@ghostery/adblocker');
module.exports = { StreamingHtmlFilter: require(path.join(path.dirname(main), 'html-filtering.js')).default };
