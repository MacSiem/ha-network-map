"""Pure-python tests for scanner.py helper functions.

``scanner.py`` imports ``homeassistant.core`` and ``homeassistant.helpers``
at module scope (only for type hints / registry access used inside
methods we never call here). Real ``homeassistant`` is never installed in
this test environment, so minimal stub modules are inserted into
``sys.modules`` before the target module is exec'd. Only the pure helper
functions (``_is_private_ip``, ``_normalize_mac``, ``_ip_from_url``) and
the ``Device`` dataclass's ``to_dict`` are exercised — nothing that
touches ``hass``.
"""

from __future__ import annotations

import importlib.util
import asyncio
import sys
import types
import unittest
from pathlib import Path


def _stub_homeassistant() -> None:
    """Insert minimal fake ``homeassistant`` modules so scanner.py imports."""
    if "homeassistant.helpers.device_registry" in sys.modules:
        return

    ha = types.ModuleType("homeassistant")
    ha_core = types.ModuleType("homeassistant.core")
    ha_core.HomeAssistant = type("HomeAssistant", (), {})

    ha_helpers = types.ModuleType("homeassistant.helpers")
    ha_dr = types.ModuleType("homeassistant.helpers.device_registry")
    ha_dr.CONNECTION_NETWORK_MAC = "mac"
    ha_dr.async_get = lambda hass: None
    ha_er = types.ModuleType("homeassistant.helpers.entity_registry")
    ha_er.async_get = lambda hass: None

    ha_helpers.device_registry = ha_dr
    ha_helpers.entity_registry = ha_er
    ha.core = ha_core
    ha.helpers = ha_helpers

    sys.modules["homeassistant"] = ha
    sys.modules["homeassistant.core"] = ha_core
    sys.modules["homeassistant.helpers"] = ha_helpers
    sys.modules["homeassistant.helpers.device_registry"] = ha_dr
    sys.modules["homeassistant.helpers.entity_registry"] = ha_er


_stub_homeassistant()

COMPONENT_DIR = (
    Path(__file__).resolve().parents[1] / "custom_components" / "ha_network_map"
)
SCANNER_PATH = COMPONENT_DIR / "scanner.py"

# scanner.py does ``from .const import (...)`` — a relative import that
# requires a real parent package. Register a lightweight fake package in
# sys.modules and preload const.py under it so the relative import
# resolves without needing custom_components on sys.path.
_PKG = "_ha_network_map_test_pkg"
if _PKG not in sys.modules:
    pkg_module = types.ModuleType(_PKG)
    pkg_module.__path__ = [str(COMPONENT_DIR)]
    sys.modules[_PKG] = pkg_module

    const_spec = importlib.util.spec_from_file_location(
        f"{_PKG}.const", COMPONENT_DIR / "const.py"
    )
    assert const_spec and const_spec.loader
    const_module = importlib.util.module_from_spec(const_spec)
    sys.modules[f"{_PKG}.const"] = const_module
    const_spec.loader.exec_module(const_module)

spec = importlib.util.spec_from_file_location(f"{_PKG}.scanner", SCANNER_PATH)
assert spec and spec.loader
scanner = importlib.util.module_from_spec(spec)
scanner.__package__ = _PKG
sys.modules[f"{_PKG}.scanner"] = scanner
spec.loader.exec_module(scanner)

Device = scanner.Device
_is_private_ip = scanner._is_private_ip
_normalize_mac = scanner._normalize_mac
_ip_from_url = scanner._ip_from_url


class PrivateIpClassificationTests(unittest.TestCase):
    """RFC1918 / loopback / link-local / ULA vs public classification."""

    def test_rfc1918_10_range_is_private(self) -> None:
        self.assertTrue(_is_private_ip("10.0.0.5"))

    def test_rfc1918_192_168_range_is_private(self) -> None:
        self.assertTrue(_is_private_ip("192.168.1.124"))

    def test_rfc1918_172_16_range_is_private(self) -> None:
        self.assertTrue(_is_private_ip("172.20.5.3"))

    def test_loopback_is_private(self) -> None:
        self.assertTrue(_is_private_ip("127.0.0.1"))

    def test_link_local_is_private(self) -> None:
        self.assertTrue(_is_private_ip("169.254.1.1"))

    def test_ipv6_ula_is_private(self) -> None:
        self.assertTrue(_is_private_ip("fd00::1"))

    def test_public_ip_is_not_private(self) -> None:
        self.assertFalse(_is_private_ip("8.8.8.8"))

    def test_documentation_range_is_not_probeable(self) -> None:
        self.assertFalse(_is_private_ip("192.0.2.1"))

    def test_another_public_ip_is_not_private(self) -> None:
        self.assertFalse(_is_private_ip("1.1.1.1"))

    def test_invalid_ip_string_is_not_private(self) -> None:
        self.assertFalse(_is_private_ip("not-an-ip"))

    def test_empty_string_is_not_private(self) -> None:
        self.assertFalse(_is_private_ip(""))


