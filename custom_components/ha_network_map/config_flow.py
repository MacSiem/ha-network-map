"""Config flow for the Network Map integration."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import callback

from .const import (
    CONF_REFRESH_INTERVAL,
    DEFAULT_REFRESH_INTERVAL_SECONDS,
    DOMAIN,
    MAX_REFRESH_INTERVAL_SECONDS,
    MIN_REFRESH_INTERVAL_SECONDS,
)


class HANetworkMapConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Single-instance setup flow."""

    VERSION = 1

    @staticmethod
    @callback
    def async_get_options_flow(
        config_entry: config_entries.ConfigEntry,
    ) -> config_entries.OptionsFlow:
        """Return the options flow."""
        return HANetworkMapOptionsFlow()

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        """Handle the initial step."""
        await self.async_set_unique_id(DOMAIN)
        self._abort_if_unique_id_configured()

        if user_input is not None:
            return self.async_create_entry(title="Network Map", data={})

        return self.async_show_form(step_id="user", data_schema=None)


def options_schema(current: int) -> vol.Schema:
    """Refresh interval in whole seconds within the supported bounds."""
    return vol.Schema({
        vol.Required(CONF_REFRESH_INTERVAL, default=current): vol.All(
            vol.Coerce(int),
            vol.Range(min=MIN_REFRESH_INTERVAL_SECONDS, max=MAX_REFRESH_INTERVAL_SECONDS),
        ),
    })


class HANetworkMapOptionsFlow(config_entries.OptionsFlow):
    """Options applied in place by the entry update listener (no restart)."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        """Edit how often open cards re-read the device list."""
        if user_input is not None:
            return self.async_create_entry(
                data={**self.config_entry.options, CONF_REFRESH_INTERVAL: user_input[CONF_REFRESH_INTERVAL]}
            )
        current = self.config_entry.options.get(CONF_REFRESH_INTERVAL, DEFAULT_REFRESH_INTERVAL_SECONDS)
        if type(current) is not int or not MIN_REFRESH_INTERVAL_SECONDS <= current <= MAX_REFRESH_INTERVAL_SECONDS:
            current = DEFAULT_REFRESH_INTERVAL_SECONDS
        return self.async_show_form(step_id="init", data_schema=options_schema(current))
