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
    exceptions = types.ModuleType("homeassistant.exceptions")
    exceptions.HomeAssistantError = type("HomeAssistantError", (Exception,), {})

    class Entity:
        _context = None

        async def async_added_to_hass(self):
            return None

        def async_on_remove(self, callback):
            self._remove_callback = callback

        def async_write_ha_state(self):
            self._writes = getattr(self, "_writes", 0) + 1

    sensor = types.ModuleType("homeassistant.components.sensor")
    sensor.SensorEntity = type("SensorEntity", (Entity,), {})

    class RestoreSensor(sensor.SensorEntity):
        # What Home Assistant saved for this entity at the last shutdown.
        saved = {}

        async def async_get_last_sensor_data(self):
            if self._attr_unique_id not in self.saved:
                return None
            return types.SimpleNamespace(native_value=self.saved[self._attr_unique_id])

    sensor.RestoreSensor = RestoreSensor
    sensor.SensorDeviceClass = types.SimpleNamespace(TIMESTAMP="timestamp")
    sensor.SensorStateClass = types.SimpleNamespace(MEASUREMENT="measurement")
    button = types.ModuleType("homeassistant.components.button")
    button.ButtonEntity = type("ButtonEntity", (Entity,), {})
    binary_sensor = types.ModuleType("homeassistant.components.binary_sensor")
    binary_sensor.BinarySensorEntity = type("BinarySensorEntity", (Entity,), {})
    binary_sensor.BinarySensorDeviceClass = types.SimpleNamespace(RUNNING="running")
    entity_module.DeviceInfo = lambda **kwargs: kwargs
    entity_module.EntityCategory = types.SimpleNamespace(CONFIG="config", DIAGNOSTIC="diagnostic")

    # sensor.py reads the open Repairs issue (5.4.3); none is open here unless set.
    core = types.ModuleType("homeassistant.core")
    core.HomeAssistant = object
    issue_registry = types.ModuleType("homeassistant.helpers.issue_registry")
    issue_registry.OPEN = set()
    issue_registry.async_get = lambda hass: types.SimpleNamespace(
        async_get_issue=lambda domain, issue: issue if (domain, issue) in issue_registry.OPEN else None)
    issue_registry.IssueSeverity = types.SimpleNamespace(ERROR="error")
    helpers.issue_registry = issue_registry
    ha.components = components
    ha.helpers = helpers
    components.sensor = sensor
    components.button = button
    components.binary_sensor = binary_sensor
    helpers.entity = entity_module
    sys.modules.update({
        "homeassistant": ha,
        "homeassistant.components": components,
        "homeassistant.components.sensor": sensor,
        "homeassistant.components.button": button,
        "homeassistant.components.binary_sensor": binary_sensor,
        "homeassistant.helpers": helpers,
        "homeassistant.helpers.entity": entity_module,
        "homeassistant.exceptions": exceptions,
        "homeassistant.core": core,
        "homeassistant.helpers.issue_registry": issue_registry,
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
binary_sensor_platform = _load("binary_sensor")


class Scanner:
    def __init__(self):
        self.status = {
            "device_count": 0, "reachable": 0, "unreachable": 0,
            "last_scan_finished_at": None,
        }
        self.listeners = []
        self.presses = 0
        self.scan_in_progress = False
        self.observed = {"new_devices": None, "unidentified_devices": None, "coverage": None}
        self.detected = {"detection": "not_scanned", "baseline_since": None}

    def observations(self):
        return dict(self.observed)

    def detection(self):
        return dict(self.detected)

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
        # 5.4.3: an unknown value says why (translated "No scan yet — run a scan").
        self.assertEqual([entity.extra_state_attributes for entity in entities], [{"scan_state": "not_scanned"}] * 4)
        scanner.status.update(device_count=4, reachable=3, unreachable=1, last_scan_finished_at=1)
        self.assertEqual([entity.native_value for entity in entities[:3]], [4, 3, 1])
        self.assertEqual([entity.extra_state_attributes for entity in entities], [None] * 4)
        # 5.4.3: an open Repairs issue rides on the last scan sensor only.
        registry = sys.modules["homeassistant.helpers.issue_registry"]
        registry.OPEN.add((const.DOMAIN, "no_network"))
        try:
            self.assertEqual([entity.extra_state_attributes for entity in entities], [None, None, None, {"scan_issue": "no_network"}])
        finally:
            registry.OPEN.clear()
        self.assertEqual(entities[3].native_value.isoformat(), "1970-01-01T00:00:01+00:00")
        self.assertEqual({entity._attr_unique_id for entity in entities}, {
            "entry-id_devices", "entry-id_online", "entry-id_offline", "entry-id_last_successful_scan",
        })
        self.assertEqual({tuple(entity._attr_device_info["identifiers"])[0] for entity in entities},
                         {(const.DOMAIN, "entry-id")})

    def test_restart_restores_the_last_scan_result_until_a_new_scan(self):
        from datetime import datetime, timezone

        saved_at = datetime(2026, 12, 6, 9, 30, tzinfo=timezone.utc)
        sensor.RestoreSensor.saved = {
            "entry-id_devices": 30, "entry-id_online": 24, "entry-id_offline": 6,
            "entry-id_last_successful_scan": saved_at,
        }
        try:
            scanner = Scanner()
            entry = types.SimpleNamespace(entry_id="entry-id")
            hass = types.SimpleNamespace(data={const.DOMAIN: {const.DATA_SCANNER: scanner}})
            entities = []
            asyncio.run(sensor.async_setup_entry(hass, entry, entities.extend))
            # Before Home Assistant adds the entity nothing has been read back.
            self.assertEqual([entity.native_value for entity in entities], [None] * 4)
            for entity in entities:
                asyncio.run(entity.async_added_to_hass())
            self.assertEqual([entity.native_value for entity in entities], [30, 24, 6, saved_at])
            scanner.status.update(device_count=31, reachable=25, unreachable=6, last_scan_finished_at=1)
            self.assertEqual([entity.native_value for entity in entities[:3]], [31, 25, 6])
            self.assertEqual(entities[3].native_value.isoformat(), "1970-01-01T00:00:01+00:00")
        finally:
            sensor.RestoreSensor.saved = {}

    def test_never_scanned_or_unusable_saved_values_stay_unknown(self):
        sensor.RestoreSensor.saved = {
            "entry-id_devices": None, "entry-id_online": -1, "entry-id_offline": True,
            "entry-id_last_successful_scan": "2026-12-06T09:30:00+00:00",
        }
        try:
            for saved in (sensor.RestoreSensor.saved, {}):
                sensor.RestoreSensor.saved = saved
                scanner = Scanner()
                entry = types.SimpleNamespace(entry_id="entry-id")
                hass = types.SimpleNamespace(data={const.DOMAIN: {const.DATA_SCANNER: scanner}})
                entities = []
                asyncio.run(sensor.async_setup_entry(hass, entry, entities.extend))
                for entity in entities:
                    asyncio.run(entity.async_added_to_hass())
                self.assertEqual([entity.native_value for entity in entities], [None] * 4)
        finally:
            sensor.RestoreSensor.saved = {}

    def test_button_forwards_original_context_to_guarded_service(self):
        scanner = Scanner()
        calls = []

        async def service_call(domain, service, data, *, blocking, context):
            calls.append((domain, service, data, blocking, context))
            if context.user_id != "admin":
                raise PermissionError("denied by admin service")
            await scanner.scan()

        hass = types.SimpleNamespace(
            data={const.DOMAIN: {const.DATA_SCANNER: scanner}},
            services=types.SimpleNamespace(async_call=service_call),
        )
        entities = []
        asyncio.run(button.async_setup_entry(hass, types.SimpleNamespace(entry_id="entry-id"), entities.extend))
        control = entities[0]
        self.assertFalse(control._attr_entity_registry_enabled_default)
        self.assertEqual(scanner.presses, 0)
        with self.assertRaisesRegex(Exception, "without a service call context"):
            asyncio.run(control.async_press())
        self.assertEqual(calls, [])
        for user_id in ("ordinary", "unknown"):
            control._context = types.SimpleNamespace(user_id=user_id)
            with self.assertRaises(PermissionError):
                asyncio.run(control.async_press())
            self.assertEqual(scanner.presses, 0)
            self.assertIs(calls[-1][-1], control._context)
        control._context = types.SimpleNamespace(user_id="admin")
        asyncio.run(control.async_press())
        self.assertEqual(scanner.presses, 1)
        self.assertEqual(calls[-1][:4], (const.DOMAIN, "scan", {}, True))
        self.assertIs(calls[-1][-1], control._context)


class DashboardEntitiesTests(unittest.TestCase):
    def test_new_device_and_scan_in_progress_report_counts_only(self):
        scanner = Scanner()
        entry = types.SimpleNamespace(entry_id="entry-id")
        hass = types.SimpleNamespace(data={const.DOMAIN: {const.DATA_SCANNER: scanner}})
        entities = []
        asyncio.run(binary_sensor_platform.async_setup_entry(hass, entry, entities.extend))
        new_device, scanning = entities
        self.assertEqual({entity._attr_unique_id for entity in entities}, {"entry-id_new_device", "entry-id_scan_in_progress"})
        self.assertEqual((new_device._attr_translation_key, scanning._attr_translation_key), ("new_device", "scan_in_progress"))
        self.assertEqual(scanning._attr_entity_category, "diagnostic")
        self.assertEqual(scanning._attr_device_class, "running")
        self.assertIsNone(new_device.is_on)
        self.assertFalse(scanning.is_on)
        scanner.observed.update(new_devices=2, unidentified_devices=1, coverage="full")
        scanner.scan_in_progress = True
        self.assertTrue(new_device.is_on)
        self.assertTrue(scanning.is_on)
        self.assertEqual(new_device.extra_state_attributes, {"new_devices": 2, "unidentified_devices": 1, "coverage": "full",
                                                             "detection": "not_scanned", "baseline_since": None})
        scanner.observed.update(new_devices=0)
        self.assertFalse(new_device.is_on)
        # Both refresh from the same scanner listener as the count sensors.
        for entity in entities:
            asyncio.run(entity.async_added_to_hass())
        self.assertEqual(len(scanner.listeners), 2)
        for listener in scanner.listeners:
            listener()
        self.assertEqual([getattr(entity, "_writes", 0) for entity in entities], [1, 1])
