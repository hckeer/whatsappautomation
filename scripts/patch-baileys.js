#!/usr/bin/env node
/**
 * Patches whatsapp-rust-bridge to add a "default" export condition so it
 * can be loaded from CommonJS (Node.js v22+ require(esm) support).
 * Runs automatically via postinstall.
 */
const fs = require('fs');
const path = require('path');

const pkgPath = path.join(__dirname, '..', 'node_modules', 'whatsapp-rust-bridge', 'package.json');

if (!fs.existsSync(pkgPath)) {
  console.log('whatsapp-rust-bridge not found, skipping patch');
  process.exit(0);
}

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

if (!pkg.exports?.['.']?.['default']) {
  pkg.exports['.']['default'] = './dist/index.js';
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));
  console.log('✓ Patched whatsapp-rust-bridge exports');
} else {
  console.log('✓ whatsapp-rust-bridge already patched');
}
