const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8');
const PANEL = { url_path: 'ha-network-map', title: 'Network Map', component_name: 'custom' };

function hassFor(extra = {}) {
  return { states: {}, language: 'en', user: { id: 'qa-admin', is_admin: true }, dockedSidebar: 'docked',
    connection: { connected: true }, callWS: async () => ({ devices: [] }), ...extra };
}

// Mirrors ha-panel-custom: hass, narrow, route and panel are set together, hass first.
function panelElement(narrow, hass = hassFor()) {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/ha-network-map' });
  dom.window.eval(SOURCE);
  const el = dom.window.document.createElement('ha-network-map');
  dom.window.document.body.append(el);
  el.hass = hass;
  el.narrow = narrow;
  el.route = { prefix: '/ha-network-map', path: '' };
  el.panel = PANEL;
  el._integrationDevices = [{ key: 'qa', name: 'QA device', ip: '192.0.2.1', entity_ids: [] }];
  el._buildDeviceList();
  el._lastHtml = ''; el._doRender();
  return { dom, el, hass, root: el.shadowRoot };
}

const toolbar = root => root.querySelector('.hat-panel-toolbar');

test('a narrow panel opens with Home Assistant\'s menu button and the title above the map', () => {
  const { dom, el, hass, root } = panelElement(true);
  try {
    const bar = toolbar(root);
    assert.ok(bar, 'toolbar present at phone width');
    assert.equal(root.firstElementChild, bar, 'toolbar comes first');
    const menu = bar.querySelector('ha-menu-button');
    assert.ok(menu);
    assert.equal(menu.hass, hass, 'hass passed to ha-menu-button');
    assert.equal(menu.narrow, true, 'narrow passed to ha-menu-button');
    assert.equal(bar.querySelector('.hat-panel-title').textContent, 'Network Map');
    assert.ok(root.querySelector('.card'), 'the map stays below the toolbar');
    assert.ok(root.textContent.includes('QA device'));
    assert.equal(el.narrow, true);
    assert.equal(el.panel, PANEL);
  } finally { dom.window.close(); }
});

test('the toolbar survives full renders and follows new hass objects', () => {
  const { dom, el, root } = panelElement(true);
  try {
    const bar = toolbar(root);
    el._lastHtml = ''; el._doRender();
    assert.equal(toolbar(root), bar, 'same toolbar element after a full render');
    assert.equal(root.firstElementChild, bar);
    assert.equal(root.querySelectorAll('.hat-panel-toolbar').length, 1);
    const next = hassFor({ language: 'pl' });
    el.hass = next;
    assert.equal(bar.querySelector('ha-menu-button').hass, next);
  } finally { dom.window.close(); }
});

test('the wide panel layout is unchanged: no toolbar, same markup as without the panel', () => {
  const wide = panelElement(false);
  const plain = panelElement(false);
  try {
    assert.equal(toolbar(wide.root), null);
    plain.el._panel = null; plain.el._lastHtml = ''; plain.el._doRender();
    assert.equal(wide.root.innerHTML, plain.root.innerHTML);
  } finally { wide.dom.window.close(); plain.dom.window.close(); }
});

test('switching between phone and wide width adds and removes the toolbar', () => {
  const { dom, el, root } = panelElement(false);
  try {
    assert.equal(toolbar(root), null);
    el.narrow = true;
    assert.ok(toolbar(root));
    assert.equal(toolbar(root).querySelector('ha-menu-button').narrow, true);
    el.narrow = false;
    assert.equal(toolbar(root), null);
  } finally { dom.window.close(); }
});

test('a wide panel with the sidebar hidden also gets the menu button', () => {
  const { dom, root } = panelElement(false, hassFor({ dockedSidebar: 'always_hidden' }));
  try {
    const bar = toolbar(root);
    assert.ok(bar);
    assert.equal(bar.querySelector('ha-menu-button').narrow, false);
  } finally { dom.window.close(); }
});

test('dashboard cards never get a toolbar', () => {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  try {
    dom.window.eval(SOURCE);
    const card = dom.window.document.createElement('ha-network-map');
    card.setConfig({ title: 'Card' });
    dom.window.document.body.append(card);
    card.hass = hassFor({ dockedSidebar: 'always_hidden' });
    card._lastHtml = ''; card._doRender();
    assert.equal(toolbar(card.shadowRoot), null);
  } finally { dom.window.close(); }
});

