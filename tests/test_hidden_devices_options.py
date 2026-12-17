"""Server-side hidden devices, refresh-interval options and entity translations.

Runs without Home Assistant: minimal stub modules are added only where the
test process does not already have them, and handlers are executed from the
real source files.
"""

from __future__ import annotations

import ast
import asyncio
import importlib.util
import json
import sys
import types
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

ROOT = Path(__file__).resolve().parents[1]
COMPONENT_DIR = ROOT / "custom_components" / "ha_network_map"


def _ensure_module(name: str, **attrs):
    module = sys.modules.get(name)
    if module is None:
        module = types.ModuleType(name)
        sys.modules[name] = module
        parent, _, child = name.rpartition(".")
        if parent:
            setattr(_ensure_module(parent), child, module)
    for key, value in attrs.items():
        if not hasattr(module, key):
            setattr(module, key, value)
    return module


_ensure_module("homeassistant.core", HomeAssistant=type("HomeAssistant", (), {}))
_ensure_module("homeassistant.helpers.device_registry", CONNECTION_NETWORK_MAC="mac", async_get=lambda hass: None)
_ensure_module("homeassistant.helpers.entity_registry", async_get=lambda hass: None)
_ensure_module("homeassistant.helpers.storage", Store=object)

PKG = "_network_map_hidden_test"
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
_load("scan_history")
hidden_devices = _load("hidden_devices")
scanner_module = _load("scanner")


class MemoryStore:
    def __init__(self, data=None, fail=False):
        self.data = data
        self.fail = fail
        self.saves = []

    async def async_load(self):
        return self.data

    async def async_save(self, data):
        if self.fail:
            raise OSError("disk full")
        self.saves.append(data)
        self.data = data


def _source_function(path: Path, name: str, namespace: dict):
    tree = ast.parse(path.read_text(encoding="utf-8"))
    node = next(n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name == name)
    node.decorator_list = []
    future = ast.ImportFrom(module="__future__", names=[ast.alias(name="annotations")], level=0)
    module = ast.fix_missing_locations(ast.Module(body=[future, node], type_ignores=[]))
    exec(compile(module, str(path), "exec"), namespace)
    return namespace[name]


def _scanner_with(rows, hidden):
    scanner = scanner_module.NetworkScanner(SimpleNamespace(data={}), hidden=hidden)

    def merge():
        for row in rows:
            device = scanner._ensure(row["key"], name=row["name"], source="device_registry")
            device.device_id = row.get("device_id")
            device.mac = row.get("mac")
            device.ip = row.get("ip")
            device.reachable = row.get("reachable")

    scanner._merge_registry_sources = merge
    scanner._merge_entity_sources = lambda: None
    scanner._merge_optional_discovery_sources = lambda: None
    return scanner


ROWS = [
    {"key": "02:00:00:00:00:01", "device_id": "router", "name": "Router", "ip": "192.0.2.1", "mac": "02:00:00:00:00:01"},
    {"key": "02:00:00:00:00:02", "name": "Old phone", "ip": "192.0.2.2", "mac": "02:00:00:00:00:02"},
    {"key": "192.0.2.3", "name": "Printer", "ip": "192.0.2.3"},
]


