"""Dashboard entities, icons and diagnostics inside a real HA core."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path

from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.entity import EntityCategory
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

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
    assert first.state == "unknown"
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
