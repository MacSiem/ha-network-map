"""Repairs only where the user must act (5.4.3).

Network Map raises one Repairs issue when a scan could not reach the network at
all, so every device would look offline for a reason the user has to fix:

* ``scan_blocked``: the system refused every connection attempt (permission
  denied, for example a firewall, AppArmor or a container setting);
* ``no_network``: the Home Assistant host had no route to any scanned address.

Ordinary results (some devices offline, a device that does not answer, no
devices to scan) never raise an issue. The next scan that reaches the network
removes it. Issues carry counts only, no addresses.
"""

from __future__ import annotations

from homeassistant.core import HomeAssistant
from homeassistant.helpers import issue_registry as ir

from .const import DOMAIN

ISSUES = ("scan_blocked", "no_network")


def scan_issue(outcomes: dict[str, int]) -> str | None:
    """The issue a scan's probe outcomes call for, or None (``ok`` when nothing to fix).

    ``outcomes`` counts probe results: open, refused, down, blocked, no_route.
    Returns None when nothing was probed (no verdict either way).
    """
    total = sum(outcomes.values())
    if not total:
        return None
    if outcomes.get("open", 0) or outcomes.get("refused", 0) or outcomes.get("down", 0):
        return "ok"
    return "scan_blocked" if outcomes.get("blocked", 0) else "no_network"


def async_update_scan_issues(hass: HomeAssistant, outcomes: dict[str, int]) -> str | None:
    """Create or remove the Repairs issue after a completed scan."""
    verdict = scan_issue(outcomes)
    if verdict is None:
        return None
    for issue in ISSUES:
        if issue != verdict:
            ir.async_delete_issue(hass, DOMAIN, issue)
    if verdict in ISSUES:
        ir.async_create_issue(
            hass, DOMAIN, verdict, is_fixable=False, is_persistent=False,
            severity=ir.IssueSeverity.ERROR, translation_key=verdict,
            translation_placeholders={"count": str(sum(outcomes.values()))},
        )
    return verdict


def current_scan_issue(hass: HomeAssistant) -> str | None:
    """The open Repairs issue of this integration, read from the issue registry.

    The card shows the same problem Repairs shows (5.4.3): one source of truth.
    """
    registry = ir.async_get(hass)
    for issue in ISSUES:
        if registry.async_get_issue(DOMAIN, issue) is not None:
            return issue
    return None


def async_delete_scan_issues(hass: HomeAssistant) -> None:
    for issue in ISSUES:
        ir.async_delete_issue(hass, DOMAIN, issue)
