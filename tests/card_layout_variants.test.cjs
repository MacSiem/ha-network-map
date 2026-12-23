const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8');
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const settle = async () => { for (let i = 0; i < 6; i += 1) await tick(); };
const plain = value => JSON.parse(JSON.stringify(value));
const FULL_GRID = { columns: 12, min_rows: 3, min_columns: 6 };
const minutesAgo = minutes => new Date(Date.now() - minutes * 60000).toISOString();

function entities() {
  const entity = (entity_id, translation_key) => ({ entity_id, translation_key, platform: 'ha_network_map', device_id: 'nm' });
  return {
    'sensor.lan_devices': entity('sensor.lan_devices', 'devices'),
    'sensor.lan_online': entity('sensor.lan_online', 'online'),
    'sensor.lan_offline': entity('sensor.lan_offline', 'offline'),
    'sensor.lan_last_scan': entity('sensor.lan_last_scan', 'last_successful_scan'),
    'binary_sensor.lan_new': entity('binary_sensor.lan_new', 'new_device'),
    'binary_sensor.lan_scanning': entity('binary_sensor.lan_scanning', 'scan_in_progress'),
    'button.lan_scan': entity('button.lan_scan', 'scan'),
    'sensor.other_devices': { entity_id: 'sensor.other_devices', translation_key: 'devices', platform: 'other' },
  };
}
function states({ total = '30', online = '24', last = minutesAgo(5), newState = 'off', newCount = 0, unidentified = 0, scanning = 'off' } = {}) {
  return {
    'sensor.lan_devices': { state: total, attributes: {} },
    'sensor.lan_online': { state: online, attributes: {} },
    'sensor.lan_offline': { state: '6', attributes: {} },
    'sensor.lan_last_scan': { state: last, attributes: {} },
    'binary_sensor.lan_new': { state: newState, attributes: { new_devices: newCount, unidentified_devices: unidentified, coverage: 'full' } },
    'binary_sensor.lan_scanning': { state: scanning, attributes: {} },
    'sensor.other_devices': { state: '999', attributes: {} },
  };
}

async function fixture(config = {}, { admin = true, language = 'en', stateOptions = {}, scan } = {}) {
  const dom = new JSDOM('<html><body></body></html>', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/lovelace/mapa-sieci' });
  const w = dom.window;
  if (w.HTMLDialogElement && !w.HTMLDialogElement.prototype.showModal) {
    w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); };
  }
  w.eval(SOURCE);
  const calls = [], subscriptions = [];
  const hass = {
    language, themes: { darkMode: true }, config: { time_zone: 'UTC' },
    user: { id: admin ? 'owner' : 'member', is_admin: admin, is_active: true },
    connection: { connected: true, subscribeEvents: async (_cb, type) => { subscriptions.push(type); return () => {}; }, addEventListener() {}, removeEventListener() {} },
    entities: entities(), states: states(stateOptions),
    callWS: async message => {
      calls.push(message);
      if (message.type === 'ha_network_map/scan') return scan ? scan(message) : { queued: false };
      if (message.type === 'ha_network_map/list_devices') return { devices: [], last_scan_finished_at: null, refresh_interval: 5 };
      return [];
    },
  };
  const card = w.document.createElement('ha-network-map');
  card.setConfig({ show_support: false, ...config });
  w.document.body.append(card);
  card.hass = hass;
  await settle();
  return { w, card, r: card.shadowRoot, hass, calls, subscriptions, close() { w.document.querySelectorAll('ha-tools-full-card-dialog-v1').forEach(node => node.close?.()); w.close(); } };
}

