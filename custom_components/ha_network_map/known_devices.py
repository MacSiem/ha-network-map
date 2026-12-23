"""Known device identities, kept in Home Assistant's private storage (5.4.4).

New-device detection needs to know every device a scan has already seen. Saved
scans cannot answer that alone: only 30 are kept, for 30 days, so after a
restart a device missing from all of them would look new. This file keeps the
starting point itself: stable identities (``device:<registry id>`` or
``mac:<address>``), the scan settings it was measured with and what the last
scan proved. No names, no IP addresses, and nothing of it is ever logged.

* Clearing or expiry of saved scans does not touch it: known stays known.
* Above ``MAX_KNOWN_DEVICES`` the identities not seen for the longest time are
  forgotten; such a device counts as new if it ever comes back.
* Without the file (upgrade) it is built from the saved scans and from what
  Home Assistant already knew before them. A file from a newer version is left
  alone. 5.4.3 ignores the file, and scans it saves are caught up here after the
  next upgrade.
* A damaged file is rebuilt from what is still readable in it and from every
  saved scan. ``rebuilt`` marks what no saved scan could give back; the next
  full scan then completes it (see ``before_scan``) instead of silently becoming
  a new starting point, so a really new device is still reported.
"""

from __future__ import annotations

import asyncio
import logging
import os
from collections.abc import Iterable
from datetime import datetime
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from .const import DOMAIN
from .scan_history import (
    _utc,
    new_device_evidence,
    replay_new_device_baseline,
    scan_coverage,
    valid_limits,
    valid_ports,
)

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY = f"{DOMAIN}.known_devices"
STORAGE_VERSION = 1
SCHEMA = 1
MAX_KNOWN_DEVICES = 4096
_ID_PREFIXES = ("device:", "mac:")
_DETECTIONS = ("baseline", "compared", "partial")
_KEYS = {"schema", "identities", "policy", "baseline_since", "last_scan"}
# What a rebuilt file still misses: the scan settings only, or devices as well.
REBUILT_SETTINGS, REBUILT_DEVICES = "settings", "devices"


def _store(hass: HomeAssistant) -> Store:
    return Store(hass, STORAGE_VERSION, STORAGE_KEY, private=True, atomic_writes=True)


def _valid_identity(value: Any) -> bool:
    return isinstance(value, str) and value.startswith(_ID_PREFIXES) and len(value) <= 300


def _time(value: Any) -> datetime | None:
    try:
        return _utc(value)
    except ValueError:
        return None


def _decode_policy(value: Any) -> tuple | None:
    """The scan settings the starting point was measured with, or None."""
    if not isinstance(value, dict) or set(value) != {"ports", "timeout", "max_concurrent", "include_public_ips"}:
        return None
    if (not valid_ports(value["ports"]) or not valid_limits(value["timeout"], value["max_concurrent"])
            or type(value["include_public_ips"]) is not bool):
        return None
    return (tuple(value["ports"]), value["timeout"], value["max_concurrent"], value["include_public_ips"])


def _decode_last_scan(value: Any) -> dict[str, Any] | None:
    if not isinstance(value, dict) or _time(value.get("finished_at")) is None or value.get("detection") not in _DETECTIONS:
        return None
    count, coverage = value.get("new_devices"), value.get("coverage")
    if coverage not in ("full", "partial") or not (count is None or (type(count) is int and count >= 0)):
        return None
    return {"finished_at": value["finished_at"], "new_devices": count, "coverage": coverage,
            "detection": value["detection"]}


