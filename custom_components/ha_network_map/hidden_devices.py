"""Administrator-managed hidden devices, persisted inside Home Assistant.

A hidden device is left out of the device list sent to every user and out of
the device count sensors. Scans, scan history and comparisons are unchanged:
hiding is a view choice, not a measurement.
"""

from __future__ import annotations

from typing import Any

from homeassistant.helpers.storage import Store

from .const import DOMAIN

STORAGE_KEY = f"{DOMAIN}.hidden_devices"
STORAGE_VERSION = 1
MAX_HIDDEN_DEVICES = 2048
MAX_DEVICE_ID_LENGTH = 256
_ID_PREFIXES = ("device:", "mac:", "key:")


def preference_id(row: dict[str, Any]) -> str:
    """Return the stable ID the card also uses (survives IP changes)."""
    if row.get("device_id"):
        return f"device:{row['device_id']}"
    if row.get("mac"):
        return f"mac:{str(row['mac']).lower()}"
    return f"key:{row.get('key')}"


def valid_device_id(value: Any) -> bool:
    return (
        isinstance(value, str)
        and 0 < len(value) <= MAX_DEVICE_ID_LENGTH
        and value.startswith(_ID_PREFIXES)
        and len(value) > len(value.split(":", 1)[0]) + 1
    )


class HiddenDevices:
    """Small persisted set of stable device IDs."""

    def __init__(self, hass, store: Store | None = None) -> None:
        self._store = store if store is not None else Store(hass, STORAGE_VERSION, STORAGE_KEY)
        self._ids: frozenset[str] = frozenset()

    async def async_load(self) -> None:
        data = await self._store.async_load()
        ids = data.get("hidden") if isinstance(data, dict) else None
        self._ids = frozenset(i for i in ids if valid_device_id(i)) if isinstance(ids, list) else frozenset()

    def ids(self) -> frozenset[str]:
        return self._ids

    def is_hidden(self, row: dict[str, Any]) -> bool:
        return bool(self._ids) and preference_id(row) in self._ids

    async def async_set(self, device_id: str, hidden: bool) -> bool:
        """Persist one choice; the memory copy changes only after the save."""
        if not valid_device_id(device_id) or type(hidden) is not bool:
            raise ValueError("Invalid device")
        updated = self._ids | {device_id} if hidden else self._ids - {device_id}
        if updated == self._ids:
            return False
        if len(updated) > MAX_HIDDEN_DEVICES:
            raise ValueError("Too many hidden devices")
        await self._store.async_save({"hidden": sorted(updated)})
        self._ids = frozenset(updated)
        return True