test('no variant keeps the 5.3 full card, grid and size; compact: true keeps its spacing', async () => {
  const f = await fixture({ title: 'Mapa sieci', router_ip: '192.168.1.1' });
  try {
    assert.deepEqual(plain(f.card.getGridOptions()), FULL_GRID);
    assert.equal(f.card.getCardSize(), 8);
    assert.equal(f.r.querySelector('.hat-l'), null);
    assert.ok(f.r.querySelector('.card .card-header'));
    assert.deepEqual(Array.from(f.r.querySelectorAll('.tabs .tab-btn'), b => b.dataset.tab), ['devices', 'topology', 'comparison', 'bindings']);
    f.card.setConfig({ compact: true });
    assert.deepEqual(plain(f.card.getGridOptions()), FULL_GRID);
    assert.equal(f.card.getCardSize(), 8);
    f.card._doRender();
    assert.ok(f.r.querySelector('.card.compact'));
  } finally { f.close(); }
});

test('variant full drops legacy compact; tabs, default tab, header and help options apply', async () => {
  const f = await fixture({ variant: 'full', compact: true, tabs: ['topology', 'bindings'], default_tab: 'bindings', show_header: false, show_help: false });
  try {
    assert.deepEqual(plain(f.card.getGridOptions()), FULL_GRID);
    f.card._doRender();
    assert.equal(f.r.querySelector('.card.compact'), null);
    assert.equal(f.r.querySelector('.card-header'), null, 'show_header: false hides the title row');
    assert.deepEqual(Array.from(f.r.querySelectorAll('.tabs .tab-btn'), b => b.dataset.tab), ['topology', 'bindings']);
    assert.equal(f.card.activeTab, 'bindings');
    assert.equal(f.r.querySelector('.bindings-help'), null);
    f.card.setActiveTab('devices');
    assert.equal(f.card.activeTab, 'bindings', 'a hidden tab cannot be opened');
  } finally { f.close(); }
});

for (const [variant, grid, size] of [
  ['button', { columns: 6, rows: 1, min_columns: 3, min_rows: 1, max_rows: 1 }, 1],
  ['tile', { columns: 6, rows: 1, min_columns: 3, min_rows: 1, max_rows: 2 }, 1],
  ['compact', { columns: 12, rows: 'auto', min_rows: 2, min_columns: 6 }, 3],
]) test(`${variant} renders one summary from the entities with the shared grid`, async () => {
  const f = await fixture({ variant, appearance: 'pill' }, { stateOptions: { newState: 'on', newCount: 1 } });
  try {
    assert.deepEqual(plain(f.card.getGridOptions()), grid);
    assert.equal(f.card.getCardSize(), size);
    const root = f.r.querySelector(`.hat-l[data-variant="${variant}"]`);
    assert.ok(root);
    assert.equal(f.r.querySelector('.card'), null, 'the full card is not rendered');
    assert.equal(root.dataset.state, 'warn');
    assert.equal(root.dataset.appearance, 'pill');
    assert.equal(root.querySelector('.hat-l-name').textContent, 'Network Map');
    assert.equal(root.querySelector('.hat-l-value').textContent, '24 devices online');
    assert.equal(root.querySelector('[data-hat-open]').getAttribute('aria-label'), 'Network Map, 24 devices online, 1 new');
    const actions = [...root.querySelectorAll('[data-hat-action]')];
    assert.deepEqual(actions.map(b => b.dataset.hatAction), ['scan']);
    assert.equal(actions[0].getAttribute('aria-label'), 'Scan now');
    assert.equal(actions[0].dataset.nmShort, 'Scan');
    // A small size never reads the device list or subscribes to registries.
    assert.deepEqual(f.calls, []);
    assert.deepEqual(f.subscriptions, []);
  } finally { f.close(); }
});

test('summary states: ok with total and last scan, unknown devices warn, not scanned is idle', async () => {
  const f = await fixture({ variant: 'tile' });
  try {
    let root = f.r.querySelector('.hat-l');
    assert.equal(root.dataset.state, 'ok');
    assert.equal(root.querySelector('.hat-l-secondary').textContent, '30 total · scanned 5 min. ago');
    f.card.hass = { ...f.hass, states: states({ unidentified: 2 }) };
    root = f.r.querySelector('.hat-l');
    assert.equal(root.dataset.state, 'warn');
    assert.equal(root.querySelector('.hat-l-secondary').textContent, '2 unknown');
    f.card.hass = { ...f.hass, states: states({ total: 'unknown', online: 'unknown', last: 'unknown' }) };
    root = f.r.querySelector('.hat-l');
    assert.equal(root.dataset.state, 'idle');
    assert.equal(root.querySelector('.hat-l-value').textContent, 'Not scanned yet');
    f.card.hass = { ...f.hass, states: states({ scanning: 'on' }) };
    root = f.r.querySelector('.hat-l');
    assert.equal(root.querySelector('.hat-l-value').textContent, 'Scanning…');
    assert.equal(root.querySelector('[data-hat-action="scan"]').disabled, true);
  } finally { f.close(); }
});

