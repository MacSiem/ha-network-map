"""Validated completed TCP snapshots and comparison; no HA I/O or network."""
from __future__ import annotations

from collections import Counter
from copy import deepcopy
from datetime import datetime, timedelta, timezone
import ipaddress
import json
import math
import re
from typing import Any
from uuid import UUID, uuid4

SCHEMA = 2
MAX_SNAPSHOTS = 30
MAX_RECORDS = 256
MAX_BYTES = 8 * 1024 * 1024
MAX_AGE = timedelta(days=30)
SOURCE = "ha_server_tcp"
SKIPS = {"no_ip", "public_ip", "device_cap"}
REASONS = SKIPS | {"zeroconf_cap", "dhcp_cap", "zeroconf_unreadable", "dhcp_unreadable", "unknown_identity"}

def _utc(value: Any) -> datetime:
    if not isinstance(value, str) or not value.endswith("Z"):
        raise ValueError("UTC timestamp required")
    try:
        result = datetime.fromisoformat(value[:-1] + "+00:00")
    except ValueError as err:
        raise ValueError("Invalid timestamp") from err
    if result.utcoffset() != timedelta(0):
        raise ValueError("UTC timestamp required")
    return result

def _stamp(value: float) -> str:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError("Invalid timestamp")
    return datetime.fromtimestamp(value, timezone.utc).isoformat().replace("+00:00", "Z")

def _integer(value: Any, minimum: int = 0, maximum: int = 1000000) -> bool:
    return type(value) is int and minimum <= value <= maximum

def _text(value: Any, maximum: int = 256) -> bool:
    return isinstance(value, str) and 0 < len(value) <= maximum and not any(ord(c) < 32 for c in value)

