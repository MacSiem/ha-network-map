"""Known devices outlive the 30 saved scans, their expiry and a restart (5.4.4).

Saved scans are a real file in an isolated config directory, the other stores go
through Home Assistant's storage helper into ``hass_storage``. Synthetic devices only.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from copy import deepcopy
from pathlib import Path

import pytest
from homeassistant.components import persistent_notification
from homeassistant.const import EVENT_HOMEASSISTANT_FINAL_WRITE
from homeassistant.core import CoreState, HomeAssistant
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_network_map.const import CONF_REFRESH_INTERVAL, DATA_SCANNER, DOMAIN
from custom_components.ha_network_map.diagnostics import async_get_config_entry_diagnostics
from custom_components.ha_network_map.notifications import NOTIFICATION_ID
from custom_components.ha_network_map.scan_history import build_snapshot

NEW_DEVICE = "binary_sensor.network_map_new_device_detected"
KNOWN, HISTORY, NOTIFICATIONS = (f"{DOMAIN}.{name}" for name in ("known_devices", "scan_history", "notifications"))


@pytest.fixture
def events(hass):
    seen = []
    hass.bus.async_listen("ha_network_map_new_device", lambda event: seen.append(event.data["count"]))
    return seen


def _history(hass: HomeAssistant) -> Path:
    return Path(hass.config.path(".storage", HISTORY))


def _envelope(key: str, data: dict, version: int = 1) -> dict:
    return {"version": version, "minor_version": 1, "key": key, "data": data}


async def _setup(hass: HomeAssistant) -> MockConfigEntry:
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "lovelace", {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, unique_id=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def _stop(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()


async def _start(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


def _add(hass: HomeAssistant, name: str, index: int) -> str:
    source = MockConfigEntry(domain="synthetic_source")
    source.add_to_hass(hass)
    return dr.async_get(hass).async_get_or_create(
        config_entry_id=source.entry_id, identifiers={("synthetic_source", name)},
        connections={(dr.CONNECTION_NETWORK_MAC, f"02:00:00:00:00:{index:02x}")},
        name=name, configuration_url=f"http://192.168.1.{index}/",
    ).id


def _away(hass: HomeAssistant, device_id: str) -> None:
    """The device has no address, so scans do not list it."""
    dr.async_get(hass).async_update_device(device_id, configuration_url=None)


def _home(hass: HomeAssistant, device_id: str, index: int) -> None:
    dr.async_get(hass).async_update_device(device_id, configuration_url=f"http://192.168.1.{index}/")


async def _scan(hass: HomeAssistant, times: int = 1, port: int = 80) -> None:
    scanner = hass.data[DOMAIN][DATA_SCANNER]

    async def probe(ip, port, timeout):
        return "refused"

    scanner._tcp_status = probe
    for _ in range(times):
        await scanner.scan(ports=[port])
    await hass.async_block_till_done()


def _notified(hass: HomeAssistant) -> bool:
    return NOTIFICATION_ID in persistent_notification._async_get_or_create_notifications(hass)


async def _phone_leaves_for_31_scans(hass: HomeAssistant) -> tuple[MockConfigEntry, str]:
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    phone = _add(hass, "Phone", 2)
    await _scan(hass)
    _away(hass, phone)
    await _scan(hass, 31)
    saved = json.loads(_history(hass).read_text())["data"]["snapshots"]
    assert len(saved) == 30 and phone not in json.dumps(saved)
    return entry, phone


async def test_a_device_missing_from_all_saved_scans_is_not_new_after_a_restart(hass, hass_storage, events) -> None:
    entry, phone = await _phone_leaves_for_31_scans(hass)
    await _stop(hass, entry)
    await _start(hass, entry)
    _home(hass, phone, 2)
    await _scan(hass)
    assert events == [] and not _notified(hass)
    assert hass.states.get(NEW_DEVICE).state == "off"
    # The result stays the same after one more restart, not replayed from 30 scans.
    await _stop(hass, entry)
    await _start(hass, entry)
    state = hass.states.get(NEW_DEVICE)
    assert (state.state, state.attributes["detection"]) == ("off", "compared")
    # A device never seen before is still reported.
    _add(hass, "Television", 3)
    await _scan(hass)
    assert events == [1] and _notified(hass)


async def test_other_scan_settings_do_not_forget_a_device_that_is_away(hass, hass_storage, events) -> None:
    await _setup(hass)
    _add(hass, "Router", 1)
    phone = _add(hass, "Phone", 2)
    await _scan(hass)
    _away(hass, phone)
    await _scan(hass, port=443)
    assert hass.states.get(NEW_DEVICE).attributes["detection"] == "baseline"
    _home(hass, phone, 2)
    await _scan(hass, port=443)
    assert events == [] and not _notified(hass)


@pytest.mark.parametrize("source", ["registry", "notifications"])
async def test_upgrade_from_543_announces_nothing_already_known(hass, hass_storage, events, source) -> None:
    entry, phone = await _phone_leaves_for_31_scans(hass)
    await _stop(hass, entry)
    # What 5.4.3 leaves behind: no known-devices file.
    hass_storage.pop(KNOWN, None)
    if source == "notifications":
        # Announced earlier, and registered again since then.
        saved = json.loads(_history(hass).read_text())["data"]
        started = time.time() - 86400
        shifted = [build_snapshot(
            [{**row} for row in scan["records"]], started=started + n, finished=started + n + .5,
            ports=(80,), timeout=.7, max_concurrent=16, include_public_ips=False,
            discovered=len(scan["records"]), eligible=len(scan["records"]), skipped={}, reasons=[],
        ) for n, scan in enumerate(reversed(saved["snapshots"]))]
        _history(hass).write_text(json.dumps(_envelope(HISTORY, {"schema": 2, "snapshots": shifted[::-1]})))
        hass_storage[NOTIFICATIONS] = _envelope(NOTIFICATIONS, {"pending": [], "notified": [f"device:{phone}"]})
    await _start(hass, entry)
    assert hass_storage[KNOWN]["data"]["schema"] == 1
    _home(hass, phone, 2)
    await _scan(hass)
    assert events == [] and not _notified(hass)
    _add(hass, "Television", 3)
    await _scan(hass)
    assert events == [1] and _notified(hass)


async def test_expired_or_cleared_scans_keep_known_devices_and_detection(hass, hass_storage, events) -> None:
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    phone = _add(hass, "Phone", 2)
    await _scan(hass)
    since = hass.states.get(NEW_DEVICE).attributes["baseline_since"]
    _away(hass, phone)
    await _stop(hass, entry)
    _history(hass).unlink()
    await _start(hass, entry)
    # No saved scan: the entities say so, the starting point is still there.
    state = hass.states.get(NEW_DEVICE)
    assert (state.state, state.attributes["detection"]) == ("unknown", "not_scanned")
    assert state.attributes["baseline_since"] == since
    _home(hass, phone, 2)
    _add(hass, "Television", 3)
    await _scan(hass)
    # Only the television is new; the next scan is not a silent new start.
    assert events == [1]
    assert hass.states.get(NEW_DEVICE).attributes["detection"] == "compared"


async def test_going_back_to_543_and_updating_again_catches_up(hass, hass_storage, events) -> None:
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    await _scan(hass)
    before = deepcopy(hass_storage[KNOWN])
    television = _add(hass, "Television", 3)
    await _scan(hass)
    assert events == [1]
    await _stop(hass, entry)
    # 5.4.3 saved the second scan and did not touch the known-devices file.
    hass_storage[KNOWN] = before
    await _start(hass, entry)
    state = hass.states.get(NEW_DEVICE)
    assert (state.state, state.attributes["new_devices"]) == ("on", 1)
    assert f"device:{television}" in hass_storage[KNOWN]["data"]["identities"]
    await _scan(hass)
    assert events == [1]


async def test_removing_the_integration_deletes_the_file(hass, hass_storage) -> None:
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    await _scan(hass)
    assert KNOWN in hass_storage
    scanner = hass.data[DOMAIN][DATA_SCANNER]
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert KNOWN not in hass_storage
    # A late save from the unloaded integration does not bring it back.
    assert scanner._known.baseline is not None
    await scanner._known.async_save()
    assert KNOWN not in hass_storage


async def test_above_the_limit_the_longest_unseen_devices_are_forgotten(hass, hass_storage, monkeypatch, events) -> None:
    from custom_components.ha_network_map import known_devices

    monkeypatch.setattr(known_devices, "MAX_KNOWN_DEVICES", 2)
    await _setup(hass)
    router = _add(hass, "Router", 1)
    phone = _add(hass, "Phone", 2)
    await _scan(hass)
    _away(hass, phone)
    await _scan(hass)
    television = _add(hass, "Television", 3)
    await _scan(hass)
    assert set(hass_storage[KNOWN]["data"]["identities"]) == {f"device:{router}", f"device:{television}"}
    _home(hass, phone, 2)
    await _scan(hass)
    # The television, then the forgotten phone.
    assert events == [1, 1]


@pytest.mark.parametrize(("data", "version"), [({"schema": 2, "future": True}, 1), ({"schema": 1}, 9)])
async def test_a_file_from_a_newer_version_is_left_alone(hass, hass_storage, data, version) -> None:
    hass_storage[KNOWN] = raw = _envelope(KNOWN, data, version)
    raw = deepcopy(raw)
    await _setup(hass)
    _add(hass, "Router", 1)
    await _scan(hass, 2)
    assert hass_storage[KNOWN] == raw
    assert hass.states.get(NEW_DEVICE).attributes["detection"] == "compared"


async def test_a_damaged_file_is_rebuilt_from_the_saved_scans(hass, hass_storage, events) -> None:
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    await _scan(hass)
    await _stop(hass, entry)
    hass_storage[KNOWN] = _envelope(KNOWN, {"schema": 1, "identities": [7, None, "x"], "policy": {"ports": 80}, "last_scan": []})
    await _start(hass, entry)
    await _scan(hass)
    assert events == []
    assert len(hass_storage[KNOWN]["data"]["identities"]) == 1


async def test_the_file_holds_no_names_or_ip_addresses_and_nothing_is_logged(hass, hass_storage, caplog) -> None:
    caplog.set_level(logging.DEBUG, logger="custom_components.ha_network_map")
    await _setup(hass)
    router = _add(hass, "Router", 1)
    await _scan(hass)
    text = json.dumps(hass_storage[KNOWN])
    assert router in text and "Router" not in text and "192.168." not in text
    store = hass.data[DOMAIN][DATA_SCANNER]._known._store
    assert store._private is True, "readable only by Home Assistant's user"
    own = "\n".join(r.getMessage() for r in caplog.records if r.name.startswith("custom_components.ha_network_map"))
    assert router not in own and "02:00:00" not in own and "192.168." not in own


@pytest.mark.parametrize("raw", [
    b"{broken", b"", b"[]", b"\xff\xfe",
    json.dumps(_envelope(KNOWN, [])).encode(),
    json.dumps(_envelope(KNOWN, {"identities": []})).encode(),
    json.dumps(_envelope(KNOWN, {"schema": 1, "identities": "x", "policy": 1, "last_scan": {}})).encode(),
], ids=["cut", "empty", "list", "binary", "data-list", "no-schema", "wrong-types"])
async def test_a_damaged_file_on_disk_forgets_nothing_and_is_replaced(hass, real_known_devices, events, caplog, raw) -> None:
    entry, phone = await _phone_leaves_for_31_scans(hass)
    await _stop(hass, entry)
    file = Path(hass.config.path(".storage", KNOWN))
    assert phone in file.read_text()
    file.write_bytes(raw)
    await _start(hass, entry)
    assert f"device:{phone}" in json.loads(file.read_text())["data"]["identities"]
    assert phone not in caplog.text
    _home(hass, phone, 2)
    await _scan(hass)
    assert events == []
    _add(hass, "Television", 3)
    await _scan(hass)
    assert events == [1]
    assert await hass.config_entries.async_remove(entry.entry_id)
    assert not file.exists()


async def test_a_partly_damaged_file_keeps_what_can_be_read(hass, hass_storage, events) -> None:
    entry, phone = await _phone_leaves_for_31_scans(hass)
    await _stop(hass, entry)
    # Only this file still knows a device without a registry entry.
    data = hass_storage[KNOWN]["data"]
    data["identities"] = [7, "mac:02:00:00:00:00:09", "x"]
    data["last_scan"] = "?"
    await _start(hass, entry)
    assert {f"device:{phone}", "mac:02:00:00:00:00:09"} <= set(hass_storage[KNOWN]["data"]["identities"])
    hass.states.async_set("device_tracker.old", "home", {"ip": "192.168.1.9", "mac": "02:00:00:00:00:09"})
    _home(hass, phone, 2)
    await _scan(hass)
    assert events == []


async def test_a_scan_finished_while_home_assistant_stops_is_remembered(hass, hass_storage, events) -> None:
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    await _scan(hass)
    television = _add(hass, "Television", 3)
    hass.set_state(CoreState.stopping)
    await _scan(hass)
    assert events == [1]
    hass.set_state(CoreState.final_write)
    hass.bus.async_fire(EVENT_HOMEASSISTANT_FINAL_WRITE)
    await hass.async_block_till_done()
    assert f"device:{television}" in hass_storage[KNOWN]["data"]["identities"]
    hass.set_state(CoreState.running)
    await _stop(hass, entry)
    await _start(hass, entry)
    # Scan history does not save while stopping; the sensor still knows the result.
    assert hass.states.get(NEW_DEVICE).state == "on"
    await _scan(hass)
    assert events == [1]
    assert hass.states.get(NEW_DEVICE).state == "off"


async def test_a_scan_cut_off_by_a_reload_reports_a_new_device_once(hass, hass_storage, events) -> None:
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    await _scan(hass)
    television = _add(hass, "Television", 3)
    scanner = hass.data[DOMAIN][DATA_SCANNER]
    started, release = asyncio.Event(), asyncio.Event()

    async def slow(ip, port, timeout):
        started.set()
        await release.wait()
        return "refused"

    scanner._tcp_status = slow
    running = hass.async_create_task(scanner.scan(ports=[80]))
    await started.wait()
    await _stop_while_scanning(hass, entry)
    await _start_while_scanning(hass, entry)
    release.set()
    await running
    await hass.async_block_till_done()
    # The old run changed nothing: not the file, not an event.
    assert f"device:{television}" not in hass_storage[KNOWN]["data"]["identities"]
    assert events == []
    await _scan(hass)
    assert events == [1] and _notified(hass)


async def _stop_while_scanning(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    assert await hass.config_entries.async_unload(entry.entry_id)


async def _start_while_scanning(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    assert await hass.config_entries.async_setup(entry.entry_id)


async def test_a_scan_saved_just_before_an_unload_is_caught_up(hass, hass_storage, events) -> None:
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    await _scan(hass)
    television = _add(hass, "Television", 3)
    scanner = hass.data[DOMAIN][DATA_SCANNER]
    append = scanner._history.async_append

    async def append_then_unload(snapshot):
        result = await append(snapshot)
        await _stop_while_scanning(hass, entry)
        return result

    scanner._history.async_append = append_then_unload
    await _scan(hass)
    assert events == [1]
    assert f"device:{television}" not in hass_storage[KNOWN]["data"]["identities"]
    await _start(hass, entry)
    assert f"device:{television}" in hass_storage[KNOWN]["data"]["identities"]
    assert hass.states.get(NEW_DEVICE).state == "on"
    await _scan(hass)
    assert events == [1]


async def test_changed_options_and_a_reload_keep_known_devices(hass, hass_storage, events) -> None:
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    phone = _add(hass, "Phone", 2)
    await _scan(hass)
    _away(hass, phone)
    before = deepcopy(hass_storage[KNOWN]["data"])
    hass.config_entries.async_update_entry(entry, options={CONF_REFRESH_INTERVAL: 60})
    await hass.async_block_till_done()
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert hass_storage[KNOWN]["data"] == before
    _home(hass, phone, 2)
    await _scan(hass)
    assert events == [] and hass.states.get(NEW_DEVICE).attributes["detection"] == "compared"


async def test_upgrade_knows_a_tracked_phone_without_a_mac(hass, hass_storage, events) -> None:
    """A tracker's registry device often has neither a MAC connection nor an address."""
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    source = MockConfigEntry(domain="synthetic_source")
    source.add_to_hass(hass)
    phone = dr.async_get(hass).async_get_or_create(
        config_entry_id=source.entry_id, identifiers={("synthetic_source", "phone")}, name="Phone")
    tracker = er.async_get(hass).async_get_or_create(
        "device_tracker", "synthetic_source", "phone", device_id=phone.id, config_entry=source).entity_id
    await _scan(hass)
    await _stop(hass, entry)
    hass_storage.pop(KNOWN)
    await _start(hass, entry)
    hass.states.async_set(tracker, "home", {"ip": "192.168.1.2"})
    await _scan(hass)
    assert events == []


