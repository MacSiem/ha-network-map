"""Native Network Map states for dashboards: counts only, no addresses or names."""

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.helpers.entity import EntityCategory

from .const import DATA_SCANNER, DOMAIN
from .native import NetworkMapNativeEntity


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    scanner = hass.data[DOMAIN][DATA_SCANNER]
    async_add_entities([
        NetworkMapNewDeviceBinarySensor(hass, entry, scanner),
        NetworkMapScanningBinarySensor(hass, entry, scanner),
    ])


class NetworkMapNewDeviceBinarySensor(NetworkMapNativeEntity, BinarySensorEntity):
    """On when the last completed scan proved at least one newly seen device.

    Off after the first full scan, which sets the starting point (nothing in it
    is new), and after a comparable full scan with no new device. Unknown before
    the first full scan and after a partial scan, which cannot prove anything;
    the ``detection`` attribute says which. Stays on until the next scan.
    """

    _attr_translation_key = "new_device"

    def __init__(self, hass, entry, scanner) -> None:
        super().__init__(hass, entry, "new_device", scanner)

    @property
    def is_on(self):
        count = self._scanner.observations()["new_devices"]
        return None if count is None else count > 0

    @property
    def extra_state_attributes(self):
        # Counts only; the device list stays behind the administrator WebSocket.
        observed = self._scanner.observations()
        detection = self._scanner.detection()
        return {
            "new_devices": observed["new_devices"],
            "unidentified_devices": observed["unidentified_devices"],
            "coverage": observed["coverage"],
            # not_scanned / baseline / compared / partial, translated in the UI.
            "detection": detection["detection"],
            # When the current starting point was set; new devices count from then.
            "baseline_since": detection["baseline_since"],
        }


class NetworkMapScanningBinarySensor(NetworkMapNativeEntity, BinarySensorEntity):
    """On while a scan started by an administrator or an automation runs."""

    _attr_translation_key = "scan_in_progress"
    _attr_device_class = BinarySensorDeviceClass.RUNNING
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, hass, entry, scanner) -> None:
        super().__init__(hass, entry, "scan_in_progress", scanner)

    @property
    def is_on(self) -> bool:
        return self._scanner.scan_in_progress
