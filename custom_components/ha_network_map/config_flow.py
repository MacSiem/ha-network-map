"""Config flow for the Network Map integration."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.helpers.selector import (
    SelectSelector,
    SelectSelectorConfig,
    SelectSelectorMode,
)

from .const import (
    CONF_NOTIFY_NEW_DEVICES,
    CONF_NOTIFY_SERVICES,
    CONF_REFRESH_INTERVAL,
    DATA_NOTIFIER,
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


CONF_SEND_TEST = "send_test"


def options_schema(current: int, notify: dict[str, Any] | None = None,
                   services: list[str] | tuple[str, ...] = ()) -> vol.Schema:
    """Refresh interval in whole seconds within the supported bounds, and notifications.

    ``services`` are the notify.* services to choose from; services saved
    earlier stay listed even when missing, so they can be removed.
    """
    notify = notify or {"enabled": True, "notify_services": []}
    options = sorted(set(services) | set(notify["notify_services"]))
    return vol.Schema({
        vol.Required(CONF_REFRESH_INTERVAL, default=current): vol.All(
            vol.Coerce(int),
            vol.Range(min=MIN_REFRESH_INTERVAL_SECONDS, max=MAX_REFRESH_INTERVAL_SECONDS),
        ),
        vol.Required(CONF_NOTIFY_NEW_DEVICES, default=notify["enabled"]): bool,
        vol.Optional(CONF_NOTIFY_SERVICES, default=list(notify["notify_services"])): SelectSelector(
            SelectSelectorConfig(options=options, multiple=True, mode=SelectSelectorMode.DROPDOWN)
        ),
        vol.Optional(CONF_SEND_TEST, default=False): bool,
    })


class HANetworkMapOptionsFlow(config_entries.OptionsFlow):
    """Options applied in place by the entry update listener (no restart)."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> config_entries.ConfigFlowResult:
        """Edit how often open cards re-read the device list, and notifications."""
        from .notifications import available_notify_services, notification_settings

        if user_input is not None:
            # Filtered, never raised: the form only offers valid service names.
            notify = notification_settings({
                CONF_NOTIFY_NEW_DEVICES: user_input[CONF_NOTIFY_NEW_DEVICES],
                CONF_NOTIFY_SERVICES: list(user_input.get(CONF_NOTIFY_SERVICES) or []),
            })
            if user_input.get(CONF_SEND_TEST):
                notifier = self.hass.data.get(DOMAIN, {}).get(DATA_NOTIFIER)
                if notifier is not None:
                    # Sent with the settings being saved; errors are logged, never raised.
                    await notifier.async_send_test(notify)
            return self.async_create_entry(data={
                **self.config_entry.options,
                CONF_REFRESH_INTERVAL: user_input[CONF_REFRESH_INTERVAL],
                CONF_NOTIFY_NEW_DEVICES: notify["enabled"],
                CONF_NOTIFY_SERVICES: notify["notify_services"],
            })
        current = self.config_entry.options.get(CONF_REFRESH_INTERVAL, DEFAULT_REFRESH_INTERVAL_SECONDS)
        if type(current) is not int or not MIN_REFRESH_INTERVAL_SECONDS <= current <= MAX_REFRESH_INTERVAL_SECONDS:
            current = DEFAULT_REFRESH_INTERVAL_SECONDS
        notify = notification_settings(dict(self.config_entry.options))
        return self.async_show_form(
            step_id="init", data_schema=options_schema(current, notify, available_notify_services(self.hass)),
        )