test('the toolbar block is self-contained for reuse in other panels', () => {
  const start = '// HA_PANEL_TOOLBAR_START\n', end = '// HA_PANEL_TOOLBAR_END';
  assert.equal(SOURCE.split(start).length, 2, 'one marker pair');
  const block = SOURCE.split(start)[1].split(end)[0];
  const dom = new JSDOM('<div id="host"></div>');
  try {
    // Only the DOM is available: no card helpers, no globals from this bundle.
    const create = new Function('document', `${block}; return createPanelToolbar;`)(dom.window.document);
    const host = dom.window.document.getElementById('host').attachShadow({ mode: 'open' });
    host.innerHTML = '<p>panel</p>';
    const hass = { dockedSidebar: 'docked' };
    const bar = create();
    assert.equal(bar.sync(host, { hass, narrow: true, panel: { title: 'Tool' } }), true);
    assert.equal(host.firstElementChild.className, 'hat-panel-toolbar');
    assert.equal(host.querySelector('.hat-panel-title').textContent, 'Tool');
    assert.equal(bar.sync(host, { hass, narrow: false, panel: { title: 'Tool' } }), false);
    assert.equal(host.querySelector('.hat-panel-toolbar'), null);
    assert.equal(bar.sync(host, { hass, narrow: true, panel: null }), false, 'no panel, no toolbar');
  } finally { dom.window.close(); }
});

// Card layout 1.0.1 show_title: the full-card dialog sets show_title: false.
function card(config, user = { id: 'qa-admin', is_admin: true }) {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  dom.window.eval(SOURCE);
  const el = dom.window.document.createElement('ha-network-map');
  el.setConfig(config);
  dom.window.document.body.append(el);
  el.hass = hassFor({ language: 'pl', user });
  el._integrationDevices = [{ key: 'qa', name: 'QA device', ip: '192.0.2.1', entity_ids: [] }];
  el._buildDeviceList();
  el._lastHtml = ''; el._doRender();
  return { dom, el, root: el.shadowRoot };
}

test('show_title: false hides only the title text; Scan, tabs and status stay', () => {
  const { dom, root } = card({ title: 'Mapa sieci', variant: 'full', show_title: false });
  try {
    assert.equal(root.querySelector('.card-header'), null);
    assert.equal(root.textContent.includes('Mapa sieci'), false);
    assert.ok(root.querySelector('[data-nm-seg="header"] #rescanBtn'), 'Skanuj stays in the header');
    assert.equal(root.querySelector('#rescanBtn').disabled, false);
    assert.deepEqual(Array.from(root.querySelectorAll('.tabs button'), b => b.dataset.tab), ['devices', 'topology', 'comparison', 'bindings']);
    assert.ok(root.querySelector('#scanActionResult'));
  } finally { dom.window.close(); }
});

test('without show_title, or with show_title: true, the card keeps its title', () => {
  for (const config of [{ title: 'Mapa sieci' }, { title: 'Mapa sieci', show_title: true }]) {
    const { dom, root } = card(config);
    try {
      assert.equal(root.querySelector('.card-header').textContent, '📡 Mapa sieci');
      assert.ok(root.querySelector('#rescanBtn'));
    } finally { dom.window.close(); }
  }
});

test('a household member in the dialog sees neither the title nor Scan, and keeps the tabs', () => {
  const { dom, root } = card({ title: 'Mapa sieci', variant: 'full', show_title: false }, { id: 'qa-household', is_admin: false });
  try {
    assert.equal(root.querySelector('.card-header'), null);
    assert.equal(root.querySelector('#rescanBtn'), null);
    assert.deepEqual(Array.from(root.querySelectorAll('.tabs button'), b => b.dataset.tab), ['devices', 'topology', 'bindings']);
  } finally { dom.window.close(); }
});

test('the narrow panel shows its title once, in the toolbar; the wide panel keeps the card title', () => {
  const { dom, el, root } = panelElement(true);
  try {
    assert.equal(root.querySelector('.hat-panel-title').textContent, 'Network Map');
    assert.equal(root.querySelector('.card-header'), null, 'no second title under the toolbar');
    assert.ok(root.querySelector('#rescanBtn'), 'Skanuj stays');
    el.narrow = false;
    assert.equal(toolbar(root), null);
    assert.equal(root.querySelector('.card-header').textContent, '📡 Network Map');
    el.narrow = true;
    assert.equal(root.querySelector('.card-header'), null);
  } finally { dom.window.close(); }
});

// 5.4.3 (A2): the sidebar title comes from Home Assistant in the system
// language; inside the panel the title follows the user's own language,
// and a panel the user renamed keeps that name.
test('panel title follows the user language and keeps a renamed panel', () => {
  for (const [language, sidebarTitle, shown] of [['pl', 'Network Map', 'Mapa sieci'], ['en', 'Mapa sieci', 'Network Map'], ['pl', 'Sieć domowa', 'Sieć domowa']]) {
    const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/ha-network-map' });
    try {
      dom.window.eval(SOURCE);
      const el = dom.window.document.createElement('ha-network-map');
      dom.window.document.body.append(el);
      el.hass = hassFor({ language });
      el.narrow = true;
      el.panel = { ...PANEL, title: sidebarTitle };
      el._integrationDevices = []; el._buildDeviceList(); el._lastHtml = ''; el._doRender();
      assert.equal(el.shadowRoot.querySelector('.hat-panel-toolbar .hat-panel-title').textContent, shown);
      el.narrow = false; el._lastHtml = ''; el._doRender();
      if (shown !== 'Sieć domowa') assert.equal(el.shadowRoot.querySelector('.card-header').textContent.trim(), '📡 ' + shown);
    } finally { dom.window.close(); }
  }
});