async def test_a_mac_address_stays_in_the_private_file(hass, hass_storage, caplog, monkeypatch) -> None:
    caplog.set_level(logging.DEBUG, logger="custom_components.ha_network_map")
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    await _scan(hass)
    mac = "02:00:00:00:00:09"
    # Known from a tracker only, so its identity is the address itself.
    hass.states.async_set("device_tracker.guest", "home", {"ip": "192.168.1.9", "mac": mac})
    await _scan(hass)
    assert f"mac:{mac}" in hass_storage[KNOWN]["data"]["identities"]

    async def disk_error(*_args):
        raise OSError(mac)

    known = hass.data[DOMAIN][DATA_SCANNER]._known
    monkeypatch.setattr(known._store, "async_save", disk_error)
    await _scan(hass)
    assert "Known devices could not be saved" in caplog.text
    own_states = [s.as_dict() for s in hass.states.async_all() if "network_map" in s.entity_id]
    shown = json.dumps([own_states, await async_get_config_entry_diagnostics(hass, entry)], default=str)
    await _stop(hass, entry)
    hass_storage[KNOWN]["data"]["last_scan"] = "?"
    await _start(hass, entry)
    own = "\n".join(r.getMessage() + (r.exc_text or "") for r in caplog.records
                    if r.name.startswith("custom_components.ha_network_map"))
    assert "damaged" in own
    for text in (shown, own):
        assert mac not in text and "192.168." not in text and "device:" not in text


