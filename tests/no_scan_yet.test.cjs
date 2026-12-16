// 5.4.3 (V3): before the first scan the card says why counts are unknown and
// what to do, for administrators and household members, in English and Polish.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8');
const ROWS = [{ key: 'k0', device_id: 'd0', name: 'Device 0', ip: '192.0.2.1', mac: '02:00:00:00:00:00', reachable: null, entity_ids: [] }];

function fixture({ language, admin, finished = null }) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  dom.window.eval(SOURCE);
  const card = dom.window.document.createElement('ha-network-map');
  card.setConfig({ show_support: false });
  dom.window.document.body.append(card);
  const hass = { language, user: { id: 'u', is_admin: admin }, states: {}, connection: { connected: true },
    callWS: async command => command.type === 'ha_network_map/list_devices' ? { devices: ROWS, refresh_interval: 5, last_scan_finished_at: finished } : [] };
  card._hass = hass; card._lang = language;
  return { dom, card, badge: () => card.shadowRoot.querySelector('#scanActionResult'), close: () => dom.window.close() };
}

const CASES = [
  ['en', true, 'No scan yet — press Rescan'], ['en', false, 'No scan yet — an administrator can run a scan.'],
  ['pl', true, 'Brak skanu — naciśnij Skanuj'], ['pl', false, 'Brak skanu — skanowanie może uruchomić administrator.'],
];
for (const [language, admin, text] of CASES) {
  test(`full card explains a missing first scan (${language}, ${admin ? 'administrator' : 'household'})`, async () => {
    const f = fixture({ language, admin });
    try {
      // Before the device read answers nothing is claimed.
      f.card._doRender();
      assert.equal(f.badge().querySelector('.no-scan-hint'), null);
      await f.card._reloadFromApi(); f.card._doRender();
      assert.ok(f.badge().querySelector('.no-scan-hint').textContent.includes(text), f.badge().textContent);
    } finally { f.close(); }
  });
}

test('the hint disappears once a scan completed anywhere', async () => {
  const f = fixture({ language: 'en', admin: true, finished: Date.UTC(2026, 11, 5, 10, 30) / 1000 });
  try {
    await f.card._reloadFromApi(); f.card._doRender();
    assert.equal(f.badge().querySelector('.no-scan-hint'), null);
  } finally { f.close(); }
});

const settle = async () => { for (let i = 0; i < 6; i += 1) await new Promise(r => setTimeout(r, 0)); };
async function summary(language, admin, states) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  dom.window.eval(SOURCE);
  const card = dom.window.document.createElement('ha-network-map');
  card.setConfig({ show_support: false, variant: 'tile' });
  dom.window.document.body.append(card);
  card.hass = { language, user: { id: 'u', is_admin: admin, is_active: true }, states, config: { time_zone: 'UTC' },
    connection: { connected: true, subscribeEvents: async () => () => {}, addEventListener() {}, removeEventListener() {} }, callWS: async () => [] };
  await settle();
  const root = card.shadowRoot;
  const result = { value: root.querySelector('.hat-l-value')?.textContent, secondary: root.querySelector('.hat-l-secondary')?.textContent || '' };
  dom.window.close();
  return result;
}

test('small sizes explain unknown counts with the next step', async () => {
  const states = {
    'sensor.network_map_devices': { state: 'unknown', attributes: { scan_state: 'not_scanned' } },
    'sensor.network_map_online': { state: 'unknown', attributes: {} },
    'binary_sensor.network_map_new_device_detected': { state: 'unknown', attributes: { detection: 'not_scanned' } },
  };
  const cases = [['en', true, 'Run a scan to see your devices'], ['en', false, 'An administrator can run a scan'],
    ['pl', true, 'Uruchom skanowanie, aby zobaczyć urządzenia'], ['pl', false, 'Skanowanie może uruchomić administrator']];
  for (const [language, admin, text] of cases) {
    const s = await summary(language, admin, states);
    assert.equal(s.value, language === 'pl' ? 'Brak skanu' : 'Not scanned yet');
    assert.equal(s.secondary, text);
  }
  // With counts the explanation is gone.
  const scanned = await summary('en', true, { 'sensor.network_map_devices': { state: '3', attributes: {} }, 'sensor.network_map_online': { state: '3', attributes: {} },
    'binary_sensor.network_map_new_device_detected': { state: 'off', attributes: { detection: 'baseline', new_devices: 0 } } });
  assert.equal(scanned.value, '3 devices online');
  assert.equal(scanned.secondary.includes('Run a scan'), false);
});
