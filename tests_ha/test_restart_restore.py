"""Counters and the last scan come back from the saved scan after a restart.

Reproduces the 5.4.0 field report: every Network Map sensor was ``unknown``
after Home Assistant restarts although the last completed scan was saved in
the integration's own storage. The restore state Home Assistant kept for the
sensors carried no value (they had never shown one under 5.4.0), and 5.4.0
read only that. Synthetic devices and addresses only.
"""

from __future__ import annotations

import json
import time
from datetime import datetime
from pathlib import Path

import pytest
from homeassistant.core import HomeAssistant, State
from homeassistant.helpers import device_registry as dr
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_mock_restore_state_shutdown_restart,
    mock_restore_cache_with_extra_data,
)

from custom_components.ha_network_map.const import DATA_SCANNER, DOMAIN
from custom_components.ha_network_map.scan_history import build_snapshot

COUNTS = ("sensor.network_map_devices", "sensor.network_map_online", "sensor.network_map_offline")
LAST_SCAN = "sensor.network_map_last_successful_scan"
NEW_DEVICE = "binary_sensor.network_map_new_device_detected"
FINISHED = time.time() - 3 * 86400
DEVICES = {"Router": (1, True), "NAS": (2, True), "Printer": (3, False)}


@pytest.fixture(autouse=True)
def isolated_config(hass, tmp_path):
    """Each case owns a real config directory, so the saved scan is a real file."""
    config = tmp_path / "ha"
    (config / ".storage").mkdir(parents=True)
    hass.config.config_dir = str(config)


def _add_devices(hass: HomeAssistant) -> dict[str, str]:
    source = MockConfigEntry(domain="synthetic_source")
    source.add_to_hass(hass)
    reg = dr.async_get(hass)
    ids = {}
    for name, (index, _) in DEVICES.items():
        ids[name] = reg.async_get_or_create(
            config_entry_id=source.entry_id, identifiers={("synthetic_source", name)},
            connections={(dr.CONNECTION_NETWORK_MAC, f"02:00:00:00:00:{index:02x}")},
            name=name, configuration_url=f"http://192.168.1.{index}/",
        ).id
    return ids


def _write_saved_scan(hass: HomeAssistant, ids: dict[str, str]) -> None:
    """The on-disk shape Home Assistant keeps for a completed 5.4.0 scan."""
    rows = [
        {"device_id": ids[name], "mac": f"02:00:00:00:00:{index:02x}", "name": name,
         "ip": f"192.168.1.{index}", "reachable": up, "open_ports": [80] if up else []}
        for name, (index, up) in DEVICES.items()
    ]
    snapshot = build_snapshot(
        rows, started=FINISHED - 4, finished=FINISHED, ports=(80,), timeout=.7, max_concurrent=16,
        include_public_ips=False, discovered=len(rows) + 2, eligible=len(rows),
        skipped={"no_ip": 2, "public_ip": 0, "device_cap": 0}, reasons=[],
    )
    envelope = {"version": 1, "minor_version": 1, "key": "ha_network_map.scan_history",
                "data": {"schema": 2, "snapshots": [snapshot]}}
    path = Path(hass.config.config_dir) / ".storage" / "ha_network_map.scan_history"
    path.write_text(json.dumps(envelope))


def _restore_cache_without_values(hass: HomeAssistant) -> None:
    """Restore state as found at home: the sensors saved ``unknown`` and no value."""
    mock_restore_cache_with_extra_data(hass, [
        *((State(entity_id, "unknown"), {"native_value": None, "native_unit_of_measurement": "devices"})
          for entity_id in COUNTS),
        (State(LAST_SCAN, "unknown"), {"native_value": None, "native_unit_of_measurement": None}),
    ])


