'use strict';
// Bundles the script that runs inside web pages.
const path = require('node:path');
require('esbuild').buildSync({
  entryPoints: [path.join(__dirname, '../src/core/client.js')],
  outfile: path.join(__dirname, '../src/core/client.bundle.js'),
  bundle: true, minify: true, format: 'iife', target: 'es2022', charset: 'ascii', legalComments: 'none',
});