class NormalizeMacTests(unittest.TestCase):
    """MAC address normalization from various registry-supplied shapes."""

    def test_colon_separated_mac_is_lowercased(self) -> None:
        self.assertEqual(_normalize_mac("AA:BB:CC:DD:EE:FF"), "aa:bb:cc:dd:ee:ff")

    def test_dash_separated_mac_is_normalized_to_colons(self) -> None:
        self.assertEqual(_normalize_mac("aa-bb-cc-dd-ee-ff"), "aa:bb:cc:dd:ee:ff")

    def test_bare_hex_digits_mac_gets_colons_inserted(self) -> None:
        self.assertEqual(_normalize_mac("aabbccddeeff"), "aa:bb:cc:dd:ee:ff")

    def test_none_returns_none(self) -> None:
        self.assertIsNone(_normalize_mac(None))

    def test_wrong_length_returns_none(self) -> None:
        self.assertIsNone(_normalize_mac("aa:bb:cc"))

    def test_non_string_returns_none(self) -> None:
        self.assertIsNone(_normalize_mac(12345))  # type: ignore[arg-type]


class IpFromUrlTests(unittest.TestCase):
    """Extracting an IPv4 literal out of a device's configuration_url."""

    def test_extracts_ip_from_http_url_with_port(self) -> None:
        self.assertEqual(_ip_from_url("http://192.168.1.124:8123"), "192.168.1.124")

    def test_extracts_ip_from_https_url_without_port(self) -> None:
        self.assertEqual(_ip_from_url("https://10.0.0.50/status"), "10.0.0.50")

    def test_none_input_returns_none(self) -> None:
        self.assertIsNone(_ip_from_url(None))

    def test_url_without_ip_returns_none(self) -> None:
        self.assertIsNone(_ip_from_url("https://homeassistant.local:8123"))


class DeviceToDictTests(unittest.TestCase):
    """Device dataclass serialization dedupes and sorts list fields."""

    def test_to_dict_dedupes_and_sorts_sources_entities_and_ports(self) -> None:
        device = Device(
            key="aa:bb:cc:dd:ee:ff",
            name="Roborock",
            ip="192.168.1.50",
            mac="aa:bb:cc:dd:ee:ff",
            sources=["zeroconf", "device_registry", "zeroconf"],
            entity_ids=["vacuum.roborock", "sensor.roborock_battery", "vacuum.roborock"],
            reachable=True,
            open_ports=[8123, 22, 8123, 80],
        )

        result = device.to_dict()

        self.assertEqual(result["sources"], ["device_registry", "zeroconf"])
        self.assertEqual(
            result["entity_ids"], ["sensor.roborock_battery", "vacuum.roborock"]
        )
        self.assertEqual(result["open_ports"], [22, 80, 8123])
        self.assertEqual(result["ip"], "192.168.1.50")
        self.assertTrue(result["reachable"])

    def test_to_dict_handles_unset_optional_fields(self) -> None:
        device = Device(key="device:1", name="Unknown")

        result = device.to_dict()

        self.assertIsNone(result["ip"])
        self.assertIsNone(result["mac"])
        self.assertIsNone(result["manufacturer"])
        self.assertIsNone(result["model"])
        self.assertIsNone(result["reachable"])
        self.assertEqual(result["sources"], [])
        self.assertEqual(result["open_ports"], [])


