"""Passive native entity plumbing for Network Map observability."""

from homeassistant.helpers.entity import DeviceInfo

from .const import DOMAIN


class NetworkMapNativeEntity:
    """Share stable device identity and scan-completion subscriptions."""

    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(self, hass, entry, key, scanner) -> None:
        self.hass = hass
        self._scanner = scanner
        self._attr_unique_id = f"{entry.entry_id}_{key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)},
            name="Network Map",
        )

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        self.async_on_remove(self._scanner.async_add_listener(self.async_write_ha_state))