# ---------------------------------------------------------------- state table
#
# Every state of the file, with and without saved scans. In each row: a device
# seen before, one that never answered, one away for more than 30 scans and one
# known only by its MAC address are not new; a really new one is.

GUEST_MAC = "02:00:00:00:00:09"
FILE_STATES = {
    "healthy": lambda d: None,
    "identities-null": lambda d: d.update(identities=None),
    "identities-missing": lambda d: d.pop("identities"),
    "identities-garbage": lambda d: d.update(identities=[7] * len(d["identities"])),
    "identities-one-bad": lambda d: d.update(identities=[7, *d["identities"][1:]]),
    "identities-cut": lambda d: d.update(identities=d["identities"][1:]),
    "identities-empty": lambda d: d.update(identities=[]),
    "identities-empty-no-count": lambda d: (d.update(identities=[]), d.pop("identity_count")),
    "policy-null": lambda d: d.update(policy=None),
    "policy-missing": lambda d: d.pop("policy"),
    "policy-ports": lambda d: d["policy"].update(ports=[[80], {"a": 1}]),
    "policy-timeout": lambda d: d["policy"].update(timeout=[1]),
    "policy-range": lambda d: d["policy"].update(max_concurrent=65),
    "last-scan-garbage": lambda d: d.update(last_scan="?"),
    "last-scan-missing": lambda d: d.pop("last_scan"),
    "since-garbage": lambda d: d.update(baseline_since=[1]),
    "schema": lambda d: d.pop("schema"),
    "everything": lambda d: d.clear(),
}
# The list of devices is complete, so nothing has to be taken as known.
DEVICES_KEPT = {"healthy", "since-garbage", "schema"} | {
    name for name in FILE_STATES if name.startswith(("policy", "last-scan"))}


