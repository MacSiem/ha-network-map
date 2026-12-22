"""Dashboard entities, icons and diagnostics inside a real HA core."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path

from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.entity import EntityCategory
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_mock_restore_state_shutdown_restart,
)

from custom_components.ha_network_map.const import DATA_SCANNER, DOMAIN
from custom_components.ha_network_map.diagnostics import async_get_config_entry_diagnostics

COMPONENT = Path(__file__).parents[1] / "custom_components" / "ha_network_map"


async def _setup(hass: HomeAssistant) -> MockConfigEntry:
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "lovelace", {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, unique_id=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


def _add_devices(hass: HomeAssistant, devices: dict[str, int]) -> None:
    source = MockConfigEntry(domain="synthetic_source")
    source.add_to_hass(hass)
    reg = dr.async_get(hass)
    for name, index in devices.items():
        reg.async_get_or_create(
            config_entry_id=source.entry_id, identifiers={("synthetic_source", name)},
            connections={(dr.CONNECTION_NETWORK_MAC, f"02:00:00:00:00:{index:02x}")},
            name=name, configuration_url=f"http://192.168.1.{index}/",
        )


async def test_existing_unique_ids_stay_and_new_entities_are_added(hass) -> None:
    entry = await _setup(hass)
    reg = er.async_get(hass)
    ids = {item.unique_id: item for item in er.async_entries_for_config_entry(reg, entry.entry_id)}
    expected = {f"{entry.entry_id}_{key}" for key in (
        "devices", "online", "offline", "last_successful_scan", "scan", "new_device", "scan_in_progress",
    )}
    assert set(ids) == expected
    new_device = ids[f"{entry.entry_id}_new_device"]
    scanning = ids[f"{entry.entry_id}_scan_in_progress"]
    assert new_device.entity_id == "binary_sensor.network_map_new_device_detected"
    assert scanning.entity_id == "binary_sensor.network_map_scan_in_progress"
    assert (new_device.translation_key, scanning.translation_key) == ("new_device", "scan_in_progress")
    assert new_device.entity_category is None and new_device.disabled_by is None
    assert scanning.entity_category is EntityCategory.DIAGNOSTIC and scanning.disabled_by is None
    # The admin scan button stays disabled by default, as before.
    assert ids[f"{entry.entry_id}_scan"].disabled_by is not None
    assert hass.states.get("binary_sensor.network_map_new_device_detected").state == "unknown"
    assert hass.states.get("binary_sensor.network_map_scan_in_progress").state == "off"


async def test_scan_in_progress_and_new_device_follow_completed_scans(hass) -> None:
    await _setup(hass)
    _add_devices(hass, {"Router": 1, "NAS": 2})
    await hass.async_block_till_done()
    scanner = hass.data[DOMAIN][DATA_SCANNER]
    entered, release = asyncio.Event(), asyncio.Event()

    async def probe(ip, port, timeout):
        entered.set()
        await release.wait()
        return "open"

    scanner._tcp_status = probe
    pending = hass.async_create_task(scanner.scan(ports=[80]))
    await entered.wait()
    assert hass.states.get("binary_sensor.network_map_scan_in_progress").state == "on"
    release.set()
    await pending
    await hass.async_block_till_done()
    assert hass.states.get("binary_sensor.network_map_scan_in_progress").state == "off"
    first = hass.states.get("binary_sensor.network_map_new_device_detected")
    # 5.4.3: the first full scan is the starting point: off, not unknown.
    assert first.state == "off" and first.attributes["detection"] == "baseline"
    assert first.attributes["unidentified_devices"] == 0 and first.attributes["coverage"] == "full"

    _add_devices(hass, {"Phone": 3})
    await hass.async_block_till_done()
    await scanner.scan(ports=[80])
    await hass.async_block_till_done()
    state = hass.states.get("binary_sensor.network_map_new_device_detected")
    assert state.state == "on"
    assert state.attributes["new_devices"] == 1
    assert int(hass.states.get("sensor.network_map_devices").state) == 3
    assert int(hass.states.get("sensor.network_map_online").state) == 3
    # Attributes carry counts only: no names, addresses or identifiers.
    text = json.dumps(dict(state.attributes))
    for secret in ("Phone", "192.168.1.", "02:00:00"):
        assert secret not in text

    await scanner.scan(ports=[80])
    await hass.async_block_till_done()
    assert hass.states.get("binary_sensor.network_map_new_device_detected").state == "off"


def _add_zigbee(hass: HomeAssistant, count: int) -> None:
    source = MockConfigEntry(domain="synthetic_zigbee")
    source.add_to_hass(hass)
    reg = dr.async_get(hass)
    for index in range(count):
        reg.async_get_or_create(
            config_entry_id=source.entry_id, identifiers={("synthetic_zigbee", str(index))},
            connections={("zigbee", f"00:12:4b:00:00:00:00:{index:02x}")}, name=f"Sensor {index}",
        )


async def test_new_device_is_detected_in_a_home_with_zigbee_devices(hass) -> None:
    await _setup(hass)
    _add_devices(hass, {"Router": 1, "NAS": 2})
    _add_zigbee(hass, 6)
    await hass.async_block_till_done()
    events = []
    hass.bus.async_listen("ha_network_map_new_device", lambda event: events.append(event.data))
    scanner = hass.data[DOMAIN][DATA_SCANNER]
    silent = {"192.168.1.4"}

    async def probe(ip, port, timeout):
        return "down" if ip in silent else "refused"

    scanner._tcp_status = probe
    await scanner.scan(ports=[80])
    await hass.async_block_till_done()
    first = hass.states.get("binary_sensor.network_map_new_device_detected")
    # First scan ever: a baseline, no flood of "new" devices (off since 5.4.3).
    assert first.state == "off" and first.attributes["coverage"] == "full" and events == []

    # A new laptop that does not answer cannot be proven yet.
    _add_devices(hass, {"Laptop": 4})
    await hass.async_block_till_done()
    await scanner.scan(ports=[80])
    await hass.async_block_till_done()
    state = hass.states.get("binary_sensor.network_map_new_device_detected")
    assert state.state == "off" and state.attributes["coverage"] == "full" and events == []

    # It answers while the known NAS is asleep: reported once.
    silent.clear()
    silent.add("192.168.1.2")
    await scanner.scan(ports=[80])
    await hass.async_block_till_done()
    state = hass.states.get("binary_sensor.network_map_new_device_detected")
    assert state.state == "on" and state.attributes["new_devices"] == 1
    assert state.attributes["coverage"] == "full"
    assert events == [{"count": 1}]


async def test_a_device_asleep_during_the_baseline_scan_wakes_without_an_event(hass) -> None:
    await _setup(hass)
    _add_devices(hass, {"Router": 1, "Phone": 2})
    _add_zigbee(hass, 3)
    await hass.async_block_till_done()
    events = []
    hass.bus.async_listen("ha_network_map_new_device", lambda event: events.append(event.data))
    scanner = hass.data[DOMAIN][DATA_SCANNER]
    asleep = {"192.168.1.2"}

    async def probe(ip, port, timeout):
        return "down" if ip in asleep else "open"

    scanner._tcp_status = probe
    await scanner.scan(ports=[80])
    asleep.clear()
    await scanner.scan(ports=[80])
    await hass.async_block_till_done()
    state = hass.states.get("binary_sensor.network_map_new_device_detected")
    assert state.state == "off" and state.attributes["new_devices"] == 0
    assert events == []


SCAN_RESULT = (
    "sensor.network_map_devices", "sensor.network_map_online",
    "sensor.network_map_offline", "sensor.network_map_last_successful_scan",
)


async def _restart(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    """Save restore state as at shutdown, then start the integration afresh."""
    await async_mock_restore_state_shutdown_restart(hass)
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


async def test_restart_shows_the_last_scan_result_until_the_next_scan(hass, hass_storage) -> None:
    entry = await _setup(hass)
    _add_devices(hass, {"Router": 1, "NAS": 2, "Phone": 3})
    await hass.async_block_till_done()

    async def probe(ip, port, timeout):
        return "timeout" if ip.endswith(".3") else "open"

    hass.data[DOMAIN][DATA_SCANNER]._tcp_status = probe
    await hass.data[DOMAIN][DATA_SCANNER].scan(ports=[80])
    await hass.async_block_till_done()
    before = {entity_id: hass.states.get(entity_id).state for entity_id in SCAN_RESULT}
    assert [before[entity_id] for entity_id in SCAN_RESULT[:3]] == ["3", "2", "1"]

    # No saved scan (for example its file could not be written): only the values
    # Home Assistant restores can come back.
    Path(hass.config.path(".storage", "ha_network_map.scan_history")).unlink()
    await _restart(hass, entry)
    scanner = hass.data[DOMAIN][DATA_SCANNER]
    assert scanner.last_scan_finished_at is None
    assert {entity_id: hass.states.get(entity_id).state for entity_id in SCAN_RESULT} == before
    assert hass.states.get("sensor.network_map_devices").attributes["unit_of_measurement"] == "devices"

    # The next completed scan replaces the restored result.
    async def all_open(ip, port, timeout):
        return "open"

    scanner._tcp_status = all_open
    await scanner.scan(ports=[80])
    await hass.async_block_till_done()
    assert hass.states.get("sensor.network_map_online").state == "3"
    assert hass.states.get("sensor.network_map_offline").state == "0"
    assert scanner.last_scan_finished_at is not None


async def test_never_scanned_stays_unknown_across_a_restart(hass, hass_storage) -> None:
    entry = await _setup(hass)
    _add_devices(hass, {"Router": 1})
    await hass.async_block_till_done()
    assert {hass.states.get(entity_id).state for entity_id in SCAN_RESULT} == {"unknown"}
    await _restart(hass, entry)
    assert {hass.states.get(entity_id).state for entity_id in SCAN_RESULT} == {"unknown"}


async def test_diagnostics_contain_no_device_details(hass) -> None:
    entry = await _setup(hass)
    _add_devices(hass, {"Private laptop": 1})
    await hass.async_block_till_done()
    scanner = hass.data[DOMAIN][DATA_SCANNER]

    async def refused(ip, port, timeout):
        return "refused"

    scanner._tcp_status = refused
    await scanner.scan(ports=[80])
    data = await async_get_config_entry_diagnostics(hass, entry)
    assert data["status"]["device_count"] == 1 and data["scan_in_progress"] is False
    assert data["saved_scan_count"] == 1 and data["hidden_device_count"] == 0
    text = json.dumps(data, default=str)
    for secret in ("Private laptop", "192.168.1.", "02:00:00", "device:", "mac:", str(COMPONENT)):
        assert secret not in text


def test_icons_and_translations_cover_every_entity() -> None:
    icons = json.loads((COMPONENT / "icons.json").read_text(encoding="utf-8"))["entity"]
    for language in ("en", "pl"):
        names = json.loads((COMPONENT / "translations" / f"{language}.json").read_text(encoding="utf-8"))["entity"]
        for platform, keys in {
            "sensor": ("devices", "online", "offline", "last_successful_scan"),
            "binary_sensor": ("new_device", "scan_in_progress"),
            "button": ("scan",),
        }.items():
            for key in keys:
                assert names[platform][key]["name"]
                assert icons[platform][key]["default"].startswith("mdi:")
