"""Server-side network device discovery and reachability probe.

The discovery half pulls everything Home Assistant already knows about
the user's devices from the canonical registries (device registry +
entity registry + ``device_tracker.*`` states + optional DHCP /
Zeroconf integration data). No browser-side enumeration, no port
probes that target the user's *current* network when the frontend is
opened remotely.

The probe half issues TCP connect attempts from the Home Assistant
host itself — so probes always originate from the home LAN — and only
against addresses that fall inside RFC1918 / link-local / loopback /
ULA ranges. Public IPs are refused by default. Concurrency and timeout
are capped, so a "scan" never balloons into thousands of in-flight
sockets.
"""

from __future__ import annotations

import asyncio
import errno
import ipaddress
import logging
import math
import re
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from copy import deepcopy
from typing import Any, Iterable
from urllib.parse import urlsplit

from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr, entity_registry as er

from .const import (
    DEFAULT_MAX_CONCURRENT_PROBES,
    DEFAULT_MAX_DEVICES_PER_SCAN,
    DEFAULT_PORTS,
    DEFAULT_PROBE_TIMEOUT_SECONDS,
    EVENT_NEW_DEVICE,
)

from .scan_history import _identity, _utc, build_snapshot, new_device_step

_LOGGER = logging.getLogger(__name__)

_IPV4_RE = re.compile(r"\b(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\b")


@dataclass
class Device:
    """One row in the device map."""

    key: str                # stable id, prefer mac, fallback to ip, fallback to entity_id
    name: str
    device_id: str | None = None
    kind: str = "network"
    ip: str | None = None
    mac: str | None = None
    manufacturer: str | None = None
    model: str | None = None
    sources: list[str] = field(default_factory=list)   # ["device_registry", "device_tracker", "zeroconf", ...]
    entity_ids: list[str] = field(default_factory=list)
    reachable: bool | None = None
    open_ports: list[int] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "key": self.key,
            "name": self.name,
            "device_id": self.device_id,
            "kind": self.kind,
            "ip": self.ip,
            "mac": self.mac,
            "manufacturer": self.manufacturer,
            "model": self.model,
            "sources": sorted(set(self.sources)),
            "entity_ids": sorted(set(self.entity_ids)),
            "reachable": self.reachable,
            "open_ports": sorted(set(self.open_ports)),
        }


def _is_private_ip(ip_str: str) -> bool:
    """Allow probing only RFC1918 / loopback / link-local / ULA addresses."""
    try:
        ip = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    allowed = (
        ipaddress.ip_network("10.0.0.0/8"),
        ipaddress.ip_network("172.16.0.0/12"),
        ipaddress.ip_network("192.168.0.0/16"),
        ipaddress.ip_network("127.0.0.0/8"),
        ipaddress.ip_network("169.254.0.0/16"),
        ipaddress.ip_network("fc00::/7"),
        ipaddress.ip_network("fe80::/10"),
        ipaddress.ip_network("::1/128"),
    )
    return any(ip in network for network in allowed if ip.version == network.version)


def _normalize_mac(value: str | None) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.lower().strip().replace("-", ":")
    if re.fullmatch(r"(?:[0-9a-f]{2}:){5}[0-9a-f]{2}", cleaned):
        return cleaned
    if re.fullmatch(r"[0-9a-f]{12}", cleaned):
        return ":".join(cleaned[i:i + 2] for i in range(0, 12, 2))
    if re.fullmatch(r"(?:[0-9a-f]{4}\.){2}[0-9a-f]{4}", cleaned):
        return _normalize_mac(cleaned.replace(".", ""))
    return None


