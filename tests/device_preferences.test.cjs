const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

test('stable device ID keeps category and hidden choice when IP changes', () => {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  try {
    dom.window.eval(readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8'));
    const card = dom.window.document.createElement('ha-network-map');
    // Hiding is an administrator choice (5.4.2); this administrator still has an older browser flag.
    card._hass = { states: {}, user: { is_admin: true } };
    const device = { key: 'old-ip', device_id: 'stable-id', name: 'Router', ip: '192.0.2.1', entity_ids: ['device_tracker.router'] };
    card._integrationDevices = [device];
    card._devicePrefs = { 'device:stable-id': { category: 'Computer', hidden: true } };
    card._buildDeviceList();
    assert.equal(card.devices.length, 0);
    card._showHidden = true;
    device.ip = '192.0.2.2';
    card._buildDeviceList();
    assert.equal(card.devices.length, 1);
    assert.equal(card.devices[0].category, 'Computer');
    assert.equal(card.devices[0].preferenceId, 'device:stable-id');
    assert.match(card._renderDeviceDetail(card.devices[0]), /config\/devices\/device\/stable-id/);
    assert.match(card._renderDeviceDetail(card.devices[0]), /id="openEntity" data-entity="device_tracker.router"/);
  } finally { dom.window.close(); }
});


test('device details have a native keyboard button and return focus on close', () => {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  try {
    dom.window.eval(readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8'));
    const card = dom.window.document.createElement('ha-network-map');
    dom.window.document.body.appendChild(card);
    card._hass = { states: {}, user: { is_admin: false } };
    card.activeTab = 'devices';
    card._integrationDevices = [{ key: 'keyboard', device_id: 'keyboard', name: 'Keyboard router', ip: '192.0.2.1', entity_ids: [] }];
    card._buildDeviceList();
    card._doRender();
    const button = card.shadowRoot.querySelector('tbody button');
    assert.ok(button, 'Each device needs a native button reachable by Tab and activated by Enter/Space');
    assert.equal(button.disabled, false);
    assert.equal(button.tabIndex, 0);
    assert.match(button.textContent, /Keyboard router/);
    button.focus();
    button.click();
    assert.equal(card.selectedDevice.device_id, 'keyboard');
    assert.equal(card.shadowRoot.activeElement.id, 'cD');
    card.shadowRoot.querySelector('#cD').click();
    assert.equal(card.selectedDevice, null);
    assert.match(card.shadowRoot.activeElement.textContent, /Keyboard router/);
  } finally { dom.window.close(); }
});


test('entity details open HA more-info for state-only entities without a registry entry', () => {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  try {
    dom.window.eval(readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8'));
    const card = dom.window.document.createElement('ha-network-map');
    dom.window.document.body.appendChild(card);
    card._hass = { states: { 'device_tracker.state_only': { state: 'home' } }, user: { is_admin: false } };
    card.activeTab = 'devices';
    card._integrationDevices = [{ key: 'state-only', name: 'State only tracker', mac: '02:00:00:00:00:01', entity_ids: ['device_tracker.state_only'] }];
    card._buildDeviceList();
    card.selectedDevice = card.devices[0];
    card._doRender();
    let event = null;
    dom.window.document.body.addEventListener('hass-more-info', e => { event = e; });
    const button = card.shadowRoot.querySelector('#openEntity');
    assert.ok(button, 'State-only entities must use HA more-info, not a non-existent configuration editor');
    button.click();
    assert.equal(event?.detail.entityId, 'device_tracker.state_only');
    assert.equal(event.composed, true);
    assert.equal(event.bubbles, true);
  } finally { dom.window.close(); }
});


test('legacy IP binding remains visible for a device also identified by MAC', () => {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  try {
    dom.window.eval(readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8'));
    const card = dom.window.document.createElement('ha-network-map');
    card._integrationDevices = [{ key: '02:00:00:00:00:01', mac: '02:00:00:00:00:01', device_id: 'qa', name: 'QA device', ip: '192.0.2.1' }];
    card._bindings = { '192.0.2.1': 'device_tracker.qa' };
    card._buildDeviceList();
    assert.equal(card.devices[0].binding, 'device_tracker.qa');
  } finally { dom.window.close(); }
});

test('binding from device details survives a changed address and ordinary reload', () => {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  try {
    dom.window.eval(readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8'));
    const card = dom.window.document.createElement('ha-network-map'); dom.window.document.body.append(card);
    card._hass = { user: { is_admin: false }, states: { 'device_tracker.qa': { attributes: {} } } };
    const row = { key: '02:00:00:00:00:01', mac: '02:00:00:00:00:01', device_id: 'qa', name: 'QA device', ip: '192.0.2.1', reachable: true };
    card._integrationDevices = [row]; card._buildDeviceList(); card.selectedDevice = card.devices[0]; card._doRender();
    dom.window.prompt = () => 'device_tracker.qa';
    card.shadowRoot.querySelector('#bindBtn').click();
    const reloaded = dom.window.document.createElement('ha-network-map');
    reloaded._loadBindings(); reloaded._integrationDevices = [{ ...row, ip: '192.0.2.2' }]; reloaded._buildDeviceList();
    assert.equal(reloaded.devices[0].binding, 'device_tracker.qa');
    reloaded._hass = card._hass; reloaded.activeTab = 'bindings'; reloaded._doRender();
    assert.match(reloaded.shadowRoot.querySelector('.tree-item-name').textContent, /QA device/);
    reloaded.shadowRoot.querySelector('[data-unbind]').click();
    assert.equal(reloaded.devices[0].binding, null);
  } finally { dom.window.close(); }
});

test('address classes filter mixed devices, keep selection and persist without scans', () => {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  try {
    dom.window.eval(readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8'));
    const card = dom.window.document.createElement('ha-network-map'); dom.window.document.body.append(card);
    const calls = [];
    card._hass = { user: { is_admin: false }, states: {}, callWS: async c => { calls.push(c); return { devices: [] }; } };
    card._integrationDevices = [
      { key: 'ip', device_id: 'ip', name: 'IP', ip: '192.0.2.1', mac: '02:00:00:00:00:01', entity_ids: ['sensor.ip'] },
      { key: 'mac', device_id: 'mac', name: 'MAC', mac: '02:00:00:00:00:02' },
      { key: 'other', device_id: 'other', name: 'Bluetooth', kind: 'bluetooth' }
    ];
    card._buildDeviceList(); card.selectedDevice = card.devices[0]; card._doRender();
    const select = card.shadowRoot.querySelector('#addressFilter'); select.focus(); select.value = 'mac_only';
    select.dispatchEvent(new dom.window.Event('change'));
    assert.deepEqual(Array.from(card.filteredDevices, d => d.name), ['MAC']);
    assert.equal(card.selectedDevice.device_id, 'ip');
    assert.equal(card.shadowRoot.activeElement.id, 'addressFilter');
    assert.match(card.shadowRoot.querySelector('#openEntity').outerHTML, /sensor.ip/);
    assert.match(card.shadowRoot.querySelector('#addressFilter').textContent, /MAC without IP/);
    assert.equal(calls.length, 0);
    const restored = dom.window.document.createElement('ha-network-map'); restored._loadViewPrefs();
    assert.equal(restored._addressFilter, 'mac_only');
    card._addressFilter = 'no_address'; card._filterSort(); assert.deepEqual(Array.from(card.filteredDevices, d => d.name), ['Bluetooth']);
    card._addressFilter = 'ip'; card._filterSort(); assert.deepEqual(Array.from(card.filteredDevices, d => d.name), ['IP']);
  } finally { dom.window.close(); }
});

test('compact editor persists boolean and updates card in place; old config and default tab stay compatible', () => {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  try {
    dom.window.eval(readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8'));
    const card = dom.window.document.createElement('ha-network-map'); dom.window.document.body.append(card);
    card.setConfig({ title: 'Old', default_tab: 'topology' });
    assert.equal(card.activeTab, 'topology');
    card._hass = { user: { is_admin: false }, states: {} }; card._doRender();
    const element = card.shadowRoot.querySelector('.card');
    assert.equal(element.classList.contains('compact'), false);
    const editor = dom.window.document.createElement('ha-network-map-editor');
    editor.hass = { language: 'pl' }; editor.setConfig({ title: 'Old', default_tab: 'topology' });
    const form = editor.shadowRoot.querySelector('ha-form');
    const content = form.schema.find(item => item.name === 'content_group').schema;
    assert.ok(content.some(item => item.name === 'compact' && item.selector.boolean));
    assert.equal(form.data.compact, false); assert.match(form.computeLabel({ name: 'compact' }), /Kompaktowe/);
    let saved; editor.addEventListener('config-changed', e => { saved = e.detail.config; card.setConfig(saved); });
    const change = value => form.dispatchEvent(new dom.window.CustomEvent('value-changed', { detail: { value } }));
    change({ ...form.data, compact: true });
    assert.equal(saved.compact, true); assert.equal(saved.default_tab, 'topology');
    assert.equal(card.shadowRoot.querySelector('.card'), element); assert.ok(element.classList.contains('compact'));
    change({ ...form.data, compact: false });
    assert.equal('compact' in saved, false); assert.equal(element.classList.contains('compact'), false);
    card._firstHassRender = true; card.activeTab = 'devices'; card.setConfig({ default_tab: 'topology', compact: true });
    assert.equal(card.activeTab, 'devices'); card._doRender(); assert.ok(card.shadowRoot.querySelector('.card.compact'));
    const invalid = dom.window.document.createElement('ha-network-map'); invalid.setConfig({ default_tab: 'invalid' }); assert.equal(invalid.activeTab, 'devices');
    editor.hass = { language: 'en' }; assert.match(editor.shadowRoot.querySelector('ha-form').computeLabel({ name: 'compact' }), /Compact spacing/);
  } finally { dom.window.close(); }
});
