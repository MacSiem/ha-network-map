const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

for (const [language, isAdmin, label, dismiss] of [
  ['pl-PL', true, 'Opcjonalne wsparcie dla HA Tools', 'Ukryj link wsparcia'],
  ['en', true, 'Optional support for HA Tools', 'Dismiss support link'],
  ['de', true, 'Optional support for HA Tools', 'Dismiss support link'],
  ['pl', false, null, null],
]) {
  test(`support locale ${language}, admin=${isAdmin}, no fetch`, () => {
    const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
    try {
      let fetches = 0;
      dom.window.fetch = () => { fetches++; throw Error('Unexpected fetch'); };
      dom.window.eval(readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8'));
      const card = dom.window.document.createElement('ha-network-map');
      dom.window.document.body.append(card);
      card.setConfig({});
      card._hass = { language, user: { is_admin: isAdmin }, states: {} };
      card._lang = language;
      card._integrationDevices = [];
      card._buildDeviceList();
      card._doRender();
      const footer = card.shadowRoot.querySelector('.donate-section');
      if (isAdmin) {
        assert.equal(footer.querySelector('a').textContent, label);
        assert.equal(footer.querySelector('button').getAttribute('aria-label'), dismiss);
      } else assert.equal(footer, null);
      assert.equal(fetches, 0);
    } finally { dom.window.close(); }
  });
}
