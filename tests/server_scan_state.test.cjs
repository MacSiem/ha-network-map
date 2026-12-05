const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8');
const ROWS = [{ key: 'k0', device_id: 'd0', name: 'Device 0', ip: '192.0.2.1', mac: '02:00:00:00:00:00', reachable: true, entity_ids: [] }];

function fixture(language, response) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  dom.window.eval(SOURCE);
  const card = dom.window.document.createElement('ha-network-map');
  card.setConfig({ show_support: false });
  dom.window.document.body.append(card);
  const calls = [];
  const hass = { language, user: { id: 'u', is_admin: false }, states: {}, connection: { connected: true },
    callWS: async command => { calls.push(command.type); return command.type === 'ha_network_map/list_devices' ? response() : []; } };
  card._hass = hass; card._lang = language;
  const badge = () => card.shadowRoot.querySelector('#scanActionResult');
  return { dom, card, calls, badge, close: () => dom.window.close() };
}

for (const [language, label, notChecked] of [['en', 'Last successful scan:', 'Not checked'], ['pl', 'Ostatni udany skan:', 'Nie sprawdzono']]) {
  test(`status badge follows the server scan state (${language}) from the regular device read`, async () => {
    let finished = null;
    const f = fixture(language, () => ({ devices: ROWS, refresh_interval: 5, last_scan_finished_at: finished }));
    try {
      assert.equal(await f.card._reloadFromApi(), true); f.card._doRender();
      assert.equal(f.badge().querySelector('[data-result-state]').dataset.resultState, 'not_checked');
      assert.ok(f.badge().textContent.includes(notChecked), 'No completed server scan yet');

      // A scan completed elsewhere (another browser, the service or the button).
      finished = Date.UTC(2026, 11, 5, 10, 30) / 1000;
      await f.card._reloadFromApi(); f.card._doRender();
      assert.equal(f.badge().querySelector('[data-result-state]').dataset.resultState, 'success');
      assert.ok(f.badge().textContent.includes(label), f.badge().textContent);
      assert.ok(!f.badge().textContent.includes(notChecked));
      assert.ok(f.badge().textContent.includes('2026'), 'The scan date is shown');
      assert.equal(f.card._lastScanTime, finished * 1000, 'The header timestamp follows the server too');
      // Only the existing device read is used: no extra status polling.
      assert.deepEqual([...new Set(f.calls)], ['ha_network_map/list_devices']);

      // A failed action in this browser still takes precedence over the server state.
      f.card._scanAction = { state: 'unconfirmed', reason: 'queued' }; f.card._doRender();
      assert.equal(f.badge().querySelector('[data-result-state]').dataset.resultState, 'unconfirmed');
    } finally { f.close(); }
  });
}

test('an older integration without the field keeps the previous behaviour', async () => {
  const f = fixture('en', () => ({ devices: ROWS, refresh_interval: 5 }));
  try {
    await f.card._reloadFromApi(); f.card._doRender();
    assert.equal(f.badge().querySelector('[data-result-state]').dataset.resultState, 'not_checked');
    assert.equal(f.card._lastScanTime, null);
  } finally { f.close(); }
});