class RegistryDiscoveryTests(unittest.TestCase):
    def test_600_registry_rows_default_to_addressed_devices(self) -> None:
        registry = {}
        for index in range(600):
            connections = {("mac", f"02:00:00:00:{index // 256:02x}:{index % 256:02x}")} if index < 50 else set()
            if index == 51:
                connections = {("bluetooth", "AA:BB:CC:DD:EE:FF")}
            registry[str(index)] = types.SimpleNamespace(
                id=str(index), connections=connections, configuration_url=None,
                name=f"Device {index}", name_by_user=None,
                manufacturer=None, model=None,
            )
        fake_hass = types.SimpleNamespace(
            data={}, states=types.SimpleNamespace(async_all=lambda domain: []),
        )
        dr = sys.modules["homeassistant.helpers.device_registry"]
        er = sys.modules["homeassistant.helpers.entity_registry"]
        old_dr, old_er = dr.async_get, er.async_get
        dr.async_get = lambda hass: types.SimpleNamespace(devices=registry)
        er.async_get = lambda hass: types.SimpleNamespace(entities={})
        try:
            network_scanner = scanner.NetworkScanner(fake_hass)
            rows = asyncio.run(network_scanner.list_devices())
            self.assertEqual(len(rows), 50)
            self.assertTrue(all(row["mac"] or row["ip"] for row in rows))
            extras = asyncio.run(network_scanner.list_devices(include_non_network=True))
            self.assertEqual(len(extras), 51)
            self.assertEqual(next(row for row in extras if row["device_id"] == "51")["kind"], "bluetooth")
            self.assertFalse(any(row["device_id"] == "51" for row in rows))
        finally:
            dr.async_get, er.async_get = old_dr, old_er


class _EntriesOnlyRegistryView:
    """Home Assistant 2026.9+ ``DeviceRegistry.devices``: iterate for entries.

    Mapping access (``.values()``, subscription, ``.get()``...) is deprecated
    and stops working in 2027.9; this fake fails the test on any such use.
    """

    def __init__(self, entries):
        self._entries = list(entries)

    def __iter__(self):
        return iter(self._entries)

    def __len__(self):
        return len(self._entries)

    def __getitem__(self, key):
        raise AssertionError("device_registry.devices used as a mapping")

    def __contains__(self, key):
        raise AssertionError("device_registry.devices used as a mapping")

    def __getattr__(self, name):
        raise AssertionError(f"device_registry.devices.{name}() is deprecated")


def _registry_entry(device_id, connections=(), url=None, name=None):
    return types.SimpleNamespace(
        id=device_id, connections=set(connections), configuration_url=url,
        name=name or device_id, name_by_user=None, manufacturer=None, model=None,
    )


class RegistryIterationAndCountTests(unittest.TestCase):
    def run_with_registry(self, devices, hidden=None):
        fake_hass = types.SimpleNamespace(
            data={}, states=types.SimpleNamespace(async_all=lambda domain: []),
        )
        dr = sys.modules["homeassistant.helpers.device_registry"]
        er = sys.modules["homeassistant.helpers.entity_registry"]
        old_dr, old_er = dr.async_get, er.async_get
        dr.async_get = lambda hass: types.SimpleNamespace(devices=devices)
        er.async_get = lambda hass: types.SimpleNamespace(entities={})
        try:
            network = scanner.NetworkScanner(fake_hass, hidden=hidden)
            return network, asyncio.run(network.list_devices())
        finally:
            dr.async_get, er.async_get = old_dr, old_er

    def test_registry_is_iterated_without_deprecated_mapping_access(self):
        entries = [
            _registry_entry("router", [("mac", "02:00:00:00:00:01")]),
            _registry_entry("nas", url="http://192.168.1.20:5000"),
            _registry_entry("service"),
        ]
        _, rows = self.run_with_registry(_EntriesOnlyRegistryView(entries))
        self.assertEqual({row["device_id"] for row in rows}, {"router", "nas"})

    def test_older_mapping_registry_still_works(self):
        entries = {"router": _registry_entry("router", [("mac", "02:00:00:00:00:01")])}
        _, rows = self.run_with_registry(entries)
        self.assertEqual([row["device_id"] for row in rows], ["router"])

    def test_device_count_matches_the_listed_devices(self):
        class Hidden:
            @staticmethod
            def is_hidden(row):
                return row.get("device_id") == "hidden"

        entries = [
            _registry_entry("router", [("mac", "02:00:00:00:00:01")]),
            _registry_entry("nas", url="http://192.168.1.20:5000"),
            _registry_entry("hidden", [("mac", "02:00:00:00:00:02")]),
            _registry_entry("speaker", [("bluetooth", "AA:BB:CC:DD:EE:FF")]),
        ] + [_registry_entry(f"service{i}") for i in range(68)]
        network, rows = self.run_with_registry(_EntriesOnlyRegistryView(entries), Hidden())
        status = network.get_status()
        self.assertEqual(len(rows), 2)
        self.assertEqual(status["device_count"], len(rows))
        self.assertEqual(status["with_ip"], 1)


