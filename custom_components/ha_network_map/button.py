"""Opt-in native scan control for a Network Map administrator."""

from homeassistant.components.button import ButtonEntity
from homeassistant.helpers.entity import EntityCategory

from .const import DATA_SCANNER, DOMAIN
from .native import NetworkMapNativeEntity


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    # Disabled by default: enabling an active network probe is an explicit
    # administrator choice.  Existing admin-only WS/service guards remain the
    # normal default path and setup itself never starts a scan.
    async_add_entities([NetworkMapScanButton(hass, entry, hass.data[DOMAIN][DATA_SCANNER])])


class NetworkMapScanButton(NetworkMapNativeEntity, ButtonEntity):
    """Run the same bounded scanner used by the already supported service."""

    _attr_name = "Scan network"
    _attr_icon = "mdi:lan-connect"
    _attr_entity_category = EntityCategory.CONFIG
    _attr_entity_registry_enabled_default = False

    def __init__(self, hass, entry, scanner) -> None:
        super().__init__(hass, entry, "scan", scanner)

    async def async_press(self) -> None:
        await self._scanner.scan()