def _mac(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    value = value.strip().lower().replace("-", ":").replace(".", "")
    if re.fullmatch(r"[a-f0-9]{12}", value):
        value = ":".join(value[i:i+2] for i in range(0,12,2))
    return value if re.fullmatch(r"(?:[a-f0-9]{2}:){5}[a-f0-9]{2}", value) else None

def _identity(row: dict) -> str | None:
    if _text(row.get("device_id"), 128):
        return "device:" + row["device_id"]
    mac = _mac(row.get("mac"))
    return "mac:" + mac if mac else None

def valid_ports(value: Any) -> bool:
    """The measured TCP ports as scans store them: 1 to 12, sorted, no repeats."""
    return isinstance(value,list) and 1 <= len(value) <= 12 and all(_integer(port,1,65535) for port in value) and value == sorted(set(value))

def valid_limits(timeout: Any, max_concurrent: Any) -> bool:
    """Probe timeout in seconds and concurrency within the scan limits."""
    return type(timeout) in (float,int) and .05 <= timeout <= 5 and _integer(max_concurrent,1,64)

def validate_snapshot(value: Any) -> dict:
    """Reject untrusted/malformed payloads, including forged coverage/identity."""
    keys = {"schema", "id", "completed", "source", "started_at", "finished_at", "method", "scope", "mode", "caps", "discovered_count", "eligible_count", "target_count", "completed_count", "skipped", "coverage", "reasons", "unknown_identity_count", "records"}
    if not isinstance(value, dict) or set(value) != keys or type(value["schema"]) is not int or value["schema"] != SCHEMA or value["completed"] is not True or value["source"] != SOURCE:
        raise ValueError("Not a validated completed snapshot")
    try:
        UUID(value["id"])
    except (ValueError, TypeError, AttributeError) as err:
        raise ValueError("Invalid snapshot ID") from err
    if _utc(value["finished_at"]) < _utc(value["started_at"]):
        raise ValueError("Completion precedes start")
    method = value["method"]
    if not isinstance(method, dict) or set(method) != {"protocol","ports","timeout","max_concurrent"} or method["protocol"] != "tcp_connect_v1":
        raise ValueError("Invalid method")
    ports = method["ports"]
    if not valid_ports(ports):
        raise ValueError("Invalid ports")
    if not valid_limits(method["timeout"],method["max_concurrent"]):
        raise ValueError("Invalid method limits")
    scope = value["scope"]
    if not isinstance(scope,dict) or set(scope) != {"discovery","include_public_ips"} or scope["discovery"] != "ha_known_devices_v1" or type(scope["include_public_ips"]) is not bool or value["mode"] != "tcp":
        raise ValueError("Invalid configured scope")
    if value["caps"] != {"devices":MAX_RECORDS,"optional_cache":200} or any(type(n) is not int for n in value["caps"].values()):
        raise ValueError("Invalid caps")
    for key in ("discovered_count","eligible_count","target_count","completed_count","unknown_identity_count"):
        if not _integer(value[key]):
            raise ValueError("Invalid count")
    skipped = value["skipped"]
    if not isinstance(skipped,dict) or set(skipped) - SKIPS or any(not _integer(n) for n in skipped.values()):
        raise ValueError("Invalid skipped counts")
    reasons = value["reasons"]
    if not isinstance(reasons,list) or any(not isinstance(r,str) or r not in REASONS for r in reasons) or reasons != sorted(set(reasons)):
        raise ValueError("Invalid reasons")
    records = value["records"]
    if not isinstance(records,list) or len(records) > MAX_RECORDS or value["target_count"] != len(records) or value["completed_count"] != len(records):
        raise ValueError("Incomplete scan")
    if value["eligible_count"] != len(records) + skipped.get("device_cap",0) or value["discovered_count"] != value["eligible_count"] + skipped.get("public_ip",0) + skipped.get("no_ip",0):
        raise ValueError("Inconsistent counts")
    identities = []
    macs = []
    for row in records:
        if not isinstance(row,dict) or set(row) != {"stable_id","identity_state","device_id","mac","name","ip","reachable","open_ports"} or not _text(row["name"],256):
            raise ValueError("Invalid record")
        if row["device_id"] is not None and not _text(row["device_id"],128):
            raise ValueError("Invalid registry ID")
        if row["mac"] is not None and _mac(row["mac"]) != row["mac"]:
            raise ValueError("Invalid MAC")
        try:
            if str(ipaddress.ip_address(row["ip"])) != row["ip"]:
                raise ValueError("Noncanonical IP")
        except (ValueError,TypeError) as err:
            raise ValueError("Invalid measured IP") from err
        if type(row["reachable"]) is not bool or not isinstance(row["open_ports"],list) or any(p not in ports or type(p) is not int for p in row["open_ports"]) or row["open_ports"] != sorted(set(row["open_ports"])) or (row["open_ports"] and not row["reachable"]):
            raise ValueError("Invalid TCP measurement")
        identities.append(_identity(row));macs.append(row["mac"])
    counts = Counter(identities);mac_counts = Counter(macs)
    unknown = 0
    for row, identity in zip(records,identities):
        ambiguous = identity is not None and (counts[identity] > 1 or (row["mac"] and mac_counts[row["mac"]] > 1))
        state = "missing" if identity is None else "ambiguous" if ambiguous else "stable"
        if row["identity_state"] != state or row["stable_id"] != (identity if state == "stable" else None):
            raise ValueError("Invalid stable identity")
        unknown += state != "stable"
    if value["unknown_identity_count"] != unknown:
        raise ValueError("Invalid identity count")
    if any(n > 0 and key not in reasons for key,n in skipped.items()) or (unknown > 0) != ("unknown_identity" in reasons):
        raise ValueError("Missing coverage reason")
    coverage = "partial" if reasons or any(skipped.values()) or unknown else "full"
    if value["coverage"] != coverage:
        raise ValueError("Invalid coverage")
    return deepcopy(value)

def build_snapshot(rows: list[dict], *, started: float, finished: float, ports, timeout, max_concurrent, include_public_ips, discovered, eligible, skipped, reasons) -> dict:
    """Called only by scanner after every frozen target's TCP work completes."""
    records = []
    for row in rows:
        name = str(row.get("name") or "Unknown")
        name = "".join(c for c in name if ord(c) >= 32)[:256] or "Unknown"
        records.append({"device_id":row.get("device_id"),"mac":_mac(row.get("mac")),"name":name,"ip":row.get("ip"),"reachable":row.get("reachable"),"open_ports":sorted(set(row.get("open_ports",[]))),"stable_id":None,"identity_state":"missing"})
    identities = Counter(_identity(row) for row in records)
    macs = Counter(row["mac"] for row in records)
    unknown = 0
    for row in records:
        identity = _identity(row)
        row["identity_state"] = "missing" if identity is None else "ambiguous" if identities[identity] > 1 or (row["mac"] and macs[row["mac"]] > 1) else "stable"
        row["stable_id"] = identity if row["identity_state"] == "stable" else None
        unknown += row["identity_state"] != "stable"
    reasons = set(reasons) | {reason for reason,n in skipped.items() if n}
    if unknown:
        reasons.add("unknown_identity")
    snapshot = {"schema":SCHEMA,"id":str(uuid4()),"completed":True,"source":SOURCE,"started_at":_stamp(started),"finished_at":_stamp(finished),"method":{"protocol":"tcp_connect_v1","ports":sorted(set(ports)),"timeout":timeout,"max_concurrent":max_concurrent},"scope":{"discovery":"ha_known_devices_v1","include_public_ips":include_public_ips},"mode":"tcp","caps":{"devices":MAX_RECORDS,"optional_cache":200},"discovered_count":discovered,"eligible_count":eligible,"target_count":len(records),"completed_count":len(records),"skipped":dict(skipped),"coverage":"partial" if reasons else "full","reasons":sorted(reasons),"unknown_identity_count":unknown,"records":records}
    return validate_snapshot(snapshot)

# Skips the scan policy never measures: devices without an IP address (for
# example Zigbee or Bluetooth) and public addresses outside the private scope.
NOT_IP_SCAN_TARGETS = frozenset({"no_ip", "public_ip"})

def scan_coverage(snapshot: dict) -> str:
    """"full" when the scan measured every device it can probe, else "partial".

    The one rule for new-device detection, the comparison and the coverage
    shown to an administrator. The saved ``coverage`` field also counts devices
    without an IP and out-of-scope public addresses; it stays as it is in the
    file (older versions validate it) and is never shown directly.
    """
    complete = all(reason in NOT_IP_SCAN_TARGETS for reason in snapshot["reasons"])
    return "full" if complete else "partial"

def new_device_evidence(snapshot: dict) -> tuple[str, frozenset, frozenset, tuple]:
    """Coverage, identities, answering identities and policy fingerprint of a scan.

    Coverage counts only the targets this scan policy can probe: devices without
    an IP and out-of-scope public addresses are left out. It is partial when
    discovery was incomplete, the device cap was hit or a target has no stable
    identity. A target that did not answer (timeout or connection error) does
    not make the scan partial; it only cannot be reported as new itself.
    """
    identities = frozenset(row["stable_id"] for row in snapshot["records"] if row["stable_id"])
    answered = frozenset(
        row["stable_id"] for row in snapshot["records"] if row["stable_id"] and row["reachable"] is True
    )
    method, scope = snapshot["method"], snapshot["scope"]
    fingerprint = (tuple(method["ports"]), method["timeout"], method["max_concurrent"], scope["include_public_ips"])
    return scan_coverage(snapshot), identities, answered, fingerprint

def new_device_step(baseline, snapshot: dict):
    """Apply one completed scan to the new-device baseline, with the details.

    Returns ``(baseline, new_ids, coverage, reset)``. ``new_ids`` is the set of
    stable identities proven new by this scan, or None when the scan cannot
    prove anything. ``reset`` is True when this scan became the starting point
    (the first full scan, or the first one with another measurement policy).

    * a partial scan leaves the baseline unchanged and reports nothing (None);
    * the first scan, or one with another measurement policy, sets the baseline
      from every listed identity, answering or not, and reports no new device
      (an empty set), so a device asleep at that time is known when it wakes up.
      Devices known before stay known (5.4.4): other settings do not make a
      device that is away during that scan new when it comes back;
    * otherwise only identities that answered this scan themselves and are not
      in the baseline are new. A newly listed device that did not answer is
      left out of the baseline so it is reported once it answers;
    * a known device stays known when it is missing from a later listing (for
      example a phone away from home), so it is not new when it comes back.
    """
    coverage, identities, answered, fingerprint = new_device_evidence(snapshot)
    if coverage != "full":
        return baseline, None, coverage, False
    if baseline is None or baseline[1] != fingerprint:
        known = baseline[0] if baseline else frozenset()
        return (known | identities, fingerprint), frozenset(), coverage, True
    known = baseline[0]
    return (known | answered, fingerprint), frozenset(answered - known), coverage, False

def advance_new_device_baseline(baseline, snapshot: dict):
    """Apply one completed scan to the new-device baseline.

    Returns ``(baseline, new_count, coverage)``; ``new_count`` is None when the
    scan cannot prove anything (partial coverage). Shared by the live
    ``ha_network_map_new_device`` event and the baseline restored from saved
    scans. Since 5.4.3 the scan that sets the baseline reports 0 new devices
    instead of None: nothing in it is new, because it is the starting point.
    See :func:`new_device_step` for the rules.
    """
    baseline, new_ids, coverage, _reset = new_device_step(baseline, snapshot)
    return baseline, (None if new_ids is None else len(new_ids)), coverage

def replay_new_device_baseline(snapshots_oldest_first, baseline=None, baseline_since=None) -> dict:
    """Replay saved scans oldest first with the live rule (used after a restart).

    ``baseline`` and ``baseline_since`` continue from a remembered starting point.

    ``detection`` is ``not_scanned`` (no saved scan), ``baseline`` (the last
    full scan set the starting point), ``compared`` (the last full scan was
    compared with the starting point) or ``partial`` (the last scan could not
    prove anything). ``baseline_since`` is the finish time of the scan that set
    the current starting point.
    """
    new_ids = coverage = None
    detection = "not_scanned"
    for snapshot in snapshots_oldest_first:
        baseline, new_ids, coverage, reset = new_device_step(baseline, snapshot)
        if reset:
            baseline_since = snapshot["finished_at"]
        detection = "partial" if new_ids is None else "baseline" if reset else "compared"
    return {"baseline": baseline, "new_ids": new_ids, "coverage": coverage,
            "detection": detection, "baseline_since": baseline_since}

def retain(snapshots: list[dict], now: datetime) -> list[dict]:
    return sorted((deepcopy(s) for s in snapshots if now-MAX_AGE <= _utc(s["finished_at"]) <= now+timedelta(minutes=5)),key=lambda s:_utc(s["finished_at"]),reverse=True)[:MAX_SNAPSHOTS]

def decode_history(payload: Any, now: datetime) -> tuple[list[dict],str]:
    if payload is None:
        return [], "empty"
    if not isinstance(payload,dict) or type(payload.get("schema")) is not int:
        raise ValueError("Invalid history")
    schema = payload["schema"]
    if schema not in (1,SCHEMA):
        raise ValueError("Unsupported history schema; do not overwrite")
    key = "scans" if schema == 1 else "snapshots"
    if set(payload) != {"schema",key}:
        raise ValueError("Invalid history envelope")
    if len(json.dumps(payload,allow_nan=False).encode()) > MAX_BYTES:
        raise ValueError("History is too large")
    rows = payload[key]
    if not isinstance(rows,list) or len(rows) > MAX_SNAPSHOTS:
        raise ValueError("Invalid history limit")
    validated = [validate_snapshot(row) for row in rows]
    if len({row["id"] for row in validated}) != len(validated):
        raise ValueError("Duplicate snapshots")
    if any(_utc(row["finished_at"]) > now+timedelta(minutes=5) for row in validated):
        raise ValueError("Future snapshot")
    return retain(validated,now), "migrated" if schema == 1 else "ready"

def metadata(snapshot: dict) -> dict:
    """What an administrator sees of a scan; coverage by the shared rule, also for older scans."""
    return {key:deepcopy(value) for key,value in snapshot.items() if key not in ("records","schema","completed")} | {"coverage":scan_coverage(snapshot)}

def compare_snapshots(before: dict | None, after: dict | None) -> dict:
    """Differences between two scans.

    Complete means the same as for new-device detection (``scan_coverage``), and
    ``reasons`` lists only what makes a scan incomplete; devices without an IP
    and public addresses left out stay visible in each scan's ``skipped``.
    ``new`` is every device listed only in the later scan; ``reachable`` in its
    row tells whether it answered, which new-device detection requires.
    """
    result = {"state":"no_data","comparable":False,"reasons":["missing_pair"],"before":metadata(before) if before else None,"after":metadata(after) if after else None,"counts":{"new":None,"not_in_scan":None,"ip_changed":None,"unchanged":None,"unknown":None},"changes":[]}
    if before is None or after is None:
        return result
    before,after = validate_snapshot(before),validate_snapshot(after)
    mismatch = [key+"_mismatch" for key in ("method","scope","mode","caps") if before[key] != after[key]]
    if before["id"] == after["id"] or _utc(before["finished_at"]) > _utc(after["finished_at"]):
        mismatch.append("invalid_order")
    if mismatch:
        result.update(state="unconfirmed",reasons=mismatch)
        return result
    result["counts"] = {key:0 for key in result["counts"]}
    complete = scan_coverage(before) == scan_coverage(after) == "full"
    result.update(state="success" if complete else "partial",comparable=True,reasons=sorted(set(before["reasons"]+after["reasons"])-NOT_IP_SCAN_TARGETS))
    old = {row["stable_id"]:row for row in before["records"] if row["stable_id"]}
    new = {row["stable_id"]:row for row in after["records"] if row["stable_id"]}
    for identity in sorted(old.keys() | new.keys()):
        a,b = old.get(identity),new.get(identity)
        kind = "ip_changed" if a and b and a["ip"] != b["ip"] else "unchanged" if a and b else "new" if b and complete else "not_in_scan" if a and complete else "unknown"
        result["counts"][kind] += 1
        result["changes"].append({"stable_id":identity,"kind":kind,"before":deepcopy(a),"after":deepcopy(b)})
    for side,snapshot in (("before",before),("after",after)):
        for row in snapshot["records"]:
            if not row["stable_id"]:
                result["counts"]["unknown"] += 1
                result["changes"].append({"stable_id":None,"kind":"unknown","before":deepcopy(row) if side == "before" else None,"after":deepcopy(row) if side == "after" else None})
    return result
