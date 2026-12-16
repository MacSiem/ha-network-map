"""New-device notifications out of the box (5.4.3) inside a real HA core.

Synthetic devices and documentation addresses only.
"""

from __future__ import annotations

import logging

import pytest
from homeassistant.components import persistent_notification
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.helpers import device_registry as dr
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_network_map.const import DATA_NOTIFIER, DATA_SCANNER, DOMAIN
from custom_components.ha_network_map.notifications import NOTIFICATION_ID, STORAGE_KEY, TEST_NOTIFICATION_ID

SOURCE = "synthetic_source"


async def _setup(hass: HomeAssistant, options: dict | None = None) -> MockConfigEntry:
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "lovelace", {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, unique_id=DOMAIN, options=options or {})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


def _add(hass: HomeAssistant, devices: dict[str, int]) -> dict[str, str]:
    source = MockConfigEntry(domain=SOURCE)
    source.add_to_hass(hass)
    reg = dr.async_get(hass)
    return {name: reg.async_get_or_create(
        config_entry_id=source.entry_id, identifiers={(SOURCE, name)},
        connections={(dr.CONNECTION_NETWORK_MAC, f"02:00:00:00:00:{index:02x}")},
        name=name, manufacturer="Acme" if name != "Mystery" else None,
        configuration_url=f"http://192.168.1.{index}/",
    ).id for name, index in devices.items()}


async def _scan(hass: HomeAssistant) -> None:
    scanner = hass.data[DOMAIN][DATA_SCANNER]

    async def probe(ip, port, timeout):
        return "refused"

    scanner._tcp_status = probe
    await scanner.scan(ports=[80])
    await hass.async_block_till_done()


def _notification(hass: HomeAssistant):
    return persistent_notification._async_get_or_create_notifications(hass).get(NOTIFICATION_ID)


def _phone(hass: HomeAssistant, name: str = "mobile_app_phone", fail: bool = False) -> list[ServiceCall]:
    calls: list[ServiceCall] = []

    async def handle(call: ServiceCall) -> None:
        calls.append(call)
        if fail:
            raise RuntimeError("push service down")

    hass.services.async_register("notify", name, handle)
    return calls


async def test_first_scan_is_silent_and_a_new_device_gets_one_notification(hass, hass_storage) -> None:
    calls = _phone(hass)
    await _setup(hass, {"notify_services": ["mobile_app_phone"]})
    _add(hass, {"Router": 1, "NAS": 2})
    await _scan(hass)
    # The first scan only sets the starting point.
    assert _notification(hass) is None and calls == []

    ids = _add(hass, {"Television": 3})
    await _scan(hass)
    note = _notification(hass)
    assert note is not None
    assert note["title"] == "New device on the network"
    assert "**Television** (Acme), 192.168.1.3" in note["message"]
    assert "02:00:00" not in note["message"], "never the MAC address"
    assert len(calls) == 1
    assert calls[0].data["title"] == "New device on the network"
    assert calls[0].data["message"] == "Television (Acme), 192.168.1.3"
    stored = hass_storage[STORAGE_KEY]["data"]
    assert [item["id"] for item in stored["pending"]] == [f"device:{ids['Television']}"]

    # The same device is never announced twice; another one replaces the notification.
    await _scan(hass)
    assert len(calls) == 1
    _add(hass, {"Mystery": 4})
    await _scan(hass)
    notes = [n for n in persistent_notification._async_get_or_create_notifications(hass) if n.startswith(DOMAIN)]
    assert notes == [NOTIFICATION_ID]
    note = _notification(hass)
    assert note["title"] == "2 new devices on the network"
    assert "Television" in note["message"] and "**Mystery** (unknown vendor), 192.168.1.4" in note["message"]
    # Phones get only the device that is new this time.
    assert len(calls) == 2 and calls[1].data["message"] == "Mystery (unknown vendor), 192.168.1.4"


async def test_restart_does_not_notify_again_and_keeps_the_unchecked_list(hass, hass_storage) -> None:
    calls = _phone(hass)
    entry = await _setup(hass, {"notify_services": ["mobile_app_phone"]})
    _add(hass, {"Router": 1})
    await _scan(hass)
    _add(hass, {"Television": 3})
    await _scan(hass)
    assert len(calls) == 1
    assert await hass.config_entries.async_unload(entry.entry_id)
    persistent_notification.async_dismiss_all(hass)  # memory only in Home Assistant
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    # The unchecked list is shown again in Home Assistant, phones are not notified again.
    assert "Television" in _notification(hass)["message"]
    await _scan(hass)
    assert len(calls) == 1


