"""WebSocket API for the Network Map integration.

Exposes the commands consumed by the bundled Lovelace card — open read
commands (``list_devices``, ``status``) and admin-only commands (``scan``,
which actively probes the network, history reads and ``set_device_hidden``):

* ``ha_network_map/list_devices``      – return the current device map (no probe)
* ``ha_network_map/scan``              – probe TCP reachability from the HA host
* ``ha_network_map/status``            – last-scan timestamps + counts
* ``ha_network_map/set_device_hidden`` – hide or show a device for every user
* ``ha_network_map/acknowledge_new_devices`` – mark announced new devices as checked
* ``ha_network_map/notification_settings`` / ``set_notification_settings`` /
  ``send_test_notification`` – new-device notifications (administrators)
"""

from __future__ import annotations

import logging
from functools import wraps
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant

from .const import (
    CONF_NOTIFY_NEW_DEVICES,
    CONF_NOTIFY_SERVICES,
    DATA_HIDDEN,
    DATA_NOTIFIER,
    DATA_REFRESH_INTERVAL,
    DATA_SCANNER,
    DEFAULT_MAX_CONCURRENT_PROBES,
    DEFAULT_PROBE_TIMEOUT_SECONDS,
    DEFAULT_REFRESH_INTERVAL_SECONDS,
    DOMAIN,
)
from .hidden_devices import MAX_DEVICE_ID_LENGTH
from .repairs import current_scan_issue
from .notifications import available_notify_services, notification_settings, validate_notification_settings
from .scanner import NetworkScanner

_LOGGER = logging.getLogger(__name__)

SCAN_FIELDS = {
    vol.Optional("ports"): vol.All([vol.All(int, vol.Range(min=1, max=65535))], vol.Length(max=12)),
    vol.Optional("timeout", default=DEFAULT_PROBE_TIMEOUT_SECONDS): vol.All(
        vol.Coerce(float), vol.Range(min=0.05, max=5.0)
    ),
    vol.Optional("max_concurrent", default=DEFAULT_MAX_CONCURRENT_PROBES): vol.All(
        int, vol.Range(min=1, max=64)
    ),
    vol.Optional("include_public_ips", default=False): bool,
}


def _scanner(hass: HomeAssistant) -> NetworkScanner:
    """Return the scanner instance registered by ``async_setup_entry``."""
    return hass.data[DOMAIN][DATA_SCANNER]


NOT_LOADED_MESSAGE = "Network Map is not loaded"


def _require_loaded(handler):
    """Answer ``entry_not_loaded`` while no config entry is loaded.

    Apply below ``require_admin`` so permissions are checked first.
    """

    @wraps(handler)
    async def wrapper(hass: HomeAssistant, connection, msg: dict[str, Any]) -> None:
        # A non-administrator asking for hidden devices is refused by the handler.
        refused = msg.get("include_hidden") and not connection.user.is_admin
        if refused or DATA_SCANNER in hass.data.get(DOMAIN, {}):
            await handler(hass, connection, msg)
            return
        connection.send_error(
            msg["id"], "entry_not_loaded", NOT_LOADED_MESSAGE,
            translation_key="entry_not_loaded", translation_domain=DOMAIN,
        )

    return wrapper


def _notifier(hass: HomeAssistant):
    return hass.data.get(DOMAIN, {}).get(DATA_NOTIFIER)


def _entry(hass: HomeAssistant):
    entries = hass.config_entries.async_entries(DOMAIN)
    return entries[0] if entries else None


def _scan_issue(hass: HomeAssistant) -> str | None:
    """The open Repairs issue (scan_blocked / no_network), or None."""
    return current_scan_issue(hass)