class HiddenDevicesStoreTests(unittest.TestCase):
    def test_preference_id_matches_card_rules(self):
        self.assertEqual(hidden_devices.preference_id({"device_id": "abc", "mac": "AA"}), "device:abc")
        self.assertEqual(hidden_devices.preference_id({"mac": "02:AB:00:00:00:01", "key": "x"}), "mac:02:ab:00:00:00:01")
        self.assertEqual(hidden_devices.preference_id({"key": "192.0.2.3"}), "key:192.0.2.3")

    def test_load_ignores_malformed_ids_and_save_commits_after_write(self):
        store = MemoryStore({"hidden": ["device:router", "bogus", 7, "mac:", "key:192.0.2.3"]})
        hidden = hidden_devices.HiddenDevices(None, store=store)
        asyncio.run(hidden.async_load())
        self.assertEqual(hidden.ids(), {"device:router", "key:192.0.2.3"})
        self.assertTrue(asyncio.run(hidden.async_set("mac:02:00:00:00:00:02", True)))
        self.assertEqual(store.saves[-1], {"hidden": ["device:router", "key:192.0.2.3", "mac:02:00:00:00:00:02"]})
        self.assertFalse(asyncio.run(hidden.async_set("mac:02:00:00:00:00:02", True)), "No write for an unchanged choice")
        self.assertEqual(len(store.saves), 1)
        with self.assertRaises(ValueError):
            asyncio.run(hidden.async_set("not-an-id", True))
        with self.assertRaises(ValueError):
            asyncio.run(hidden.async_set("device:x", "yes"))

    def test_failed_save_keeps_previous_choice(self):
        store = MemoryStore({"hidden": ["device:router"]}, fail=True)
        hidden = hidden_devices.HiddenDevices(None, store=store)
        asyncio.run(hidden.async_load())
        with self.assertRaises(OSError):
            asyncio.run(hidden.async_set("device:router", False))
        self.assertEqual(hidden.ids(), {"device:router"})

    def test_empty_or_missing_store_hides_nothing(self):
        for data in (None, {}, {"hidden": "device:router"}, []):
            hidden = hidden_devices.HiddenDevices(None, store=MemoryStore(data))
            asyncio.run(hidden.async_load())
            self.assertEqual(hidden.ids(), frozenset())


class ScannerHiddenFilteringTests(unittest.TestCase):
    def _hidden(self, ids):
        hidden = hidden_devices.HiddenDevices(None, store=MemoryStore({"hidden": ids}))
        asyncio.run(hidden.async_load())
        return hidden

    def test_list_leaves_hidden_devices_out_for_everyone(self):
        rows = [dict(row, reachable=True) for row in ROWS]
        scanner = _scanner_with(rows, self._hidden(["device:router", "key:192.0.2.3"]))
        listed = asyncio.run(scanner.list_devices())
        self.assertEqual([row["name"] for row in listed], ["Old phone"])
        self.assertNotIn("hidden", listed[0], "Ordinary rows keep their previous shape")

    def test_admin_listing_marks_hidden_rows(self):
        scanner = _scanner_with([dict(row) for row in ROWS], self._hidden(["mac:02:00:00:00:00:02"]))
        listed = asyncio.run(scanner.list_devices(include_hidden=True))
        self.assertEqual({row["name"]: row["hidden"] for row in listed}, {"Router": False, "Old phone": True, "Printer": False})

    def test_count_sensors_exclude_hidden_devices_and_refresh_on_change(self):
        rows = [dict(ROWS[0], reachable=True), dict(ROWS[1], reachable=False), dict(ROWS[2], reachable=True)]
        hidden = self._hidden([])
        scanner = _scanner_with(rows, hidden)
        asyncio.run(scanner.list_devices())
        status = scanner.get_status()
        self.assertEqual((status["device_count"], status["reachable"], status["unreachable"]), (3, 2, 1))
        writes = []
        scanner.async_add_listener(lambda: writes.append(scanner.get_status()))
        asyncio.run(hidden.async_set("mac:02:00:00:00:00:02", True))
        scanner.hidden_changed()
        self.assertEqual(len(writes), 1)
        self.assertEqual((writes[0]["device_count"], writes[0]["reachable"], writes[0]["unreachable"], writes[0]["with_ip"]), (2, 2, 0, 2))

    def test_without_hidden_store_behaviour_is_unchanged(self):
        scanner = _scanner_with([dict(row) for row in ROWS], None)
        self.assertEqual(len(asyncio.run(scanner.list_devices())), 3)
        self.assertEqual(scanner.get_status()["device_count"], 3)