async def test_upgrade_seeds_the_memory_with_devices_in_saved_scans(hass, hass_storage, tmp_path) -> None:
    """5.4.2 left saved scans and no notification memory: nothing known is announced."""
    import json
    import time
    from pathlib import Path

    from custom_components.ha_network_map.scan_history import build_snapshot

    config = tmp_path / "ha"
    (config / ".storage").mkdir(parents=True)
    hass.config.config_dir = str(config)
    ids = _add(hass, {"Router": 1, "Television": 3})
    finished = time.time() - 3600
    rows = [{"device_id": ids[name], "mac": f"02:00:00:00:00:{index:02x}", "name": name,
             "ip": f"192.168.1.{index}", "reachable": True, "open_ports": []}
            for name, index in (("Router", 1), ("Television", 3))]
    # An older full scan saw only the router (the starting point); a newer
    # partial scan also saw the television, which therefore is not in the
    # starting point but was already seen before the upgrade.
    full = build_snapshot(rows[:1], started=finished - 602, finished=finished - 600, ports=(80,), timeout=.7,
                          max_concurrent=16, include_public_ips=False, discovered=1, eligible=1,
                          skipped={"no_ip": 0, "public_ip": 0, "device_cap": 0}, reasons=[])
    partial = build_snapshot(rows, started=finished - 2, finished=finished, ports=(80,), timeout=.7,
                             max_concurrent=16, include_public_ips=False, discovered=3, eligible=3,
                             skipped={"no_ip": 0, "public_ip": 0, "device_cap": 1}, reasons=[])
    assert (full["coverage"], partial["coverage"]) == ("full", "partial")
    (Path(config) / ".storage" / "ha_network_map.scan_history").write_text(json.dumps(
        {"version": 1, "minor_version": 1, "key": "ha_network_map.scan_history",
         "data": {"schema": 2, "snapshots": [partial, full]}}))
    await _setup(hass)
    stored = hass_storage[STORAGE_KEY]["data"]
    assert stored["pending"] == []
    assert sorted(stored["notified"]) == sorted(f"device:{ids[name]}" for name in ("Router", "Television"))
    events = []
    hass.bus.async_listen("ha_network_map_new_device", lambda event: events.append(event.data))
    await _scan(hass)
    # The scan rule still counts the television as new against the starting
    # point (event unchanged), but it is not announced: it was known before.
    assert events == [{"count": 1}]
    assert _notification(hass) is None


async def test_hiding_checking_or_dismissing_removes_the_notification(hass, hass_ws_client) -> None:
    await _setup(hass)
    _add(hass, {"Router": 1})
    await _scan(hass)
    ids = _add(hass, {"Television": 3, "Speaker": 5})
    await _scan(hass)
    assert _notification(hass)["title"] == "2 new devices on the network"
    client = await hass_ws_client(hass)
    # Hiding one device takes it off the list; the notification is updated.
    await client.send_json({"id": 1, "type": "ha_network_map/set_device_hidden",
                            "device": f"device:{ids['Television']}", "hidden": True})
    assert (await client.receive_json())["success"]
    await hass.async_block_till_done()
    note = _notification(hass)
    assert note["title"] == "New device on the network" and "Television" not in note["message"]
    # The administrator's device read lists the devices still unchecked.
    await client.send_json({"id": 2, "type": "ha_network_map/list_devices"})
    reply = await client.receive_json()
    assert [item["name"] for item in reply["result"]["new_devices"]] == ["Speaker"]
    # Marking the list as checked removes the notification.
    await client.send_json({"id": 3, "type": "ha_network_map/acknowledge_new_devices"})
    reply = await client.receive_json()
    assert reply["result"] == {"removed": 1, "new_devices": []}
    assert _notification(hass) is None

    # Dismissing it in Home Assistant marks the devices as checked too.
    _add(hass, {"Camera": 6})
    await _scan(hass)
    assert _notification(hass) is not None
    persistent_notification.async_dismiss(hass, NOTIFICATION_ID)
    await hass.async_block_till_done()
    assert hass.data[DOMAIN][DATA_NOTIFIER].pending() == []


async def test_switched_off_nothing_is_shown_and_later_devices_are_not_flooded(hass) -> None:
    calls = _phone(hass)
    entry = await _setup(hass, {"notify_new_devices": False, "notify_services": ["mobile_app_phone"]})
    _add(hass, {"Router": 1})
    await _scan(hass)
    _add(hass, {"Television": 3})
    await _scan(hass)
    assert _notification(hass) is None and calls == []
    hass.config_entries.async_update_entry(entry, options={**entry.options, "notify_new_devices": True})
    await hass.async_block_till_done()
    await _scan(hass)
    assert _notification(hass) is None and calls == []


