const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8');
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const rows = (overrides = {}) => Array.from({ length: 6 }, (_, i) => ({
  key: 'k' + i, device_id: 'd' + i, name: 'Device ' + i, ip: '192.0.2.' + (i + 1), mac: '02:00:00:00:00:0' + i,
  reachable: i % 2 === 0, entity_ids: [], ...(overrides[i] || {})
}));

function fixture({ admin = false, observer = true } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const observers = [];
  if (observer) dom.window.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.target = target; }
    disconnect() { this.disconnected = true; }
  };
  // jsdom has no layout; keep scroll offsets on the element so restoration is observable.
  for (const prop of ['scrollTop', 'scrollLeft']) {
    Object.defineProperty(dom.window.Element.prototype, prop, { configurable: true,
      get() { return this['__' + prop] || 0; }, set(value) { this['__' + prop] = value; } });
  }
  dom.window.eval(SOURCE);
  const card = dom.window.document.createElement('ha-network-map');
  card.setConfig({ show_support: false });
  dom.window.document.body.append(card);
  const calls = [];
  let payload = rows();
  const hass = { language: 'en', user: { id: 'u', is_admin: admin }, states: {}, connection: { connected: true },
    callWS: async command => { calls.push(command); if (command.type === 'ha_network_map/list_devices') return { devices: payload, refresh_interval: 5 }; return command.type === 'config/device_registry/list' ? [] : {}; } };
  card._hass = hass; card._lang = 'en';
  // The seeded rows stand for an earlier device read (5.4.3 shows the
  // "No scan yet" hint only after the server answered).
  card._serverScanRead = true;
  card._integrationDevices = payload; card._buildDeviceList(); card._doRender();
  const root = card.shadowRoot;
  const seg = key => root.querySelector('[data-nm-seg="' + key + '"]');
  return { dom, card, root, hass, calls, seg, observers, setPayload: value => { payload = value; }, close: () => dom.window.close() };
}

test('an unchanged background refresh writes nothing to the DOM', async () => {
  const f = fixture();
  try {
    const style = f.root.querySelector('style');
    const mutations = [];
    const observer = new f.dom.window.MutationObserver(list => mutations.push(...list));
    observer.observe(f.root, { subtree: true, childList: true, attributes: true, characterData: true });
    assert.equal(await f.card._reloadFromApi(), true);
    f.card._doRender(); f.card._doRender();
    await flush();
    observer.disconnect();
    assert.equal(mutations.length, 0, 'Identical data must not touch the shadow DOM');
    assert.equal(f.root.querySelector('style'), style);
  } finally { f.close(); }
});

test('a changed device patches only its segments and keeps focus, caret, details panel and scroll', async () => {
  const f = fixture();
  try {
    f.card.selectedDevice = f.card.devices[0]; f.card._doRender();
    const before = Object.fromEntries(['header', 'tabs', 'action', 'detail', 'toolbar', 'records', 'stats'].map(key => [key, f.seg(key)]));
    const style = f.root.querySelector('style');
    const search = f.root.querySelector('#sI');
    search.focus(); search.setSelectionRange(0, 0);
    f.root.querySelector('.tw').scrollLeft = 120;
    f.setPayload(rows({ 3: { reachable: true } }));
    await f.card._reloadFromApi(); f.card._doRender();
    for (const key of ['header', 'tabs', 'action', 'detail', 'toolbar']) assert.equal(f.seg(key), before[key], key + ' must be kept');
    assert.notEqual(f.seg('records'), before.records);
    assert.notEqual(f.seg('stats'), before.stats);
    assert.equal(f.root.querySelector('style'), style, 'Styles are never re-parsed on data updates');
    assert.equal(f.root.activeElement, search, 'The focused search field is the same node');
    assert.equal(f.root.querySelector('.tw').scrollLeft, 120, 'Inner scroll restored synchronously');
    assert.equal(f.root.querySelectorAll('[data-nm-seg="records"]').length, 1);
    assert.equal(f.root.querySelectorAll('.ht-device-layout').length, 1, 'No stale records layout remains');
    assert.match(f.seg('stats').textContent, /4\s*Reachable/);
  } finally { f.close(); }
});

test('open narrow records and their focus survive a changed refresh', async () => {
  const f = fixture();
  try {
    const records = () => Array.from(f.root.querySelectorAll('.ht-device-records > details'));
    f.observers.findLast(o => o.target?.classList?.contains('ht-device-layout')).callback([{ target: f.root.querySelector('.ht-device-layout'), contentRect: { width: 360 } }]);
    records()[1].open = true; records()[1].querySelector('summary').focus();
    f.setPayload(rows({ 1: { name: 'Device 1 renamed' } }));
    await f.card._reloadFromApi(); f.card._doRender();
    assert.equal(records()[1].open, true);
    assert.match(records()[1].textContent, /renamed/);
    assert.equal(f.root.activeElement, records()[1].querySelector('summary'));
  } finally { f.close(); }
});