test('after a restart the restored scan result reads with its age; only never scanned says so', async () => {
  // Counts and the last scan time come back from Home Assistant's restore state;
  // the new-device sensor stays unknown until the next scan.
  const restored = { ...states({ total: '30', online: '24', last: minutesAgo(180) }), 'binary_sensor.lan_new': { state: 'unknown', attributes: {} } };
  const f = await fixture({ variant: 'tile' }, { stateOptions: {} });
  try {
    f.card.hass = { ...f.hass, states: restored };
    let root = f.r.querySelector('.hat-l');
    assert.equal(root.dataset.state, 'ok');
    assert.equal(root.querySelector('.hat-l-value').textContent, '24 devices online');
    assert.equal(root.querySelector('.hat-l-secondary').textContent, '30 total · scanned 3 hr. ago');
    f.card.hass = { ...f.hass, language: 'pl', states: restored };
    root = f.r.querySelector('.hat-l');
    assert.equal(root.querySelector('.hat-l-value').textContent, '24 urządzenia online');
    assert.match(root.querySelector('.hat-l-secondary').textContent, /^30 łącznie · skan 3 godz\. temu$/);
  } finally { f.close(); }
});

test('Polish text and plural forms', async () => {
  const f = await fixture({ variant: 'compact' }, { language: 'pl', stateOptions: { online: '22', newState: 'on', newCount: 5 } });
  try {
    assert.equal(f.r.querySelector('.hat-l-name').textContent, 'Mapa sieci');
    assert.equal(f.r.querySelector('.hat-l-value').textContent, '22 urządzenia online');
    assert.equal(f.r.querySelector('.hat-l-summary').textContent, '5 nowych');
    assert.equal(f.r.querySelector('[data-hat-action]').getAttribute('aria-label'), 'Skanuj teraz');
    f.card.hass = { ...f.hass, states: states({ online: '1', newState: 'on', newCount: 1 }) };
    assert.equal(f.r.querySelector('.hat-l-value').textContent, '1 urządzenie online');
    f.card.hass = { ...f.hass, states: states({ online: '12' }) };
    assert.equal(f.r.querySelector('.hat-l-value').textContent, '12 urządzeń online');
  } finally { f.close(); }
});

test('a household member gets a read-only summary and no administrator requests', async () => {
  const f = await fixture({ variant: 'button' }, { admin: false, stateOptions: { newState: 'on', newCount: 1 } });
  try {
    assert.equal(f.r.querySelector('.hat-l-value').textContent, '24 devices online');
    assert.equal(f.r.querySelectorAll('[data-hat-action]').length, 0, 'no scan control without administrator rights');
    assert.deepEqual(f.calls, []);
    await f.card._runSmallAction('scan');
    assert.deepEqual(f.calls, []);
  } finally { f.close(); }
});

test('without the integration entities the summary is an error state', async () => {
  const f = await fixture({ variant: 'tile' }, { admin: false });
  try {
    f.card.hass = { ...f.hass, entities: {}, states: {} };
    const root = f.r.querySelector('.hat-l');
    assert.equal(root.dataset.state, 'error');
    assert.equal(root.querySelector('.hat-l-value').textContent, 'Unavailable');
    assert.equal(root.querySelectorAll('[data-hat-action]').length, 0);
  } finally { f.close(); }
});