async def test_missing_and_failing_phones_are_skipped_with_a_warning(hass, hass_ws_client, caplog) -> None:
    working = _phone(hass, "mobile_app_a")
    _phone(hass, "mobile_app_b", fail=True)
    await _setup(hass, {"notify_services": ["mobile_app_a", "mobile_app_b", "mobile_app_gone"]})
    _add(hass, {"Router": 1})
    await _scan(hass)
    _add(hass, {"Television": 3})
    caplog.set_level(logging.WARNING)
    await _scan(hass)
    assert len(working) == 1 and _notification(hass) is not None
    assert "notify.mobile_app_gone is not available" in caplog.text
    assert "could not send the notification to notify.mobile_app_b" in caplog.text

    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, "type": "ha_network_map/send_test_notification"})
    reply = await client.receive_json()
    assert reply["result"] == {"delivered": ["persistent_notification", "mobile_app_a"],
                               "skipped": ["mobile_app_gone"], "failed": ["mobile_app_b"]}
    note = persistent_notification._async_get_or_create_notifications(hass)[TEST_NOTIFICATION_ID]
    assert note["title"] == "Network Map: test notification"


async def test_settings_over_websocket_are_validated_and_admin_only(hass, hass_ws_client, hass_read_only_access_token) -> None:
    _phone(hass, "mobile_app_a")
    entry = await _setup(hass)
    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, "type": "ha_network_map/notification_settings"})
    reply = (await client.receive_json())["result"]
    assert reply["notifications"] == {"enabled": True, "notify_services": []}
    assert "mobile_app_a" in reply["available_services"] and "persistent_notification" not in reply["available_services"]
    await client.send_json({"id": 2, "type": "ha_network_map/set_notification_settings",
                            "notifications": {"enabled": True, "notify_services": ["mobile_app_a", "mobile_app_old"]}})
    reply = (await client.receive_json())["result"]
    assert reply["missing_services"] == ["mobile_app_old"]
    assert entry.options["notify_services"] == ["mobile_app_a", "mobile_app_old"]
    await client.send_json({"id": 3, "type": "ha_network_map/set_notification_settings",
                            "notifications": {"enabled": "yes"}})
    assert (await client.receive_json())["error"]["code"] == "invalid_payload"
    await client.send_json({"id": 4, "type": "ha_network_map/set_notification_settings",
                            "notifications": {"notify_services": ["notify.Bad Name"]}})
    assert (await client.receive_json())["error"]["code"] == "invalid_payload"

    household = await hass_ws_client(hass, hass_read_only_access_token)
    for index, command in enumerate(("notification_settings", "send_test_notification", "acknowledge_new_devices"), 10):
        await household.send_json({"id": index, "type": f"ha_network_map/{command}"})
        assert (await household.receive_json())["error"]["code"] == "unauthorized"


async def test_options_flow_saves_notifications_and_can_send_a_test(hass) -> None:
    calls = _phone(hass, "mobile_app_a")
    entry = await _setup(hass)
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    schema = {str(key): key for key in flow["data_schema"].schema}
    assert {"refresh_interval", "notify_new_devices", "notify_services", "send_test"} <= set(schema)
    result = await hass.config_entries.options.async_configure(flow["flow_id"], {
        "refresh_interval": 30, "notify_new_devices": True, "notify_services": ["mobile_app_a"], "send_test": True})
    await hass.async_block_till_done()
    assert result["type"] == "create_entry"
    assert entry.options == {"refresh_interval": 30, "notify_new_devices": True, "notify_services": ["mobile_app_a"]}
    assert len(calls) == 1 and calls[0].data["title"] == "Network Map: test notification"


@pytest.mark.parametrize("language", ["pl"])
async def test_polish_home_assistant_gets_polish_text(hass, language) -> None:
    hass.config.language = language
    await _setup(hass)
    _add(hass, {"Router": 1})
    await _scan(hass)
    _add(hass, {"Telewizor": 3})
    await _scan(hass)
    note = _notification(hass)
    assert note["title"] == "Nowe urządzenie w sieci"
    assert "Mapa sieci znalazła" in note["message"] and "**Telewizor** (Acme), 192.168.1.3" in note["message"]


async def test_device_names_cannot_format_the_notification(hass) -> None:
    await _setup(hass)
    _add(hass, {"Router": 1})
    await _scan(hass)
    _add(hass, {"[Open](http://example.invalid) **now** <b>": 3})
    await _scan(hass)
    message = _notification(hass)["message"]
    assert r"\[Open\]\(http://example.invalid\) \*\*now\*\* \<b\>" in message
    assert "](http" not in message


def test_settings_validation_and_defaults() -> None:
    from custom_components.ha_network_map.notifications import (
        notification_settings,
        validate_notification_settings,
    )

    # Out of the box: on, no phones; invalid stored values fall back safely.
    assert notification_settings({}) == {"enabled": True, "notify_services": []}
    assert notification_settings({"notify_new_devices": "no", "notify_services": ["b", "a", "a", 3, "Bad"]}) == \
        {"enabled": True, "notify_services": ["a", "b"]}
    assert validate_notification_settings({"enabled": False}) == {"enabled": False, "notify_services": []}
    for bad in ({"enabled": 1}, {"notify_services": "a"}, {"notify_services": ["notify.a"]},
                {"notify_services": ["a"] * 21}, {"other": True}, []):
        with pytest.raises(ValueError):
            validate_notification_settings(bad)
