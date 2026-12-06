const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

// S1: sorting by IP compared dotted strings, so 192.168.1.10 came before
// 192.168.1.9 and 10.0.0.2 after 1.1.1.1 only by accident of the first digit.
function cardWith(ips) {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  dom.window.eval(readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8'));
  const card = dom.window.document.createElement('ha-network-map');
  card._integrationDevices = ips.map((ip, n) => ({ key: 'd' + n, device_id: 'd' + n, name: 'Device ' + n, ip, mac: ip ? null : '02:00:00:00:00:0' + n, entity_ids: [] }));
  card._buildDeviceList();
  return { dom, card };
}
const order = card => Array.from(card.filteredDevices, d => d.ip || '-');

test('IP sort is numeric per octet, ascending and descending', () => {
  const { dom, card } = cardWith(['192.168.1.10', '192.168.1.9', '10.0.0.2', '192.168.1.100', '192.168.10.1', '192.168.2.1', '9.255.255.255']);
  try {
    card.sortBy = 'ip'; card.sortDesc = false; card._filterSort();
    assert.deepEqual(order(card), ['9.255.255.255', '10.0.0.2', '192.168.1.9', '192.168.1.10', '192.168.1.100', '192.168.2.1', '192.168.10.1']);
    card.sortDesc = true; card._filterSort();
    assert.deepEqual(order(card), ['192.168.10.1', '192.168.2.1', '192.168.1.100', '192.168.1.10', '192.168.1.9', '10.0.0.2', '9.255.255.255']);
  } finally { dom.window.close(); }
});

test('IP sort keeps devices without an IPv4 address after addressed ones, as before', () => {
  const { dom, card } = cardWith(['192.168.1.20', null, 'fe80::1', '192.168.1.3']);
  try {
    card.sortBy = 'ip'; card.sortDesc = false; card._filterSort();
    assert.deepEqual(order(card), ['192.168.1.3', '192.168.1.20', 'fe80::1', '-']);
    card.sortDesc = true; card._filterSort();
    assert.deepEqual(order(card), ['-', 'fe80::1', '192.168.1.20', '192.168.1.3']);
  } finally { dom.window.close(); }
});