test('scan now sends the full card request; a failure shows an error state', async () => {
  let release;
  const f = await fixture({ variant: 'compact' }, { scan: () => new Promise((resolve, reject) => { release = { resolve, reject }; }) });
  try {
    f.r.querySelector('[data-hat-action="scan"]').click();
    await settle();
    assert.deepEqual(plain(f.calls), [{ type: 'ha_network_map/scan' }]);
    assert.equal(f.r.querySelector('.hat-l-value').textContent, 'Scanning…');
    assert.equal(f.r.querySelector('[data-hat-action="scan"]').disabled, true);
    f.r.querySelector('[data-hat-action="scan"]').click();
    await settle();
    assert.equal(f.calls.length, 1, 'no second request while one is pending');
    release.reject(Object.assign(new Error('denied'), { code: 'unauthorized' }));
    await settle();
    assert.equal(f.r.querySelector('.hat-l').dataset.state, 'error');
    assert.match(f.r.querySelector('.hat-l-summary').textContent, /^Scan failed/);
    clearTimeout(f.card._smallScan.timer);
  } finally { f.close(); }
});

test('tapping the summary opens the full card in a dialog', async () => {
  const f = await fixture({ variant: 'tile', title: 'Sieć', appearance: 'pill', default_tab: 'topology' });
  try {
    f.r.querySelector('[data-hat-open]').click();
    await settle();
    const dialog = f.w.document.querySelector('ha-tools-full-card-dialog-v1');
    assert.ok(dialog);
    assert.equal(dialog.shadowRoot.querySelector('h2').textContent, 'Sieć');
    const inner = dialog.shadowRoot.querySelector('ha-network-map');
    assert.ok(inner);
    assert.equal(inner._layout.variant, 'full');
    assert.equal(inner.config.appearance, undefined);
    assert.equal(inner.config.title, 'Sieć');
    assert.equal(inner.activeTab, 'topology');
    await settle();
    assert.ok(inner.shadowRoot.querySelector('.card .tabs'));
    dialog.close();
    assert.equal(f.w.document.querySelector('ha-tools-full-card-dialog-v1'), null);
  } finally { f.close(); }
});

test('names and values are escaped', async () => {
  const evil = '<img src=x onerror="globalThis.hacked=1">';
  const f = await fixture({ variant: 'compact', title: evil, name: evil });
  try {
    f.card.hass = { ...f.hass, states: { ...states(), 'sensor.lan_online': { state: evil, attributes: {} } } };
    assert.equal(f.r.querySelector('img'), null);
    assert.equal(f.r.querySelector('.hat-l-name').textContent, evil);
    assert.equal(f.r.querySelector('.hat-l-value').textContent, 'Not scanned yet');
    assert.equal(f.w.hacked, undefined);
  } finally { f.close(); }
});

test('switching between a small size and the full card keeps one working layout', async () => {
  const f = await fixture({});
  try {
    assert.ok(f.r.querySelector('.card'));
    f.card.setConfig({ variant: 'button' });
    assert.ok(f.r.querySelector('.hat-l[data-variant="button"]'));
    assert.equal(f.r.querySelector('.card'), null);
    const before = f.calls.length;
    f.card.hass = { ...f.hass };
    await settle();
    assert.equal(f.calls.length, before, 'no background reads while small');
    f.card.setConfig({});
    await settle();
    assert.equal(f.r.querySelector('.hat-l'), null);
    assert.ok(f.r.querySelector('.card .tabs'));
  } finally { f.close(); }
});