async def _scan_silent(hass: HomeAssistant, *silent: int, times: int = 1) -> None:
    async def probe(ip, port, timeout):
        return "down" if int(ip.rsplit(".", 1)[1]) in silent else "refused"

    scanner = hass.data[DOMAIN][DATA_SCANNER]
    scanner._tcp_status = probe
    for _ in range(times):
        await scanner.scan(ports=[80])
    await hass.async_block_till_done()


def _message(hass: HomeAssistant) -> str:
    note = persistent_notification._async_get_or_create_notifications(hass).get(NOTIFICATION_ID)
    return note["message"] if note else ""


async def _known_home(hass: HomeAssistant) -> tuple[MockConfigEntry, str]:
    """Router seen, sleeper never answered, phone away for 31 scans, guest without a registry entry."""
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    phone = _add(hass, "Phone", 2)
    _add(hass, "Sleeper", 4)
    hass.states.async_set("device_tracker.guest", "home", {"ip": "192.168.1.9", "mac": GUEST_MAC})
    await _scan_silent(hass, 4)
    _away(hass, phone)
    await _scan_silent(hass, 4, times=31)
    return entry, phone


@pytest.mark.parametrize("scans", [True, False], ids=["scans", "no-scans"])
@pytest.mark.parametrize("state", ["absent", *FILE_STATES])
async def test_state_table_only_a_really_new_device_is_reported(hass, hass_storage, events, state, scans) -> None:
    if state == "identities-empty-no-count" and not scans:
        pytest.skip("nothing left says that the list was not empty")
    entry, phone = await _known_home(hass)
    await _stop(hass, entry)
    if state == "absent":
        hass_storage.pop(KNOWN)
    else:
        FILE_STATES[state](hass_storage[KNOWN]["data"])
    if not scans:
        _history(hass).unlink()
    await _start(hass, entry)
    assert events == [] and not _notified(hass)
    # The rebuilt file is complete: one more restart changes nothing.
    await _stop(hass, entry)
    await _start(hass, entry)
    _home(hass, phone, 2)
    if state == "absent" and not scans:
        # Nothing at all is left, like a new installation: this scan is the start.
        await _scan(hass)
        assert events == []
    _add(hass, "Television", 3)
    await _scan(hass)
    assert events == [1]
    message = _message(hass)
    assert "Television" in message
    assert not any(name in message for name in ("Router", "Phone", "Sleeper", "guest"))
    await _scan(hass, 2)
    await _stop(hass, entry)
    await _start(hass, entry)
    await _scan(hass)
    assert events == [1]


