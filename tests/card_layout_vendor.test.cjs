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
  const recorded = source.match(/^\/\/ Provenance: ha-tools-shared shared\/ha-tools-card-layout\.js 1\.0\.0 SHA256 ([0-9a-f]{64})\n\/\/ HA_CARD_LAYOUT_START$/m);
  assert.ok(recorded, 'provenance line required');
  assert.equal(recorded[1], createHash('sha256').update(shared).digest('hex'));
});

test('vendoring the layout module leaves the W4 factory byte range intact', () => {
  const provenance = JSON.parse(readFileSync(join(ROOT, 'shared', 'ha-tools-ui.provenance.json'), 'utf8'));
  const bytes = readFileSync(join(ROOT, CARD));
  const slice = bytes.subarray(provenance.runtime_factory_start_byte, provenance.runtime_factory_end_byte_exclusive);
  assert.equal(createHash('sha256').update(slice).digest('hex'), provenance.factory_bytes_sha256);
});
