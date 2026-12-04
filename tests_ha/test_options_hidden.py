"""Options flow, entity names and administrator-managed hidden devices in HA core."""

from __future__ import annotations

import pytest
import voluptuous as vol
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_network_map.const import (
    DATA_HIDDEN,
    DATA_REFRESH_INTERVAL,
    DATA_SCANNER,
    DOMAIN,
)
from custom_components.ha_network_map.hidden_devices import HiddenDevices


async def _setup(hass: HomeAssistant) -> MockConfigEntry:
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "lovelace", {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, unique_id=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def _client(hass, hass_ws_client, group):
    user = await hass.auth.async_create_user("Fixture " + group, group_ids=[group])
    token = await hass.auth.async_create_refresh_token(user, client_id="http://127.0.0.1/synthetic-client")
    return await hass_ws_client(hass, hass.auth.async_create_access_token(token))


async def test_refresh_interval_option_applies_without_reload(hass: HomeAssistant) -> None:
    entry = await _setup(hass)
    scanner = hass.data[DOMAIN][DATA_SCANNER]
    assert hass.data[DOMAIN][DATA_REFRESH_INTERVAL] == 5
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    assert flow["type"] == "form" and flow["step_id"] == "init"
    with pytest.raises(vol.Invalid):
        await hass.config_entries.options.async_configure(flow["flow_id"], {"refresh_interval": 4})
    result = await hass.config_entries.options.async_configure(flow["flow_id"], {"refresh_interval": 30})
    assert result["type"] == "create_entry"
    await hass.async_block_till_done()
    assert entry.options["refresh_interval"] == 30
    assert hass.data[DOMAIN][DATA_REFRESH_INTERVAL] == 30
    assert hass.data[DOMAIN][DATA_SCANNER] is scanner, "Options apply in place without reloading the entry"


async def test_translated_entities_keep_their_ids(hass: HomeAssistant) -> None:
    entry = await _setup(hass)
    registry = er.async_get(hass)
    expected = {
        ("sensor", "devices"): "sensor.network_map_devices",
        ("sensor", "online"): "sensor.network_map_online",
        ("sensor", "offline"): "sensor.network_map_offline",
        ("sensor", "last_successful_scan"): "sensor.network_map_last_successful_scan",
        ("button", "scan"): "button.network_map_scan_network",
    }
    for (platform, key), entity_id in expected.items():
        assert registry.async_get_entity_id(platform, DOMAIN, f"{entry.entry_id}_{key}") == entity_id
        assert registry.async_get(entity_id).translation_key == key
    assert hass.states.get("sensor.network_map_devices").attributes["friendly_name"] == "Network Map Devices"


async def test_hidden_devices_are_admin_only_and_persisted(hass: HomeAssistant, hass_ws_client) -> None:
    from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_READ_ONLY

    await _setup(hass)
    reader = await _client(hass, hass_ws_client, GROUP_ID_READ_ONLY)
    admin = await _client(hass, hass_ws_client, GROUP_ID_ADMIN)
    await reader.send_json({"id": 1, "type": "ha_network_map/set_device_hidden", "device": "device:x", "hidden": True})
    denied = await reader.receive_json()
    assert denied["success"] is False and denied["error"]["code"] == "unauthorized"
    await reader.send_json({"id": 2, "type": "ha_network_map/list_devices", "include_hidden": True})
    denied = await reader.receive_json()
    assert denied["success"] is False and denied["error"]["code"] == "unauthorized"
    await reader.send_json({"id": 3, "type": "ha_network_map/list_devices"})
    listed = await reader.receive_json()
    assert listed["success"] is True and listed["result"]["refresh_interval"] == 5

    await admin.send_json({"id": 4, "type": "ha_network_map/set_device_hidden", "device": "device:x", "hidden": True})
    saved = await admin.receive_json()
    assert saved["success"] is True and saved["result"] == {"device": "device:x", "hidden": True}
    assert hass.data[DOMAIN][DATA_HIDDEN].ids() == {"device:x"}
    reloaded = HiddenDevices(hass)
    await reloaded.async_load()
    assert reloaded.ids() == {"device:x"}
