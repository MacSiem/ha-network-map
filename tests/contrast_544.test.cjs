'use strict';
// 5.4.4: status text, links and button labels are readable (WCAG AA, 4.5:1) on
// the card and on their own tint, in the light and in the dark theme.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8');
const hex = v => [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16));
const lum = c => c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const over = (tint, alpha, back) => tint.map((v, i) => v * alpha + back[i] * (1 - alpha));
const KINDS = ['primary', 'success', 'warning', 'error'];
const tokens = kind => [...source.matchAll(new RegExp(`--${kind}-text: ([^;]+);`, 'g'))].map(m => m[1]);
const fills = kind => [...source.matchAll(new RegExp(`--bento-${kind}: +(#[0-9a-fA-F]{6});`, 'g'))].map(m => m[1]);

test('text colours have at least 4.5:1 on the light card and on a 10% tint', () => {
  for (const kind of KINDS) {
    const [light] = tokens(kind);
    assert.match(light || '', /^#[0-9a-f]{6}$/, `${kind} has its own text colour`);
    for (const back of ['#ffffff', '#fafafa'].map(hex)) {
      for (const on of [back, over(hex(fills(kind)[0]), 0.1, back)]) {
        assert.ok(ratio(hex(light), on) >= 4.5, `${kind}: ${ratio(hex(light), on).toFixed(2)}`);
      }
    }
  }
});

test('the dark theme has its own text colours with at least 4.5:1', () => {
  for (const kind of KINDS) {
    const dark = tokens(kind)[1];
    assert.ok(dark, `${kind} has a dark text colour`);
    const color = hex(dark.startsWith('#') ? dark : fills(kind)[1]);
    const back = hex('#1c1c1c');
    for (const on of [back, over(color, 0.15, back)]) assert.ok(ratio(color, on) >= 4.5, `${kind}: ${ratio(color, on).toFixed(2)}`);
  }
});

test('rendered text does not use the bright fill colours', () => {
  // .ds is a leftover rule that no view uses.
  const card = source.slice(source.indexOf('class HaNetworkMap ')).replace(/'\.ds \{[^\n]*\n/, '');
  assert.ok(card.length > 1000);
  assert.doesNotMatch(card, /(?<![-\w])color: ?(?:var\(--bento-(?:primary|success|warning|error|text-muted)\)|#10B981|#94A3B8)/);
  assert.match(source, /\.tab\.active, \.tab-btn\.active[^{]*\{[^}]*color: var\(--primary-text\) !important/);
});

test('white button text sits on a fill with at least 4.5:1 while hovered', () => {
  const hover = source.match(/--bento-primary-hover: (#[0-9a-f]{6});/)[1];
  assert.ok(ratio(hex('#ffffff'), hex(hover)) >= 4.5);
  for (const button of ['pb', 'rb']) assert.match(source, new RegExp(`\\.${button}:hover:not\\(:disabled\\) \\{ background: var\\(--bento-primary-hover\\); color: #fff`));
});

test('shared result labels are readable on a tinted light background', () => {
  const css = source.slice(source.indexOf('The shared label colours'));
  for (const kind of ['success', 'partial', 'unconfirmed', 'error']) {
    const color = hex(css.match(new RegExp(`\\.ht-result-state--${kind} \\{ color:(#[0-9a-f]{6}); \\}`))[1]);
    const back = over(color, 0.1, over([239, 68, 68], 0.1, [255, 255, 255]));
    assert.ok(ratio(color, back) >= 4.5, `${kind}: ${ratio(color, back).toFixed(2)}`);
  }
});
