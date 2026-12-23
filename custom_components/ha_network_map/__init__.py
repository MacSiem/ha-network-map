"""Network Map integration entry points.

Wires the :class:`NetworkScanner` and WebSocket handlers into Home
Assistant, registers the bundled Lovelace card as a frontend resource,
and exposes a ``ha_network_map.scan`` service so users can rescan from
HA's automation engine just as easily as from the card UI. The service is
registered once by ``async_setup`` and stays while the entry is unloaded.
"""

from __future__ import annotations

import asyncio
import inspect
import logging
from collections.abc import Callable
from functools import partial
from typing import Any

import voluptuous as vol

from homeassistant.components import frontend as ha_frontend
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.service import async_register_admin_service
from homeassistant.helpers.start import async_at_started

from .const import (
    CONF_REFRESH_INTERVAL,
    DATA_FRONTEND_REGISTERED,
    DATA_HIDDEN,
    DATA_KNOWN,
    DATA_NOTIFIER,
    DATA_PANEL_REGISTERED,
    DATA_REFRESH_INTERVAL,
    DATA_SCANNER,
    DEFAULT_REFRESH_INTERVAL_SECONDS,
    DOMAIN,
    MAX_REFRESH_INTERVAL_SECONDS,
    MIN_REFRESH_INTERVAL_SECONDS,
    PANEL_URL_PATH,
)
from .frontend import (
    async_discard_card, async_discard_panel,
    async_register_card, async_register_panel, async_register_static,
    async_unregister_card, async_unregister_panel,
)
from .hidden_devices import HiddenDevices
from .known_devices import KnownDevices, async_remove_known_devices
from .notifications import NewDeviceNotifier, notification_settings
from .repairs import async_delete_scan_issues, async_update_scan_issues
from .scanner import NetworkScanner, network_devices_registered_before
from .scan_history_store import ScanHistory
from .websocket_api import SCAN_FIELDS, async_register_commands

_LOGGER = logging.getLogger(__name__)
DATA_LIFECYCLE_LOCK = "ha_network_map_lifecycle_lock"
DATA_FRONTEND_CLEANUP_PENDING = "_frontend_cleanup_pending"
PLATFORMS = ["sensor", "binary_sensor", "button"]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
# hass.data keys one entry setup writes; a failed setup puts them back.
_SETUP_KEYS = (
    "scan_history", DATA_KNOWN, DATA_HIDDEN, DATA_REFRESH_INTERVAL, DATA_SCANNER, DATA_NOTIFIER,
    DATA_PANEL_REGISTERED, DATA_FRONTEND_REGISTERED, DATA_FRONTEND_CLEANUP_PENDING,
)


def refresh_interval_from_options(options) -> int:
    """Validated card re-read interval; invalid stored values fall back to the default."""
    value = (options or {}).get(CONF_REFRESH_INTERVAL, DEFAULT_REFRESH_INTERVAL_SECONDS)
    if type(value) is float and value.is_integer():
        value = int(value)
    if type(value) is not int or not MIN_REFRESH_INTERVAL_SECONDS <= value <= MAX_REFRESH_INTERVAL_SECONDS:
        return DEFAULT_REFRESH_INTERVAL_SECONDS
    return value