class AddressValidationTests(unittest.TestCase):
    def test_mac_requires_hex_digits_not_arbitrary_pairs_or_text(self):
        self.assertIsNone(_normalize_mac("zz:zz:zz:zz:zz:zz"))
        self.assertIsNone(_normalize_mac("prefix aabbccddeeff suffix"))

    def test_configuration_url_requires_an_actual_ip_literal(self):
        self.assertIsNone(_ip_from_url("http://999.999.999.999/status"))
        self.assertIsNone(_ip_from_url("http://example.test/status/192.168.1.5"))
        self.assertEqual(_ip_from_url("http://[fd00::5]:8123/status"), "fd00::5")

    def test_default_tracker_list_rejects_bare_mac_mislabeled_ip_and_invalid_hosts(self):
        states = [types.SimpleNamespace(entity_id="device_tracker." + name, attributes=attrs)
                  for name, attrs in [
                      ("hex_as_ip", {"ip_address": "24a16012879b"}),
                      ("hostname", {"ip_address": "example.local"}),
                      ("invalid_mac", {"mac_address": "zz:zz:zz:zz:zz:zz"}),
                      ("valid_v4", {"ip_address": "192.0.2.5"}),
                      ("valid_v6", {"ip_address": "fd00::5"}),
                  ]]
        fake_hass = types.SimpleNamespace(data={}, states=types.SimpleNamespace(async_all=lambda domain: states))
        dr = sys.modules["homeassistant.helpers.device_registry"]
        er = sys.modules["homeassistant.helpers.entity_registry"]
        old_dr, old_er = dr.async_get, er.async_get
        dr.async_get = lambda hass: types.SimpleNamespace(devices={})
        er.async_get = lambda hass: types.SimpleNamespace(entities={})
        try:
            rows = asyncio.run(scanner.NetworkScanner(fake_hass).list_devices())
            self.assertEqual({row["ip"] for row in rows}, {"192.0.2.5", "fd00::5"})
        finally:
            dr.async_get, er.async_get = old_dr, old_er


if __name__ == "__main__":
    unittest.main()


class ScanBoundaryTests(unittest.IsolatedAsyncioTestCase):
    def make_scanner(self):
        network = scanner.NetworkScanner(types.SimpleNamespace(data={}))
        def merge():
            network._devices["qa"] = scanner.Device(key="qa", name="QA", ip="127.0.0.1")
        network._merge_registry_sources = merge
        network._merge_entity_sources = lambda: None
        network._merge_optional_discovery_sources = lambda: None
        return network

    async def test_invalid_scan_options_rejected_before_any_probe_or_state_change(self):
        cases = [dict(timeout=100000), dict(timeout=float("nan")), dict(timeout=float("inf")),
                 dict(timeout=0), dict(max_concurrent=65), dict(max_concurrent=True),
                 dict(include_public_ips="false"), dict(ports=[0]), dict(ports=[True]),
                 dict(ports=list(range(1, 14)))]
        for options in cases:
            with self.subTest(options=options):
                network = self.make_scanner()
                calls = []
                async def probe(*args):
                    calls.append(args)
                    return "open"
                network._tcp_status = probe
                with self.assertRaises(ValueError):
                    await network.scan(**options)
                self.assertEqual(calls, [])
                self.assertIsNone(network._last_scan_started_at)

    async def test_deleted_device_during_probe_does_not_break_scan(self):
        network = self.make_scanner()
        started, finish = asyncio.Event(), asyncio.Event()
        async def probe(*args):
            started.set()
            await finish.wait()
            return "open"
        network._tcp_status = probe
        pending = asyncio.create_task(network.scan(ports=[80]))
        await started.wait()
        network._merge_registry_sources = lambda: None
        await network.list_devices()
        finish.set()
        result = await pending
        self.assertEqual(result["device_count"], 0)
        self.assertIsNotNone(result["last_scan_finished_at"])

    async def test_ip_changed_during_probe_does_not_receive_old_ip_result(self):
        network = self.make_scanner()
        started, finish = asyncio.Event(), asyncio.Event()
        async def probe(*args):
            started.set()
            await finish.wait()
            return "open"
        network._tcp_status = probe
        pending = asyncio.create_task(network.scan(ports=[80]))
        await started.wait()
        def changed():
            network._devices["qa"] = scanner.Device(key="qa", name="QA", ip="127.0.0.2")
        network._merge_registry_sources = changed
        await network.list_devices()
        finish.set()
        await pending
        self.assertEqual(network._devices["qa"].ip, "127.0.0.2")
        self.assertIsNone(network._devices["qa"].reachable)
        self.assertEqual(network._devices["qa"].open_ports, [])

    async def test_busy_scan_reports_queued_and_completed_scan_reports_finished(self):
        network = self.make_scanner()
        started, finish = asyncio.Event(), asyncio.Event()
        calls = []
        async def probe(*args):
            calls.append(args)
            started.set()
            await finish.wait()
            return "open"
        network._tcp_status = probe
        pending = asyncio.create_task(network.scan(ports=[8123]))
        await started.wait()
        busy = await network.scan(ports=[8123])
        self.assertTrue(busy["queued"])
        self.assertIsNone(busy["last_scan_finished_at"])
        self.assertEqual(len(calls), 1)
        finish.set()
        completed = await pending
        self.assertFalse(completed["queued"])
        self.assertIsNotNone(completed["last_scan_finished_at"])

    async def test_addressless_service_does_not_make_network_comparison_partial(self):
        snapshots = []
        class History:
            async def async_append(self, snapshot):
                snapshots.append(snapshot)
                return 'saved'
        network = self.make_scanner()
        network._history = History()
        phase = [0]
        def merge():
            network._devices['service'] = scanner.Device(key='service', name='Home Assistant service', kind='service')
            network._devices['a'] = scanner.Device(key='a', name='QA A', ip='127.0.0.1' if not phase[0] else '127.0.0.4', mac='02:61:00:00:00:01')
            key = 'b' if not phase[0] else 'c'
            network._devices[key] = scanner.Device(key=key, name=key, ip='127.0.0.2', mac='02:61:00:00:00:02' if not phase[0] else '02:61:00:00:00:03')
        network._merge_registry_sources = merge
        async def probe(*args): return 'open'
        network._tcp_status = probe
        await network.scan(ports=[8123])
        phase[0] = 1
        await network.scan(ports=[8123])
        self.assertEqual([s['coverage'] for s in snapshots], ['full', 'full'])
        self.assertEqual([s['discovered_count'] for s in snapshots], [2, 2])
        from _ha_network_map_test_pkg.scan_history import compare_snapshots
        result = compare_snapshots(*snapshots)
        self.assertEqual(result['state'], 'success')
        self.assertEqual(result['counts'], {'new':1, 'not_in_scan':1, 'ip_changed':1, 'unchanged':0, 'unknown':0})

    async def test_network_device_without_ip_still_marks_partial_coverage(self):
        snapshots = []
        class History:
            async def async_append(self, snapshot):
                snapshots.append(snapshot)
                return 'saved'
        network = self.make_scanner()
        network._history = History()
        def merge():
            network._devices['mac'] = scanner.Device(key='mac', name='QA MAC only', kind='service', mac='02:61:00:00:00:01')
            network._devices['zigbee'] = scanner.Device(key='zigbee', name='QA Zigbee', kind='zigbee')
        network._merge_registry_sources = merge
        await network.scan(ports=[8123])
        self.assertEqual(snapshots[0]['coverage'], 'partial')
        self.assertEqual(snapshots[0]['skipped']['no_ip'], 2)
        self.assertIn('no_ip', snapshots[0]['reasons'])


