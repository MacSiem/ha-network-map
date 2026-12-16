// 5.4.3 (V7): an administrator can undo hiding a device for 30 seconds. One
// tap is one request, for hiding and for Undo, also when the card redraws
// while the request is running.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8');
const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const rows = () => Array.from({ length: 3 }, (_, i) => ({
  key: 'k' + i, device_id: 'd' + i, name: 'Device ' + i, ip: '192.0.2.' + (i + 1), mac: '02:00:00:00:00:0' + i, reachable: true, entity_ids: []
}));

function fixture({ language = 'en', gate, fail = false } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const timers = [];
  dom.window.eval(SOURCE);
  // Controlled 30 s timer: the card uses window timers.
  const realSet = dom.window.setTimeout;
  dom.window.setTimeout = (fn, ms) => { if (ms === 30000) { timers.push(fn); return 999; } return realSet(fn, ms); };
  const card = dom.window.document.createElement('ha-network-map');
  card.setConfig({ show_support: false });
  dom.window.document.body.append(card);
  const hidden = new Set();
  const calls = [];
  const hass = { language, user: { id: 'u', is_admin: true, is_active: true }, states: {}, connection: { connected: true },
    callWS: async command => {
      calls.push(command);
      if (command.type === 'ha_network_map/set_device_hidden') {
        if (gate) await gate();
        if (fail) throw { code: 'save_failed' };
        if (command.hidden) hidden.add(command.device); else hidden.delete(command.device);
        return { device: command.device, hidden: command.hidden };
      }
      if (command.type === 'ha_network_map/list_devices') return { devices: rows().filter(r => !hidden.has('device:' + r.device_id)), refresh_interval: 5, last_scan_finished_at: 1 };
      return [];
    } };
  card._hass = hass; card._lang = language; card.activeTab = 'devices';
  card._integrationDevices = rows(); card._buildDeviceList(); card._doRender();
  const writes = () => calls.filter(c => c.type === 'ha_network_map/set_device_hidden');
  return { dom, card, root: card.shadowRoot, calls, writes, timers, hidden, close: () => dom.window.close() };
}

async function hideSecond(f) {
  f.card.selectedDevice = f.card.devices.find(d => d.device_id === 'd1'); f.card._doRender();
  f.root.querySelector('#hideDevice').click();
  await flush();
}

test('hiding offers Undo for 30 seconds and Undo shows the device again with one request', async () => {
  const f = fixture();
  try {
    await hideSecond(f);
    assert.deepEqual(f.writes().map(c => [c.device, c.hidden]), [['device:d1', true]]);
    assert.equal(f.card.devices.some(d => d.device_id === 'd1'), false);
    const notice = f.root.querySelector('[data-nm-seg="undo"]');
    assert.match(notice.textContent, /Device 1 is hidden for everyone\./);
    assert.equal(f.timers.length, 1, 'one 30 s timer');
    const undo = f.root.querySelector('#undoHide');
    undo.click(); undo.click(); f.root.querySelector('#undoHide')?.click();
    await flush();
    assert.deepEqual(f.writes().map(c => [c.device, c.hidden]), [['device:d1', true], ['device:d1', false]]);
    assert.equal(f.root.querySelector('[data-nm-seg="undo"]'), null);
    assert.ok(f.card.devices.some(d => d.device_id === 'd1'), 'the device is back');
  } finally { f.close(); }
});

test('after 30 seconds the Undo offer ends without a request', async () => {
  const f = fixture({ language: 'pl' });
  try {
    await hideSecond(f);
    assert.match(f.root.querySelector('[data-nm-seg="undo"]').textContent, /Urządzenie Device 1 jest ukryte dla wszystkich\.Cofnij/);
    f.timers[0]();
    assert.equal(f.root.querySelector('[data-nm-seg="undo"]'), null);
    assert.equal(f.writes().length, 1);
  } finally { f.close(); }
});

test('a redraw while hiding cannot send a second request', async () => {
  let release;
  const f = fixture({ gate: () => new Promise(r => { release = r; }) });
  try {
    f.card.selectedDevice = f.card.devices.find(d => d.device_id === 'd1'); f.card._doRender();
    f.root.querySelector('#hideDevice').click();
    await flush();
    f.card._lastHtml = ''; f.card._doRender();
    const again = f.root.querySelector('#hideDevice');
    assert.equal(again.disabled, true, 'the redrawn button stays disabled');
    again.disabled = false; again.click();
    await flush();
    assert.equal(f.writes().length, 1);
    release(); await flush();
    assert.equal(f.writes().length, 1);
  } finally { f.close(); }
});

test('a failed Undo keeps the offer and shows the save error', async () => {
  const f = fixture();
  try {
    await hideSecond(f);
    f.card._hass.callWS = async command => { if (command.type === 'ha_network_map/set_device_hidden') throw { code: 'save_failed' }; return { devices: [], refresh_interval: 5 }; };
    f.root.querySelector('#undoHide').click();
    await flush();
    assert.ok(f.root.querySelector('[data-nm-seg="hidden-error"]'));
    assert.equal(f.root.querySelector('#undoHide').disabled, false, 'Undo can be tried again');
  } finally { f.close(); }
});
