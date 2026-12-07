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
  const recorded = source.match(/^\/\/ Provenance: ha-tools-shared shared\/ha-tools-card-layout\.js 1\.0\.1 SHA256 ([0-9a-f]{64})\n\/\/ HA_CARD_LAYOUT_START$/m);
  assert.ok(recorded, 'provenance line required');
  assert.equal(recorded[1], createHash('sha256').update(shared).digest('hex'));
  // ha-tools-shared d16c004: card layout 1.0.1 (show_title, dialog modal, Bubble-matched button).
  assert.equal(recorded[1], '439b779279938250b9b1c932c6f8e9a904ea3f33c9446360959312f816ff599f');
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