async def _async_options_updated(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Apply changed options in place; open cards pick them up on their next read."""
    bucket = hass.data.setdefault(DOMAIN, {})
    bucket[DATA_REFRESH_INTERVAL] = refresh_interval_from_options(entry.options)
    if (notifier := bucket.get(DATA_NOTIFIER)) is not None:
        await notifier.async_settings_changed()


def _lifecycle_lock(hass: HomeAssistant) -> asyncio.Lock:
    if DATA_LIFECYCLE_LOCK not in hass.data:
        hass.data[DATA_LIFECYCLE_LOCK] = asyncio.Lock()
    return hass.data[DATA_LIFECYCLE_LOCK]


async def async_setup(hass: HomeAssistant, config: dict[str, Any]) -> bool:
    """Register services and WebSocket commands, independently of any config entry."""

    async def _handle_scan(call: ServiceCall) -> None:
        """Service callback — trigger a server-side scan."""
        scanner: NetworkScanner | None = hass.data.get(DOMAIN, {}).get(DATA_SCANNER)
        if scanner is None:
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="entry_not_loaded")
        await scanner.scan(
            ports=call.data.get("ports"),
            timeout=call.data.get("timeout", 0.7),
            max_concurrent=call.data.get("max_concurrent", 16),
            include_public_ips=call.data.get("include_public_ips", False),
        )

    async_register_admin_service(hass, DOMAIN, "scan", _handle_scan, schema=vol.Schema(SCAN_FIELDS))
    async_register_commands(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up the integration from a config entry."""
    async with _lifecycle_lock(hass):
        return await _async_setup_entry_locked(hass, entry)


async def _async_setup_entry_locked(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Serialize setup with frontend cleanup; undo a setup that fails halfway."""
    undo: list[Callable[[], Any]] = []
    try:
        await _async_setup_steps(hass, entry, undo)
    except BaseException:
        await _async_undo(undo)
        raise
    _LOGGER.debug("Network Map set up (entry_id=%s)", entry.entry_id)
    return True


async def _async_undo(undo: list[Callable[[], Any]]) -> None:
    """Run the undo steps of a failed setup, newest first; one failure stops none."""
    for step in reversed(undo):
        try:
            if inspect.isawaitable(result := step()):
                await result
        except Exception:  # noqa: BLE001 - the setup error is the one to report
            _LOGGER.warning("Network Map cleanup after a failed setup was incomplete", exc_info=True)


def _restore_bucket(bucket: dict[str, Any], before: dict[str, Any]) -> None:
    for key in _SETUP_KEYS:
        if key in before:
            bucket[key] = before[key]
        else:
            bucket.pop(key, None)


async def _async_unload_forwarded_platforms(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Unload platforms one by one: some may never have been set up."""
    for platform in PLATFORMS:
        try:
            await hass.config_entries.async_unload_platforms(entry, [platform])
        except ValueError:  # "Config entry was never loaded" on older cores
            _LOGGER.debug("Platform %s was not loaded", platform)


async def _async_setup_steps(
    hass: HomeAssistant, entry: ConfigEntry, undo: list[Callable[[], Any]]
) -> None:
    """Set up one entry, noting how to undo each part this attempt creates.

    The static path cannot be removed; its flag stays so a retry does not
    register it twice.
    """
    bucket = hass.data.setdefault(DOMAIN, {})
    undo.append(partial(_restore_bucket, bucket, dict(bucket)))
    history = ScanHistory(hass)
    undo.append(history.async_close)
    await history.async_load()
    bucket["scan_history"] = history
    hidden = HiddenDevices(hass)
    await hidden.async_load()
    bucket[DATA_HIDDEN] = hidden
    bucket[DATA_REFRESH_INTERVAL] = refresh_interval_from_options(entry.options)
    # 5.4.4: known devices outlive the 30 saved scans.
    known = KnownDevices(hass)
    undo.append(known.async_close)
    await known.async_load(history.saved_scans())
    bucket[DATA_KNOWN] = known
    # 5.4.3: a Home Assistant notification when a scan finds new devices.
    notifier = NewDeviceNotifier(hass, lambda: notification_settings(dict(entry.options)))

    def _known_devices() -> frozenset:
        baseline = known.baseline
        return history.known_identities() | (baseline[0] if baseline else frozenset())

    undo.append(notifier.close)
    await notifier.async_load(_known_devices)
    bucket[DATA_NOTIFIER] = notifier
    # A device announced earlier is known, also when 5.4.3 announced it and no
    # saved scan contains it any more.
    scans, remembered = history.saved_scans(), set(notifier.remembered_ids())
    # Listed by a saved scan but silent so far: still new once it answers. Without
    # a full scan there is no starting point yet, so every listed device is known.
    waiting = history.known_identities() - known.baseline[0] if known.baseline else frozenset()
    # The announcement memory may hold such a device only because an upgrade found
    # it in a scan. When devices or scans were lost, or 5.4.3 wrote that memory
    # (no known-devices file yet), the memory is the better evidence.
    if not (known.created or known.identities_lost or known.scans_missed):
        remembered -= waiting
    registered: set[str] = set()
    if known.created and (scans or notifier.from_earlier_run):
        # Upgrade, or the file is gone: devices from before the saved scans must
        # not come back as new. A new installation starts with its first scan.
        registered = network_devices_registered_before(hass, scans[0]["started_at"] if scans else None) - waiting
    elif known.identities_lost:
        last = known.last_scan
        registered = network_devices_registered_before(
            hass, scans[0]["started_at"] if scans else last["finished_at"] if last else None)
    known.seed([*remembered, *registered])
    scanner = NetworkScanner(hass, history=history, hidden=hidden, known=known)
    undo.append(scanner.close)
    bucket[DATA_SCANNER] = scanner
    scanner.on_new_devices = notifier.schedule
    # 5.4.3: a Repairs issue only when a scan could not reach the network at all.
    scanner.on_scan_outcomes = lambda outcomes: async_update_scan_issues(hass, outcomes)
    if scanner.last_scan_finished_at is not None:
        # Counters come back from the saved scan: read the device list now
        # (no probe), and again once every integration has started.
        await scanner.async_refresh_device_list()
    # A scan saved just before an unload could not announce its new devices.
    await notifier.async_announce(scanner.caught_up_devices(), phones_later=True)
    if known.changed:
        # The only save of a start: a start cut off earlier repeats all of it.
        await known.async_save()

    if not bucket.get(DATA_FRONTEND_REGISTERED) or bucket.get(DATA_FRONTEND_CLEANUP_PENDING):
        await async_register_static(hass)
        created: list[dict[str, str]] = []
        undo.append(partial(async_discard_card, hass, created))
        await async_register_card(hass, created)
        bucket[DATA_FRONTEND_REGISTERED] = True
        bucket.pop(DATA_FRONTEND_CLEANUP_PENDING, None)
    if not bucket.get(DATA_PANEL_REGISTERED):
        if PANEL_URL_PATH not in hass.data.get(ha_frontend.DATA_PANELS, {}):
            undo.append(partial(async_discard_panel, hass))
        bucket[DATA_PANEL_REGISTERED] = await async_register_panel(hass)

    undo.append(partial(_async_unload_forwarded_platforms, hass, entry))
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    # Subscribed last: after a failed setup Home Assistant 2025.2 does not run
    # ``async_on_unload`` callbacks, so nothing below may be able to fail.
    if scanner.last_scan_finished_at is not None and not hass.is_running:
        async def _refresh_after_start(_hass: HomeAssistant) -> None:
            await scanner.async_refresh_device_list()

        entry.async_on_unload(async_at_started(hass, _refresh_after_start))
    if notifier.phones_waiting:
        async def _notify_phones(_hass: HomeAssistant) -> None:
            await notifier.async_notify_waiting_phones()

        # Phone services may load after Network Map. Until then the message waits
        # on disk, also through a failed setup or an unload.
        entry.async_on_unload(async_at_started(hass, _notify_phones))
    entry.async_on_unload(entry.add_update_listener(_async_options_updated))


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload the config entry."""
    async with _lifecycle_lock(hass):
        if not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
            return False
        bucket = hass.data.get(DOMAIN, {})
        scanner = bucket.pop(DATA_SCANNER, None)
        if scanner is not None:
            scanner.close()
        notifier = bucket.pop(DATA_NOTIFIER, None)
        if notifier is not None:
            notifier.close()
        history = bucket.pop("scan_history", None)
        if history is not None:
            await history.async_close()
        known = bucket.pop(DATA_KNOWN, None)
        if known is not None:
            await known.async_close()
        bucket.pop(DATA_HIDDEN, None)
        bucket.pop(DATA_REFRESH_INTERVAL, None)
        if bucket.pop(DATA_PANEL_REGISTERED, False):
            async_unregister_panel(hass)
        if bucket.get(DATA_FRONTEND_REGISTERED):
            # Scanner and panel are unloaded. Retain the receipt and
            # retry frontend cleanup on next setup, without FAILED_UNLOAD.
            try:
                await async_unregister_card(hass)
            except Exception:
                bucket[DATA_FRONTEND_CLEANUP_PENDING] = True
                _LOGGER.warning("Network Map resource cleanup deferred until next setup", exc_info=True)
            else:
                bucket[DATA_FRONTEND_REGISTERED] = False
                bucket.pop(DATA_FRONTEND_CLEANUP_PENDING, None)
        _LOGGER.debug("Network Map unloaded (entry_id=%s)", entry.entry_id)
        return True


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Removing the integration also removes its Repairs issues and known devices."""
    async_delete_scan_issues(hass)
    await async_remove_known_devices(hass)