@pytest.mark.parametrize(("state", "scans"), [
    *((state, True) for state in ("absent", *FILE_STATES)),
    *((state, False) for state in sorted(DEVICES_KEPT)),
])
async def test_state_table_a_new_device_that_was_silent_is_reported_once_it_answers(
        hass, hass_storage, events, state, scans) -> None:
    entry, phone = await _known_home(hass)
    _add(hass, "Television", 3)
    await _scan_silent(hass, 3, 4)
    await _stop(hass, entry)
    if state == "absent":
        hass_storage.pop(KNOWN)
    else:
        FILE_STATES[state](hass_storage[KNOWN]["data"])
    if not scans:
        _history(hass).unlink()
    await _start(hass, entry)
    _home(hass, phone, 2)
    await _scan(hass)
    assert events == [1] and "Television" in _message(hass)


@pytest.mark.parametrize("state", sorted(DEVICES_KEPT))
async def test_lost_settings_still_report_a_new_device_known_only_by_mac(hass, hass_storage, events, state) -> None:
    entry, _phone = await _known_home(hass)
    await _stop(hass, entry)
    FILE_STATES[state](hass_storage[KNOWN]["data"])
    _history(hass).unlink()
    await _start(hass, entry)
    hass.states.async_set("device_tracker.other", "home", {"ip": "192.168.1.8", "mac": "02:00:00:00:00:08"})
    await _scan(hass)
    assert events == [1]