class WebsocketHiddenTests(unittest.IsolatedAsyncioTestCase):
    SOURCE = COMPONENT_DIR / "websocket_api.py"

    def _handler(self, name, **namespace):
        base = {"_LOGGER": Mock(), "DOMAIN": const.DOMAIN, "DATA_HIDDEN": const.DATA_HIDDEN,
                "DATA_SCANNER": const.DATA_SCANNER, "DATA_NOTIFIER": const.DATA_NOTIFIER,
                "_refresh_interval": lambda hass: 30, "_notifier": lambda hass: None,
                "_scan_issue": lambda hass: None}
        base.update(namespace)
        return _source_function(self.SOURCE, name, base)

    async def test_hidden_rows_require_an_administrator(self):
        calls = []

        async def list_devices(**kwargs):
            calls.append(kwargs)
            return []

        scanner = SimpleNamespace(list_devices=list_devices, last_scan_finished_at=1764930600.0)
        handler = self._handler("_ws_list", _scanner=lambda hass: scanner)
        for admin, expected_error in ((False, True), (True, False)):
            connection = SimpleNamespace(user=SimpleNamespace(is_admin=admin), send_error=Mock(), send_result=Mock())
            await handler(object(), connection, {"id": 1, "include_non_network": False, "include_hidden": True})
            if expected_error:
                connection.send_error.assert_called_once_with(1, "unauthorized", "Administrator permission is required")
                connection.send_result.assert_not_called()
            else:
                connection.send_result.assert_called_once_with(
                    1, {"devices": [], "refresh_interval": 30, "last_scan_finished_at": 1764930600.0, "scan_issue": None}
                )
        self.assertEqual(calls, [{"include_non_network": False, "include_hidden": True}])

    async def test_set_hidden_persists_and_refreshes_counts(self):
        hidden = hidden_devices.HiddenDevices(None, store=MemoryStore())
        scanner = SimpleNamespace(hidden_changed=Mock())
        hass = SimpleNamespace(data={const.DOMAIN: {const.DATA_HIDDEN: hidden, const.DATA_SCANNER: scanner}})
        handler = self._handler("_ws_set_hidden")
        connection = SimpleNamespace(send_error=Mock(), send_result=Mock())
        await handler(hass, connection, {"id": 2, "device": "device:router", "hidden": True})
        connection.send_result.assert_called_once_with(2, {"device": "device:router", "hidden": True})
        self.assertEqual(hidden.ids(), {"device:router"})
        scanner.hidden_changed.assert_called_once()
        connection = SimpleNamespace(send_error=Mock(), send_result=Mock())
        await handler(hass, connection, {"id": 3, "device": "<script>", "hidden": True})
        connection.send_error.assert_called_once_with(3, "invalid_device", "Invalid device")
        self.assertEqual(hidden.ids(), {"device:router"})

    async def test_announced_new_devices_reach_administrators_only(self):
        pending = [{"id": "device:tv", "name": "TV", "vendor": "Acme", "ip": "192.0.2.9", "found_at": 1.0}]
        notifier = SimpleNamespace(pending=lambda: list(pending))

        async def list_devices(**kwargs):
            return []

        scanner = SimpleNamespace(list_devices=list_devices, last_scan_finished_at=None)
        handler = self._handler("_ws_list", _scanner=lambda hass: scanner, _notifier=lambda hass: notifier)
        for admin in (False, True):
            connection = SimpleNamespace(user=SimpleNamespace(is_admin=admin), send_error=Mock(), send_result=Mock())
            await handler(object(), connection, {"id": 1, "include_non_network": False, "include_hidden": False})
            result = connection.send_result.call_args.args[1]
            self.assertEqual("new_devices" in result, admin)
            if admin:
                self.assertEqual(result["new_devices"], pending)

    async def test_hiding_a_device_marks_it_checked_in_the_notification(self):
        hidden = hidden_devices.HiddenDevices(None, store=MemoryStore())
        acknowledged = []

        async def acknowledge(ids):
            acknowledged.append(list(ids))
            return 1

        notifier = SimpleNamespace(async_acknowledge=acknowledge)
        hass = SimpleNamespace(data={const.DOMAIN: {const.DATA_HIDDEN: hidden, const.DATA_SCANNER: SimpleNamespace(hidden_changed=Mock()),
                                                    const.DATA_NOTIFIER: notifier}})
        handler = self._handler("_ws_set_hidden")
        connection = SimpleNamespace(send_error=Mock(), send_result=Mock())
        await handler(hass, connection, {"id": 2, "device": "device:tv", "hidden": True})
        # Showing it again (Undo) does not announce it again or touch the notification.
        await handler(hass, connection, {"id": 3, "device": "device:tv", "hidden": False})
        self.assertEqual(acknowledged, [["device:tv"]])

    def test_write_command_is_admin_only_and_registered(self):
        source = self.SOURCE.read_text(encoding="utf-8")
        tree = ast.parse(source)
        node = next(n for n in tree.body if isinstance(n, ast.AsyncFunctionDef) and n.name == "_ws_set_hidden")
        decorators = [ast.unparse(d) for d in node.decorator_list]
        self.assertIn("websocket_api.require_admin", decorators)
        self.assertIn("_ws_set_hidden", source.split("def async_register_commands", 1)[1])


