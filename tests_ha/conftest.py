"""Home Assistant runtime fixtures for Network Map."""

from unittest.mock import patch

import pytest

pytest_plugins = "pytest_homeassistant_custom_component"


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    """Load custom_components from this repository."""
    yield


@pytest.fixture
def hass_storage():
    # The harness mocks all Store writes into a dict. Keep those mocks for HA
    # registries/auth, but the scan history confirms a save by reading its file
    # back, so that one store writes a real file. (Harness-only use of the
    # private hook; the integration does not touch it.)
    from homeassistant.helpers.storage import Store as HAStore
    from pytest_homeassistant_custom_component.common import mock_storage

    actual_write = HAStore._async_write_data
    with mock_storage() as data:
        mocked_write = HAStore._async_write_data

        async def selected_write(store, *arguments):
            if store.key == "ha_network_map.scan_history":
                await actual_write(store, *arguments)
            else:
                await mocked_write(store, *arguments)

        with patch.object(HAStore, "_async_write_data", new=selected_write):
            yield data


@pytest.fixture(autouse=True)
def isolated_history_config(hass, tmp_path):
    """Each case owns its config directory, so no saved scan leaks into another."""
    config = tmp_path / "ha"
    config.mkdir()
    hass.config.config_dir = str(config)
