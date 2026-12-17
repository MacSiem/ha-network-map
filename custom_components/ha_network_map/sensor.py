"""Native, non-polling observations from completed Network Map scans."""

from datetime import datetime, timezone

from homeassistant.components.sensor import RestoreSensor, SensorDeviceClass, SensorStateClass

from .const import DATA_SCANNER, DOMAIN
from .native import NetworkMapNativeEntity
from .repairs import current_scan_issue


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    scanner = hass.data[DOMAIN][DATA_SCANNER]
    async_add_entities([
        NetworkMapCountSensor(hass, entry, "devices", "device_count", scanner),
        NetworkMapCountSensor(hass, entry, "online", "reachable", scanner),
        NetworkMapCountSensor(hass, entry, "offline", "unreachable", scanner),
        NetworkMapLastScanSensor(hass, entry, scanner),
    ])


class NetworkMapScanResultSensor(NetworkMapNativeEntity, RestoreSensor):
    """A value from the last completed scan that survives a Home Assistant restart.

    Until this run completes a scan, the value Home Assistant saved at shutdown
    is shown again (counts and a timestamp only). A scan in this run replaces
    it; a setup that never completed a scan stays unknown.
    """

    _restored = None

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        data = await self.async_get_last_sensor_data()
        self._restored = self._accept_restored(data.native_value) if data is not None else None

    @staticmethod
    def _accept_restored(value):
        raise NotImplementedError

    def _live_value(self, status):
        raise NotImplementedError

    @property
    def native_value(self):
        status = self._scanner.get_status()
        if status["last_scan_finished_at"] is None:
            return self._restored
        return self._live_value(status)

    @property
    def extra_state_attributes(self):
        # Explains an unknown value: no scan has completed yet (5.4.3). Once a
        # value is shown the attribute is left out.
        if self.native_value is None:
            return {"scan_state": "not_scanned"}
        return None


class NetworkMapCountSensor(NetworkMapScanResultSensor):
    """A count from the most recent successful scan, never a guessed zero."""

    _attr_native_unit_of_measurement = "devices"
    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(self, hass, entry, key, status_key, scanner) -> None:
        super().__init__(hass, entry, key, scanner)
        # Names come from translations (EN/PL); unique_id stays f"{entry_id}_{key}".
        self._attr_translation_key = key
        self._status_key = status_key

    @staticmethod
    def _accept_restored(value):
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return None
        if value < 0 or value != int(value):
            return None
        return int(value)

    def _live_value(self, status):
        return status[self._status_key]


class NetworkMapLastScanSensor(NetworkMapScanResultSensor):
    """Timestamp of the last successfully completed explicit scan."""

    _attr_translation_key = "last_successful_scan"
    _attr_device_class = SensorDeviceClass.TIMESTAMP

    def __init__(self, hass, entry, scanner) -> None:
        super().__init__(hass, entry, "last_successful_scan", scanner)

    @staticmethod
    def _accept_restored(value):
        if isinstance(value, datetime) and value.tzinfo is not None:
            return value
        return None

    def _live_value(self, status):
        return datetime.fromtimestamp(status["last_scan_finished_at"], timezone.utc)

    @property
    def extra_state_attributes(self):
        # 5.4.3: the last scan time alone would look like a healthy scan while
        # Repairs reports that scans cannot reach the network. The open issue
        # (scan_blocked / no_network) rides along, so the small card sizes and
        # automations see it too. Read from the issue registry, like Repairs.
        attributes = super().extra_state_attributes
        if attributes is None and (issue := current_scan_issue(self.hass)) is not None:
            return {"scan_issue": issue}
        return attributes