class RefreshIntervalOptionTests(unittest.TestCase):
    INIT = COMPONENT_DIR / "__init__.py"

    def _function(self, name):
        names = {key: getattr(const, key) for key in dir(const) if key.isupper()}
        return _source_function(self.INIT, name, names)

    def test_values_are_bounded_and_invalid_values_fall_back(self):
        resolve = self._function("refresh_interval_from_options")
        self.assertEqual(resolve({}), 5)
        self.assertEqual(resolve(None), 5)
        self.assertEqual(resolve({"refresh_interval": 30}), 30)
        self.assertEqual(resolve({"refresh_interval": 600.0}), 600)
        for bad in (4, 601, "30", True, 7.5, None):
            self.assertEqual(resolve({"refresh_interval": bad}), 5, bad)

    def test_options_update_applies_in_place_without_reload(self):
        namespace = {key: getattr(const, key) for key in dir(const) if key.isupper()}
        resolve = _source_function(self.INIT, "refresh_interval_from_options", namespace)
        namespace["refresh_interval_from_options"] = resolve
        updated = _source_function(self.INIT, "_async_options_updated", namespace)
        hass = SimpleNamespace(data={const.DOMAIN: {}}, config_entries=Mock())
        asyncio.run(updated(hass, SimpleNamespace(options={"refresh_interval": 120})))
        self.assertEqual(hass.data[const.DOMAIN][const.DATA_REFRESH_INTERVAL], 120)
        hass.config_entries.async_reload.assert_not_called()
        source = self.INIT.read_text(encoding="utf-8")
        self.assertIn("entry.add_update_listener(_async_options_updated)", source)

    def test_options_flow_uses_the_same_bounds(self):
        source = (COMPONENT_DIR / "config_flow.py").read_text(encoding="utf-8")
        self.assertIn("def async_get_options_flow", source)
        self.assertIn("vol.Range(min=MIN_REFRESH_INTERVAL_SECONDS, max=MAX_REFRESH_INTERVAL_SECONDS)", source)
        self.assertEqual((const.MIN_REFRESH_INTERVAL_SECONDS, const.MAX_REFRESH_INTERVAL_SECONDS), (5, 600))


class EntityTranslationTests(unittest.TestCase):
    def setUp(self):
        self.translations = {
            lang: json.loads((COMPONENT_DIR / "translations" / f"{lang}.json").read_text(encoding="utf-8"))
            for lang in ("en", "pl")
        }

    def test_every_entity_has_a_translation_key_with_en_and_pl_names(self):
        sensor = (COMPONENT_DIR / "sensor.py").read_text(encoding="utf-8")
        button = (COMPONENT_DIR / "button.py").read_text(encoding="utf-8")
        self.assertNotIn("_attr_name", sensor + button)
        expected = {"sensor": {"devices": "Devices", "online": "Online", "offline": "Offline",
                               "last_successful_scan": "Last successful scan"},
                    "button": {"scan": "Scan network"}}
        for platform, names in expected.items():
            for key, english in names.items():
                # English names equal the previous fixed names, so new entity IDs are unchanged.
                self.assertEqual(self.translations["en"]["entity"][platform][key]["name"], english)
                self.assertTrue(self.translations["pl"]["entity"][platform][key]["name"])
        self.assertIn('_attr_translation_key = "scan"', button)
        self.assertIn('_attr_translation_key = "last_successful_scan"', sensor)
        for key in ("devices", "online", "offline"):
            self.assertIn(f'"{key}"', sensor)

    def test_options_and_service_strings_exist_in_both_languages(self):
        for lang, data in self.translations.items():
            step = data["options"]["step"]["init"]
            self.assertIn("refresh_interval", step["data"], lang)
            self.assertIn("refresh_interval", step["data_description"], lang)
            fields = data["services"]["scan"]["fields"]
            self.assertEqual(set(fields), {"ports", "timeout", "max_concurrent", "include_public_ips"}, lang)
        services = (COMPONENT_DIR / "services.yaml").read_text(encoding="utf-8")
        self.assertNotIn("name:", services)
        self.assertNotIn("description:", services)


if __name__ == "__main__":
    unittest.main()