async def test_an_empty_list_after_a_scan_of_an_empty_home_is_not_damage(hass, hass_storage, events, caplog) -> None:
    entry = await _setup(hass)
    await _scan(hass)
    assert hass_storage[KNOWN]["data"]["identities"] == []
    hass_storage[KNOWN]["data"].pop("identity_count")
    await _stop(hass, entry)
    await _start(hass, entry)
    assert "damaged" not in caplog.text
    _add(hass, "Router", 1)
    await _scan(hass)
    assert events == [1]


async def test_a_rebuilt_file_keeps_what_the_last_scan_proved(hass, hass_storage, events) -> None:
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    await _scan(hass)
    _add(hass, "Television", 3)
    await _scan(hass)
    before = hass.states.get(NEW_DEVICE)
    assert before.state == "on"
    await _stop(hass, entry)
    hass_storage[KNOWN]["data"]["identities"] = None
    await _start(hass, entry)
    after = hass.states.get(NEW_DEVICE)
    assert (after.state, after.attributes) == (before.state, before.attributes)
    assert events == [1]


@pytest.mark.parametrize("running", [True, False], ids=["reload", "start"])
async def test_a_device_found_just_before_an_unload_is_announced_at_the_next_start(
        hass, hass_storage, events, running) -> None:
    calls = []
    entry = await _setup(hass)
    hass.config_entries.async_update_entry(entry, options={"notify_services": ["mobile_app_phone"]})
    _add(hass, "Router", 1)
    await _scan(hass)
    _add(hass, "Television", 3)
    append = hass.data[DOMAIN][DATA_SCANNER]._history.async_append

    async def append_then_unload(snapshot):
        result = await append(snapshot)
        await _stop_while_scanning(hass, entry)
        return result

    hass.data[DOMAIN][DATA_SCANNER]._history.async_append = append_then_unload
    await _scan(hass)
    assert events == [1] and not _notified(hass)
    if not running:
        hass.set_state(CoreState.not_running)
    else:
        hass.services.async_register("notify", "mobile_app_phone", lambda call: calls.append(call.data["message"]))
    await _start(hass, entry)
    assert "Television" in _message(hass) and "Router" not in _message(hass)
    if not running:
        # The phone service loads later than Network Map.
        assert calls == []
        hass.services.async_register("notify", "mobile_app_phone", lambda call: calls.append(call.data["message"]))
        await hass.async_start()
        await hass.async_block_till_done()
    assert len(calls) == 1 and "Television" in calls[0]
    # Checked by the user: an ordinary restart or another scan does not repeat it.
    persistent_notification.async_dismiss(hass, NOTIFICATION_ID)
    await hass.async_block_till_done()
    await _stop(hass, entry)
    await _start(hass, entry)
    await _scan(hass)
    assert len(calls) == 1 and not _notified(hass) and events == [1]


@pytest.mark.parametrize("damage", [False, True], ids=["upgrade", "damaged"])
async def test_an_upgrade_or_a_rebuild_announces_nothing(hass, hass_storage, events, damage) -> None:
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    await _scan(hass)
    _add(hass, "Television", 3)
    await _scan(hass)
    persistent_notification.async_dismiss(hass, NOTIFICATION_ID)
    await hass.async_block_till_done()
    await _stop(hass, entry)
    # The announcement memory does not hold the television, only the saved scans do.
    hass_storage[NOTIFICATIONS]["data"] = {"pending": [], "notified": []}
    if damage:
        hass_storage[KNOWN]["data"].update(identities=None, last_scan=None)
    else:
        hass_storage.pop(KNOWN)
    await _start(hass, entry)
    await _scan(hass)
    assert not _notified(hass) and events == [1]


