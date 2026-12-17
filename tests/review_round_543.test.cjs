// 5.4.3 review round: kit (card state vs Repairs) and P-HOME findings NM-P1..P3,
// plus the shared defect classes (raw "Unknown", admin-only links, disabled
// buttons, cut-off names, narrow pager). Synthetic data only.
process.env.TZ = 'Europe/Warsaw';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = join(__dirname, '..');
const SOURCE = readFileSync(join(ROOT, 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8');
const TRANSLATIONS = lang => JSON.parse(readFileSync(join(ROOT, `custom_components/ha_network_map/translations/${lang}.json`), 'utf8'));
const ROWS = [
  { key: 'k0', device_id: 'd0', name: 'CAM-PT2-Sypialnia', ip: '192.0.2.1', mac: '02:00:00:00:00:00', reachable: true, entity_ids: ['binary_sensor.cam_motion'] },
  { key: 'k1', device_id: 'd1', name: 'Printer', ip: '192.0.2.2', mac: '02:00:00:00:00:01', reachable: true, entity_ids: [] },
  { key: 'k2', device_id: 'd2', name: '', ip: null, mac: null, reachable: null, entity_ids: [] },
];

function fixture({ language = 'pl', admin = true, list = () => ({ devices: ROWS, refresh_interval: 5, last_scan_finished_at: null }), history = [] } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  dom.window.eval(SOURCE);
  const card = dom.window.document.createElement('ha-network-map');
  card.setConfig({ show_support: false });
  dom.window.document.body.append(card);
  const calls = [];
  const hass = {
    language, locale: { language, time_format: language === 'pl' ? '24' : '12', time_zone: 'local' }, config: { time_zone: 'Europe/Warsaw' },
    user: { id: 'u', is_admin: admin }, states: {}, connection: { connected: true },
    callWS: async command => {
      calls.push(command.type);
      if (command.type === 'ha_network_map/list_devices') return list();
      if (command.type === 'ha_network_map/scan_history') return { status: 'ready', snapshots: history };
      throw Object.assign(new Error('unexpected'), { code: 'unknown_command' });
    },
  };
  card._hass = hass; card._lang = language;
  const badge = () => card.shadowRoot.querySelector('#scanActionResult');
  return { dom, card, calls, badge, root: card.shadowRoot, close: () => dom.window.close() };
}

for (const [language, issue] of [['pl', 'no_network'], ['en', 'no_network'], ['pl', 'scan_blocked'], ['en', 'scan_blocked']]) {
  test(`card shows the Repairs problem as a warning, not "Success" (${language}, ${issue})`, async () => {
    let current = issue;
    const finished = Date.UTC(2026, 11, 4, 22, 23) / 1000;
    const f = fixture({ language, list: () => ({ devices: ROWS, refresh_interval: 5, last_scan_finished_at: finished, scan_issue: current }) });
    try {
      await f.card._reloadFromApi(); f.card._doRender();
      const state = f.badge().querySelector('[data-result-state]').dataset.resultState;
      assert.equal(state, 'warning', f.badge().textContent);
      const text = f.badge().textContent;
      assert.ok(!/Sukces|Success/.test(text), text);
      // Same wording as the Repairs issue title.
      const title = TRANSLATIONS(language).issues[issue].title;
      assert.ok(text.includes(title), `${text} should include ${title}`);
      assert.ok(text.includes(language === 'pl' ? 'Ustawienia → System → Problemy' : 'Settings → System → Repairs'), 'administrators are pointed to Repairs');
      // The last successful scan stays as extra information.
      assert.match(f.badge().querySelector('.scan-last').textContent, language === 'pl' ? /^Ostatni udany skan: 4 gru 2026, 23:23$/ : /^Last successful scan: Dec 4, 2026, 11:23\sPM$/u);
      // A scan run in this browser that reached nothing is not a success either.
      f.card._scanAction = { state: 'success', reason: 'success' }; f.card._doRender();
      assert.equal(f.badge().querySelector('[data-result-state]').dataset.resultState, 'warning');
      // Once Repairs no longer reports it, the card is back to success.
      current = null; f.card._scanAction = { state: 'not_checked', reason: null };
      await f.card._reloadFromApi(); f.card._doRender();
      assert.equal(f.badge().querySelector('[data-result-state]').dataset.resultState, 'success');
    } finally { f.close(); }
  });
}

test('household members see the warning without a pointer to administrator-only Repairs', async () => {
  const f = fixture({ admin: false, list: () => ({ devices: ROWS, refresh_interval: 5, last_scan_finished_at: 1764886980, scan_issue: 'no_network' }) });
  try {
    await f.card._reloadFromApi(); f.card._doRender();
    assert.equal(f.badge().querySelector('[data-result-state]').dataset.resultState, 'warning');
    assert.ok(!f.badge().textContent.includes('Problemy'));
  } finally { f.close(); }
});

test('an unknown scan_issue value is ignored', async () => {
  const f = fixture({ list: () => ({ devices: ROWS, refresh_interval: 5, last_scan_finished_at: 1764886980, scan_issue: '<b>x</b>' }) });
  try {
    await f.card._reloadFromApi(); f.card._doRender();
    assert.equal(f.badge().querySelector('[data-result-state]').dataset.resultState, 'success');
  } finally { f.close(); }
});

const SNAPSHOT = { id: 'scan-1', finished_at: '2026-12-04T22:23:39.237Z', coverage: 'partial' };

for (const [language, heading, absent] of [['pl', 'Porównanie wymaga co najmniej dwóch skanów.', 'Częściowe'], ['en', 'Comparison needs at least two scans.', 'Partial']]) {
  test(`one saved scan is an empty state, not the same scan twice (${language})`, async () => {
    const f = fixture({ language, history: [SNAPSHOT] });
    try {
      f.card.activeTab = 'comparison';
      await f.card._loadComparison(); f.card._doRender();
      const section = f.root.querySelector('#comparison');
      assert.ok(section.querySelector('[data-comparison-empty]'), section.textContent);
      assert.ok(section.textContent.includes(heading));
      assert.equal(section.querySelectorAll('select').length, 0, 'no scan pickers with a single scan');
      assert.ok(!section.textContent.includes(absent), section.textContent);
      assert.ok(!section.textContent.includes('UTC'));
      assert.ok(!f.calls.includes('ha_network_map/compare_scans'), 'nothing is compared');
    } finally { f.close(); }
  });
}

test('no saved scans shows the same empty state', async () => {
  const f = fixture({ history: [] });
  try {
    f.card.activeTab = 'comparison';
    await f.card._loadComparison(); f.card._doRender();
    assert.ok(f.root.querySelector('#comparison [data-comparison-empty]'));
  } finally { f.close(); }
});

test('two scans keep the pickers with local times; same-minute scans get seconds', async () => {
  const f = fixture();
  try {
    f.card._comparison.historyLoaded = true;
    f.card._comparison.history = [SNAPSHOT, { id: 'scan-2', finished_at: '2026-12-04T22:23:58.001Z', coverage: 'full' }];
    f.card._comparison.state = 'not_checked';
    f.card.activeTab = 'comparison'; f.card._doRender();
    const options = [...f.root.querySelectorAll('#comparison-before option')].slice(1).map(o => o.textContent);
    assert.deepEqual(options, ['4 gru 2026, 23:23:39 · Częściowe', '4 gru 2026, 23:23:58 · Pełne']);
  } finally { f.close(); }
});

test('HA entity column, counter and details read one source', async () => {
  const f = fixture();
  try {
    await f.card._reloadFromApi(); f.card.activeTab = 'devices'; f.card._doRender();
    const rows = [...f.root.querySelectorAll('table[data-device-records] tbody tr')];
    const cam = rows.find(r => r.dataset.recordName === 'CAM-PT2-Sypialnia');
    assert.equal(cam.cells[6].textContent, 'binary_sensor.cam_motion');
    const bound = [...f.root.querySelectorAll('.stat-mini')].find(s => /Powiązane z HA/.test(s.textContent));
    assert.equal(bound.querySelector('.sv').textContent, '1');
    f.card.selectedDevice = f.card.devices.find(d => d.name === 'CAM-PT2-Sypialnia'); f.card._doRender();
    assert.ok(f.root.querySelector('#dD').textContent.includes('binary_sensor.cam_motion'));
    assert.equal(f.root.querySelector('#openEntity').dataset.entity, 'binary_sensor.cam_motion');
    // A manual link wins everywhere at once.
    f.card._bindings[f.card.selectedDevice.preferenceId] = 'device_tracker.cam';
    f.card._buildDeviceList(); f.card._doRender();
    const row = [...f.root.querySelectorAll('table[data-device-records] tbody tr')].find(r => r.dataset.recordName === 'CAM-PT2-Sypialnia');
    assert.equal(row.cells[6].textContent, 'device_tracker.cam');
    assert.ok(f.root.querySelector('#dD').textContent.includes('device_tracker.cam'));
    assert.equal(f.root.querySelector('#openEntity').dataset.entity, 'device_tracker.cam');
  } finally { f.close(); }
});

test('a device without name or address is named in the interface language, never "Unknown"', async () => {
  for (const [language, label] of [['pl', 'Urządzenie bez nazwy'], ['en', 'Device without a name']]) {
    const f = fixture({ language, list: () => ({ devices: [...ROWS, { key: 'k3', name: '', entity_ids: [] }], refresh_interval: 5, last_scan_finished_at: null }) });
    try {
      await f.card._reloadFromApi();
      assert.ok(!f.card.devices.some(d => d.name === 'Unknown'));
      assert.ok(f.card.devices.some(d => d.name === label));
    } finally { f.close(); }
  }
});

test('the /config device link is offered to administrators only', async () => {
  for (const admin of [true, false]) {
    const f = fixture({ admin });
    try {
      await f.card._reloadFromApi();
      f.card.selectedDevice = f.card.devices[0]; f.card._doRender();
      assert.equal(!!f.root.querySelector('#dD a[href^="/config/"]'), admin);
    } finally { f.close(); }
  }
});

function cardCss() {
  const f = fixture();
  try { return f.card._css(); } finally { f.close(); }
}

test('disabled buttons look disabled and do not light up on hover; the pager wraps', () => {
  const css = cardCss();
  assert.match(css, /\.rb:disabled\s*\{[^}]*opacity:\s*0?\.5/, 'disabled .rb');
  assert.doesNotMatch(css, /\.rb:hover\s*\{/, 'hover only when enabled');
  assert.match(css, /\.pg\s*\{[^}]*flex-wrap:\s*wrap/, 'pager wraps on narrow cards');
});

test('the card name cut off in button and tile sizes carries the full name as a title', () => {
  assert.match(SOURCE, /<span class="hat-l-name" title="\$\{esc\(name\)\}">/);
});

// Coordinator follow-up: the button and tile sizes read only entities. With an
// open no_network / scan_blocked issue they showed a green "ok" state and
// "scanned 5 min ago", which reads as a healthy scan.
async function smallCard(language, states, variant = 'tile') {
  const settle = async () => { for (let i = 0; i < 6; i += 1) await new Promise(r => setTimeout(r, 0)); };
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  dom.window.eval(SOURCE);
  const card = dom.window.document.createElement('ha-network-map');
  card.setConfig({ show_support: false, variant });
  dom.window.document.body.append(card);
  card.hass = { language, user: { id: 'u', is_admin: false, is_active: true }, states, config: { time_zone: 'UTC' },
    connection: { connected: true, subscribeEvents: async () => () => {}, addEventListener() {}, removeEventListener() {} }, callWS: async () => [] };
  await settle();
  const root = card.shadowRoot;
  const result = { state: root.querySelector('.hat-l')?.dataset.state, value: root.querySelector('.hat-l-value')?.textContent,
    secondary: root.querySelector('.hat-l-secondary')?.textContent || '' };
  dom.window.close();
  return result;
}

const scannedStates = issue => ({
  'sensor.network_map_devices': { state: '7', attributes: {} },
  'sensor.network_map_online': { state: '0', attributes: {} },
  'sensor.network_map_last_successful_scan': { state: new Date(Date.now() - 5 * 60000).toISOString(), attributes: issue ? { scan_issue: issue } : {} },
  'binary_sensor.network_map_new_device_detected': { state: 'off', attributes: { detection: 'compared', new_devices: 0 } },
});

for (const [language, issue, text] of [
  ['pl', 'no_network', 'Nie można skanować: brak trasy do sieci'], ['en', 'no_network', 'Cannot scan: no route to your network'],
  ['pl', 'scan_blocked', 'Nie można skanować: połączenia są blokowane'], ['en', 'scan_blocked', 'Cannot scan: connections are blocked'],
]) {
  test(`button and tile sizes warn about the Repairs problem instead of a healthy fresh scan (${language}, ${issue})`, async () => {
    for (const variant of ['tile', 'button']) {
      const s = await smallCard(language, scannedStates(issue), variant);
      assert.equal(s.state, 'warn', `${variant}: ${JSON.stringify(s)}`);
      if (variant === 'tile') {
        assert.ok(s.secondary.includes(text), s.secondary);
        assert.ok(!/skan \d|scanned \d/.test(s.secondary), 'no fresh-scan line next to the problem');
      }
    }
    const healthy = await smallCard(language, scannedStates(null));
    assert.equal(healthy.state, 'ok');
    assert.ok(!healthy.secondary.includes(text));
  });
}