def _refresh_interval(hass: HomeAssistant) -> int:
    """Current card re-read interval from the options (applied without restart)."""
    return hass.data.get(DOMAIN, {}).get(DATA_REFRESH_INTERVAL, DEFAULT_REFRESH_INTERVAL_SECONDS)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "ha_network_map/list_devices",
        vol.Optional("include_non_network", default=False): bool,
        vol.Optional("include_hidden", default=False): bool,
    }
)
# Read-only: open to every logged-in user so the card renders for non-admins.
# scan stays admin-only — it actively probes the network. Only an
# administrator may ask for hidden devices (to manage them).
@websocket_api.async_response
@_require_loaded
async def _ws_list(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return the device map without touching the network."""
    include_hidden = msg.get("include_hidden", False)
    if include_hidden and not connection.user.is_admin:
        connection.send_error(msg["id"], "unauthorized", "Administrator permission is required")
        return
    scanner = _scanner(hass)
    try:
        devices = await scanner.list_devices(
            include_non_network=msg["include_non_network"], include_hidden=include_hidden
        )
    except Exception:  # pragma: no cover - defensive
        _LOGGER.warning("Device list read failed")
        connection.send_error(msg["id"], "list_failed", "Device list read failed")
        return
    # The last completed server scan lets every card show the real scan state
    # (not only its own browser's last action) without an extra request.
    result = {
        "devices": devices,
        "refresh_interval": _refresh_interval(hass),
        "last_scan_finished_at": scanner.last_scan_finished_at,
        # The problem Repairs reports right now, so the card does not call a
        # scan that reached no device a plain success (5.4.3).
        "scan_issue": _scan_issue(hass),
    }
    # Announced new devices not checked yet: administrators only (5.4.3).
    if (notifier := _notifier(hass)) is not None and connection.user.is_admin:
        result["new_devices"] = notifier.pending()
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "ha_network_map/set_device_hidden",
        vol.Required("device"): vol.All(str, vol.Length(min=1, max=MAX_DEVICE_ID_LENGTH)),
        vol.Required("hidden"): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
@_require_loaded
async def _ws_set_hidden(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Hide or show one device for every user; persisted in Home Assistant."""
    bucket = hass.data.get(DOMAIN, {})
    hidden = bucket.get(DATA_HIDDEN)
    if hidden is None:
        connection.send_error(msg["id"], "hidden_unavailable", "Hidden devices are not loaded")
        return
    try:
        changed = await hidden.async_set(msg["device"], msg["hidden"])
    except ValueError:
        connection.send_error(msg["id"], "invalid_device", "Invalid device")
        return
    except Exception:  # pragma: no cover - defensive
        _LOGGER.warning("Hidden device save failed")
        connection.send_error(msg["id"], "save_failed", "Hidden device save failed")
        return
    if changed and (scanner := bucket.get(DATA_SCANNER)) is not None:
        scanner.hidden_changed()
    if msg["hidden"] and (notifier := bucket.get(DATA_NOTIFIER)) is not None:
        # A hidden device is checked: it leaves the new-device notification.
        try:
            await notifier.async_acknowledge([msg["device"]])
        except Exception:  # pragma: no cover - defensive; hiding itself was saved
            _LOGGER.warning("New-device notification could not be updated")
    connection.send_result(msg["id"], {"device": msg["device"], "hidden": msg["hidden"]})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "ha_network_map/scan",
        **SCAN_FIELDS,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
@_require_loaded
async def _ws_scan(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Trigger a fresh server-side reachability probe."""
    try:
        status = await _scanner(hass).scan(
            ports=msg.get("ports"),
            timeout=msg["timeout"],
            max_concurrent=msg["max_concurrent"],
            include_public_ips=msg["include_public_ips"],
        )
    except Exception:  # pragma: no cover - defensive
        _LOGGER.warning("Network scan failed")
        connection.send_error(msg["id"], "scan_failed", "Network scan failed")
        return
    connection.send_result(msg["id"], status)


@websocket_api.websocket_command(
    {vol.Required("type"): "ha_network_map/status"}
)
@websocket_api.async_response
@_require_loaded
async def _ws_status(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return last-scan timestamps and aggregate counts."""
    connection.send_result(msg["id"], _scanner(hass).get_status())



@websocket_api.websocket_command({vol.Required("type"): "ha_network_map/scan_history"})
@websocket_api.require_admin
@websocket_api.async_response
@_require_loaded
async def _ws_history(hass, connection, msg):
    """Private persisted metadata; memory-only read, no probe or Store write."""
    history = hass.data.get(DOMAIN,{}).get("scan_history")
    if history is None:
        connection.send_error(msg["id"],"history_unavailable","Scan history is not loaded")
        return
    connection.send_result(msg["id"],history.history())


@websocket_api.websocket_command({
    vol.Required("type"): "ha_network_map/compare_scans",
    vol.Optional("before_id"): vol.All(str,vol.Length(min=1,max=36)),
    vol.Optional("after_id"): vol.All(str,vol.Length(min=1,max=36)),
})
@websocket_api.require_admin
@websocket_api.async_response
@_require_loaded
async def _ws_compare(hass,connection,msg):
    """Compare already validated measurements without refreshing devices."""
    history = hass.data.get(DOMAIN,{}).get("scan_history")
    if history is None:
        connection.send_error(msg["id"],"history_unavailable","Scan history is not loaded")
        return
    connection.send_result(msg["id"],history.comparison(msg.get("before_id"),msg.get("after_id")))

@websocket_api.websocket_command({
    vol.Required("type"): "ha_network_map/acknowledge_new_devices",
    vol.Optional("devices"): vol.All([vol.All(str, vol.Length(min=1, max=MAX_DEVICE_ID_LENGTH))], vol.Length(max=100)),
})
@websocket_api.require_admin
@websocket_api.async_response
@_require_loaded
async def _ws_acknowledge(hass, connection, msg):
    """Mark announced new devices (all, or the listed ones) as checked."""
    notifier = _notifier(hass)
    if notifier is None:
        connection.send_error(msg["id"], "not_ready", "Notifications are not running")
        return
    removed = await notifier.async_acknowledge(msg.get("devices"))
    connection.send_result(msg["id"], {"removed": removed, "new_devices": notifier.pending()})


def _settings_reply(hass) -> dict[str, Any]:
    entry = _entry(hass)
    settings = notification_settings(dict(entry.options) if entry else {})
    return {"notifications": settings, "available_services": available_notify_services(hass),
            "missing_services": [s for s in settings["notify_services"] if not hass.services.has_service("notify", s)]}


@websocket_api.websocket_command({vol.Required("type"): "ha_network_map/notification_settings"})
@websocket_api.require_admin
@websocket_api.async_response
@_require_loaded
async def _ws_notification_settings(hass, connection, msg):
    """Current new-device notification settings and the notify services to choose from."""
    connection.send_result(msg["id"], _settings_reply(hass))


@websocket_api.websocket_command({
    vol.Required("type"): "ha_network_map/set_notification_settings",
    vol.Required("notifications"): dict,
})
@websocket_api.require_admin
@websocket_api.async_response
@_require_loaded
async def _ws_set_notification_settings(hass, connection, msg):
    """Switch new-device notifications on or off and choose phones (notify.<service>)."""
    entry = _entry(hass)
    if entry is None:
        connection.send_error(msg["id"], "not_ready", "Network Map is not set up")
        return
    try:
        clean = validate_notification_settings(msg["notifications"])
    except ValueError as err:
        connection.send_error(msg["id"], "invalid_payload", str(err))
        return
    hass.config_entries.async_update_entry(entry, options={
        **entry.options, CONF_NOTIFY_NEW_DEVICES: clean["enabled"], CONF_NOTIFY_SERVICES: clean["notify_services"],
    })
    connection.send_result(msg["id"], _settings_reply(hass))


@websocket_api.websocket_command({vol.Required("type"): "ha_network_map/send_test_notification"})
@websocket_api.require_admin
@websocket_api.async_response
@_require_loaded
async def _ws_send_test_notification(hass, connection, msg):
    """Send one test notification through the saved channels."""
    notifier = _notifier(hass)
    if notifier is None:
        connection.send_error(msg["id"], "not_ready", "Notifications are not running")
        return
    connection.send_result(msg["id"], await notifier.async_send_test())


def async_register_commands(hass: HomeAssistant) -> None:
    """Register every websocket command exported by this module."""
    for handler in (_ws_list, _ws_scan, _ws_status, _ws_history, _ws_compare, _ws_set_hidden, _ws_acknowledge,
                    _ws_notification_settings, _ws_set_notification_settings, _ws_send_test_notification):
        websocket_api.async_register_command(hass, handler)