async def test_more_than_30_scans_on_543_do_not_report_an_announced_device_again(hass, hass_storage, events) -> None:
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    await _scan(hass)
    before = deepcopy(hass_storage[KNOWN])
    television = _add(hass, "Television", 3)
    await _scan(hass)
    _away(hass, television)
    await _scan(hass, 31)
    await _stop(hass, entry)
    hass_storage[KNOWN] = before
    await _start(hass, entry)
    _home(hass, television, 3)
    await _scan(hass)
    assert events == [1]
    assert hass.states.get(NEW_DEVICE).state == "off"


async def test_a_start_cut_off_before_the_seed_is_repeated(hass, hass_storage, events, monkeypatch) -> None:
    from custom_components.ha_network_map.known_devices import KnownDevices

    entry, phone = await _phone_leaves_for_31_scans(hass)
    await _stop(hass, entry)
    hass_storage.pop(KNOWN)

    def crash(self, identities):
        raise RuntimeError("cut off")

    with monkeypatch.context() as patched:
        patched.setattr(KnownDevices, "seed", crash)
        assert not await hass.config_entries.async_setup(entry.entry_id)
    assert KNOWN not in hass_storage
    saves = []
    save = KnownDevices.async_save

    async def counted(self):
        saves.append(1)
        await save(self)

    monkeypatch.setattr(KnownDevices, "async_save", counted)
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert saves == [1]
    _home(hass, phone, 2)
    await _scan(hass)
    assert events == [] and not _notified(hass)


@pytest.mark.parametrize("restarts", [1, 2, 3])
async def test_a_device_silent_before_an_upgrade_is_reported_once_it_answers(
        hass, hass_storage, events, restarts) -> None:
    """From 5.4.2: the announcement memory starts with every device in the saved scans."""
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    await _scan(hass)
    _add(hass, "Television", 3)
    await _scan_silent(hass, 3)
    await _stop(hass, entry)
    hass_storage.pop(KNOWN)
    hass_storage.pop(NOTIFICATIONS)
    for _ in range(restarts):
        await _start(hass, entry)
        await _stop(hass, entry)
    await _start(hass, entry)
    await _scan(hass)
    assert events == [1] and hass.states.get(NEW_DEVICE).state == "on"


async def test_more_than_30_silent_scans_on_543_do_not_report_an_announced_device_again(
        hass, hass_storage, events) -> None:
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    await _scan(hass)
    before = deepcopy(hass_storage[KNOWN])
    _add(hass, "Television", 3)
    await _scan(hass)
    # Still listed, only switched off.
    await _scan_silent(hass, 3, times=31)
    await _stop(hass, entry)
    hass_storage[KNOWN] = before
    await _start(hass, entry)
    await _stop(hass, entry)
    await _start(hass, entry)
    await _scan(hass)
    assert events == [1]


async def test_upgrade_from_543_does_not_repeat_an_announced_device_listed_silent(
        hass, hass_storage, events) -> None:
    """Announced, away for all saved scans, then listed once without an answer."""
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    await _scan(hass)
    television = _add(hass, "Television", 3)
    await _scan(hass)
    assert events == [1]
    _away(hass, television)
    await _scan(hass, 31)
    _home(hass, television, 3)
    await _scan_silent(hass, 3)
    await _stop(hass, entry)
    hass_storage.pop(KNOWN)
    await _start(hass, entry)
    await _scan(hass)
    assert events == [1] and hass.states.get(NEW_DEVICE).state == "off"


async def test_upgrade_with_only_partial_scans_knows_every_listed_device(hass, hass_storage, events) -> None:
    entry = await _setup(hass)
    _add(hass, "Router", 1)
    phone = _add(hass, "Phone", 2)
    # A device without a stable identity makes every scan partial.
    hass.states.async_set("device_tracker.nomac", "home", {"ip": "192.168.1.77"})
    await _scan(hass, 31)
    assert hass.states.get(NEW_DEVICE).attributes["detection"] == "partial"
    await _stop(hass, entry)
    hass_storage.pop(KNOWN, None)
    await _start(hass, entry)
    hass.states.async_remove("device_tracker.nomac")
    _away(hass, phone)
    await _scan(hass)
    _home(hass, phone, 2)
    await _scan(hass)
    assert events == [] and not _notified(hass)
    _add(hass, "Television", 3)
    await _scan(hass)
    assert events == [1] and _notified(hass)


