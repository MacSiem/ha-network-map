"""Opt-in native scan control, using the existing administrator service."""

from homeassistant.components.button import ButtonEntity
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity import EntityCategory

from .const import DATA_SCANNER, DOMAIN
from .native import NetworkMapNativeEntity


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    """Register a disabled-by-default control without starting a scan."""
    async_add_entities([NetworkMapScanButton(hass, entry, hass.data[DOMAIN][DATA_SCANNER])])


class NetworkMapScanButton(NetworkMapNativeEntity, ButtonEntity):
    """Forward the original caller to the existing admin-guarded service."""

    _attr_translation_key = "scan"
    _attr_icon = "mdi:lan-connect"
    _attr_entity_category = EntityCategory.CONFIG
    _attr_entity_registry_enabled_default = False

    def __init__(self, hass, entry, scanner) -> None:
        super().__init__(hass, entry, "scan", scanner)

    async def async_press(self) -> None:
        # Core sets the entity context immediately before calling the button.
        # Never let async_call manufacture a privileged context if it is absent.
        context = self._context
        if context is None:
            raise HomeAssistantError("Cannot scan without a service call context")
        await self.hass.services.async_call(DOMAIN, "scan", {}, blocking=True, context=context)