def _normalize_ip(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    try:
        return str(ipaddress.ip_address(value.strip()))
    except ValueError:
        return None


def _ip_sort_key(value: Any) -> tuple:
    """IPv4 first, numerically per octet; other addresses as text; none last."""
    if isinstance(value, str) and value:
        try:
            address = ipaddress.ip_address(value)
        except ValueError:
            return (1, value)
        if address.version == 4:
            return (0, int(address), "")
        return (1, value)
    return (2,)


def _ip_from_url(value: str | None) -> str | None:
    if not isinstance(value, str) or not value:
        return None
    literal = _normalize_ip(value)
    if literal:
        return literal
    try:
        host = urlsplit(value if "://" in value else "//" + value).hostname
    except ValueError:
        return None
    return _normalize_ip(host)


def _is_listed(device: Device, include_non_network: bool) -> bool:
    """Whether ``list_devices`` shows this device (before the hidden filter)."""
    return bool(
        device.ip or device.mac or (include_non_network and device.kind != "service")
    )


def _registry_devices(reg: Any) -> Iterable[Any]:
    """Yield every device registry entry without the deprecated mapping access.

    Since Home Assistant 2026.9, iterating ``DeviceRegistry.devices`` yields the
    entries and mapping access (``.values()``, subscription) is deprecated and
    breaks in 2027.9. Older releases expose a plain mapping whose iteration
    yields device ids; only there are entries looked up by id.
    """
    devices = reg.devices
    for item in devices:
        yield devices[item] if isinstance(item, str) else item


def network_devices_registered_before(hass: HomeAssistant, moment: str | None) -> set[str]:
    """Identities of network devices Home Assistant had before ``moment`` (None = now).

    Used when the known-devices file is created on an upgrade or lost devices
    through damage: a device registered before the oldest saved scan is not new
    to this home, also when it was away during all saved scans.
    """
    limit = _utc(moment) if moment else None
    tracked = {entry.device_id for entry in er.async_get(hass).entities.values()
               if entry.device_id and entry.entity_id.startswith("device_tracker.")}
    found = set()
    for device in _registry_devices(dr.async_get(hass)):
        created = getattr(device, "created_at", None)
        if limit is not None and (created is None or created >= limit):
            continue
        has_mac = any(isinstance(c, (list, tuple)) and len(c) == 2 and c[0] == dr.CONNECTION_NETWORK_MAC
                      for c in device.connections)
        if has_mac or device.id in tracked or _ip_from_url(device.configuration_url):
            found.add(f"device:{device.id}")
    return found


class NetworkScanner:
    """Read HA's view of the network; optionally probe TCP reachability."""

    # Replaced as a whole, never changed in place.
    _restored_reachability: dict[str, tuple[str, bool, list[int]]] = {}

    def __init__(self, hass: HomeAssistant, *, history=None, hidden=None, known=None) -> None:
        self.hass = hass
        self._history = history
        # Remembered device identities (KnownDevices); None = saved scans only.
        self._known = known
        # Administrator-managed hidden devices (HiddenDevices); None = none hidden.
        self._hidden = hidden
        self._closed = False
        self._history_status = "not_configured"
        self._discovery_reasons: list[str] = []
        self._ambiguous_keys: set[str] = set()
        self._devices: dict[str, Device] = {}
        self._last_scan_started_at: float | None = None
        self._last_scan_finished_at: float | None = None
        self._scan_lock = asyncio.Lock()
        self._listeners: set = set()
        # Called with the proven new devices (id, name, vendor, IP; no MAC)
        # after a scan; set by the integration to its notifier (5.4.3).
        self.on_new_devices = None
        # Called with the probe outcome counts of a completed scan, so the
        # integration can raise or clear a Repairs issue (5.4.3).
        self.on_scan_outcomes = None
        # Native observations (counts only, never names or addresses):
        # whether a scan is running, and what the last completed scan proved.
        self._scanning = False
        self._new_devices: int | None = None
        self._unidentified_devices: int | None = None
        self._last_coverage: str | None = None
        # How the last scan relates to the new-device starting point
        # (not_scanned / baseline / compared / partial) and when that starting
        # point was set (ISO time of the scan), for the entity attributes.
        self._detection = "not_scanned"
        self._baseline_since: str | None = None
        baseline = history.event_baseline() if history and hasattr(history, "event_baseline") else None
        self._event_baseline = baseline
        # Reachability measured by the last saved scan, by stable identity, until
        # this run completes a scan of its own (see _restore_last_scan).
        self._restored_reachability = {}
        if history is not None and hasattr(history, "last_scan"):
            self._restore_last_scan(history.last_scan())
        if known is not None:
            self._restore_known_devices(known)

    def _restore_last_scan(self, saved: dict[str, Any] | None) -> None:
        """Show the last saved scan after a restart, without probing anything.

        The counts, the last successful scan time, device reachability and the
        new-device observations come back exactly as the last completed scan
        left them. Device counts still follow the current device list and the
        hidden devices, as they do after a live scan. A scan in this run
        replaces all of it.
        """
        snapshot = (saved or {}).get("snapshot")
        if not snapshot:
            return
        try:
            started = _utc(snapshot["started_at"]).timestamp()
            finished = _utc(snapshot["finished_at"]).timestamp()
        except (KeyError, TypeError, ValueError):
            return
        self._last_scan_started_at = started
        self._last_scan_finished_at = finished
        self._restored_reachability = {
            row["stable_id"]: (row["ip"], row["reachable"], list(row["open_ports"]))
            for row in snapshot.get("records", [])
            if row.get("stable_id")
        }
        unidentified = snapshot.get("unknown_identity_count")
        self._unidentified_devices = unidentified if isinstance(unidentified, int) else None
        self._new_devices = saved.get("new_devices")
        self._last_coverage = saved.get("coverage")
        if saved.get("detection") in ("baseline", "compared", "partial"):
            self._detection = saved["detection"]
        if isinstance(saved.get("baseline_since"), str):
            self._baseline_since = saved["baseline_since"]
        if saved.get("baseline") is not None:
            self._event_baseline = saved["baseline"]

    def _restore_known_devices(self, known) -> None:
        """Continue from the remembered starting point, not only the saved scans.

        Saved scans are limited to 30 and to 30 days; replaying them alone would
        call a device missing from all of them new (5.4.4).
        """
        if known.baseline is not None:
            self._event_baseline = known.baseline
            self._baseline_since = known.baseline_since
        last = known.last_scan
        if last is not None and self._last_scan_finished_at is not None:
            self._new_devices = last["new_devices"]
            self._last_coverage = last["coverage"]
            self._detection = last["detection"]

    async def async_refresh_device_list(self) -> None:
        """Re-read the device list (no network probe) and refresh the entities."""
        if self._closed:
            return
        await self.list_devices()
        self._notify_listeners()

    # ---------------------------------------------------------- public API

    async def list_devices(
        self, include_non_network: bool = False, include_hidden: bool = False
    ) -> list[dict[str, Any]]:
        """Return the current device map.

        Reads every HA-known source (registry, entities, optional
        zeroconf / dhcp) without touching the network. Returns whatever
        reachability info is cached from the most recent ``scan``.
        Hidden devices are left out unless ``include_hidden`` is set (an
        administrator managing them); those rows then carry ``hidden``.
        """
        counts_before = self._listed_counts()
        previous = self._devices
        self._devices = {}
        self._discovery_reasons = []
        self._ambiguous_keys = set()
        self._merge_registry_sources()
        self._merge_entity_sources()
        self._merge_optional_discovery_sources()
        for key, device in self._devices.items():
            old = previous.get(key)
            if old and old.ip == device.ip:
                device.reachable = old.reachable
                device.open_ports = old.open_ports.copy()
            elif self._restored_reachability:
                saved = self._restored_reachability.get(_identity(device.to_dict()) or "")
                if saved and saved[0] == device.ip:
                    device.reachable, device.open_ports = saved[1], saved[2].copy()
        rows = []
        for d in self._devices.values():
            if not _is_listed(d, include_non_network):
                continue
            row = d.to_dict()
            hidden = self._is_hidden(row)
            if hidden and not include_hidden:
                continue
            if include_hidden:
                row["hidden"] = hidden
            rows.append(row)
        # 5.4.3 (NM-O1): the device sensors count the devices the map lists.
        # A read that finds a changed list (a tracker that appeared, a device
        # removed) refreshes them now, so the card and the sensors never show
        # two totals. A running scan refreshes them itself when it ends.
        if not self._scanning and not self._closed and self._listed_counts() != counts_before:
            self._notify_listeners()
        return sorted(rows, key=lambda r: (_ip_sort_key(r.get("ip")), r.get("name") or ""))

    def _listed_counts(self) -> tuple:
        visible = self._visible_devices()
        return (len(visible), sum(1 for d in visible if d.reachable is True), sum(1 for d in visible if d.reachable is False))

    def _visible_devices(self) -> list:
        return [
            d for d in self._devices.values()
            if _is_listed(d, False)
            and not self._is_hidden({"device_id": d.device_id, "mac": d.mac, "key": d.key})
        ]

    @property
    def last_scan_finished_at(self) -> float | None:
        """Unix time of the last completed scan (any caller), or None."""
        return self._last_scan_finished_at

    def _is_hidden(self, row: dict[str, Any]) -> bool:
        return self._hidden is not None and self._hidden.is_hidden(row)

    def hidden_changed(self) -> None:
        """Refresh count entities after an administrator hid or showed a device."""
        self._notify_listeners()

    async def scan(
        self,
        ports: Iterable[int] | None = None,
        timeout: float = DEFAULT_PROBE_TIMEOUT_SECONDS,
        max_concurrent: int = DEFAULT_MAX_CONCURRENT_PROBES,
        include_public_ips: bool = False,
    ) -> dict[str, Any]:
        """Probe TCP reachability for every device with an IP, from this host.

        Only RFC1918 / loopback / link-local addresses are probed unless
        ``include_public_ips`` is set. ``ports`` defaults to a sensible
        smart-home set (HTTP, HTTPS, HA, ESPHome, MQTT, RTSP, SSH, IPP).
        Concurrent socket connects are capped at ``max_concurrent``.
        """
        # Validate at the shared backend boundary, including service callers.
        # Reject invalid requests before recording a scan or acquiring the lock.
        if isinstance(timeout, bool):
            raise ValueError("Timeout must be between 0.05 and 5 seconds")
        try:
            timeout = float(timeout)
        except (TypeError, ValueError) as err:
            raise ValueError("Timeout must be between 0.05 and 5 seconds") from err
        if not math.isfinite(timeout) or not 0.05 <= timeout <= 5.0:
            raise ValueError("Timeout must be between 0.05 and 5 seconds")
        if type(max_concurrent) is not int or not 1 <= max_concurrent <= 64:
            raise ValueError("Concurrency must be an integer between 1 and 64")
        if type(include_public_ips) is not bool:
            raise ValueError("include_public_ips must be a boolean")
        try:
            ports_tuple = tuple(DEFAULT_PORTS if ports is None else ports)
        except TypeError as err:
            raise ValueError("Ports must be a list of TCP port numbers") from err
        if len(ports_tuple) > 12 or any(type(p) is not int or not 1 <= p <= 65535 for p in ports_tuple):
            raise ValueError("At most 12 TCP ports between 1 and 65535 may be probed")
        if not ports_tuple:
            ports_tuple = DEFAULT_PORTS

        if self._closed:
            raise RuntimeError("Scanner unloaded")
        if self._scan_lock.locked():
            return self.get_status() | {"queued": True}

        async with self._scan_lock, self._scan_activity():
            self._last_scan_started_at = time.time()
            # Refresh the device list before probing — registry may have
            # changed since the previous scan.
            await self.list_devices()

            # Freeze actual run inputs: read-only refresh may replace _devices
            # while probes await. Capture never serializes that later live map.
            # Addressless integration/service records are outside the network
            # map. Counting them as missed targets makes every ordinary HA
            # install partial and suppresses confirmed additions/removals.
            # Keep real connected devices without IPs in the coverage evidence.
            frozen = {
                key: deepcopy(dev.to_dict())
                for key, dev in self._devices.items()
                if dev.ip or dev.mac or dev.kind != "service"
            }
            for key in self._ambiguous_keys:
                if key in frozen:
                    # Existing discovery merges shared keys. Its overwritten
                    # identity cannot safely name a measured device.
                    frozen[key]["device_id"] = None
                    frozen[key]["mac"] = None
            discovery_reasons = self._discovery_reasons.copy()
            targets: list[tuple[str,str]] = []
            skipped = {"no_ip":0,"public_ip":0,"device_cap":0}
            eligible = 0
            for key,row in frozen.items():
                if not row["ip"]:
                    skipped["no_ip"] += 1
                    continue
                if not include_public_ips and not _is_private_ip(row["ip"]):
                    skipped["public_ip"] += 1
                    dev = self._devices.get(key)
                    if dev is not None:
                        dev.reachable = None
                        dev.open_ports = []
                    continue
                eligible += 1
                if len(targets) >= DEFAULT_MAX_DEVICES_PER_SCAN:
                    skipped["device_cap"] += 1
                    continue
                targets.append((key,row["ip"]))

            sem = asyncio.Semaphore(max(1, int(max_concurrent)))
            outcomes = {"open": 0, "refused": 0, "down": 0, "blocked": 0, "no_route": 0}

            async def _probe(key: str, ip: str) -> None:
                open_ports: list[int] = []
                host_up = False
                for port in ports_tuple:
                    async with sem:
                        status = await self._tcp_status(ip, port, timeout)
                    outcomes[status if status in outcomes else "down"] += 1
                    if status == "open":
                        open_ports.append(port)
                        host_up = True
                    elif status == "refused":
                        host_up = True
                # Reachable if the host answered on ANY port — "open" OR
                # "refused". Online devices that expose none of the scanned
                # ports (most IoT, Modbus, printers, etc.) actively refuse the
                # connection, which still proves the host is up. Only a total
                # no-response (timeout/unreachable on every port) counts as
                # unreachable, so we no longer flag live devices red just for
                # lacking a scannable open port.
                # A read-only refresh can remove a device or change its address
                # while the connect awaits. Never attach the old IP's result to
                # a replacement row, and do not fail when a row disappeared.
                frozen[key]["reachable"] = host_up
                frozen[key]["open_ports"] = open_ports
                device = self._devices.get(key)
                if device is not None and device.ip == ip:
                    device.reachable = host_up
                    device.open_ports = open_ports

            tasks = [asyncio.create_task(_probe(k,ip)) for k,ip in targets]
            try:
                await asyncio.gather(*tasks)
            except BaseException:
                # Do not leave failed/cancelled work probing after the scan lock
                # is released. No completed snapshot is produced on this path.
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks,return_exceptions=True)
                raise

            self._last_scan_finished_at = time.time()
            # This run's own result replaces the one restored from storage.
            self._restored_reachability = {}
            snapshot = build_snapshot(
                [frozen[key] for key, _ in targets],
                started=self._last_scan_started_at, finished=self._last_scan_finished_at,
                ports=ports_tuple, timeout=timeout, max_concurrent=max_concurrent,
                include_public_ips=include_public_ips, discovered=len(frozen),
                eligible=eligible, skipped=skipped, reasons=discovery_reasons,
            )
            saved = False
            if self._history is not None and not self._closed:
                try:
                    self._history_status = await self._history.async_append(snapshot)
                    saved = self._history_status == "saved"
                except (ValueError,TypeError,OSError):
                    # Scan remains successful; never claim the history was saved.
                    self._history_status = "save_failed"
                    _LOGGER.warning("Completed scan history unavailable")
            if self.on_scan_outcomes is not None and not self._closed:
                try:
                    self.on_scan_outcomes(dict(outcomes))
                except Exception:  # a Repairs update must never fail a completed scan
                    _LOGGER.warning("Scan problem report could not be updated", exc_info=True)
            # A scan cut off by an unload and not saved leaves no trace: the next
            # scan reports its new devices, so they are not reported twice.
            new_ids = self._emit_new_device_event(snapshot) if saved or not self._closed else frozenset()
            if new_ids and self.on_new_devices is not None and not self._closed:
                try:
                    self.on_new_devices(self._new_device_details(snapshot, new_ids))
                except Exception:  # a notification must never fail a completed scan
                    _LOGGER.warning("New device notification could not be scheduled", exc_info=True)
            if self._known is not None and not self._closed:
                self._event_baseline = self._known.update(
                    self._event_baseline, snapshot, self._new_devices, self._last_coverage,
                    self._detection, self._baseline_since,
                )
                await self._known.async_save()
            # Entities are refreshed when _scan_activity ends, right after this.
            # The operation has finished; the lock exits before the caller sees this result.
            return self.get_status() | {"queued": False}

    @asynccontextmanager
    async def _scan_activity(self):
        """Mark a scan as running for native entities, also when it fails."""
        self._scanning = True
        self._notify_listeners()
        try:
            yield
        finally:
            self._scanning = False
            self._notify_listeners()

    @property
    def scan_in_progress(self) -> bool:
        """True while an explicitly requested scan holds the scan lock."""
        return self._scanning

    def observations(self) -> dict[str, int | None]:
        """Counts from the last completed scan; None when it could not tell.

        ``new_devices`` follows exactly the ``ha_network_map_new_device`` rule
        (``scan_history.new_device_step``): 0 for the scan that set the
        starting point, the number of new devices that answered the scan
        themselves after a comparable full scan, and None before the first
        full scan or after a partial one. ``unidentified_devices`` counts
        scanned devices without a stable identity (no device or MAC, or shared).
        """
        return {
            "new_devices": self._new_devices,
            "unidentified_devices": self._unidentified_devices,
            "coverage": self._last_coverage,
        }

    def detection(self) -> dict[str, str | None]:
        """Why the new-device state is what it is (a word and a time, no device data)."""
        return {"detection": self._detection, "baseline_since": self._baseline_since}

    def close(self) -> None:
        """Reject late capture after integration unload without new probes."""
        self._closed = True
        self._listeners.clear()

    def async_add_listener(self, listener):
        """Subscribe a native entity to successful, explicitly requested scans."""
        self._listeners.add(listener)

        def _unsubscribe() -> None:
            self._listeners.discard(listener)

        return _unsubscribe

    def _notify_listeners(self) -> None:
        for listener in tuple(self._listeners):
            try:
                listener()
            except Exception:  # pragma: no cover - an entity must not break scanning
                _LOGGER.exception("Network Map observability listener failed")

    def caught_up_devices(self) -> list[dict[str, Any]]:
        """New devices of saved scans whose run ended before it could announce them."""
        found = self._known.caught_up if self._known is not None else []
        return [item for snapshot, new_ids in found for item in self._new_device_details(snapshot, new_ids)]

    def _new_device_details(self, snapshot: dict[str, Any], new_ids) -> list[dict[str, Any]]:
        """Name, vendor and IP of the proven new devices; hidden ones left out.

        The MAC address is never included: notifications may leave the home
        through a phone's push service.
        """
        rows = {row["stable_id"]: row for row in snapshot["records"] if row["stable_id"] in new_ids}
        vendors = {}
        for device in self._devices.values():
            identity = _identity(device.to_dict())
            if identity in rows and device.manufacturer:
                vendors[identity] = device.manufacturer
        hidden = self._hidden.ids() if self._hidden is not None else frozenset()
        return [
            {"id": identity, "name": rows[identity]["name"], "vendor": vendors.get(identity), "ip": rows[identity]["ip"]}
            for identity in sorted(rows) if identity not in hidden
        ]

    def _emit_new_device_event(self, snapshot: dict[str, Any]) -> frozenset:
        """Emit one benign edge-triggered event for a proven newly known device.

        Returns the stable identities proven new by this scan (may be empty).
        """
        unidentified = snapshot.get("unknown_identity_count")
        self._unidentified_devices = unidentified if isinstance(unidentified, int) else None
        # A first sample or a changed measurement policy sets the starting
        # point (no device is new in it); an incomplete capture proves nothing.
        # Only a device that answered can be new.
        if self._known is not None:
            self._event_baseline = self._known.before_scan(self._event_baseline, snapshot)
        self._event_baseline, new_ids, coverage, reset = new_device_step(
            self._event_baseline, snapshot
        )
        new_count = None if new_ids is None else len(new_ids)
        self._new_devices = new_count
        self._last_coverage = coverage
        if reset:
            self._baseline_since = snapshot["finished_at"]
        self._detection = "partial" if new_ids is None else "baseline" if reset else "compared"
        if new_count:
            # The scanner helpers are also deliberately usable without a
            # running Home Assistant event bus. Production always has one;
            # a missing bus must not turn a completed scan into a failure.
            bus = getattr(self.hass, "bus", None)
            if bus is not None:
                bus.async_fire(EVENT_NEW_DEVICE, {"count": new_count})
        return new_ids or frozenset()

    def get_status(self) -> dict[str, Any]:
        # Counts (and the sensors built on them) cover exactly the devices the
        # map lists by default: addressed (IP or MAC) and not hidden. Addressless
        # registry/service records never appear on the map, so they never count.
        visible = self._visible_devices()
        reachable = sum(1 for d in visible if d.reachable is True)
        unreachable = sum(1 for d in visible if d.reachable is False)
        with_ip = sum(1 for d in visible if d.ip)
        return {
            "history_status": self._history_status,
            "device_count": len(visible),
            "with_ip": with_ip,
            "reachable": reachable,
            "unreachable": unreachable,
            "last_scan_started_at": self._last_scan_started_at,
            "last_scan_finished_at": self._last_scan_finished_at,
            "queued": self._scan_lock.locked(),
        }

    # ---------------------------------------------------------- discovery

    def _ensure(self, key: str, *, name: str, source: str) -> Device:
        dev = self._devices.get(key)
        if dev is None:
            dev = Device(key=key, name=name)
            self._devices[key] = dev
        elif not dev.name:
            dev.name = name
        dev.sources.append(source)
        return dev

    def _merge_registry_sources(self) -> None:
        reg = dr.async_get(self.hass)
        ent_reg = er.async_get(self.hass)
        # Build a quick (device_id -> [entity_id]) lookup.
        ent_by_device: dict[str, list[str]] = {}
        for entry in ent_reg.entities.values():
            if entry.device_id:
                ent_by_device.setdefault(entry.device_id, []).append(entry.entity_id)

        for d in _registry_devices(reg):
            mac = next(
                (
                    _normalize_mac(c[1])
                    for c in d.connections
                    if isinstance(c, (list, tuple)) and len(c) == 2 and c[0] == dr.CONNECTION_NETWORK_MAC
                ),
                None,
            )
            ip = _ip_from_url(d.configuration_url)
            key = mac or ip or f"device:{d.id}"
            name = d.name_by_user or d.name or "Unknown"
            dev = self._ensure(key, name=name, source="device_registry")
            if dev.device_id is not None and dev.device_id != d.id:
                self._ambiguous_keys.add(key)
            dev.device_id = d.id
            connection_types = {c[0] for c in d.connections if isinstance(c, (list, tuple)) and len(c) == 2}
            dev.kind = "bluetooth" if "bluetooth" in connection_types else "zigbee" if "zigbee" in connection_types else "other" if connection_types else "service"
            if mac and not dev.mac:
                dev.mac = mac
            if ip and not dev.ip:
                dev.ip = ip
            if d.manufacturer and not dev.manufacturer:
                dev.manufacturer = d.manufacturer
            if d.model and not dev.model:
                dev.model = d.model
            for entity_id in ent_by_device.get(d.id, []):
                dev.entity_ids.append(entity_id)

    def _merge_entity_sources(self) -> None:
        # Pick up `device_tracker.*` entities that aren't already covered
        # by the device registry.
        known_entities = {
            entity_id: device for device in self._devices.values() for entity_id in device.entity_ids
        }
        for state in self.hass.states.async_all("device_tracker"):
            attrs = state.attributes or {}
            ip = _normalize_ip(
                attrs.get("ip_address")
                or attrs.get("ip")
                or attrs.get("local_ip")
                or attrs.get("host_ip")
            )
            mac = _normalize_mac(
                attrs.get("mac_address") or attrs.get("mac") or attrs.get("host_mac")
            )
            if not (ip or mac):
                continue
            registered = known_entities.get(state.entity_id)
            key = registered.key if registered else mac or ip
            name = attrs.get("friendly_name") or state.entity_id.split(".")[1]
            dev = self._ensure(key, name=name, source="device_tracker")
            if ip and not dev.ip:
                dev.ip = ip
            if mac and not dev.mac:
                dev.mac = mac
            dev.entity_ids.append(state.entity_id)

    def _merge_optional_discovery_sources(self) -> None:
        # Zeroconf / DHCP discovery data, if those integrations are loaded.
        # These caches are intentionally read defensively — Home Assistant
        # does not guarantee a stable internal shape for them.
        zc = self.hass.data.get("zeroconf")
        if zc and hasattr(zc, "_cache"):
            try:
                cache = list(getattr(zc, "_cache", {}).values())
                if len(cache) > 200:
                    self._discovery_reasons.append("zeroconf_cap")
                for info in cache[:200]:
                    addresses = getattr(info, "addresses_by_version", None) or {}
                    flat: list[str] = []
                    for vlist in addresses.values():
                        flat.extend(vlist or [])
                    ip = next((valid for a in flat if (valid := _normalize_ip(a))), None)
                    name = getattr(info, "name", None) or "zeroconf"
                    if ip:
                        dev = self._ensure(ip, name=name, source="zeroconf")
                        if not dev.ip:
                            dev.ip = ip
            except Exception:  # pragma: no cover - defensive
                self._discovery_reasons.append("zeroconf_unreadable")
                _LOGGER.debug("Zeroconf merge skipped", exc_info=True)

        dhcp_state = self.hass.data.get("dhcp")
        if dhcp_state and hasattr(dhcp_state, "address_data"):
            try:
                cache = list(getattr(dhcp_state, "address_data", {}).items())
                if len(cache) > 200:
                    self._discovery_reasons.append("dhcp_cap")
                for address, info in cache[:200]:
                    ip = _normalize_ip(address)
                    mac = _normalize_mac(info.get("macaddress") if isinstance(info, dict) else None)
                    hostname = info.get("hostname") if isinstance(info, dict) else None
                    if not (mac or ip):
                        continue
                    key = mac or ip
                    dev = self._ensure(key, name=hostname or ip or mac, source="dhcp")
                    if not dev.ip:
                        dev.ip = ip
                    if mac and not dev.mac:
                        dev.mac = mac
            except Exception:  # pragma: no cover - defensive
                self._discovery_reasons.append("dhcp_unreadable")
                _LOGGER.debug("DHCP merge skipped", exc_info=True)

    # ---------------------------------------------------------- probe

    @staticmethod
    async def _tcp_check(ip: str, port: int, timeout: float) -> bool:
        try:
            fut = asyncio.open_connection(ip, port)
            reader, writer = await asyncio.wait_for(fut, timeout=timeout)
        except (asyncio.TimeoutError, ConnectionRefusedError, OSError):
            return False
        try:
            writer.close()
            await writer.wait_closed()
        except Exception:  # pragma: no cover - defensive
            pass
        return True

    @staticmethod
    async def _tcp_status(ip: str, port: int, timeout: float) -> str:
        """Probe one TCP port, distinguishing host-up from host-down.

        Returns ``"open"`` (port accepts connections), ``"refused"`` (the host
        actively refused — it is up but the port is closed) or ``"down"`` (no
        response within the timeout, i.e. host unreachable/filtered). The
        refused vs down distinction is what lets the scanner mark live devices
        with no scannable open port as reachable instead of unreachable.
        ``"blocked"`` (this system refused the connection: permission denied)
        and ``"no_route"`` (this host has no route to that network) count as
        not reachable too; they only feed the Repairs check (5.4.3).
        """
        try:
            fut = asyncio.open_connection(ip, port)
            reader, writer = await asyncio.wait_for(fut, timeout=timeout)
        except ConnectionRefusedError:
            return "refused"
        except PermissionError:
            return "blocked"
        except asyncio.TimeoutError:
            return "down"
        except OSError as err:
            if err.errno in (errno.ENETUNREACH, errno.ENETDOWN):
                return "no_route"
            if err.errno in (errno.EPERM, errno.EACCES):
                return "blocked"
            return "down"
        try:
            writer.close()
            await writer.wait_closed()
        except Exception:  # pragma: no cover - defensive
            pass
        return "open"
