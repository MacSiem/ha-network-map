// Dates and times in the card follow the Home Assistant profile: its language,
// the 12/24-hour setting and the local/server time zone. A time that is not
// today also shows the date.
process.env.TZ = 'Europe/Warsaw';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(join(__dirname, '..', 'custom_components/ha_network_map/www/ha-network-map.js'), 'utf8');

function fixture(locale, language = locale.language) {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  dom.window.eval(SOURCE);
  const card = dom.window.document.createElement('ha-network-map');
  dom.window.document.body.append(card);
  card.setConfig({ title: 'Network QA', show_support: false });
  const commands = [];
  const hass = {
    states: {}, language, locale, config: { time_zone: 'America/New_York' },
    user: { id: 'qa-admin', is_admin: true },
    callWS: async command => { commands.push(command); throw Error('Unexpected request'); }
  };
  card._hass = hass;
  card._lang = String(language).startsWith('pl') ? 'pl' : 'en';
  card._firstHassRender = true;
  card._integrationDevices = [{ key: 'qa', name: 'QA device', ip: '192.0.2.1', entity_ids: [] }];
  card._buildDeviceList();
  return { dom, card, commands };
}

function headerTime(card, scanAt) {
  card._lastScanTime = scanAt;
  card._doRender();
  return card.shadowRoot.querySelector('.header-footer span').textContent;
}

function yesterdayAt(hours, minutes, seconds = 0) {
  const date = new Date();
  date.setDate(date.getDate() - 1);
  date.setHours(hours, minutes, seconds, 0);
  return date.getTime();
}

function todayAt(hours, minutes) {
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date.getTime();
}

test('Polish 24-hour profile shows the date and a 24-hour time for an earlier day', () => {
  const { dom, card, commands } = fixture({ language: 'pl', time_format: '24', time_zone: 'local' });
  try {
    const at = yesterdayAt(23, 23, 39);
    const text = headerTime(card, at);
    const day = new Date(at);
    assert.match(text, /^Ostatni skan: /);
    assert.doesNotMatch(text, /AM|PM/i);
    assert.match(text, new RegExp('\\b' + day.getDate() + ' \\S+ ' + day.getFullYear() + ', 23:23$'));
    assert.equal(commands.length, 0);
  } finally { dom.window.close(); }
});

test('a scan from today shows only the time, with two-digit hours in the 24-hour profile', () => {
  const { dom, card } = fixture({ language: 'pl', time_format: '24', time_zone: 'local' });
  try {
    assert.equal(headerTime(card, todayAt(0, 5)), 'Ostatni skan: 00:05');
  } finally { dom.window.close(); }
});

test('the 12-hour setting overrides the language default', () => {
  const pl12 = fixture({ language: 'pl', time_format: '12', time_zone: 'local' });
  const en24 = fixture({ language: 'en', time_format: '24', time_zone: 'local' });
  try {
    assert.match(headerTime(pl12.card, todayAt(0, 5)), /^Ostatni skan: 12:05\sAM$/u);
    assert.equal(headerTime(en24.card, todayAt(0, 5)), 'Last scan: 00:05');
  } finally { pl12.dom.window.close(); en24.dom.window.close(); }
});

test('the language setting uses the language default hour cycle', () => {
  const pl = fixture({ language: 'pl', time_format: 'language', time_zone: 'local' });
  const en = fixture({ language: 'en', time_format: 'language', time_zone: 'local' });
  try {
    assert.equal(headerTime(pl.card, todayAt(0, 5)), 'Ostatni skan: 00:05');
    assert.match(headerTime(en.card, todayAt(0, 5)), /^Last scan: 12:05\sAM$/u);
  } finally { pl.dom.window.close(); en.dom.window.close(); }
});

test('the server time zone setting uses the Home Assistant server zone', () => {
  const { dom, card } = fixture({ language: 'pl', time_format: '24', time_zone: 'server' });
  try {
    // 12:00 UTC in June is 08:00 in New York (EDT) and 14:00 in Warsaw (CEST).
    const at = Date.UTC(2026, 5, 1, 12, 0, 0);
    assert.equal(headerTime(card, at), 'Ostatni skan: 1 cze 2026, 08:00');
  } finally { dom.window.close(); }
});

test('a profile without locale falls back to the HA language', () => {
  const { dom, card } = fixture(undefined, 'pl');
  try {
    const text = headerTime(card, yesterdayAt(23, 23));
    assert.doesNotMatch(text, /AM|PM/i);
    assert.match(text, /, 23:23$/);
  } finally { dom.window.close(); }
});

test('the last successful scan line follows the same profile', () => {
  const { dom, card } = fixture({ language: 'pl', time_format: '24', time_zone: 'local' });
  try {
    card._serverScanAt = todayAt(9, 41);
    assert.equal(card._scanActionHtml({ statusHtml: () => '' }), ' Ostatni udany skan: 09:41');
    card._serverScanAt = yesterdayAt(21, 7);
    assert.match(card._scanActionHtml({ statusHtml: () => '' }), / \S+ \d{4}, 21:07$/);
  } finally { dom.window.close(); }
});

test('comparison dates use the Home Assistant time zone and clock, without UTC or milliseconds (5.4.3)', () => {
  // 21b2a81 showed "6 gru 2026, 22:23:39,125 UTC" while the rest of the card used the HA zone.
  const at = '2026-12-06T22:23:39.125Z';
  const pl = fixture({ language: 'pl', time_format: '24', time_zone: 'local' });
  const en = fixture({ language: 'en', time_format: '12', time_zone: 'local' });
  const server = fixture({ language: 'en', time_format: '12', time_zone: 'server' });
  try {
    assert.equal(pl.card._comparisonDate(at), '6 gru 2026, 23:23');
    assert.match(en.card._comparisonDate(at), /^Dec 6, 2026, 11:23\sPM$/u);
    assert.match(en.card._comparisonDate('2026-12-06T08:05:00Z'), /^Dec 6, 2026, 9:05\sAM$/u, '12-hour clock without a leading zero');
    assert.match(server.card._comparisonDate(at), /^Dec 6, 2026, 5:23\sPM$/u, 'server zone (America/New_York)');
    assert.equal(pl.card._comparisonDate('not a date'), 'not a date');
  } finally { pl.dom.window.close(); en.dom.window.close(); server.dom.window.close(); }
});
