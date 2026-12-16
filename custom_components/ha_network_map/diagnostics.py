"""Diagnostics for Network Map: counts and settings only.

No device names, IP or MAC addresses, device ids or storage paths: the
device list and saved scans stay behind the administrator WebSocket API.
"""

from __future__ import annotations

from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import (
    CONF_INCLUDE_PUBLIC,
    CONF_NOTIFY_NEW_DEVICES,
    CONF_MAX_CONCURRENT,
    CONF_PORTS,
    CONF_PROBE_TIMEOUT,
    CONF_REFRESH_INTERVAL,
    DATA_HIDDEN,
    DATA_NOTIFIER,
    DATA_SCANNER,
    DOMAIN,
    VERSION,
)

_OPTION_KEYS = (CONF_PORTS, CONF_PROBE_TIMEOUT, CONF_MAX_CONCURRENT, CONF_INCLUDE_PUBLIC, CONF_REFRESH_INTERVAL,
                CONF_NOTIFY_NEW_DEVICES)
_STATUS_KEYS = (
    "device_count", "with_ip", "reachable", "unreachable", "history_status",
    "last_scan_started_at", "last_scan_finished_at", "queued",
)


async def async_get_config_entry_diagnostics(hass: HomeAssistant, entry: ConfigEntry) -> dict[str, Any]:
    """Return a privacy-safe summary of the integration state."""
    bucket = hass.data.get(DOMAIN, {})
    scanner = bucket.get(DATA_SCANNER)
    hidden = bucket.get(DATA_HIDDEN)
    history = bucket.get("scan_history")
    notifier = bucket.get(DATA_NOTIFIER)
    status = scanner.get_status() if scanner is not None else {}
    return {
        "version": VERSION,
        "options": {key: entry.options[key] for key in _OPTION_KEYS if key in entry.options},
        "scanner_loaded": scanner is not None,
        "status": {key: status.get(key) for key in _STATUS_KEYS},
        "scan_in_progress": scanner.scan_in_progress if scanner is not None else None,
        "observations": scanner.observations() if scanner is not None else None,
        "hidden_device_count": len(hidden.ids()) if hidden is not None else None,
        "saved_scan_count": history.saved_count() if history is not None else None,
        # Counts only: phone service names can carry a person's name.
        "notifications": {
            "notify_service_count": len(entry.options.get("notify_services") or []),
            "pending_new_devices": len(notifier.pending()) if notifier is not None else None,
            "announced_devices": notifier.notified_count() if notifier is not None else None,
        },
    }
