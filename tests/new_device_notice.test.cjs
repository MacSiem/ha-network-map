// 5.4.3 (V1): administrators see the announced new devices in the card. A
// dashboard card asks to mark them as checked (one tap = one request); the
// sidebar panel marks them as checked when it is opened. Household members
// never receive or see the list.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8');
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const ROWS = [{ key: 'k0', device_id: 'd0', name: 'Router', ip: '192.0.2.1', mac: '02:00:00:00:00:00', reachable: true, entity_ids: [] }];
const NEW = [{ id: 'device:tv', name: 'Television <b>', vendor: 'Acme', ip: '192.0.2.9', found_at: 1 },
  { id: 'device:x', name: 'Mystery', vendor: null, ip: '192.0.2.10', found_at: 1 }];

function fixture({ admin = true, language = 'en', panel = false, ack } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  dom.window.eval(SOURCE);
  const card = dom.window.document.createElement('ha-network-map');
  card.setConfig({ show_support: false });
  dom.window.document.body.append(card);
  const calls = [];
  let pending = NEW.slice();
  const hass = { language, user: { id: 'u', is_admin: admin, is_active: true }, states: {}, connection: { connected: true },
    callWS: async command => {
      calls.push(command);
      if (command.type === 'ha_network_map/list_devices') return { devices: ROWS, refresh_interval: 5, last_scan_finished_at: 1, ...(admin ? { new_devices: pending } : {}) };
      if (command.type === 'ha_network_map/acknowledge_new_devices') { if (ack) await ack(); pending = []; return { removed: 2, new_devices: [] }; }
      return [];
    } };
  card._hass = hass; card._lang = language;
  if (panel) card.panel = { title: 'Network Map', url_path: 'ha-network-map' };
  const root = card.shadowRoot;
  return { dom, card, root, calls, acks: () => calls.filter(c => c.type === 'ha_network_map/acknowledge_new_devices'), close: () => dom.window.close() };
}

test('a dashboard card lists new devices without the MAC and marks them checked with one request', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const f = fixture({ ack: () => gate });
  try {
    await f.card._reloadFromApi(); f.card._doRender();
    const notice = f.root.querySelector('[data-nm-seg="new-devices"]');
    assert.ok(notice, 'notice shown');
    assert.match(notice.textContent, /New devices on the network/);
    assert.match(notice.textContent, /Television <b> \(Acme\), 192\.0\.2\.9/);
    assert.match(notice.textContent, /Mystery \(unknown vendor\)/);
    assert.equal(notice.querySelector('b'), null, 'names are escaped');
    assert.equal(notice.textContent.includes('02:00'), false);
    assert.equal(f.acks().length, 0, 'a dashboard card does not mark them checked by itself');
    const button = f.root.querySelector('#ackNewDevices');
    button.click(); button.click(); button.click();
    await flush();
    assert.equal(f.acks().length, 1, 'one tap = one request');
    assert.deepEqual(Array.from(f.acks()[0].devices), ['device:tv', 'device:x']);
    release(); await flush();
    assert.equal(f.root.querySelector('[data-nm-seg="new-devices"]'), null);
  } finally { f.close(); }
});

test('opening the sidebar panel marks the list as checked and keeps it readable until Close', async () => {
  const f = fixture({ panel: true, language: 'pl' });
  try {
    await f.card._reloadFromApi(); await flush(); f.card._doRender();
    assert.equal(f.acks().length, 1);
    const notice = f.root.querySelector('[data-nm-seg="new-devices"]');
    assert.match(notice.textContent, /Nowe urządzenia w sieci/);
    assert.match(notice.textContent, /Oznaczono jako sprawdzone/);
    // The next read (now empty) keeps the list visible until Close.
    await f.card._reloadFromApi(); await flush(); f.card._doRender();
    assert.equal(f.acks().length, 1);
    assert.ok(f.root.querySelector('[data-nm-seg="new-devices"]'));
    f.root.querySelector('#closeNewDevices').click(); await flush();
    assert.equal(f.root.querySelector('[data-nm-seg="new-devices"]'), null);
  } finally { f.close(); }
});

test('household members never see or acknowledge the list', async () => {
  const f = fixture({ admin: false, panel: true });
  try {
    await f.card._reloadFromApi(); await flush(); f.card._doRender();
    assert.equal(f.root.querySelector('[data-nm-seg="new-devices"]'), null);
    assert.equal(f.acks().length, 0);
  } finally { f.close(); }
});
