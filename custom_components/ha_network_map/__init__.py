"""Network Map integration entry points.

Wires the :class:`NetworkScanner` and WebSocket handlers into Home
Assistant, registers the bundled Lovelace card as a frontend resource,
and exposes a ``ha_network_map.scan`` service so users can rescan from
HA's automation engine just as easily as from the card UI.
"""

from __future__ import annotations

import asyncio
import logging
import voluptuous as vol

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.helpers.service import async_register_admin_service
from homeassistant.helpers.start import async_at_started

from .const import (
    CONF_REFRESH_INTERVAL,
    DATA_FRONTEND_REGISTERED,
    DATA_HIDDEN,
    DATA_NOTIFIER,
    DATA_PANEL_REGISTERED,
    DATA_REFRESH_INTERVAL,
    DATA_SCANNER,
    DATA_WS_REGISTERED,
    DEFAULT_REFRESH_INTERVAL_SECONDS,
    DOMAIN,
    MAX_REFRESH_INTERVAL_SECONDS,
    MIN_REFRESH_INTERVAL_SECONDS,
)
from .frontend import (
    async_register_card, async_register_panel, async_register_static,
    async_unregister_card, async_unregister_panel,
)
from .hidden_devices import HiddenDevices
from .notifications import NewDeviceNotifier, notification_settings
from .repairs import async_delete_scan_issues, async_update_scan_issues
from .scanner import NetworkScanner
from .scan_history_store import ScanHistory
from .websocket_api import SCAN_FIELDS, async_register_commands

_LOGGER = logging.getLogger(__name__)
DATA_LIFECYCLE_LOCK = "ha_network_map_lifecycle_lock"
DATA_FRONTEND_CLEANUP_PENDING = "_frontend_cleanup_pending"
PLATFORMS = ["sensor", "binary_sensor", "button"]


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


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up the integration from a config entry."""
    async with _lifecycle_lock(hass):
        return await _async_setup_entry_locked(hass, entry)


async def _async_setup_entry_locked(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Serialize setup with frontend cleanup."""
    bucket = hass.data.setdefault(DOMAIN, {})
    history = ScanHistory(hass)
    await history.async_load()
    bucket["scan_history"] = history
    hidden = HiddenDevices(hass)
    await hidden.async_load()
    bucket[DATA_HIDDEN] = hidden
    bucket[DATA_REFRESH_INTERVAL] = refresh_interval_from_options(entry.options)
    scanner = NetworkScanner(hass, history=history, hidden=hidden)
    bucket[DATA_SCANNER] = scanner
    # 5.4.3: a Home Assistant notification when a scan finds new devices.
    notifier = NewDeviceNotifier(hass, lambda: notification_settings(dict(entry.options)))

    def _known_devices() -> frozenset:
        baseline = history.event_baseline()
        return history.known_identities() | (baseline[0] if baseline else frozenset())

    await notifier.async_load(_known_devices)
    bucket[DATA_NOTIFIER] = notifier
    scanner.on_new_devices = notifier.schedule
    # 5.4.3: a Repairs issue only when a scan could not reach the network at all.
    scanner.on_scan_outcomes = lambda outcomes: async_update_scan_issues(hass, outcomes)
    if scanner.last_scan_finished_at is not None:
        # Counters come back from the saved scan: read the device list now
        # (no probe), and again once every integration has started.
        await scanner.async_refresh_device_list()
        if not hass.is_running:
            async def _refresh_after_start(_hass: HomeAssistant) -> None:
                await scanner.async_refresh_device_list()

            entry.async_on_unload(async_at_started(hass, _refresh_after_start))
    entry.async_on_unload(entry.add_update_listener(_async_options_updated))

    if not bucket.get(DATA_WS_REGISTERED):
        async_register_commands(hass)
        bucket[DATA_WS_REGISTERED] = True

    if not bucket.get(DATA_FRONTEND_REGISTERED) or bucket.get(DATA_FRONTEND_CLEANUP_PENDING):
        await async_register_static(hass)
        await async_register_card(hass)
        bucket[DATA_FRONTEND_REGISTERED] = True
        bucket.pop(DATA_FRONTEND_CLEANUP_PENDING, None)
    if not bucket.get(DATA_PANEL_REGISTERED):
        bucket[DATA_PANEL_REGISTERED] = await async_register_panel(hass)

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    async def _handle_scan(call: ServiceCall) -> None:
        """Service callback — trigger a server-side scan."""
        scanner: NetworkScanner = hass.data[DOMAIN][DATA_SCANNER]
        await scanner.scan(
            ports=call.data.get("ports"),
            timeout=call.data.get("timeout", 0.7),
            max_concurrent=call.data.get("max_concurrent", 16),
            include_public_ips=call.data.get("include_public_ips", False),
        )

    async_register_admin_service(hass, DOMAIN, "scan", _handle_scan, schema=vol.Schema(SCAN_FIELDS))

    _LOGGER.debug("Network Map set up (entry_id=%s)", entry.entry_id)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload the config entry."""
    async with _lifecycle_lock(hass):
        if not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
            return False
        hass.services.async_remove(DOMAIN, "scan")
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
        bucket.pop(DATA_HIDDEN, None)
        bucket.pop(DATA_REFRESH_INTERVAL, None)
        if bucket.pop(DATA_PANEL_REGISTERED, False):
            async_unregister_panel(hass)
        if bucket.get(DATA_FRONTEND_REGISTERED):
            # Service, scanner and panel are unloaded. Retain the receipt and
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
    """Removing the integration also removes its Repairs issues."""
    async_delete_scan_issues(hass)
