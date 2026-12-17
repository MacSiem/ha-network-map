// 5.4.3 NM-O2 (P-HOME, 390 px): opening a device record showed only its fields;
// Hide/Open appeared after a second click on the name inside it. One click
// (or Enter/Space on the summary) now opens the device actions, as one click
// on a wide row does. Administrators and household members, PL and EN.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8');
const settle = async window => { for (let i = 0; i < 4; i += 1) await new Promise(r => window.setTimeout(r, 0)); };

function setup(language, admin) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; this.disconnected = false; observers.push(this); }
    observe(target) { this.target = target; }
    disconnect() { this.disconnected = true; }
    deliver(width) { this.callback([{ target: this.target, contentRect: { width } }]); }
  };
  dom.window.eval(SOURCE);
  const card = dom.window.document.createElement('ha-network-map');
  card.setConfig({ show_support: false }); dom.window.document.body.append(card);
  const requests = [];
  card._hass = { language, user: { id: 'u', is_admin: admin }, connection: { connected: true },
    states: { 'device_tracker.alpha': { entity_id: 'device_tracker.alpha', state: 'home', attributes: {} } },
    callWS: async message => { requests.push(message); return []; } };
  card._lang = language;
  card._integrationDevices = ['Alpha', 'Beta'].map((name, i) => ({ key: 'k' + i, device_id: 'device-' + i, name, ip: '192.0.2.' + (i + 1),
    mac: '02:00:00:00:00:0' + i, reachable: true, entity_ids: i === 0 ? ['device_tracker.alpha'] : [] }));
  card._buildDeviceList(); card._doRender();
  const root = card.shadowRoot;
  const layout = root.querySelector('.ht-device-layout');
  observers.findLast(o => !o.disconnected && o.target === layout).deliver(390);
  const records = () => Array.from(root.querySelectorAll('.ht-device-records > details'));
  return { dom, card, root, records, requests };
}

for (const language of ['pl', 'en']) for (const admin of [true, false]) {
  test(`one click on a narrow record opens the device actions (${language}, ${admin ? 'administrator' : 'household'})`, async () => {
    const f = setup(language, admin);
    try {
      const record = f.records()[0];
      assert.equal(f.root.querySelector('#dD'), null);
      record.querySelector('summary').click();
      await settle(f.dom.window);
      assert.equal(f.records()[0].open, true, 'the record shows its fields');
      const panel = f.root.querySelector('#dD');
      assert.ok(panel, 'device actions are open after one click');
      assert.equal(f.card.selectedDevice.name, 'Alpha');
      assert.equal(f.root.activeElement?.id, 'cD', 'focus moves to the actions, as on a wide row');
      assert.equal(f.root.querySelector('#openEntity').dataset.entity, 'device_tracker.alpha');
      if (admin) assert.ok(f.root.querySelector('#hideDevice:not([disabled])'));
      else assert.ok(f.root.querySelector('#hideDeviceLocked[disabled]'));
      assert.equal(f.requests.length, 0, 'opening reads nothing');
      // Close returns focus into the open record; closing the record selects nothing new.
      f.root.querySelector('#cD').click();
      assert.equal(f.root.querySelector('#dD'), null);
      assert.ok(f.records()[0].contains(f.root.activeElement), 'focus back in the record');
      f.records()[0].querySelector('summary').click();
      await settle(f.dom.window);
      assert.equal(f.records()[0].open, false);
      assert.equal(f.root.querySelector('#dD'), null, 'collapsing does not reopen the actions');
    } finally { f.dom.window.close(); }
  });
}

test('a record opened by the card itself (restored state) does not open the actions', async () => {
  const f = setup('en', true);
  try {
    f.records()[1].open = true;
    await settle(f.dom.window);
    assert.equal(f.root.querySelector('#dD'), null);
  } finally { f.dom.window.close(); }
});