class NativeObservabilityScanTests(unittest.IsolatedAsyncioTestCase):
    """Completed admin scans drive native observations without extra probing."""

    def make_scanner(self, history=None):
        events = []
        bus = types.SimpleNamespace(async_fire=lambda event, data: events.append((event, data)))
        hass = types.SimpleNamespace(data={}, bus=bus)
        network = scanner.NetworkScanner(hass, history=history)
        phase = [0]

        def merge():
            network._devices["a"] = scanner.Device(
                key="a", device_id="a", name="A", ip="127.0.0.1"
            )
            if phase[0]:
                network._devices["b"] = scanner.Device(
                    key="b", device_id="b", name="B", ip="127.0.0.2"
                )

        network._merge_registry_sources = merge
        network._merge_entity_sources = lambda: None
        network._merge_optional_discovery_sources = lambda: None
        network._tcp_status = lambda *args: asyncio.sleep(0, result="open")
        return network, phase, events

    async def test_first_sample_is_silent_then_new_stable_device_is_edge_triggered(self):
        network, phase, events = self.make_scanner()
        await network.scan(ports=[80])
        self.assertEqual(events, [])
        phase[0] = 1
        await network.scan(ports=[80])
        self.assertEqual(events, [(scanner.EVENT_NEW_DEVICE, {"count": 1})])
        await network.scan(ports=[80])
        self.assertEqual(events, [(scanner.EVENT_NEW_DEVICE, {"count": 1})])

    async def test_restored_full_baseline_dedupes_and_policy_change_is_silent(self):
        class History:
            event_baseline = staticmethod(
                lambda: (frozenset({"device:a"}), ((80,), 0.7, 16, False))
            )

            async def async_append(self, snapshot):
                return "saved"

        history = History()
        network, phase, events = self.make_scanner(history)
        await network.scan(ports=[80])
        self.assertEqual(events, [])
        phase[0] = 1
        await network.scan(ports=[443])
        self.assertEqual(events, [])
        await network.scan(ports=[443])
        self.assertEqual(events, [])


    @staticmethod
    def add_non_ip_devices(network, count=12):
        """Zigbee and Bluetooth devices: known to HA, never an IP scan target."""
        original = network._merge_registry_sources

        def merge():
            original()
            for index in range(count):
                kind = "zigbee" if index % 2 else "bluetooth"
                network._devices[f"z{index}"] = scanner.Device(key=f"z{index}", device_id=f"z{index}", name=f"Sensor {index}", kind=kind)

        network._merge_registry_sources = merge

    async def test_devices_without_ip_do_not_block_a_new_device(self):
        saved = []

        class History:
            event_baseline = staticmethod(lambda: None)

            async def async_append(self, snapshot):
                saved.append(snapshot)
                return "saved"

        network, phase, events = self.make_scanner(History())
        self.add_non_ip_devices(network)
        await network.scan(ports=[80])
        # The first scan ever sets the baseline and reports nothing, however many devices it sees.
        self.assertEqual(events, [])
        self.assertEqual(network.observations(), {"new_devices": 0, "unidentified_devices": 0, "coverage": "full"})
        phase[0] = 1
        await network.scan(ports=[80])
        self.assertEqual(events, [(scanner.EVENT_NEW_DEVICE, {"count": 1})])
        self.assertEqual(network.observations()["new_devices"], 1)
        # The saved scan keeps reporting the skipped devices for the comparison view.
        self.assertEqual(saved[-1]["coverage"], "partial")
        self.assertEqual(saved[-1]["skipped"]["no_ip"], 12)

    async def test_only_a_new_device_that_answered_is_reported_and_sleepers_do_not_block(self):
        network, phase, events = self.make_scanner()
        self.add_non_ip_devices(network, count=2)
        await network.scan(ports=[80])
        phase[0] = 1
        # The new device answers while a known one timed out: still reported.
        network._tcp_status = lambda ip, *args: asyncio.sleep(0, result="down" if ip == "127.0.0.1" else "open")
        await network.scan(ports=[80])
        self.assertEqual(events, [(scanner.EVENT_NEW_DEVICE, {"count": 1})])
        self.assertEqual(network.observations(), {"new_devices": 1, "unidentified_devices": 0, "coverage": "full"})

    async def test_a_new_device_that_did_not_answer_is_reported_once_it_answers(self):
        network, phase, events = self.make_scanner()
        await network.scan(ports=[80])
        phase[0] = 1
        network._tcp_status = lambda ip, *args: asyncio.sleep(0, result="down" if ip == "127.0.0.2" else "open")
        await network.scan(ports=[80])
        self.assertEqual(events, [])
        self.assertEqual(network.observations()["new_devices"], 0)
        network._tcp_status = lambda *args: asyncio.sleep(0, result="refused")
        await network.scan(ports=[80])
        self.assertEqual(events, [(scanner.EVENT_NEW_DEVICE, {"count": 1})])
        await network.scan(ports=[80])
        self.assertEqual(len(events), 1)

    async def test_a_device_asleep_during_the_baseline_scan_wakes_without_an_event(self):
        network, phase, events = self.make_scanner()
        phase[0] = 1
        network._tcp_status = lambda ip, *args: asyncio.sleep(0, result="down" if ip == "127.0.0.2" else "open")
        await network.scan(ports=[80])
        network._tcp_status = lambda *args: asyncio.sleep(0, result="open")
        await network.scan(ports=[80])
        self.assertEqual(events, [])
        self.assertEqual(network.observations()["new_devices"], 0)

    async def test_a_target_without_identity_keeps_the_scan_partial_and_silent(self):
        network, phase, events = self.make_scanner()
        await network.scan(ports=[80])
        phase[0] = 1
        original = network._merge_registry_sources

        def merge_with_anonymous():
            original()
            network._devices["x"] = scanner.Device(key="x", name="X", ip="127.0.0.9")

        network._merge_registry_sources = merge_with_anonymous
        await network.scan(ports=[80])
        self.assertEqual(events, [])
        self.assertEqual(network.observations(), {"new_devices": None, "unidentified_devices": 1, "coverage": "partial"})


