// 5.4.3 NM-O3 (P-HOME): a household member sees an enabled "Category" select in
// the device details. Category, the HA entity link and subnets are saved only
// in this browser (localStorage), never in Home Assistant, so every user may
// change them for themselves: the controls stay enabled, work for a household
// member without any Home Assistant write, and the details now say they are
// local. Hiding is saved in Home Assistant and stays administrator-only.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8');

function setup(language, admin) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  dom.window.eval(SOURCE);
  const card = dom.window.document.createElement('ha-network-map');
  card.setConfig({ show_support: false }); dom.window.document.body.append(card);
  const writes = [];
  card._hass = { language, user: { id: 'u', is_admin: admin }, connection: { connected: true },
    states: { 'device_tracker.alpha': { entity_id: 'device_tracker.alpha', state: 'home', attributes: { friendly_name: 'Alpha phone' } } },
    callWS: async message => { writes.push(message.type); return []; } };
  card._lang = language;
  card._integrationDevices = [{ key: 'k0', device_id: 'device-0', name: 'Alpha', ip: '192.0.2.1', mac: '02:00:00:00:00:00', reachable: true, entity_ids: [] }];
  card._buildDeviceList();
  card.selectedDevice = card.devices[0]; card._doRender();
  return { dom, card, root: card.shadowRoot, writes };
}

for (const language of ['pl', 'en']) {
  test(`a household member can change the category; it is saved in this browser only (${language})`, () => {
    const f = setup(language, false);
    try {
      const select = f.root.querySelector('#deviceCategory');
      assert.equal(select.disabled, false, 'local preference: enabled for every user');
      const hint = f.root.querySelector('#localPrefsHint');
      assert.ok(hint, 'the details say where the choice is saved');
      assert.equal(select.getAttribute('aria-describedby'), 'localPrefsHint');
      assert.match(hint.textContent, language === 'pl' ? /tylko w tej przeglądarce/ : /in this browser only/);
      select.value = 'Camera';
      select.dispatchEvent(new f.dom.window.Event('change'));
      assert.equal(f.card.devices[0].category, 'Camera');
      const saved = JSON.parse(f.dom.window.localStorage.getItem('ha-network-map-device-prefs'));
      assert.equal(Object.values(saved)[0].category, 'Camera');
      assert.deepEqual(f.writes, [], 'no Home Assistant write, so no permission is needed');
      // Hiding is a Home Assistant setting: still locked with the reason.
      assert.ok(f.root.querySelector('#hideDeviceLocked[disabled]'));
      assert.equal(f.root.querySelector('#hideDevice'), null);
    } finally { f.dom.window.close(); }
  });
}

test('a household member can link an HA entity in this browser', () => {
  const f = setup('en', false);
  try {
    f.card._setBinding(f.card.devices[0].preferenceId, 'device_tracker.alpha');
    f.card._buildDeviceList();
    assert.equal(f.card.devices[0].haEntity, 'device_tracker.alpha');
    assert.ok(f.dom.window.localStorage.getItem('ha-tools-net-bindings').includes('device_tracker.alpha'));
    assert.deepEqual(f.writes, []);
  } finally { f.dom.window.close(); }
});

test('administrators see the same local hint next to the shared hiding hint', () => {
  const f = setup('en', true);
  try {
    assert.ok(f.root.querySelector('#localPrefsHint'));
    assert.ok(f.root.querySelector('#hideDevice:not([disabled])'));
  } finally { f.dom.window.close(); }
});
