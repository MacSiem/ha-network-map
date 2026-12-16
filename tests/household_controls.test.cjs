// 5.4.2: hiding devices is an administrator choice saved in Home Assistant.
// A household member sees the administrator's shared view: no "Show hidden"
// checkbox and no hiding hint, with no empty row left behind, and no
// administrator WebSocket call from any control. 5.4.3 (V7): the device
// details show "Hide device" greyed out with the reason instead of nothing.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8');
const ADMIN_WS = new Set(['ha_network_map/scan', 'ha_network_map/set_device_hidden', 'ha_network_map/scan_history', 'ha_network_map/compare_scans']);
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const rows = () => Array.from({ length: 4 }, (_, i) => ({
  key: 'k' + i, device_id: 'd' + i, name: 'Device ' + i, ip: '192.0.2.' + (i + 1), mac: '02:00:00:00:00:0' + i,
  reachable: i % 2 === 0, entity_ids: []
}));

function fixture({ admin, language = 'pl', width = 1280, devices = rows() }) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const observers = [];
  dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.target = target; }
    disconnect() { this.disconnected = true; }
  };
  dom.window.eval(SOURCE);
  const card = dom.window.document.createElement('ha-network-map');
  card.setConfig({ show_support: false });
  dom.window.document.body.append(card);
  const calls = [];
  const hass = { language, user: { id: 'u', is_admin: admin }, states: {}, connection: { connected: true },
    callWS: async command => {
      calls.push(command);
      if (command.type === 'ha_network_map/list_devices') return { devices, refresh_interval: 5 };
      return command.type === 'config/device_registry/list' ? [] : {};
    } };
  card._hass = hass; card._lang = language; card.activeTab = 'devices';
  card._integrationDevices = devices; card._buildDeviceList(); card._doRender();
  const root = card.shadowRoot;
  // The inventory follows its own container width (records at 390, table at 1280).
  const layout = root.querySelector('.ht-device-layout');
  for (const o of observers) if (!o.disconnected && o.target === layout) o.callback([{ target: layout, contentRect: { width } }]);
  const adminCalls = () => calls.filter(c => ADMIN_WS.has(c.type) || c.include_hidden !== undefined);
  return { dom, card, root, calls, adminCalls, close: () => dom.window.close() };
}

for (const width of [390, 1280]) {
  test(`household at ${width} px has no Show hidden checkbox and no empty toolbar label`, () => {
    const f = fixture({ admin: false, width });
    try {
      assert.equal(f.root.querySelector('#showHidden'), null);
      assert.equal(f.root.textContent.includes('Pokaż ukryte'), false);
      for (const label of f.root.querySelectorAll('.toolbar label')) assert.ok(label.textContent.trim(), 'no empty label');
      assert.ok(f.root.querySelector('#showOther'), 'the local "devices without MAC/IP" view stays');
    } finally { f.close(); }
  });
}

test('household with no devices has no Show hidden checkbox either', () => {
  const f = fixture({ admin: false, devices: [] });
  try {
    assert.equal(f.root.querySelector('#showHidden'), null);
    assert.ok(f.root.querySelector('#showOther'));
  } finally { f.close(); }
});

for (const [language, label, reason] of [['pl', 'Ukryj urządzenie', 'Tylko administrator może ukrywać urządzenia.'], ['en', 'Hide device', 'Only an administrator can hide devices.']]) {
  test(`household device details show Hide device greyed out with the reason (${language})`, async () => {
    const f = fixture({ admin: false, language });
    try {
      f.card.selectedDevice = f.card.devices[1]; f.card._doRender();
      const locked = f.root.querySelector('#hideDeviceLocked');
      assert.ok(locked, 'greyed control present');
      assert.equal(locked.disabled, true);
      assert.equal(locked.textContent, label);
      assert.equal(f.root.getElementById(locked.getAttribute('aria-describedby')).textContent, reason);
      locked.click();
      await flush();
      assert.deepEqual(f.adminCalls(), []);
    } finally { f.close(); }
  });
}

test('household device details have no working Hide device button and no hiding hint', async () => {
  const f = fixture({ admin: false });
  try {
    f.card.selectedDevice = f.card.devices[1]; f.card._doRender();
    assert.equal(f.root.querySelector('#hideDevice'), null);
    assert.equal(f.root.querySelector('.hidden-hint'), null);
    assert.ok(f.root.querySelector('#deviceCategory'), 'the browser-only category stays');
    await flush();
    assert.deepEqual(f.adminCalls(), []);
  } finally { f.close(); }
});

test('older browser-only hidden flags of a household member no longer hide devices', () => {
  const f = fixture({ admin: false });
  try {
    f.card._devicePrefs = { 'device:d1': { hidden: true, category: 'Phone' } };
    f.card._showHidden = true;
    f.card._buildDeviceList();
    assert.equal(f.card.devices.length, 4, 'the household sees the shared view');
    assert.ok(f.card.devices.every(d => d.hidden === false));
    assert.equal(f.card.devices.find(d => d.device_id === 'd1').category, 'Phone');
  } finally { f.close(); }
});

test('household reloads never ask for hidden rows', async () => {
  const f = fixture({ admin: false });
  try {
    f.card._showHidden = true;
    await f.card._reloadFromApi();
    await f.card._migrateHiddenPrefs();
    await flush();
    assert.deepEqual(f.adminCalls(), []);
  } finally { f.close(); }
});

test('administrator keeps Show hidden, Hide device and the shared hint', () => {
  const f = fixture({ admin: true });
  try {
    assert.ok(f.root.querySelector('#showHidden'));
    f.card.selectedDevice = f.card.devices[1]; f.card._doRender();
    assert.ok(f.root.querySelector('#hideDevice'));
    assert.equal(f.root.querySelector('#hideDeviceLocked'), null);
    assert.match(f.root.querySelector('.hidden-hint').textContent, /wszystkich użytkowników/);
  } finally { f.close(); }
});