class DashboardObservationTests(unittest.IsolatedAsyncioTestCase):
    """Counts behind the new-device and scan-in-progress entities."""

    make_scanner = NativeObservabilityScanTests.make_scanner

    async def test_observations_follow_the_new_device_event_rules(self):
        network, phase, events = self.make_scanner()
        self.assertEqual(network.observations(), {"new_devices": None, "unidentified_devices": None, "coverage": None})
        await network.scan(ports=[80])
        # The first sample is the starting point: nothing in it is new (0, not unknown).
        self.assertEqual(network.observations(), {"new_devices": 0, "unidentified_devices": 0, "coverage": "full"})
        self.assertEqual(network.detection()["detection"], "baseline")
        phase[0] = 1
        await network.scan(ports=[80])
        self.assertEqual(network.observations()["new_devices"], 1)
        await network.scan(ports=[80])
        self.assertEqual(network.observations()["new_devices"], 0)
        # A device without an IP is not a scan target and does not make the scan partial.
        original = network._merge_registry_sources

        def merge_with_zigbee():
            original()
            network._devices["z"] = scanner.Device(key="z", name="Zigbee", kind="zigbee")

        network._merge_registry_sources = merge_with_zigbee
        await network.scan(ports=[80])
        self.assertEqual(network.observations(), {"new_devices": 0, "unidentified_devices": 0, "coverage": "full"})
        # A device that does not answer does not make the scan partial either.
        network._tcp_status = lambda *args: asyncio.sleep(0, result="down")
        await network.scan(ports=[80])
        self.assertEqual(network.observations(), {"new_devices": 0, "unidentified_devices": 0, "coverage": "full"})
        # A partial scan never claims a count.
        original_cap = scanner.DEFAULT_MAX_DEVICES_PER_SCAN
        scanner.DEFAULT_MAX_DEVICES_PER_SCAN = 1
        try:
            await network.scan(ports=[80])
        finally:
            scanner.DEFAULT_MAX_DEVICES_PER_SCAN = original_cap
        self.assertEqual(network.observations(), {"new_devices": None, "unidentified_devices": 0, "coverage": "partial"})

    async def test_detection_explains_unknown_baseline_compared_and_partial(self):
        network, phase, events = self.make_scanner()
        self.assertEqual(network.detection(), {"detection": "not_scanned", "baseline_since": None})
        await network.scan(ports=[80])
        first = network.detection()
        self.assertEqual(first["detection"], "baseline")
        self.assertRegex(first["baseline_since"], r"Z$")
        phase[0] = 1
        await network.scan(ports=[80])
        # The starting point stays the first scan; the second is compared with it.
        self.assertEqual(network.detection(), {"detection": "compared", "baseline_since": first["baseline_since"]})
        original_cap = scanner.DEFAULT_MAX_DEVICES_PER_SCAN
        scanner.DEFAULT_MAX_DEVICES_PER_SCAN = 1
        try:
            await network.scan(ports=[80])
        finally:
            scanner.DEFAULT_MAX_DEVICES_PER_SCAN = original_cap
        self.assertEqual(network.detection()["detection"], "partial")
        self.assertIsNone(network.observations()["new_devices"])

    async def test_scan_in_progress_is_reported_and_cleared_after_success_and_failure(self):
        network, phase, events = self.make_scanner()
        seen = []
        network.async_add_listener(lambda: seen.append(network.scan_in_progress))
        entered, release = asyncio.Event(), asyncio.Event()

        async def probe(*args):
            entered.set()
            await release.wait()
            return "open"

        network._tcp_status = probe
        self.assertFalse(network.scan_in_progress)
        pending = asyncio.create_task(network.scan(ports=[80]))
        await entered.wait()
        self.assertTrue(network.scan_in_progress)
        self.assertEqual(seen, [True])
        release.set()
        await pending
        self.assertFalse(network.scan_in_progress)
        self.assertEqual(seen, [True, False])

        async def broken(*args):
            raise RuntimeError("fixture failure")

        network._tcp_status = broken
        with self.assertRaises(RuntimeError):
            await network.scan(ports=[80])
        self.assertFalse(network.scan_in_progress)
        self.assertEqual(seen, [True, False, True, False])


