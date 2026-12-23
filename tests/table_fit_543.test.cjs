// 5.4.3 kit (768 px panel): the device table header ran 27–50 px past a
// 726 px card and scrolled sideways. Between roughly 600 and 1100 px the
// table now fits: headers and names wrap, entity IDs break, IP and MAC stay whole, and
// MAC (≤900 px) then manufacturer (≤760 px) hide; both stay in the details.
// Measured in real Chrome at card widths 560–1024 (PL/EN, long names and
// entity IDs); jsdom has no layout, so this test pins the rules themselves.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8');

function css() {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  try {
    dom.window.eval(SOURCE);
    const card = dom.window.document.createElement('ha-network-map');
    card.setConfig({ show_support: false });
    return card._css();
  } finally { dom.window.close(); }
}

const block = (text, query) => {
  const start = text.indexOf('@container nm-card (' + query + ') {');
  assert.ok(start >= 0, 'missing @container nm-card (' + query + ')');
  let depth = 0, i = text.indexOf('{', start);
  for (; i < text.length; i += 1) { if (text[i] === '{') depth += 1; else if (text[i] === '}' && --depth === 0) break; }
  return text.slice(start, i + 1);
};

test('mid-width cards let the table shrink: no 600 px minimum, wrapping headers and values', () => {
  const medium = block(css(), 'max-width: 1100px');
  assert.match(medium, /table \{ min-width: 0; \}/);
  assert.match(medium, /th, th button \{ white-space: normal !important;/);
  assert.match(medium, /td\.ent \{ overflow-wrap: anywhere; \}/, 'entity IDs (code-like) may break anywhere');
  assert.match(medium, /td\.mn \{ white-space: nowrap; \}/, 'IP and MAC never break inside');
});

test('lower-priority columns hide in order: MAC, then manufacturer; name, IP, status and entity stay', () => {
  const text = css();
  assert.match(block(text, 'max-width: 900px'), /th:nth-child\(4\), td:nth-child\(4\) \{ display: none; \}/);
  assert.match(block(text, 'max-width: 760px'), /th:nth-child\(5\), td:nth-child\(5\) \{ display: none; \}/);
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  try {
    dom.window.eval(SOURCE);
    const card = dom.window.document.createElement('ha-network-map');
    card.setConfig({ show_support: false }); dom.window.document.body.append(card);
    card._hass = { language: 'en', user: { id: 'u', is_admin: true }, connection: { connected: true }, states: {}, callWS: async () => [] };
    card._lang = 'en';
    card._integrationDevices = [{ key: 'k', device_id: 'd', name: 'A', ip: '192.0.2.1', mac: '02:00:00:00:00:01', manufacturer: 'M', reachable: true, entity_ids: [] }];
    card._buildDeviceList(); card._doRender();
    const headers = [...card.shadowRoot.querySelectorAll('table[data-device-records] th')].map(th => th.textContent.replace(/[▲▼]/g, '').trim());
    assert.deepEqual(headers.slice(3, 5), ['MAC', 'Manufacturer'], 'columns 4 and 5 are MAC and manufacturer');
  } finally { dom.window.close(); }
});

// Round 6 (P-HOME, 768 px): the search field shrank to about 75–120 px and
// showed only the start of "Szukaj urządzeń..." / "Search devices...". In
// real Chrome at card widths 360–1024 it now keeps at least 240 px (hint
// about 111 px) and takes its own row when the toolbar has less room.
test('the search field keeps room for its whole hint and wraps to its own row instead of shrinking', () => {
  const text = css();
  const rule = text.match(/\.toolbar \.si \{([^}]*)\}/);
  assert.ok(rule, 'toolbar search rule');
  assert.match(rule[1], /flex: 1 1 240px;/);
  assert.match(rule[1], /min-width: min\(100%, 220px\) !important;/);
  // It comes after the older ".si { min-width: 0; }" narrow rule, so it wins.
  assert.ok(text.lastIndexOf('.toolbar .si {') > text.lastIndexOf('.si { min-width: 0; }'));
});

// 5.4.4 (360 px): the narrow toolbar is a column, where a px flex-basis is a
// height; the 240 px of the search field made it about 190 px tall.
test('in the narrow column toolbar no control gets a px flex-basis as its height', () => {
  const text = css().replace(/<\/?style>|\/\*[\s\S]*?\*\//g, '');
  const dom = new JSDOM('<div class="card"><div class="toolbar"><input class="si"><select class="fs"></select><label><input type="checkbox"></label></div></div>');
  const specificity = selector => [(selector.match(/#[\w-]+/g) || []).length, (selector.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) || []).length, (selector.match(/(^|[\s>+~])[a-z][\w-]*/g) || []).length];
  // The winning flex of an element: rules outside at-rules plus the given one.
  const winner = (element, query) => {
    let best = null, order = 0;
    const visit = (source, active) => {
      for (let i = 0; i < source.length;) {
        const open = source.indexOf('{', i); if (open < 0) return;
        let depth = 1, end = open + 1; for (; depth; end += 1) depth += source[end] === '{' ? 1 : source[end] === '}' ? -1 : 0;
        const head = source.slice(i, open).trim(), body = source.slice(open + 1, end - 1); i = end;
        if (head.startsWith('@')) { if (head === query) visit(body, true); continue; }
        const flex = body.match(/(?:^|;)\s*(flex|flex-basis):\s*([^;]+)/); if (!flex) continue;
        for (const selector of head.split(',').map(s => s.trim())) {
          let hit = false; try { hit = element.matches(selector); } catch { /* shadow-only selector */ }
          if (!hit) continue;
          const rank = [...specificity(selector), order += 1];
          const cmp = best ? rank.map((n, k) => n - best.rank[k]).find(Boolean) : 1;
          if (cmp > 0) best = { rank, value: flex[2].trim() };
        }
      }
    };
    visit(text); return best?.value ?? '0 1 auto';
  };
  try {
    const search = dom.window.document.querySelector('.si');
    for (const query of ['@media (max-width: 600px)', '@container nm-card (max-width: 600px)']) {
      assert.equal(winner(search, query), '0 0 auto', query);
      for (const control of dom.window.document.querySelectorAll('.toolbar > *')) assert.doesNotMatch(winner(control, query), /\dpx/, control.outerHTML);
    }
    assert.equal(winner(search, ''), '1 1 240px', 'the wide row is unchanged');
  } finally { dom.window.close(); }
});

test('the empty choice of the entity list has one pair of dashes', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '../custom_components/ha_network_map/www/ha-network-map.js'), 'utf8');
  assert.match(source, /selectEntity: '— Select entity —'/);
  assert.doesNotMatch(source, /— ' \+ this\._t\('selectEntity'\)/);
});