test('the editor merges to minimal YAML and clearing the size restores the earlier layout', async () => {
  const f = await fixture({});
  try {
    const editor = f.w.document.createElement('ha-network-map-editor');
    editor.hass = f.hass;
    editor.setConfig({ type: 'custom:ha-network-map', compact: true });
    f.w.document.body.append(editor);
    let saved;
    editor.addEventListener('config-changed', event => { saved = event.detail.config; editor.setConfig(saved); });
    const form = editor.shadowRoot.querySelector('ha-form');
    const names = schema => schema.flatMap(item => item.schema ? names(item.schema) : [item.name]);
    for (const key of ['variant', 'appearance', 'default_tab', 'tabs', 'show_support', 'router_ip', 'compact', 'quick_actions']) assert.ok(names(form.schema).includes(key), key);
    form.dispatchEvent(new f.w.CustomEvent('value-changed', { detail: { value: { ...form.data, variant: 'button', appearance: 'pill' } } }));
    assert.deepEqual(plain(saved), { type: 'custom:ha-network-map', compact: true, variant: 'button', appearance: 'pill' });
    form.dispatchEvent(new f.w.CustomEvent('value-changed', { detail: { value: { ...form.data, variant: undefined, appearance: 'card' } } }));
    assert.deepEqual(plain(saved), { type: 'custom:ha-network-map', compact: true });
    form.dispatchEvent(new f.w.CustomEvent('value-changed', { detail: { value: { ...form.data, default_tab: 'topology', show_support: false } } }));
    assert.deepEqual(plain(saved), { type: 'custom:ha-network-map', compact: true, default_tab: 'topology', show_support: false });
    f.card.setConfig(saved);
    assert.deepEqual(plain(f.card.getGridOptions()), FULL_GRID);
  } finally { f.close(); }
});

test('invalid new keys throw, invalid old keys keep their 5.3 tolerance', async () => {
  const f = await fixture({});
  try {
    assert.throws(() => f.card.setConfig({ variant: 'huge' }), /variant/);
    assert.throws(() => f.card.setConfig({ appearance: 'neon' }), /appearance/);
    assert.throws(() => f.card.setConfig({ tabs: ['nope'] }), /tabs/);
    assert.doesNotThrow(() => f.card.setConfig({ default_tab: 'nope', compact: 'yes', show_support: 'no', router_ip: 5 }));
    assert.equal(f.card.activeTab, 'devices');
  } finally { f.close(); }
});

test('registration is guarded when the resource loads twice', () => {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  try {
    dom.window.eval(SOURCE);
    assert.doesNotThrow(() => dom.window.eval(SOURCE));
    assert.equal(dom.window.customCards.filter(card => card.type === 'ha-network-map').length, 1);
    assert.ok(dom.window.customElements.get('ha-network-map-editor'));
  } finally { dom.window.close(); }
});

// Card layout 1.0.4: a household member is offered no Scan button, and the
// compact card keeps that row so it is as tall as the administrator's.
test('compact keeps the empty action row for a household member and names cut-off lines', async () => {
  const f = await fixture({ variant: 'compact' }, { admin: false });
  try {
    assert.equal(f.r.querySelector('[data-hat-action]'), null);
    assert.ok(f.r.querySelector('.hat-l-actions[data-hat-reserved]'), 'the action row stays');
    assert.equal(f.r.querySelector('.hat-l-line').getAttribute('title'), '24 devices online');
  } finally { f.close(); }
});

test('warn and error small cards use the tint of the card layout module, with no own background', async () => {
  const f = await fixture({ variant: 'tile' }, { stateOptions: { newState: 'on', newCount: 1 } });
  try {
    assert.equal(f.r.querySelector('.hat-l').dataset.state, 'warn');
    const css = f.r.querySelector('style').textContent;
    const own = css.slice(css.indexOf(':host{display:block;block-size:100%'));
    assert.ok(own.startsWith(':host'), 'consumer styles found');
    assert.doesNotMatch(own, /data-state=(?:warn|error)[^{}]*\{[^}]*background/);
    assert.match(css, /--ha-tools-warn-tint/);
  } finally { f.close(); }
});

