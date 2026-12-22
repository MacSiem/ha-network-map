const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { join } = require('node:path');

const ROOT = join(__dirname, '..');
const CARD = 'custom_components/ha_network_map/www/ha-network-map.js';

test('card bundle carries the exact shared card layout module with its source hash', () => {
  const source = readFileSync(join(ROOT, CARD), 'utf8');
  const shared = readFileSync(join(ROOT, 'shared', 'ha-tools-card-layout.js'));
  const canonical = shared.toString('utf8').split('// Node tests use the canonical factory;')[0].trimEnd();
  const start = '// HA_CARD_LAYOUT_START\n', end = '\n// HA_CARD_LAYOUT_END';
  assert.equal(source.split(start).length, 2, 'one layout marker pair');
  assert.equal(source.split(start)[1].split(end)[0], canonical, 'bundle closure must be the canonical module');
  const recorded = source.match(/^\/\/ Provenance: ha-tools-shared shared\/ha-tools-card-layout\.js 1\.0\.4 SHA256 ([0-9a-f]{64})\n\/\/ HA_CARD_LAYOUT_START$/m);
  assert.ok(recorded, 'provenance line required');
  assert.equal(recorded[1], createHash('sha256').update(shared).digest('hex'));
  // Card layout 1.0.4 (ha-tools-shared e2128b9): warn/error tint, stable compact height, missing-entity helpers.
  assert.equal(recorded[1], 'd20f816edec8c73720bcc5c4726f1997be417d1387d1d00f165248f4156010bd');
  // 1.0.2 dialog behaviour revision: after an older bundle it registers ha-tools-full-card-dialog-v1-r2.
  assert.match(source, /const DIALOG_REVISION = 2;/);
  assert.match(source, /const LAYOUT_VERSION = '1\.0\.4';/);
  assert.match(source, /<span class="hat-l-name" title="\$\{esc\(name\)\}">/);
});

test('below 240 px button and tile hide the secondary text and keep the main value', () => {
  const source = readFileSync(join(ROOT, CARD), 'utf8');
  const rule = source.match(/@container \(max-width:239px\)\{([^}]*)\{display:none\}/);
  assert.ok(rule, 'narrow container rule required');
  for (const variant of ['button', 'tile']) {
    assert.ok(rule[1].includes(`.hat-l[data-variant=${variant}] .hat-l-line .hat-l-secondary`), `${variant} secondary hidden`);
  }
  assert.ok(!/hat-l-(?:value|name|main)\b/.test(rule[1]), 'main value stays visible');
});

test('vendoring the layout module leaves the W4 factory byte range intact', () => {
  const provenance = JSON.parse(readFileSync(join(ROOT, 'shared', 'ha-tools-ui.provenance.json'), 'utf8'));
  const bytes = readFileSync(join(ROOT, CARD));
  const slice = bytes.subarray(provenance.runtime_factory_start_byte, provenance.runtime_factory_end_byte_exclusive);
  assert.equal(createHash('sha256').update(slice).digest('hex'), provenance.factory_bytes_sha256);
});
