"""New-device notifications, out of the box (5.4.3).

When a scan proves devices that were never seen before (the rule of
``scan_history.new_device_step``: never on the first scan, which only sets the
starting point), Home Assistant shows one notification listing them: name,
vendor and IP address, never the MAC address. A later scan with more new
devices replaces that notification instead of adding another one. Optionally
the same text goes to phones chosen by an administrator (``notify.*``).

Each device is announced once: the memory is kept in the integration's own
storage, so a restart never repeats it. Which devices are new is decided by the
known devices (``known_devices.py``), which outlive the saved scans. On the
first start of 5.4.3 that memory is seeded with every device in the saved scans,
so an upgrade announces nothing that was already known. The notification goes away when an administrator hides
the listed devices, marks the list as checked or opens the Network Map panel,
or dismisses it in Home Assistant.
"""

from __future__ import annotations

import logging
import re
import time
from collections.abc import Callable, Iterable
from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.storage import Store

from .const import CONF_NOTIFY_NEW_DEVICES, CONF_NOTIFY_SERVICES, DOMAIN

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY = f"{DOMAIN}.notifications"
STORAGE_VERSION = 1
NOTIFICATION_ID = f"{DOMAIN}_new_devices"
TEST_NOTIFICATION_ID = f"{DOMAIN}_notification_test"
MAX_PENDING = 50
MAX_NOTIFIED = 4096
MAX_NOTIFY_SERVICES = 20
PHONE_LIST_LIMIT = 5
# notify.* services that are not a phone or a person to choose.
_NOT_A_TARGET = frozenset({"persistent_notification", "send_message"})
_SERVICE_NAME = re.compile(r"[a-z0-9_]{1,128}")
_ID_PREFIXES = ("device:", "mac:")

TEXT = {
    "en": {
        "title_one": "New device on the network",
        "title_many": "{count} new devices on the network",
        "intro": "Network Map found devices it had not seen before:",
        "outro": ("Administrators can review them in **Network Map** in the sidebar. Opening it, hiding the "
                  "devices or dismissing this notification marks them as checked."),
        "more": "and {count} more",
        "no_vendor": "unknown vendor",
        "test_title": "Network Map: test notification",
        "test_message": "Test notification. New devices on your network will be reported like this.",
    },
    "pl": {
        "title_one": "Nowe urządzenie w sieci",
        "title_many": "Nowe urządzenia w sieci: {count}",
        "intro": "Mapa sieci znalazła urządzenia, których wcześniej nie widziała:",
        "outro": ("Administrator może je sprawdzić w **Mapie sieci** na pasku bocznym. Otwarcie mapy, ukrycie "
                  "urządzeń albo zamknięcie tego powiadomienia oznacza je jako sprawdzone."),
        "more": "i {count} więcej",
        "no_vendor": "nieznany producent",
        "test_title": "Mapa sieci: powiadomienie testowe",
        "test_message": "Powiadomienie testowe. Tak będą zgłaszane nowe urządzenia w Twojej sieci.",
    },
}


def language(hass: HomeAssistant) -> str:
    """Notifications use the Home Assistant system language (pl or en)."""
    return "pl" if str(getattr(hass.config, "language", "") or "").lower().startswith("pl") else "en"


def notification_settings(options: Any) -> dict[str, Any]:
    """Effective settings: on by default (security relevant), no phones."""
    options = options if isinstance(options, dict) else {}
    enabled = options.get(CONF_NOTIFY_NEW_DEVICES)
    services = options.get(CONF_NOTIFY_SERVICES)
    return {
        "enabled": enabled if isinstance(enabled, bool) else True,
        "notify_services": sorted({s for s in services if isinstance(s, str) and _SERVICE_NAME.fullmatch(s)})
        if isinstance(services, list) else [],
    }