@pytest.mark.parametrize("raw", [b"{broken", b"", b"{}", None], ids=["cut", "empty", "empty-object", "gone"])
async def test_an_unreadable_file_without_scans_or_announcements_knows_the_registry(
        hass, real_known_devices, hass_storage, events, raw) -> None:
    entry, phone = await _known_home(hass)
    await _stop(hass, entry)
    assert hass_storage[NOTIFICATIONS]["data"]["notified"] == []
    _history(hass).unlink()
    file = Path(hass.config.path(".storage", KNOWN))
    file.unlink() if raw is None else file.write_bytes(raw)
    await _start(hass, entry)
    if raw is None:
        # Nothing shows that there was a file: the next scan is a new start.
        await _scan(hass)
    _home(hass, phone, 2)
    _add(hass, "Television", 3)
    await _scan(hass)
    assert events == [1]
    assert "Television" in _message(hass) and "Phone" not in _message(hass)


async def test_a_new_installation_starts_with_its_first_full_scan(hass, real_known_devices, events) -> None:
    _add(hass, "Router", 1)
    phone = _add(hass, "Phone", 2)
    _away(hass, phone)
    entry = await _setup(hass)
    known = hass.data[DOMAIN][DATA_SCANNER]._known
    assert known.baseline is None and not Path(hass.config.path(".storage", KNOWN)).exists()
    _add(hass, "Speaker", 5)
    await _scan(hass)
    assert events == [] and not _notified(hass)
    assert hass.states.get(NEW_DEVICE).attributes["detection"] == "baseline"
    _add(hass, "Television", 3)
    await _scan(hass)
    assert events == [1] and "Television" in _message(hass)
    await _stop(hass, entry)


@pytest.mark.parametrize("cut", ["setup-fails", "unloaded-before-start", "both"])
async def test_a_phone_message_survives_a_start_that_did_not_finish(
        hass, hass_storage, events, monkeypatch, cut) -> None:
    import custom_components.ha_network_map as integration

    calls = []
    hass.services.async_register("notify", "mobile_app_phone", lambda call: calls.append(call.data["message"]))
    entry = await _setup(hass)
    hass.config_entries.async_update_entry(entry, options={"notify_services": ["mobile_app_phone"]})
    _add(hass, "Router", 1)
    await _scan(hass)
    _add(hass, "Television", 3)
    history = hass.data[DOMAIN][DATA_SCANNER]._history
    append = history.async_append

    async def append_then_unload(snapshot):
        result = await append(snapshot)
        await _stop_while_scanning(hass, entry)
        return result

    history.async_append = append_then_unload
    await _scan(hass)
    shown = []
    create = persistent_notification.async_create

    def count(hass, message, *args, **kwargs):
        shown.append(message)
        create(hass, message, *args, **kwargs)

    monkeypatch.setattr(persistent_notification, "async_create", count)
    if cut != "setup-fails":
        hass.set_state(CoreState.not_running)
        await _start(hass, entry)
        await _stop(hass, entry)
        hass.set_state(CoreState.running)
    if cut != "unloaded-before-start":
        async def broken(*_args, **_kwargs):
            raise RuntimeError("setup failed")

        with monkeypatch.context() as patched:
            patched.setattr(integration, "async_register_panel", broken)
            assert not await hass.config_entries.async_setup(entry.entry_id)
            await hass.async_block_till_done()
    assert calls == []
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert len(calls) == 1 and "Television" in calls[0]
    # One notification in Home Assistant: the same one, shown again, never two devices.
    assert set(shown) == {_message(hass)} and _message(hass).count("Television") == 1
    notes = persistent_notification._async_get_or_create_notifications(hass)
    assert [note for note in notes if note.startswith(DOMAIN)] == [NOTIFICATION_ID]
    await _stop(hass, entry)
    await _start(hass, entry)
    await _scan(hass)
    assert len(calls) == 1 and events == [1]


async def test_a_waiting_phone_message_is_dropped_when_notifications_are_switched_off(hass, hass_storage) -> None:
    calls = []
    hass.services.async_register("notify", "mobile_app_phone", lambda call: calls.append(call.data["message"]))
    entry = await _setup(hass)
    await _stop(hass, entry)
    item = {"id": "device:x", "name": "Television", "vendor": None, "ip": "192.168.1.3", "found_at": 1.0}
    hass_storage[NOTIFICATIONS]["data"].update(notified=["device:x"], phones_waiting=[item])
    hass.config_entries.async_update_entry(
        entry, options={"notify_new_devices": False, "notify_services": ["mobile_app_phone"]})
    await _start(hass, entry)
    assert calls == [] and hass_storage[NOTIFICATIONS]["data"]["phones_waiting"] == []
