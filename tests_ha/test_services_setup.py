"""Services exist without a loaded entry, and a failed setup leaves nothing behind."""

from __future__ import annotations

from contextlib import contextmanager
from copy import deepcopy
from unittest.mock import AsyncMock, patch

import pytest
from homeassistant.auth.const import GROUP_ID_READ_ONLY
from homeassistant.components import frontend
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import Context
from homeassistant.exceptions import ServiceValidationError, Unauthorized
from homeassistant.helpers.translation import async_get_translations
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

import custom_components.ha_network_map as integration
from custom_components.ha_network_map import frontend as card
from custom_components.ha_network_map.const import CARD_URL, DATA_SCANNER, DOMAIN, PANEL_URL_PATH
from custom_components.ha_network_map.hidden_devices import HiddenDevices
from custom_components.ha_network_map.notifications import NewDeviceNotifier
from custom_components.ha_network_map.scan_history_store import ScanHistory
from tests_ha.test_frontend import _setup

LANGUAGE_LISTENER = "ha_network_map_panel_language_listener"
SETUP_KEYS = ("scan_history", "scanner", "notifier", "hidden_devices", "refresh_interval")


async def _assert_not_loaded_error(hass) -> None:
    with pytest.raises(ServiceValidationError) as caught:
        await hass.services.async_call(DOMAIN, "scan", {}, blocking=True)
    assert caught.value.translation_domain == DOMAIN
    assert caught.value.translation_key == "entry_not_loaded"


async def test_service_stays_after_unload_and_works_again(hass):
    entry = await _setup(hass)
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert hass.services.has_service(DOMAIN, "scan")
    await _assert_not_loaded_error(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    await hass.services.async_call(DOMAIN, "scan", {"ports": [80]}, blocking=True)
    assert hass.data[DOMAIN][DATA_SCANNER].last_scan_finished_at is not None


async def test_service_exists_without_any_entry_and_keeps_its_permission(hass):
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, DOMAIN, {})
    await _assert_not_loaded_error(hass)
    # The first user becomes the owner, who is always an administrator.
    await hass.auth.async_create_user("Fixture owner")
    user = await hass.auth.async_create_user("Fixture readonly", group_ids=[GROUP_ID_READ_ONLY])
    with pytest.raises(Unauthorized):
        await hass.services.async_call(DOMAIN, "scan", {}, blocking=True, context=Context(user_id=user.id))


async def test_not_loaded_message_is_translated(hass):
    assert await async_setup_component(hass, DOMAIN, {})
    for language, expected in (("en", "Network Map is not loaded"), ("pl", "Mapa sieci nie jest załadowana")):
        strings = await async_get_translations(hass, language, "exceptions", [DOMAIN])
        assert strings[f"component.{DOMAIN}.exceptions.entry_not_loaded.message"].startswith(expected)


@contextmanager
def _failing(hass, stage):
    """Make one setup step fail after everything before it has really happened."""
    error = RuntimeError(f"synthetic {stage} failure")
    if stage == "hidden":
        with patch.object(HiddenDevices, "async_load", AsyncMock(side_effect=error)):
            yield
    elif stage == "notifier":
        real = NewDeviceNotifier.async_load

        async def load(self, known):
            await real(self, known)
            raise error

        with patch.object(NewDeviceNotifier, "async_load", load):
            yield
    elif stage == "card":
        real_card = integration.async_register_card

        async def register(*args, **kwargs):
            await real_card(*args, **kwargs)
            raise error

        with patch.object(integration, "async_register_card", register):
            yield
    elif stage == "panel":
        real_panel = integration.async_register_panel

        async def register_panel(*args):
            assert await real_panel(*args)
            raise error

        with patch.object(integration, "async_register_panel", register_panel):
            yield
    else:
        real_forward = hass.config_entries.async_forward_entry_setups

        async def forward(entry, platforms):
            await real_forward(entry, platforms)
            raise error

        with patch.object(hass.config_entries, "async_forward_entry_setups", forward):
            yield