test('handlers on kept nodes are replaced, never stacked', async () => {
  const f = fixture({ admin: true });
  try {
    let scans = 0;
    f.card._scanAllSubnets = () => { scans++; };
    for (let i = 0; i < 4; i++) { f.setPayload(rows({ 0: { name: 'Run ' + i } })); await f.card._reloadFromApi(); f.card._doRender(); }
    f.root.querySelector('#rescanBtn').click();
    assert.equal(scans, 1);
  } finally { f.close(); }
});

test('a running scan overlays the current map instead of replacing it', async () => {
  const f = fixture({ admin: true });
  try {
    let release;
    f.hass.callWS = command => command.type === 'ha_network_map/scan' ? new Promise(resolve => { release = resolve; }) : Promise.resolve({ devices: rows(), refresh_interval: 5 });
    const records = f.seg('records');
    const scan = f.card._scanAllSubnets();
    assert.ok(f.seg('overlay'), 'Overlay shown during the scan');
    assert.equal(f.seg('records'), records, 'Existing rows stay in place under the overlay');
    release({ queued: false, last_scan_started_at: 1, last_scan_finished_at: 2, device_count: 6, with_ip: 6, reachable: 3 });
    await scan; await flush();
    assert.equal(f.seg('overlay'), null);
    assert.ok(f.root.querySelector('table[data-device-records]'));
  } finally { f.close(); }
});

test('switching tabs and forced renders still work with segments', () => {
  const f = fixture();
  try {
    f.root.querySelector('#tab-topology').focus(); f.root.querySelector('#tab-topology').click();
    assert.equal(f.seg('records'), null);
    assert.ok(f.seg('tab-topology').querySelector('svg'));
    assert.equal(f.root.activeElement?.id, 'tab-topology');
    f.root.querySelector('#tab-devices').click();
    assert.ok(f.seg('records')); assert.equal(f.seg('tab-topology'), null);
    f.card._lastHtml = ''; f.card._doRender();
    assert.equal(f.root.querySelectorAll('.card').length, 1);
  } finally { f.close(); }
});

test('theme detection reads computed styles only when HA themes change', () => {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  try {
    dom.window.eval(SOURCE);
    const card = dom.window.document.createElement('ha-network-map');
    card.setConfig({ show_support: false });
    dom.window.document.body.append(card);
    let reads = 0;
    const original = dom.window.getComputedStyle.bind(dom.window);
    dom.window.getComputedStyle = (element, ...rest) => { if (element === card) reads++; return original(element, ...rest); };
    card._firstHassRender = true; card._lastRenderTime = Date.now();
    const themes = { darkMode: true, themes: {} };
    const base = { language: 'en', user: { id: 'u', is_admin: false }, states: {}, themes };
    card.hass = base;
    assert.equal(reads, 1);
    assert.equal(card.classList.contains('bento-dark'), true);
    for (let i = 0; i < 5; i++) card.hass = { ...base, states: { ['sensor.x' + i]: { state: i } } };
    assert.equal(reads, 1, 'Ordinary state pushes reuse the themes object');
    card.hass = { ...base, themes: { darkMode: false, themes: {} } };
    assert.equal(reads, 2);
    assert.equal(card.classList.contains('bento-dark'), false);
    card.hass = { ...base, themes: card._hass.themes, selectedTheme: { theme: 'x' } };
    assert.equal(reads, 3);
  } finally { dom.window.close(); }
});

test('card picker entry is registered once and Object.hasOwn is not required', () => {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  try {
    delete dom.window.Object.hasOwn;
    dom.window.customCards = [{ type: 'ha-network-map', name: 'Existing' }];
    dom.window.eval(SOURCE); dom.window.eval(SOURCE);
    assert.equal(dom.window.customCards.filter(c => c.type === 'ha-network-map').length, 1);
    const card = dom.window.document.createElement('ha-network-map');
    dom.window.document.body.append(card);
    card._bindings = { '192.0.2.1': 'device_tracker.a' };
    card._integrationDevices = [{ key: 'k', device_id: 'd', name: 'Legacy', ip: '192.0.2.1' }];
    card._buildDeviceList();
    assert.equal(card.devices[0].binding, 'device_tracker.a');
    card._hass = { language: 'en', user: { is_admin: false }, states: {} }; card._doRender();
    assert.ok(card.shadowRoot.querySelector('[data-result-state="not_checked"]'));
    assert.doesNotMatch(SOURCE, /Object\.hasOwn\(/);
  } finally { dom.window.close(); }
});

test('narrow layout keeps prose wrapping between words and status pills on one line', () => {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  try {
    dom.window.eval(SOURCE);
    const card = dom.window.document.createElement('ha-network-map');
    const css = card._css();
    const anywhere = css.match(/[^{}]*\{[^}]*overflow-wrap:\s*anywhere[^}]*\}/g) || [];
    // 5.4.3: entity IDs in the device table (td.ent) are code-like too.
    assert.deepEqual(anywhere.map(rule => rule.trim().split('{')[0].trim()), ['.comparison-records .mn', 'td.ent'], 'Only code-like values may break anywhere');
    assert.match(css, /\.ht-result-state \{ white-space:nowrap;flex:0 0 auto; \}/);
    assert.match(css, /container:nm-card \/ inline-size/);
    assert.match(css, /@container nm-card \(max-width: 600px\) \{\s*\.stats-bar/);
    assert.doesNotMatch(SOURCE, /overflow-wrap:anywhere;color:var\(--bento-text-secondary\)/);
  } finally { dom.window.close(); }
});