def validate_notification_settings(value: Any) -> dict[str, Any]:
    """A complete settings object; services are notify.<name> without the domain."""
    if not isinstance(value, dict) or set(value) - {"enabled", "notify_services"}:
        raise ValueError("Unknown notification settings")
    if "enabled" in value and not isinstance(value["enabled"], bool):
        raise ValueError("enabled must be true or false")
    services = value.get("notify_services", [])
    if not isinstance(services, list) or len(services) > MAX_NOTIFY_SERVICES or any(
            not isinstance(item, str) or not _SERVICE_NAME.fullmatch(item) for item in services):
        raise ValueError("notify_services must be a list of notify service names")
    return {"enabled": value.get("enabled", True), "notify_services": sorted(set(services))}


def available_notify_services(hass: HomeAssistant) -> list[str]:
    """notify.* services an administrator can choose (phones, people, groups)."""
    services = hass.services.async_services_for_domain("notify")
    return sorted(name for name in services if name not in _NOT_A_TARGET)


def _markdown(text: Any) -> str:
    """Device names come from integrations: never let them format the message."""
    return re.sub(r"([\\`*_{}\[\]()#+!|<>~])", r"\\\1", str(text))


def _valid_device(item: Any) -> bool:
    return (isinstance(item, dict) and set(item) == {"id", "name", "vendor", "ip", "found_at"}
            and isinstance(item["id"], str) and item["id"].startswith(_ID_PREFIXES) and len(item["id"]) <= 300
            and isinstance(item["name"], str) and 0 < len(item["name"]) <= 256
            and (item["vendor"] is None or (isinstance(item["vendor"], str) and len(item["vendor"]) <= 256))
            and isinstance(item["ip"], str) and len(item["ip"]) <= 64
            and isinstance(item["found_at"], (int, float)) and not isinstance(item["found_at"], bool))