class DeviceListIpOrderTests(unittest.TestCase):
    """S1: list_devices orders IPv4 numerically per octet, not as text."""

    def test_list_devices_orders_ipv4_numerically(self) -> None:
        net = scanner.NetworkScanner.__new__(scanner.NetworkScanner)
        net._hidden = None
        net._devices = {}
        # 5.4.3: a read that changes the listed counts refreshes the sensors.
        net._scanning = False
        net._closed = False
        net._listeners = set()
        rows = {
            "a": ("192.168.1.10", "Ten"), "b": ("192.168.1.9", "Nine"),
            "c": ("10.0.0.2", "Ten net"), "d": (None, "No address"),
            "e": ("192.168.1.100", "Hundred"), "f": ("fe80::1", "Link local"),
        }

        def _merge() -> None:
            for key, (ip, name) in rows.items():
                net._devices[key] = Device(key=key, name=name, ip=ip, mac=None if ip else "02:00:00:00:00:01")

        net._merge_registry_sources = _merge
        net._merge_entity_sources = lambda: None
        net._merge_optional_discovery_sources = lambda: None
        listed = asyncio.run(net.list_devices())
        self.assertEqual(
            [row["ip"] for row in listed],
            ["10.0.0.2", "192.168.1.9", "192.168.1.10", "192.168.1.100", "fe80::1", None],
        )
        # 5.4.3 NM-O1: the first read changed the listed counts, so the
        # sensors were refreshed; an unchanged read does not write them again,
        # and a read inside a running scan leaves that to the scan.
        writes = []
        net._listeners = {lambda: writes.append(1)}
        asyncio.run(net.list_devices())
        self.assertEqual(writes, [])
        rows["g"] = ("192.168.1.7", "Late laptop")
        net._scanning = True
        asyncio.run(net.list_devices())
        self.assertEqual(writes, [])
        net._scanning = False
        del rows["g"]
        asyncio.run(net.list_devices())
        self.assertEqual(writes, [1])