class KnownDevices:
    """The new-device starting point that survives restarts and scan expiry."""

    def __init__(self, hass: HomeAssistant, store: Store | None = None) -> None:
        self._hass = hass
        self._store = store if store is not None else _store(hass)
        self._lock = asyncio.Lock()
        self._closed = False
        self._writable = True
        # Least recently seen first, so the limit forgets the oldest.
        self._order: list[str] = []
        self._policy: tuple | None = None
        self._baseline_since: str | None = None
        self._last_scan: dict[str, Any] | None = None
        self._rebuilt: str | None = None
        # No usable file (upgrade), or a file that lost devices: the caller adds
        # what was already known elsewhere (seed).
        self.created = False
        self.identities_lost = False
        # Scans this file never saw are already gone (more than 30 saved by 5.4.3).
        self.scans_missed = False
        # Something to save: async_load and seed only change the memory, so the
        # caller saves once, when both are done.
        self.changed = False
        # (scan, new identities) of saved scans a healthy file had not seen yet.
        self.caught_up: list[tuple[dict, frozenset]] = []

    # ------------------------------------------------------------ reading

    @property
    def baseline(self) -> tuple[frozenset, tuple | None] | None:
        """The starting point for ``scan_history.new_device_step``."""
        return (frozenset(self._order), self._policy) if self._order or self._policy else None

    @property
    def baseline_since(self) -> str | None:
        return self._baseline_since

    @property
    def last_scan(self) -> dict[str, Any] | None:
        """What the last completed scan proved (counts and words, no devices)."""
        return dict(self._last_scan) if self._last_scan else None

    # ------------------------------------------------------------ setup

    async def async_load(self, snapshots_oldest_first: Iterable[dict]) -> None:
        """Load the file, then apply saved scans it has not seen yet (all, if damaged)."""
        snapshots = list(snapshots_oldest_first)
        damaged = False
        try:
            existed = await self._hass.async_add_executor_job(os.path.exists, self._store.path)
            data = await self._store.async_load()
            if data is None and existed:
                # Home Assistant put an unreadable file aside: damaged, not absent.
                data = {}
            if isinstance(data, dict) and type(data.get("schema")) is int and data["schema"] > SCHEMA:
                raise NotImplementedError("Known devices file from a newer version")
        except (AttributeError, IndexError, KeyError, TypeError, ValueError):
            # Not a Home Assistant storage file at all: replace it.
            data = {}
        except Exception:  # noqa: BLE001 - an unreadable file must not stop the integration
            # A newer version or a disk error: leave the file alone in this run.
            _LOGGER.warning("Known devices could not be read; using saved scans until the next restart")
            self._writable = False
            data = None
        if data is not None:
            damaged = self._decode(data, snapshots)
        self.created = data is None
        applied = _time(self._last_scan["finished_at"]) if self._last_scan else None
        self.scans_missed = (applied is not None and bool(snapshots)
                             and all(_utc(s["finished_at"]) > applied for s in snapshots))
        last_scan, baseline_since = self._last_scan, self._baseline_since
        if damaged:
            _LOGGER.warning("The known devices file was damaged; restored from it and from saved scans")
            self._prepare_rebuild(snapshots)
        missed = [s for s in snapshots if damaged or applied is None or _utc(s["finished_at"]) > applied]
        for snapshot in missed:
            replay = replay_new_device_baseline(
                [snapshot], self.before_scan(self.baseline, snapshot), self._baseline_since)
            new_ids = replay["new_ids"]
            if new_ids and not damaged and not self.created:
                self.caught_up.append((snapshot, new_ids))
            self.update(replay["baseline"], snapshot, None if new_ids is None else len(new_ids),
                        replay["coverage"], replay["detection"], replay["baseline_since"])
        if damaged and applied is not None and all(_utc(s["finished_at"]) <= applied for s in missed):
            # Repeating old scans does not change what the last one proved.
            self._last_scan = last_scan
            self._baseline_since = baseline_since or self._baseline_since
        self.changed = self.created or damaged or bool(missed)

    def _prepare_rebuild(self, snapshots: list[dict]) -> None:
        """Where repeating the saved scans starts when the file was damaged."""
        first_full = next((s for s in snapshots if scan_coverage(s) == "full"), None)
        if self.identities_lost:
            if first_full is not None:
                # The oldest full scan sets the starting point again, also with
                # its silent devices.
                self._policy, self._rebuilt = None, None
            else:
                self._rebuilt = REBUILT_DEVICES
        elif first_full is not None:
            # Every device is known: compare the scans, do not start again.
            self._policy, self._rebuilt = new_device_evidence(first_full)[3], None
        elif self._policy is None:
            self._rebuilt = REBUILT_SETTINGS

    def _decode(self, data: Any, snapshots: list[dict]) -> bool:
        """Take over every valid part of the file; True when some of it was not."""
        if not isinstance(data, dict):
            data = {}
        identities = data.get("identities")
        listed = identities if isinstance(identities, list) else []
        valid = [i for i in listed if _valid_identity(i)]
        self._order = list(dict.fromkeys(valid))[-MAX_KNOWN_DEVICES:]
        self._policy = _decode_policy(data.get("policy"))
        self._baseline_since = data["baseline_since"] if _time(data.get("baseline_since")) else None
        self._last_scan = _decode_last_scan(data.get("last_scan"))
        rebuilt = data.get("rebuilt")
        self._rebuilt = rebuilt if rebuilt in (REBUILT_SETTINGS, REBUILT_DEVICES) else None
        # Only a file no full scan has reached yet has no settings.
        needs_policy = self._rebuilt is None and (
            data.get("baseline_since") is not None
            or (self._last_scan is not None and self._last_scan["detection"] != "partial"))
        lost = (not isinstance(identities, list) or len(valid) != len(listed)
                or data.get("identity_count", len(listed)) != len(listed)
                or (not listed and "identity_count" not in data and self._applied_scan_lists_devices(snapshots)))
        damaged = (lost or data.get("schema") != SCHEMA or not _KEYS <= set(data)
                   or (self._policy is None and (data.get("policy") is not None or needs_policy))
                   or (self._last_scan is None and data.get("last_scan") is not None)
                   or (self._baseline_since is None and data.get("baseline_since") is not None)
                   or (self._rebuilt is None and rebuilt is not None))
        self.identities_lost = lost or (damaged and (not self._order or self._rebuilt == REBUILT_DEVICES))
        return damaged

    def _applied_scan_lists_devices(self, snapshots: list[dict]) -> bool:
        """An empty list is right only when the scans it covers found no device."""
        applied = _time(self._last_scan["finished_at"]) if self._last_scan else None
        return any(row["stable_id"] for s in snapshots if applied is None or _utc(s["finished_at"]) <= applied
                   for row in s["records"])

    def seed(self, identities: Iterable[str]) -> None:
        """Add devices known elsewhere, as the longest unseen; the caller saves."""
        older = sorted({i for i in identities if _valid_identity(i)} - set(self._order))
        order = (older + self._order)[-MAX_KNOWN_DEVICES:]
        if order != self._order:
            self._order, self.changed = order, True

    # ------------------------------------------------------------ scans

    def before_scan(self, baseline, snapshot: dict):
        """The starting point to compare a scan with; completes a rebuilt one.

        After damage the scan settings may be lost: the first full scan is then
        compared, not taken as a new start. When devices were lost too, and no
        full saved scan gave them back, those known only by their MAC address in
        that scan are taken as known: nothing can prove that they are new.
        Registry devices are added by ``seed``, so a new one is still reported.
        """
        if self._rebuilt is None:
            return baseline
        coverage, identities, _answered, policy = new_device_evidence(snapshot)
        if coverage != "full":
            return baseline
        known, settings = baseline or (frozenset(), None)
        if self._rebuilt == REBUILT_DEVICES:
            known |= {i for i in identities if i.startswith("mac:")}
        return known, settings or policy

    def update(self, baseline, snapshot: dict, new_devices: int | None, coverage: str,
               detection: str, baseline_since: str | None):
        """Take over the starting point after a scan; returns it within the limit."""
        if baseline is not None:
            known, self._policy = baseline
            seen = {row["stable_id"] for row in snapshot["records"] if row["stable_id"]} & known
            order = [i for i in self._order if i in known and i not in seen]
            order += sorted(known - seen - set(order))
            self._order = (order + sorted(seen))[-MAX_KNOWN_DEVICES:]
        if scan_coverage(snapshot) == "full":
            self._rebuilt = None
        self._baseline_since = baseline_since
        self._last_scan = {"finished_at": snapshot["finished_at"], "new_devices": new_devices,
                           "coverage": coverage, "detection": detection}
        return self.baseline

    async def async_save(self) -> None:
        async with self._lock:
            if self._closed or not self._writable or self.baseline is None:
                return
            policy = None
            if self._policy is not None:
                ports, timeout, max_concurrent, include_public = self._policy
                policy = {"ports": list(ports), "timeout": timeout, "max_concurrent": max_concurrent,
                          "include_public_ips": include_public}
            try:
                await self._store.async_save({
                    "schema": SCHEMA, "identities": list(self._order), "identity_count": len(self._order),
                    "policy": policy, "baseline_since": self._baseline_since, "last_scan": self._last_scan,
                    "rebuilt": self._rebuilt,
                })
            except Exception:  # noqa: BLE001 - memory stays right; the next scan saves again
                _LOGGER.warning("Known devices could not be saved")

    async def async_close(self) -> None:
        """No write after unload, so a removed file is never created again."""
        self._closed = True
        async with self._lock:
            pass


async def async_remove_known_devices(hass: HomeAssistant) -> None:
    """Delete the file when the integration is removed."""
    await _store(hass).async_remove()