class NewDeviceNotifier:
    """Announce each proven new device once; one Home Assistant notification."""

    def __init__(self, hass: HomeAssistant, settings: Callable[[], dict[str, Any]], store: Store | None = None) -> None:
        self.hass = hass
        self._settings = settings
        self._store = store if store is not None else Store(hass, STORAGE_VERSION, STORAGE_KEY, private=True)
        self._pending: list[dict[str, Any]] = []
        self._notified: list[str] = []
        # Announced at a start, phones not told yet.
        self._phones_waiting: list[dict[str, Any]] = []
        self._from_file = False
        self._shown = False
        self._unsub_dismiss: Callable[[], None] | None = None

    # ------------------------------------------------------------ storage

    async def async_load(self, known: Callable[[], Iterable[str]]) -> None:
        """Load the memory; on the first 5.4.3 start seed it with known devices."""
        try:
            data = await self._store.async_load()
        except Exception:  # noqa: BLE001 - a broken file must not stop the integration
            _LOGGER.warning("Network Map notification memory could not be read; starting with saved scans")
            data = None
        if data is None:
            # Upgrade or new installation: every device in a saved scan is known.
            self._notified = sorted({i for i in known() if isinstance(i, str)})[-MAX_NOTIFIED:]
            self._pending = []
            await self._async_save()
        else:
            self._from_file = True
            pending = data.get("pending") if isinstance(data, dict) else None
            notified = data.get("notified") if isinstance(data, dict) else None
            self._pending = [dict(item) for item in pending if _valid_device(item)][-MAX_PENDING:] \
                if isinstance(pending, list) else []
            self._notified = [i for i in notified if isinstance(i, str)][-MAX_NOTIFIED:] \
                if isinstance(notified, list) else []
            waiting = data.get("phones_waiting") if isinstance(data, dict) else None
            self._phones_waiting = [dict(item) for item in waiting if _valid_device(item)][-MAX_PENDING:] \
                if isinstance(waiting, list) else []
            known_ids = set(self._notified)
            self._notified += [item["id"] for item in self._pending if item["id"] not in known_ids]
        self._listen_for_dismiss()
        if self._pending and self._settings()["enabled"]:
            # Persistent notifications live in memory only: show the unchecked
            # list again after a restart. Phones are never notified again.
            self._show()

    async def _async_save(self) -> bool:
        try:
            await self._store.async_save({"pending": self._pending, "notified": self._notified,
                                          "phones_waiting": self._phones_waiting})
        except Exception:  # noqa: BLE001 - the memory in this run still prevents repeats
            _LOGGER.warning("Network Map notification memory could not be saved")
            return False
        return True

    def pending(self) -> list[dict[str, Any]]:
        """Devices announced and not checked yet (administrators only)."""
        return [dict(item) for item in self._pending]

    def remembered_ids(self) -> list[str]:
        """Devices an earlier run remembered; empty when the memory was just created."""
        return list(self._notified) if self._from_file else []

    @property
    def from_earlier_run(self) -> bool:
        """Whether Network Map ran here before (its memory was on disk)."""
        return self._from_file

    @property
    def phones_waiting(self) -> bool:
        return bool(self._phones_waiting)

    def notified_count(self) -> int:
        return len(self._notified)

    # ------------------------------------------------------------ new devices

    @callback
    def schedule(self, devices: list[dict[str, Any]]) -> None:
        """Called by the scanner after a scan proved new devices; never blocks it."""
        if devices:
            self.hass.async_create_task(self.async_new_devices(devices), f"{DOMAIN}_new_device_notification")

    async def async_new_devices(self, devices: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Announce the devices never announced before, also to phones; returns them."""
        fresh = await self.async_announce(devices)
        if fresh:
            await self.async_notify_phones(fresh)
        return fresh

    async def async_announce(self, devices: list[dict[str, Any]], phones_later: bool = False) -> list[dict[str, Any]]:
        """Remember and show the devices never announced before; returns them.

        ``phones_later`` keeps them on disk for ``async_notify_waiting_phones``.
        """
        known = set(self._notified)
        now = time.time()
        fresh = []
        for device in devices:
            item = {"id": device.get("id"), "name": str(device.get("name") or "")[:256] or "?",
                    "vendor": (str(device["vendor"])[:256] or None) if device.get("vendor") else None,
                    "ip": str(device.get("ip") or "")[:64], "found_at": now}
            if _valid_device(item) and item["id"] not in known:
                known.add(item["id"])
                fresh.append(item)
        if not fresh:
            return []
        self._notified = (self._notified + [item["id"] for item in fresh])[-MAX_NOTIFIED:]
        if not self._settings()["enabled"]:
            # Switched off: remember them, so switching on later does not
            # announce devices found while it was off.
            await self._async_save()
            return []
        self._pending = (self._pending + fresh)[-MAX_PENDING:]
        if phones_later:
            self._phones_waiting = (self._phones_waiting + fresh)[-MAX_PENDING:]
        # Saved before sending, so a restart in between never sends it twice.
        await self._async_save()
        self._show()
        return fresh

    async def async_notify_phones(self, devices: list[dict[str, Any]]) -> None:
        """Send announced devices to the phones an administrator chose."""
        title, message = self._phone_text(devices)
        await self._async_send_phones(title, message, self._settings()["notify_services"])

    async def async_notify_waiting_phones(self) -> None:
        """Tell the phones about devices announced at a start, once."""
        devices, self._phones_waiting = self._phones_waiting, []
        if not devices:
            return
        # Saved before sending, so a restart in between never sends it twice.
        await self._async_save()
        if self._settings()["enabled"]:
            await self.async_notify_phones(devices)

    async def async_acknowledge(self, device_ids: Iterable[str] | None = None) -> int:
        """Mark devices (or all) as checked; removes or updates the notification."""
        if device_ids is None:
            removed = len(self._pending)
            self._pending = []
        else:
            wanted = set(device_ids)
            before = len(self._pending)
            self._pending = [item for item in self._pending if item["id"] not in wanted]
            removed = before - len(self._pending)
        if not removed:
            return 0
        await self._async_save()
        if self._pending and self._settings()["enabled"]:
            self._show()
        else:
            self._dismiss()
        return removed

    async def async_settings_changed(self) -> None:
        """Switching notifications off removes the notification that is shown."""
        if not self._settings()["enabled"]:
            self._dismiss()
        elif self._pending and not self._shown:
            self._show()

    # ------------------------------------------------------------ delivery

    def _texts(self) -> dict[str, str]:
        return TEXT[language(self.hass)]

    def _line(self, item: dict[str, Any], markdown: bool) -> str:
        text = self._texts()
        name = _markdown(item["name"]) if markdown else item["name"]
        vendor = item["vendor"] or text["no_vendor"]
        vendor = _markdown(vendor) if markdown else vendor
        ip = _markdown(item["ip"]) if markdown else item["ip"]
        return f"- **{name}** ({vendor}), {ip}" if markdown else f"{name} ({vendor}), {ip}"

    def _title(self, count: int) -> str:
        text = self._texts()
        return text["title_one"] if count == 1 else text["title_many"].format(count=count)

    def _persistent_text(self) -> tuple[str, str]:
        text = self._texts()
        lines = "\n".join(self._line(item, True) for item in self._pending)
        return self._title(len(self._pending)), f"{text['intro']}\n\n{lines}\n\n{text['outro']}"

    def _phone_text(self, devices: list[dict[str, Any]]) -> tuple[str, str]:
        text = self._texts()
        lines = [self._line(item, False) for item in devices[:PHONE_LIST_LIMIT]]
        if len(devices) > PHONE_LIST_LIMIT:
            lines.append(text["more"].format(count=len(devices) - PHONE_LIST_LIMIT))
        return self._title(len(devices)), "\n".join(lines)

    def _show(self) -> None:
        from homeassistant.components import persistent_notification

        title, message = self._persistent_text()
        # The same ID replaces the earlier notification instead of adding one.
        persistent_notification.async_create(self.hass, message, title=title, notification_id=NOTIFICATION_ID)
        self._shown = True

    def _dismiss(self) -> None:
        from homeassistant.components import persistent_notification

        self._shown = False
        persistent_notification.async_dismiss(self.hass, NOTIFICATION_ID)

    def _listen_for_dismiss(self) -> None:
        """Dismissing the notification in Home Assistant marks the list as checked."""
        from homeassistant.components import persistent_notification

        register = getattr(persistent_notification, "async_register_callback", None)
        if register is None:  # pragma: no cover - every supported core has it
            return

        @callback
        def _changed(update_type, notifications) -> None:
            if (str(update_type) == "removed" and NOTIFICATION_ID in notifications
                    and self._shown and self._pending):
                self._shown = False
                self.hass.async_create_task(self.async_acknowledge(), f"{DOMAIN}_notification_dismissed")

        self._unsub_dismiss = register(self.hass, _changed)

    async def _async_send_phones(self, title: str, message: str, services: list[str]) -> dict[str, list[str]]:
        result: dict[str, list[str]] = {"delivered": [], "skipped": [], "failed": []}
        for service in services:
            if not self.hass.services.has_service("notify", service):
                _LOGGER.warning("Network Map: notify.%s is not available; skipped", service)
                result["skipped"].append(service)
                continue
            try:
                await self.hass.services.async_call("notify", service, {"title": title, "message": message},
                                                    blocking=True)
            except Exception as err:  # noqa: BLE001 - one phone must not stop the others
                _LOGGER.warning("Network Map: could not send the notification to notify.%s: %s", service, err)
                result["failed"].append(service)
            else:
                result["delivered"].append(service)
        return result

    async def async_send_test(self, settings: dict[str, Any] | None = None) -> dict[str, list[str]]:
        """One test notification in Home Assistant and on every chosen phone."""
        from homeassistant.components import persistent_notification

        settings = settings or self._settings()
        text = self._texts()
        persistent_notification.async_create(self.hass, text["test_message"], title=text["test_title"],
                                             notification_id=TEST_NOTIFICATION_ID)
        result = await self._async_send_phones(text["test_title"], text["test_message"], settings["notify_services"])
        result["delivered"].insert(0, "persistent_notification")
        return result

    def close(self) -> None:
        if self._unsub_dismiss is not None:
            self._unsub_dismiss()
            self._unsub_dismiss = None

