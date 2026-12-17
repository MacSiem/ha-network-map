"""Repairs only where the user must act (5.4.3, V2). Synthetic data only."""

from __future__ import annotations

import asyncio
import errno

import pytest
from homeassistant.helpers import device_registry as dr, issue_registry as ir
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_network_map import scanner as scanner_module
from custom_components.ha_network_map.const import DATA_SCANNER, DOMAIN
from custom_components.ha_network_map.repairs import scan_issue


async def _setup(hass):
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "lovelace", {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, unique_id=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    source = MockConfigEntry(domain="synthetic_source")
    source.add_to_hass(hass)
    reg = dr.async_get(hass)
    for index in (1, 2):
        reg.async_get_or_create(config_entry_id=source.entry_id, identifiers={("synthetic_source", str(index))},
                                connections={(dr.CONNECTION_NETWORK_MAC, f"02:00:00:00:00:{index:02x}")},
                                name=f"Device {index}", configuration_url=f"http://192.168.1.{index}/")
    return entry


async def _scan_with(hass, status):
    scanner = hass.data[DOMAIN][DATA_SCANNER]

    async def probe(ip, port, timeout):
        return status

    scanner._tcp_status = probe
    await scanner.scan(ports=[80, 443])
    await hass.async_block_till_done()


@pytest.mark.parametrize(("status", "issue"), [("blocked", "scan_blocked"), ("no_route", "no_network")])
async def test_a_scan_that_cannot_reach_the_network_raises_one_issue_until_it_can(hass, status, issue) -> None:
    entry = await _setup(hass)
    registry = ir.async_get(hass)
    await _scan_with(hass, status)
    found = registry.async_get_issue(DOMAIN, issue)
    assert found is not None
    assert found.translation_key == issue and found.is_fixable is False
    assert found.severity is ir.IssueSeverity.ERROR
    assert found.translation_placeholders == {"count": "4"}
    other = "no_network" if issue == "scan_blocked" else "scan_blocked"
    assert registry.async_get_issue(DOMAIN, other) is None
    # The scan itself completed: devices are not reachable, nothing crashed.
    assert hass.states.get("sensor.network_map_offline").state == "2"
    # Offline devices alone are not a problem the user must fix.
    await _scan_with(hass, "down")
    assert registry.async_get_issue(DOMAIN, issue) is None
    await _scan_with(hass, status)
    assert registry.async_get_issue(DOMAIN, issue) is not None
    # Removing the integration removes its issues.
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert registry.async_get_issue(DOMAIN, issue) is None


async def test_ordinary_scans_raise_nothing(hass) -> None:
    await _setup(hass)
    await _scan_with(hass, "refused")
    assert [i for (domain, i) in ir.async_get(hass).issues if domain == DOMAIN] == []


def test_verdict_needs_every_probe_to_fail_the_same_way() -> None:
    assert scan_issue({}) is None
    assert scan_issue({"open": 0, "refused": 0, "down": 0, "blocked": 0, "no_route": 0}) is None
    assert scan_issue({"blocked": 3}) == "scan_blocked"
    assert scan_issue({"no_route": 3}) == "no_network"
    assert scan_issue({"blocked": 1, "no_route": 2}) == "scan_blocked"
    assert scan_issue({"blocked": 5, "down": 1}) == "ok"
    assert scan_issue({"no_route": 5, "refused": 1}) == "ok"


@pytest.mark.parametrize(("error", "expected"), [
    (PermissionError(errno.EPERM, "Operation not permitted"), "blocked"),
    (OSError(errno.EACCES, "Permission denied"), "blocked"),
    (OSError(errno.ENETUNREACH, "Network is unreachable"), "no_route"),
    (OSError(errno.EHOSTUNREACH, "No route to host"), "down"),
    (ConnectionRefusedError(errno.ECONNREFUSED, "refused"), "refused"),
    (asyncio.TimeoutError(), "down"),
])
async def test_probe_errors_are_classified(monkeypatch, error, expected) -> None:
    async def fail(*args, **kwargs):
        raise error

    monkeypatch.setattr(scanner_module.asyncio, "open_connection", fail)
    assert await scanner_module.NetworkScanner._tcp_status("192.0.2.1", 80, 0.1) == expected


async def test_issue_texts_exist_in_both_languages() -> None:
    import json
    from pathlib import Path

    base = Path(__file__).parents[1] / "custom_components" / DOMAIN / "translations"
    for lang in ("en", "pl"):
        issues = json.loads((base / f"{lang}.json").read_text(encoding="utf-8"))["issues"]
        assert set(issues) == {"scan_blocked", "no_network"}
        for issue in issues.values():
            assert issue["title"] and "{count}" in issue["description"]


async def test_card_reads_the_same_problem_repairs_shows(hass, hass_ws_client) -> None:
    """5.4.3 kit: the card said "Success" while Repairs reported no_network."""
    await _setup(hass)
    client = await hass_ws_client(hass)

    async def listed(msg_id):
        await client.send_json({"id": msg_id, "type": "ha_network_map/list_devices"})
        reply = await client.receive_json()
        assert reply["success"] is True
        return reply["result"]

    assert (await listed(1))["scan_issue"] is None
    await _scan_with(hass, "no_route")
    assert ir.async_get(hass).async_get_issue(DOMAIN, "no_network") is not None
    assert (await listed(2))["scan_issue"] == "no_network"
    # The small card sizes read the same problem from the last scan sensor.
    assert hass.states.get("sensor.network_map_last_successful_scan").attributes["scan_issue"] == "no_network"
    await _scan_with(hass, "blocked")
    assert (await listed(3))["scan_issue"] == "scan_blocked"
    await _scan_with(hass, "down")
    assert (await listed(4))["scan_issue"] is None
    assert "scan_issue" not in hass.states.get("sensor.network_map_last_successful_scan").attributes
