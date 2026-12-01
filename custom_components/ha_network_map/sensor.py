"""Native, non-polling observations from completed Network Map scans."""

from datetime import datetime, timezone

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass

from .const import DATA_SCANNER, DOMAIN
from .native import NetworkMapNativeEntity


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    scanner = hass.data[DOMAIN][DATA_SCANNER]
    async_add_entities([
        NetworkMapCountSensor(hass, entry, "devices", "Devices", "device_count", scanner),
        NetworkMapCountSensor(hass, entry, "online", "Online", "reachable", scanner),
        NetworkMapCountSensor(hass, entry, "offline", "Offline", "unreachable", scanner),
        NetworkMapLastScanSensor(hass, entry, scanner),
    ])


class NetworkMapCountSensor(NetworkMapNativeEntity, SensorEntity):
    """A count from the most recent successful scan, never a guessed zero."""

    _attr_native_unit_of_measurement = "devices"
    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(self, hass, entry, key, name, status_key, scanner) -> None:
        super().__init__(hass, entry, key, scanner)
        self._attr_name = name
        self._status_key = status_key

    @property
    def native_value(self):
        status = self._scanner.get_status()
        if status["last_scan_finished_at"] is None:
            return None
        return status[self._status_key]


class NetworkMapLastScanSensor(NetworkMapNativeEntity, SensorEntity):
    """Timestamp of the last successfully completed explicit scan."""

    _attr_name = "Last successful scan"
    _attr_device_class = SensorDeviceClass.TIMESTAMP

    def __init__(self, hass, entry, scanner) -> None:
        super().__init__(hass, entry, "last_successful_scan", scanner)

    @property
    def native_value(self):
        timestamp = self._scanner.get_status()["last_scan_finished_at"]
        if timestamp is None:
            return None
        return datetime.fromtimestamp(timestamp, timezone.utc)