class RestoreLastScanTests(unittest.TestCase):
    """5.4.1: after a restart the last saved scan comes back without a probe."""

    def _snapshot(self):
        from _ha_network_map_test_pkg.scan_history import build_snapshot
        rows = [
            {"device_id": "dev-a", "mac": None, "name": "A", "ip": "192.168.1.2", "reachable": True, "open_ports": [80]},
            {"device_id": None, "mac": "02:00:00:00:00:03", "name": "B", "ip": "192.168.1.3", "reachable": False, "open_ports": []},
            {"device_id": "dev-c", "mac": None, "name": "C", "ip": "192.168.1.4", "reachable": True, "open_ports": []},
        ]
        return build_snapshot(rows, started=1796000000, finished=1796000005, ports=(80,), timeout=.7,
                              max_concurrent=16, include_public_ips=False, discovered=3, eligible=3,
                              skipped={}, reasons=[])

    def _scanner(self, saved):
        history = types.SimpleNamespace(event_baseline=lambda: None, last_scan=lambda: saved)
        net = scanner.NetworkScanner(types.SimpleNamespace(data={}), history=history)
        live = [
            Device(key="a", name="A", device_id="dev-a", ip="192.168.1.2"),
            Device(key="b", name="B", mac="02:00:00:00:00:03", ip="192.168.1.3"),
            Device(key="c", name="C", device_id="dev-c", ip="192.168.1.40"),  # address changed since
            Device(key="d", name="D", device_id="dev-d", ip="192.168.1.5"),   # not in the saved scan
        ]

        def _merge() -> None:
            for device in live:
                net._devices[device.key] = Device(**{k: getattr(device, k) for k in ("key", "name", "device_id", "ip", "mac")})

        net._merge_registry_sources = _merge
        net._merge_entity_sources = lambda: None
        net._merge_optional_discovery_sources = lambda: None
        return net

    def test_saved_scan_restores_time_reachability_and_observations(self) -> None:
        saved = {"snapshot": self._snapshot(), "baseline": None, "new_devices": 0, "coverage": "full"}
        net = self._scanner(saved)
        self.assertEqual(net.last_scan_finished_at, 1796000005)
        rows = {row["key"]: row for row in asyncio.run(net.list_devices())}
        self.assertEqual({key: row["reachable"] for key, row in rows.items()}, {"a": True, "b": False, "c": None, "d": None})
        self.assertEqual(rows["a"]["open_ports"], [80])
        status = net.get_status()
        self.assertEqual((status["device_count"], status["reachable"], status["unreachable"]), (4, 1, 1))
        self.assertEqual(status["last_scan_started_at"], 1796000000)
        self.assertEqual(net.observations(), {"new_devices": 0, "unidentified_devices": 0, "coverage": "full"})

    def test_without_a_saved_scan_nothing_is_invented(self) -> None:
        net = self._scanner({"snapshot": None, "baseline": None, "new_devices": None, "coverage": None})
        self.assertIsNone(net.last_scan_finished_at)
        rows = asyncio.run(net.list_devices())
        self.assertTrue(all(row["reachable"] is None for row in rows))
        self.assertEqual(net.observations(), {"new_devices": None, "unidentified_devices": None, "coverage": None})