// Every WebSocket command answers entry_not_loaded while no entry is loaded.
for (const [language, admin, expected] of [
  ['en', true, 'Network Map is not loaded. In Settings → Devices & services, find “Network Map” and add, enable or reload it.'],
  ['en', false, 'Network Map is not loaded. Ask an administrator to check the integration.'],
  ['pl', true, 'Mapa sieci nie jest załadowana. W menu Ustawienia → Urządzenia oraz usługi znajdź integrację „Network Map” i dodaj ją, włącz albo przeładuj.'],
  ['pl', false, 'Mapa sieci nie jest załadowana. Poproś administratora o sprawdzenie integracji.'],
]) test(`the full card says what to do when the integration is not loaded (${language}, ${admin ? 'administrator' : 'household'})`, async () => {
  const full = await fixture({}, { language, admin });
  try {
    full.hass.callWS = async () => { throw { code: 'entry_not_loaded', message: 'Network Map is not loaded' }; };
    await full.card._reloadFromApi();
    full.card._doRender();
    assert.ok(full.r.querySelector('[data-nm-seg="error"]').textContent.includes(expected));
    if (!admin) return;
    await full.card._scanAllSubnets();
    full.card._doRender();
    assert.ok(full.r.querySelector('#scanActionResult').textContent.includes(expected));
    assert.equal(full.card._comparisonReason('entry_not_loaded'), expected);
    const strings = JSON.parse(readFileSync(join(__dirname, `../custom_components/ha_network_map/translations/${language}.json`), 'utf8'));
    assert.equal(strings.exceptions.entry_not_loaded.message, expected, 'the action says the same');
  } finally { full.close(); }
});

// Home Assistant keeps the entities of an unloaded entry as unavailable.
const unloaded = () => Object.fromEntries(Object.entries(states()).map(([id, item]) => [id, id.includes('other') ? item : { state: 'unavailable', attributes: { restored: true } }]));
const small = f => { const root = f.r.querySelector('.hat-l'); return { value: root.querySelector('.hat-l-value')?.textContent, state: root.dataset.state, scan: root.querySelectorAll('[data-hat-action="scan"]').length, text: root.textContent }; };
for (const variant of ['button', 'tile', 'compact']) for (const [language, value, line, noScan] of [
  ['en', 'Unavailable', 'Network Map is not loaded', 'Not scanned yet'],
  ['pl', 'Niedostępna', 'Mapa sieci nie jest załadowana', 'Brak skanu'],
]) for (const admin of [true, false]) test(`${variant}: not loaded is an error, not a missing scan (${language}, ${admin ? 'administrator' : 'household'})`, async () => {
  const f = await fixture({ variant }, { language, admin });
  try {
    f.card.hass = { ...f.hass, states: unloaded() };
    let shown = small(f);
    assert.deepEqual([shown.value, shown.state, shown.scan], [value, 'error', 0]);
    assert.ok(shown.text.includes(line));
    assert.ok(!shown.text.includes(noScan));
    // Unknown still means that no scan has completed.
    f.card.hass = { ...f.hass, states: states({ total: 'unknown', online: 'unknown', last: 'unknown' }) };
    shown = small(f);
    assert.deepEqual([shown.value, shown.state, shown.scan], [noScan, 'idle', admin ? 1 : 0]);
  } finally { f.close(); }
});

test('one unavailable entity is neither an outage nor a missing scan', async () => {
  const f = await fixture({ variant: 'tile' });
  try {
    f.card.hass = { ...f.hass, states: states({ total: 'unavailable' }) };
    assert.deepEqual([small(f).value, small(f).state, small(f).scan], ['24 devices online', 'ok', 1]);
    f.card.hass = { ...f.hass, states: states({ online: 'unavailable' }) };
    assert.deepEqual([small(f).value, small(f).state, small(f).scan], ['30 devices', 'ok', 1]);
  } finally { f.close(); }
});

test('a scan refused with entry_not_loaded shows the outage before the entities change', async () => {
  // The entry is unloaded between the last state update and the press.
  let f;
  f = await fixture({ variant: 'tile' }, { scan: async () => { f.hass.states = unloaded(); throw { code: 'entry_not_loaded' }; } });
  try {
    await f.card._runSmallAction('scan');
    assert.deepEqual([small(f).value, small(f).state, small(f).scan], ['Unavailable', 'error', 0]);
    assert.ok(small(f).text.includes('Network Map is not loaded'));
    // The reply alone is enough when the states have not arrived yet.
    f.card.hass = { ...f.hass, states: states() };
    assert.deepEqual([small(f).value, small(f).scan], ['Unavailable', 0]);
  } finally { f.close(); }
});
