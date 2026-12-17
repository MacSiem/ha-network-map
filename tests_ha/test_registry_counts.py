"""Device registry iteration and device-count sensor inside a real HA core."""

from __future__ import annotations

import logging

from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_network_map.const import DATA_HIDDEN, DATA_SCANNER, DOMAIN


async def _setup(hass: HomeAssistant) -> MockConfigEntry:
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "lovelace", {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, unique_id=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


def _add_devices(hass: HomeAssistant) -> dict[str, str]:
    source = MockConfigEntry(domain="synthetic_source")
    source.add_to_hass(hass)
    reg = dr.async_get(hass)
    ids = {}
    for name, connections, url in (
        ("Router", {(dr.CONNECTION_NETWORK_MAC, "02:00:00:00:00:01")}, None),
        ("NAS", set(), "http://192.168.1.20:5000"),
        ("Printer", {(dr.CONNECTION_NETWORK_MAC, "02:00:00:00:00:02")}, None),
        ("Speaker", {("bluetooth", "AA:BB:CC:DD:EE:FF")}, None),
        ("Sun service", set(), None),
        ("Backup service", set(), None),
    ):
        device = reg.async_get_or_create(
            config_entry_id=source.entry_id, identifiers={("synthetic_source", name)},
            connections=connections, name=name, configuration_url=url,
        )
        ids[name] = device.id
    return ids


class _EntriesOnlyView:
    """``DeviceRegistry.devices`` as of HA 2026.9: iterate for the entries only."""

    def __init__(self, entries):
        self._entries = list(entries)

    def __iter__(self):
        return iter(self._entries)

    def __len__(self):
        return len(self._entries)

    def __getitem__(self, key):
        raise AssertionError("device_registry.devices used as a mapping")

    def __getattr__(self, name):
        raise AssertionError(f"device_registry.devices.{name}() is deprecated")


async def test_registry_read_uses_no_deprecated_mapping_access(hass, caplog) -> None:
    await _setup(hass)
    ids = _add_devices(hass)
    await hass.async_block_till_done()
    reg = dr.async_get(hass)
    original = reg.devices
    entries = [original[item] if isinstance(item, str) else item for item in original]
    caplog.set_level(logging.WARNING)
    # Only the scanner's read sees the strict view; HA's own registry code
    # (e.g. its delayed save) keeps the real container.
    reg.devices = _EntriesOnlyView(entries)
    try:
        rows = await hass.data[DOMAIN][DATA_SCANNER].list_devices()
    finally:
        reg.devices = original
    assert {row["device_id"] for row in rows} == {ids["Router"], ids["NAS"], ids["Printer"]}
    assert "device_registry.devices" not in caplog.text
    assert "2027.9" not in caplog.text


async def test_device_count_sensor_equals_listed_devices(hass, hass_ws_client) -> None:
    await _setup(hass)
    ids = _add_devices(hass)
    await hass.data[DOMAIN][DATA_HIDDEN].async_set(f"device:{ids['Printer']}", True)
    scanner = hass.data[DOMAIN][DATA_SCANNER]

    async def refused(ip, port, timeout):
        return "refused"

    scanner._tcp_status = refused
    user = await hass.auth.async_create_user("Fixture admin", group_ids=[GROUP_ID_ADMIN])
    token = await hass.auth.async_create_refresh_token(user, client_id="http://127.0.0.1/synthetic-client")
    client = await hass_ws_client(hass, hass.auth.async_create_access_token(token))

    await client.send_json({"id": 1, "type": "ha_network_map/list_devices"})
    before = await client.receive_json()
    assert before["success"] is True and before["result"]["last_scan_finished_at"] is None

    await client.send_json({"id": 2, "type": "ha_network_map/scan", "ports": [80]})
    scanned = await client.receive_json()
    assert scanned["success"] is True and scanned["result"]["queued"] is False
    await hass.async_block_till_done()

    await client.send_json({"id": 3, "type": "ha_network_map/list_devices"})
    listed = await client.receive_json()
    rows = listed["result"]["devices"]
    assert {row["name"] for row in rows} == {"Router", "NAS"}
    assert listed["result"]["last_scan_finished_at"] == scanner.last_scan_finished_at
    assert int(hass.states.get("sensor.network_map_devices").state) == len(rows)
    assert int(hass.states.get("sensor.network_map_online").state) == 1
    assert int(hass.states.get("sensor.network_map_offline").state) == 0


async def test_a_device_read_keeps_the_count_sensor_equal_to_the_card(hass, hass_ws_client) -> None:
    """5.4.3 NM-O1: a tracker that appears after the scan made the card say 42
    and sensor.network_map_devices 41. The read that feeds the card now
    refreshes the sensors when the listed counts changed (same entity, same meaning)."""
    await _setup(hass)
    _add_devices(hass)
    scanner = hass.data[DOMAIN][DATA_SCANNER]

    async def refused(ip, port, timeout):
        return "refused"

    scanner._tcp_status = refused
    await scanner.scan(ports=[80])
    await hass.async_block_till_done()
    client = await hass_ws_client(hass)

    async def listed(msg_id):
        await client.send_json({"id": msg_id, "type": "ha_network_map/list_devices"})
        reply = await client.receive_json()
        assert reply["success"] is True
        return reply["result"]["devices"]

    rows = await listed(1)
    assert int(hass.states.get("sensor.network_map_devices").state) == len(rows) == 3
    unique_before = er.async_get(hass).async_get("sensor.network_map_devices").unique_id
    # A device appears after the last scan (no new scan).
    source = MockConfigEntry(domain="late_source")
    source.add_to_hass(hass)
    dr.async_get(hass).async_get_or_create(
        config_entry_id=source.entry_id, identifiers={("late_source", "laptop")},
        connections={(dr.CONNECTION_NETWORK_MAC, "02:00:00:00:00:09")}, name="Laptop",
    )
    await hass.async_block_till_done()
    rows = await listed(2)
    await hass.async_block_till_done()
    assert len(rows) == 4
    assert int(hass.states.get("sensor.network_map_devices").state) == 4
    # Online/offline still come from the scan: the new device was not measured.
    assert int(hass.states.get("sensor.network_map_online").state) == 1
    assert int(hass.states.get("sensor.network_map_offline").state) == 0
    assert er.async_get(hass).async_get("sensor.network_map_devices").unique_id == unique_before