async def _prepare(hass):
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "lovelace", {})
    resources = hass.data["lovelace"].resources
    await resources.async_load()
    resources.loaded = True
    entry = MockConfigEntry(domain=DOMAIN, data={}, unique_id=DOMAIN)
    entry.add_to_hass(hass)
    return resources, entry


@contextmanager
def _tracked_closes():
    closed = []
    real_history, real_notifier = ScanHistory.async_close, NewDeviceNotifier.close

    async def close_history(self):
        closed.append("history")
        await real_history(self)

    def close_notifier(self):
        closed.append("notifier")
        real_notifier(self)

    with patch.object(ScanHistory, "async_close", close_history), \
         patch.object(NewDeviceNotifier, "close", close_notifier):
        yield closed


@pytest.mark.parametrize("stage", ["hidden", "notifier", "card", "panel", "platforms"])
async def test_failed_setup_removes_what_it_created_and_reload_works(hass, stage):
    resources, entry = await _prepare(hass)
    manual = deepcopy(await resources.async_create_item({"res_type": "module", "url": "/other.js"}))
    with _tracked_closes() as closed, _failing(hass, stage):
        assert not await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.SETUP_ERROR
    bucket = hass.data[DOMAIN]
    assert not [key for key in SETUP_KEYS if key in bucket]
    assert not bucket.get("_frontend_registered") and not bucket.get("_panel_registered")
    assert "history" in closed
    assert ("notifier" in closed) is (stage != "hidden")
    assert list(resources.async_items()) == [manual]
    assert PANEL_URL_PATH not in hass.data.get(frontend.DATA_PANELS, {})
    assert LANGUAGE_LISTENER not in hass.data
    assert entry.update_listeners == []
    assert [state for state in hass.states.async_all() if state.entity_id.startswith(("sensor.network_map", "binary_sensor.network_map"))
            and state.state != "unavailable"] == []
    await _assert_not_loaded_error(hass)

    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED
    assert [item["url"] for item in resources.async_items()] == ["/other.js", card.versioned_card_url()]
    assert PANEL_URL_PATH in hass.data[frontend.DATA_PANELS]
    assert hass.states.get("sensor.network_map_devices").state != "unavailable"
    await hass.services.async_call(DOMAIN, "scan", {"ports": [80]}, blocking=True)


async def test_failed_setup_keeps_a_card_resource_that_existed_before(hass):
    resources, entry = await _prepare(hass)
    # As after a Home Assistant restart: an earlier run created the resource.
    assert await card.async_register_card(hass) == "resource"
    before = deepcopy(list(resources.async_items()))
    with _failing(hass, "panel"):
        assert not await hass.config_entries.async_setup(entry.entry_id)
    assert list(resources.async_items()) == before
    owned = await card._ownership(hass).load()
    assert owned == before


async def test_failed_setup_removes_the_extra_module_url_it_added(hass):
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "frontend", {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, unique_id=DOMAIN)
    entry.add_to_hass(hass)
    manager = hass.data[frontend.DATA_EXTRA_MODULE_URL]
    added = []
    real_add = manager.add

    def add(url):
        added.append(url)
        real_add(url)

    with patch.object(card, "_resources", return_value=None), patch.object(manager, "add", add), \
         _failing(hass, "panel"):
        assert not await hass.config_entries.async_setup(entry.entry_id)
    assert added == [card.versioned_card_url()]
    assert card.versioned_card_url() not in manager.urls


async def test_failed_setup_leaves_a_foreign_panel_alone(hass):
    resources, entry = await _prepare(hass)
    assert await async_setup_component(hass, "frontend", {})
    frontend.async_register_built_in_panel(
        hass, "iframe", sidebar_title="Other", sidebar_icon="mdi:web",
        frontend_url_path=PANEL_URL_PATH, config={"url": "/x"},
    )
    with _failing(hass, "platforms"):
        assert not await hass.config_entries.async_setup(entry.entry_id)
    assert hass.data[frontend.DATA_PANELS][PANEL_URL_PATH].component_name == "iframe"