async def _setup(hass: HomeAssistant) -> MockConfigEntry:
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "lovelace", {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, unique_id=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


def _never_probe(monkeypatch) -> list:
    """Restoring must not start a scan or open a single connection."""
    probes = []

    async def probe(self, ip, port, timeout):
        probes.append(port)
        return "open"

    from custom_components.ha_network_map import scanner as scanner_module
    monkeypatch.setattr(scanner_module.NetworkScanner, "_tcp_status", probe)
    return probes


def _states(hass: HomeAssistant) -> dict[str, str]:
    return {entity_id: hass.states.get(entity_id).state for entity_id in (*COUNTS, LAST_SCAN)}


EXPECTED = {"sensor.network_map_devices": "3", "sensor.network_map_online": "2", "sensor.network_map_offline": "1"}


def _same(actual: dict[str, str]) -> None:
    assert {k: v for k, v in actual.items() if k != LAST_SCAN} == EXPECTED
    # Home Assistant writes timestamp states to the second.
    restored = datetime.fromisoformat(actual[LAST_SCAN])
    assert restored.tzinfo is not None and 0 <= FINISHED - restored.timestamp() < 1


async def test_saved_scan_restores_counters_when_restore_state_has_no_value(hass, monkeypatch) -> None:
    probes = _never_probe(monkeypatch)
    ids = _add_devices(hass)
    _write_saved_scan(hass, ids)
    _restore_cache_without_values(hass)

    entry = await _setup(hass)
    _same(_states(hass))
    scanner = hass.data[DOMAIN][DATA_SCANNER]
    assert scanner.last_scan_finished_at == pytest.approx(FINISHED, abs=0.001)
    assert scanner.scan_in_progress is False

    # Restart the config entry: the values come back again, still without a scan.
    await async_mock_restore_state_shutdown_restart(hass)
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    _same(_states(hass))
    assert probes == []


async def test_restored_counts_follow_the_saved_scan_and_hidden_devices(hass, monkeypatch) -> None:
    _never_probe(monkeypatch)
    ids = _add_devices(hass)
    _write_saved_scan(hass, ids)
    await _setup(hass)
    hidden = hass.data[DOMAIN]["hidden_devices"]
    await hidden.async_set(f"device:{ids['Printer']}", True)
    hass.data[DOMAIN][DATA_SCANNER].hidden_changed()
    await hass.async_block_till_done()
    assert hass.states.get("sensor.network_map_devices").state == "2"
    assert hass.states.get("sensor.network_map_online").state == "2"
    assert hass.states.get("sensor.network_map_offline").state == "0"


async def test_new_device_state_comes_back_from_the_saved_scans(hass, monkeypatch) -> None:
    _never_probe(monkeypatch)
    ids = _add_devices(hass)
    _write_saved_scan(hass, ids)
    await _setup(hass)
    state = hass.states.get(NEW_DEVICE)
    # NM-HC-NEW (5.4.3): one full saved scan sets the starting point, so nothing
    # in it is new: the state is off (it was unknown up to 5.4.2), and the
    # attributes say why and since when.
    assert state.state == "off"
    assert state.attributes["new_devices"] == 0
    assert state.attributes["coverage"] == "full"
    assert state.attributes["unidentified_devices"] == 0
    assert state.attributes["detection"] == "baseline"
    assert state.attributes["baseline_since"].startswith(time.strftime("%Y-%m-%dT", time.gmtime(FINISHED)))
    assert "scan_state" not in hass.states.get("sensor.network_map_devices").attributes


async def test_before_the_first_scan_entities_say_no_scan_yet(hass, monkeypatch) -> None:
    _never_probe(monkeypatch)
    _add_devices(hass)
    await _setup(hass)
    for entity_id in (*COUNTS, LAST_SCAN):
        state = hass.states.get(entity_id)
        assert state.state == "unknown"
        assert state.attributes["scan_state"] == "not_scanned"
    state = hass.states.get(NEW_DEVICE)
    assert state.state == "unknown"
    assert state.attributes["detection"] == "not_scanned"
    assert state.attributes["baseline_since"] is None


async def test_device_list_and_card_status_show_the_saved_scan(hass, hass_ws_client, monkeypatch) -> None:
    _never_probe(monkeypatch)
    ids = _add_devices(hass)
    _write_saved_scan(hass, ids)
    await _setup(hass)
    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, "type": "ha_network_map/list_devices"})
    reply = await client.receive_json()
    assert reply["success"]
    assert reply["result"]["last_scan_finished_at"] == pytest.approx(FINISHED, abs=0.001)
    reachable = {row["name"]: row["reachable"] for row in reply["result"]["devices"]}
    assert reachable == {name: up for name, (_, up) in DEVICES.items()}


async def test_next_scan_replaces_the_restored_result(hass, monkeypatch) -> None:
    probes = _never_probe(monkeypatch)
    ids = _add_devices(hass)
    _write_saved_scan(hass, ids)
    await _setup(hass)
    scanner = hass.data[DOMAIN][DATA_SCANNER]
    await scanner.scan(ports=[80])
    await hass.async_block_till_done()
    assert probes == [80, 80, 80]
    assert hass.states.get("sensor.network_map_online").state == "3"
    assert hass.states.get("sensor.network_map_offline").state == "0"
    assert scanner.last_scan_finished_at > FINISHED


async def test_without_a_saved_scan_the_restore_state_value_is_kept(hass, monkeypatch) -> None:
    """A history that cannot be read falls back to the value saved at shutdown."""
    _never_probe(monkeypatch)
    _add_devices(hass)
    mock_restore_cache_with_extra_data(hass, [
        (State("sensor.network_map_devices", "5"), {"native_value": 5, "native_unit_of_measurement": "devices"}),
    ])
    await _setup(hass)
    assert hass.states.get("sensor.network_map_devices").state == "5"
    assert hass.states.get("sensor.network_map_online").state == "unknown"
    assert hass.data[DOMAIN][DATA_SCANNER].last_scan_finished_at is None


async def test_device_list_is_read_again_once_home_assistant_has_started(hass, monkeypatch) -> None:
    """Devices that appear while Home Assistant starts count with their saved result."""
    from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
    from homeassistant.core import CoreState

    _never_probe(monkeypatch)
    ids = _add_devices(hass)
    _write_saved_scan(hass, ids)
    reg = dr.async_get(hass)
    printer = reg.async_get(ids["Printer"])
    reg.async_remove_device(ids["Printer"])
    hass.set_state(CoreState.not_running)
    await _setup(hass)
    assert hass.states.get("sensor.network_map_devices").state == "2"
    assert hass.states.get("sensor.network_map_offline").state == "0"

    # The printer's integration registers it later during startup (same device id).
    source = hass.config_entries.async_entries("synthetic_source")[0].entry_id
    restored = reg.async_get_or_create(
        config_entry_id=source, identifiers=printer.identifiers, connections=printer.connections,
        name="Printer", configuration_url="http://192.168.1.3/",
    )
    assert restored.id == ids["Printer"]
    hass.set_state(CoreState.running)
    hass.bus.async_fire(EVENT_HOMEASSISTANT_STARTED)
    await hass.async_block_till_done()
    assert hass.states.get("sensor.network_map_devices").state == "3"
    assert hass.states.get("sensor.network_map_offline").state == "1"
