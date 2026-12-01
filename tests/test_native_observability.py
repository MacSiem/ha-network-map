"""Unit coverage for passive Network Map native entities without HA runtime."""

import asyncio
import importlib.util
import sys
import types
import unittest
from pathlib import Path


def _stub_homeassistant():
    ha = types.ModuleType("homeassistant")
    components = types.ModuleType("homeassistant.components")
    helpers = types.ModuleType("homeassistant.helpers")
    entity_module = types.ModuleType("homeassistant.helpers.entity")

    class Entity:
        async def async_added_to_hass(self):
            return None

        def async_on_remove(self, callback):
            self._remove_callback = callback

        def async_write_ha_state(self):
            self._writes = getattr(self, "_writes", 0) + 1

    sensor = types.ModuleType("homeassistant.components.sensor")
    sensor.SensorEntity = type("SensorEntity", (Entity,), {})
    sensor.SensorDeviceClass = types.SimpleNamespace(TIMESTAMP="timestamp")
    sensor.SensorStateClass = types.SimpleNamespace(MEASUREMENT="measurement")
    button = types.ModuleType("homeassistant.components.button")
    button.ButtonEntity = type("ButtonEntity", (Entity,), {})
    entity_module.DeviceInfo = lambda **kwargs: kwargs
    entity_module.EntityCategory = types.SimpleNamespace(CONFIG="config")

    ha.components = components
    ha.helpers = helpers
    components.sensor = sensor
    components.button = button
    helpers.entity = entity_module
    sys.modules.update({
        "homeassistant": ha,
        "homeassistant.components": components,
        "homeassistant.components.sensor": sensor,
        "homeassistant.components.button": button,
        "homeassistant.helpers": helpers,
        "homeassistant.helpers.entity": entity_module,
    })


_stub_homeassistant()
COMPONENT_DIR = Path(__file__).parents[1] / "custom_components" / "ha_network_map"
PKG = "_network_map_native_test"
package = types.ModuleType(PKG)
package.__path__ = [str(COMPONENT_DIR)]
sys.modules[PKG] = package


def _load(name):
    spec = importlib.util.spec_from_file_location(f"{PKG}.{name}", COMPONENT_DIR / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


const = _load("const")
_load("native")
sensor = _load("sensor")
button = _load("button")


class Scanner:
    def __init__(self):
        self.status = {
            "device_count": 0, "reachable": 0, "unreachable": 0,
            "last_scan_finished_at": None,
        }
        self.listeners = []
        self.presses = 0

    def get_status(self):
        return self.status

    def async_add_listener(self, callback):
        self.listeners.append(callback)
        return lambda: self.listeners.remove(callback)

    async def scan(self):
        self.presses += 1


class NativeObservabilityEntitiesTests(unittest.TestCase):
    def test_counts_stay_unknown_until_a_completed_scan_and_share_one_device(self):
        scanner = Scanner()
        entry = types.SimpleNamespace(entry_id="entry-id")
        hass = types.SimpleNamespace(data={const.DOMAIN: {const.DATA_SCANNER: scanner}})
        entities = []
        asyncio.run(sensor.async_setup_entry(hass, entry, entities.extend))
        self.assertEqual([entity.native_value for entity in entities], [None, None, None, None])
        scanner.status.update(device_count=4, reachable=3, unreachable=1, last_scan_finished_at=1)
        self.assertEqual([entity.native_value for entity in entities[:3]], [4, 3, 1])
        self.assertEqual(entities[3].native_value.isoformat(), "1970-01-01T00:00:01+00:00")
        self.assertEqual({entity._attr_unique_id for entity in entities}, {
            "entry-id_devices", "entry-id_online", "entry-id_offline", "entry-id_last_successful_scan",
        })
        self.assertEqual({tuple(entity._attr_device_info["identifiers"])[0] for entity in entities},
                         {(const.DOMAIN, "entry-id")})

    def test_scan_button_is_explicit_opt_in_and_reuses_the_scanner(self):
        scanner = Scanner()
        entry = types.SimpleNamespace(entry_id="entry-id")
        hass = types.SimpleNamespace(data={const.DOMAIN: {const.DATA_SCANNER: scanner}})
        entities = []
        asyncio.run(button.async_setup_entry(hass, entry, entities.extend))
        control = entities[0]
        self.assertFalse(control._attr_entity_registry_enabled_default)
        asyncio.run(control.async_press())
        self.assertEqual(scanner.presses, 1)