test('administrators hide devices in Home Assistant; other users get no hiding controls', async () => {
  const f = fixture({ admin: true });
  try {
    f.card.selectedDevice = f.card.devices[1]; f.card._doRender();
    assert.match(f.seg('detail').textContent, /all users/);
    f.setPayload(rows().filter(row => row.device_id !== 'd1'));
    f.root.querySelector('#hideDevice').click(); await flush();
    assert.deepEqual(JSON.parse(JSON.stringify(f.calls.find(c => c.type === 'ha_network_map/set_device_hidden'))), { type: 'ha_network_map/set_device_hidden', device: 'device:d1', hidden: true });
    assert.equal(f.dom.window.localStorage.getItem('ha-network-map-device-prefs'), null, 'No browser copy for a shared choice');
    assert.ok(f.card.devices.every(d => d.device_id !== 'd1'));
    f.setPayload(rows({ 1: { hidden: true } }).map(row => ({ hidden: false, ...row })));
    const toggle = f.root.querySelector('#showHidden'); toggle.checked = true;
    toggle.dispatchEvent(new f.dom.window.Event('change')); await flush();
    assert.equal(f.calls.filter(c => c.type === 'ha_network_map/list_devices').at(-1).include_hidden, true);
    assert.equal(f.card.devices.find(d => d.device_id === 'd1').hidden, true);
  } finally { f.close(); }
  const viewer = fixture({ admin: false });
  try {
    viewer.card.selectedDevice = viewer.card.devices[2]; viewer.card._doRender();
    // 5.4.2: hiding is an administrator choice; the viewer sees the shared view.
    assert.equal(viewer.root.querySelector('#hideDevice'), null);
    assert.equal(viewer.root.querySelector('#showHidden'), null);
    assert.equal(viewer.root.querySelector('.hidden-hint'), null);
    assert.equal(viewer.calls.some(c => c.type === 'ha_network_map/set_device_hidden'), false);
    viewer.card._showHidden = true; await viewer.card._reloadFromApi();
    assert.equal(viewer.calls.filter(c => c.type === 'ha_network_map/list_devices').at(-1).include_hidden, undefined, 'Viewers never ask for hidden rows');
  } finally { viewer.close(); }
});

test('an administrator\'s older browser-only hidden flags move into Home Assistant once', async () => {
  const f = fixture({ admin: true });
  try {
    f.card._devicePrefs = { 'device:d0': { hidden: true, category: 'Camera' }, 'device:d1': { category: 'Phone' } };
    await f.card._migrateHiddenPrefs(); await f.card._migrateHiddenPrefs();
    const writes = f.calls.filter(c => c.type === 'ha_network_map/set_device_hidden');
    assert.deepEqual(JSON.parse(JSON.stringify(writes)), [{ type: 'ha_network_map/set_device_hidden', device: 'device:d0', hidden: true }]);
    assert.deepEqual(JSON.parse(JSON.stringify(f.card._devicePrefs)), { 'device:d0': { category: 'Camera' }, 'device:d1': { category: 'Phone' } });
  } finally { f.close(); }
});

test('the configured refresh interval throttles device re-reads', async () => {
  const f = fixture();
  try {
    f.setPayload(rows());
    f.hass.callWS = async command => ({ devices: rows(), refresh_interval: 60 });
    await f.card._reloadFromApi();
    assert.equal(f.card._refreshMs(), 60000);
    f.hass.callWS = async command => ({ devices: rows(), refresh_interval: 2 });
    await f.card._reloadFromApi();
    assert.equal(f.card._refreshMs(), 60000, 'Out-of-range values are ignored');
    let delay = null;
    f.dom.window.setTimeout = (callback, ms) => { delay = ms; return 1; };
    f.card._lastReadAt = Date.now(); f.card._refreshTimer = null; f.card._readRequest = null;
    f.card._queueDeviceRefresh();
    assert.ok(delay > 55000 && delay <= 60000, String(delay));
  } finally { f.close(); }
});
