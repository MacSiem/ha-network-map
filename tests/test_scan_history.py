"""Pure synthetic fixtures; no HA, storage, sockets or private runtime data."""
import importlib.util
import sys
from pathlib import Path
from datetime import datetime, timezone, timedelta
from copy import deepcopy
import unittest

_spec = importlib.util.spec_from_file_location("network_history", Path(__file__).parents[1] / "custom_components/ha_network_map/scan_history.py")
history = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = history
_spec.loader.exec_module(history)
NOW = datetime(2026, 10, 12, 12, tzinfo=timezone.utc)

def scan(rows=None, *, at=NOW, public=False, reasons=None, ports=(80,), skipped=0):
    rows = rows if rows is not None else [{"device_id": "fixture-device", "name": "Fixture", "mac": None, "ip": "192.0.2.1", "reachable": True, "open_ports": list(ports)}]
    return history.build_snapshot(rows, started=at.timestamp()-1, finished=at.timestamp(), ports=ports, timeout=.7, max_concurrent=16, include_public_ips=public, discovered=len(rows)+skipped, eligible=len(rows)+skipped, skipped={"device_cap": skipped}, reasons=reasons or [])

def ip_scan(rows, *, no_ip=0, public_ip=0, device_cap=0, reasons=None, at=NOW):
    skipped = {"no_ip": no_ip, "public_ip": public_ip, "device_cap": device_cap}
    return history.build_snapshot(rows, started=at.timestamp()-1, finished=at.timestamp(), ports=(80,), timeout=.7, max_concurrent=16, include_public_ips=False, discovered=len(rows)+no_ip+public_ip+device_cap, eligible=len(rows)+device_cap, skipped=skipped, reasons=reasons or [])

def row(device_id, ip, reachable=True):
    return {"device_id": device_id, "name": device_id, "mac": None, "ip": ip, "reachable": reachable, "open_ports": [80] if reachable else []}

class NewDeviceEvidenceTests(unittest.TestCase):
    def test_devices_without_ip_and_out_of_scope_addresses_leave_the_denominator(self):
        snapshot = ip_scan([row("a", "192.0.2.1"), row("b", "192.0.2.2", reachable=False)], no_ip=12, public_ip=1)
        # The saved scan itself still reports the skipped devices.
        self.assertEqual((snapshot["coverage"], snapshot["reasons"]), ("partial", ["no_ip", "public_ip"]))
        coverage, identities, answered, fingerprint = history.new_device_evidence(snapshot)
        # A target that did not answer does not make the scan partial.
        self.assertEqual(coverage, "full")
        self.assertEqual(identities, frozenset({"device:a", "device:b"}))
        self.assertEqual(answered, frozenset({"device:a"}))
        self.assertEqual(fingerprint, ((80,), .7, 16, False))

    def test_incomplete_discovery_cap_or_identity_stay_partial_and_silent(self):
        baseline = (frozenset({"device:a"}), ((80,), .7, 16, False))
        cases = {
            "device cap": ip_scan([row("a", "192.0.2.1"), row("n", "192.0.2.9")], device_cap=1),
            "discovery": ip_scan([row("a", "192.0.2.1"), row("n", "192.0.2.9")], reasons=["dhcp_unreadable"]),
            "identity": ip_scan([row("a", "192.0.2.1"), row("n", "192.0.2.9"), {**row("x", "192.0.2.3"), "device_id": None}]),
        }
        for name, snapshot in cases.items():
            with self.subTest(name):
                self.assertEqual(history.advance_new_device_baseline(baseline, snapshot), (baseline, None, "partial"))

    def test_first_scan_sets_the_baseline_from_every_listed_device_without_reporting(self):
        first = ip_scan([row("a", "192.0.2.1")] + [row(f"d{index}", f"192.0.2.{index + 10}", reachable=index % 2 == 0) for index in range(20)], no_ip=8)
        baseline, new_count, coverage = history.advance_new_device_baseline(None, first)
        # 5.4.3 (NM-HC-NEW): the starting point reports 0 new devices, not unknown.
        self.assertEqual((new_count, coverage), (0, "full"))
        self.assertEqual(len(baseline[0]), 21)

    def test_new_device_step_reports_the_new_identities_and_the_reset(self):
        first = ip_scan([row("a", "192.0.2.1")])
        baseline, new_ids, coverage, reset = history.new_device_step(None, first)
        self.assertEqual((new_ids, coverage, reset), (frozenset(), "full", True))
        _, new_ids, _, reset = history.new_device_step(baseline, ip_scan([row("a", "192.0.2.1"), row("tv", "192.0.2.3")]))
        self.assertEqual((new_ids, reset), (frozenset({"device:tv"}), False))

    def test_replay_explains_the_detection_state_and_since_when(self):
        self.assertEqual(history.replay_new_device_baseline([])["detection"], "not_scanned")
        first = ip_scan([row("a", "192.0.2.1")])
        one = history.replay_new_device_baseline([first])
        self.assertEqual((one["detection"], one["new_ids"], one["baseline_since"]), ("baseline", frozenset(), first["finished_at"]))
        second = ip_scan([row("a", "192.0.2.1"), row("tv", "192.0.2.3")])
        two = history.replay_new_device_baseline([first, second])
        self.assertEqual((two["detection"], two["new_ids"], two["baseline_since"]), ("compared", frozenset({"device:tv"}), first["finished_at"]))

    def test_a_device_asleep_during_the_baseline_scan_is_not_new_when_it_wakes(self):
        baseline, _, _ = history.advance_new_device_baseline(None, ip_scan([row("a", "192.0.2.1"), row("phone", "192.0.2.2", reachable=False)]))
        self.assertIn("device:phone", baseline[0])
        _, new_count, _ = history.advance_new_device_baseline(baseline, ip_scan([row("a", "192.0.2.1"), row("phone", "192.0.2.2")]))
        self.assertEqual(new_count, 0)

    def test_only_a_new_device_that_answered_itself_is_reported(self):
        baseline, _, _ = history.advance_new_device_baseline(None, ip_scan([row("a", "192.0.2.1"), row("laptop", "192.0.2.2")]))
        # A known laptop that is off does not block a new device that answered.
        _, new_count, coverage = history.advance_new_device_baseline(baseline, ip_scan([row("a", "192.0.2.1"), row("laptop", "192.0.2.2", reachable=False), row("tv", "192.0.2.3")]))
        self.assertEqual((new_count, coverage), (1, "full"))
        # A new device that did not answer is not reported and not yet known...
        quiet, new_count, _ = history.advance_new_device_baseline(baseline, ip_scan([row("a", "192.0.2.1"), row("laptop", "192.0.2.2"), row("tv", "192.0.2.3", reachable=False)]))
        self.assertEqual(new_count, 0)
        self.assertNotIn("device:tv", quiet[0])
        # ...so it is reported once, when it answers.
        known, new_count, _ = history.advance_new_device_baseline(quiet, ip_scan([row("a", "192.0.2.1"), row("laptop", "192.0.2.2"), row("tv", "192.0.2.3")]))
        self.assertEqual(new_count, 1)
        self.assertEqual(history.advance_new_device_baseline(known, ip_scan([row("a", "192.0.2.1"), row("tv", "192.0.2.3")]))[1], 0)

class ComparisonTests(unittest.TestCase):
    def test_a_known_device_missing_from_a_later_listing_is_not_new_when_it_returns(self):
        baseline, _, _ = history.advance_new_device_baseline(None, ip_scan([row("a", "192.0.2.1"), row("phone", "192.0.2.2")]))
        away, new_count, _ = history.advance_new_device_baseline(baseline, ip_scan([row("a", "192.0.2.1")]))
        self.assertEqual(new_count, 0)
        self.assertIn("device:phone", away[0])
        _, new_count, _ = history.advance_new_device_baseline(away, ip_scan([row("a", "192.0.2.1"), row("phone", "192.0.2.9")]))
        self.assertEqual(new_count, 0)

    def test_registry_identity_survives_address_change_and_absence_is_not_offline(self):
        old = scan()
        new = scan([{"device_id":"fixture-device","name":"Fixture","ip":"192.0.2.2","mac":None,"reachable":False,"open_ports":[]}], at=NOW+timedelta(seconds=1))
        result = history.compare_snapshots(old,new)
        self.assertEqual(result["counts"]["ip_changed"],1)
        row = result["changes"][0]
        self.assertEqual((row["before"]["ip"],row["after"]["ip"]),("192.0.2.1","192.0.2.2"))
        missing = history.compare_snapshots(old,scan([],at=NOW+timedelta(seconds=2)))
        self.assertEqual(missing["changes"][0]["kind"],"not_in_scan")
        self.assertNotIn("offline",missing["changes"][0])
        self.assertEqual(missing["counts"]["not_in_scan"],1)

    def test_dynamic_membership_not_scope_but_method_and_public_policy_are_scope(self):
        old=scan()
        new=scan([{"device_id":"other","name":"Added","ip":"192.0.2.3","mac":None,"reachable":True,"open_ports":[80]}],at=NOW+timedelta(seconds=1))
        self.assertTrue(history.compare_snapshots(old,new)["comparable"])
        self.assertEqual(history.compare_snapshots(old,new)["counts"]["new"],1)
        self.assertFalse(history.compare_snapshots(old,scan(public=True))["comparable"])
        self.assertFalse(history.compare_snapshots(old,scan(ports=(443,)))["comparable"])

    def test_missing_duplicate_identity_and_caps_never_prove_absence_or_new(self):
        old=scan()
        for new in [scan([{ "device_id":None,"name":"Address only","mac":None,"ip":"192.0.2.2","reachable":True,"open_ports":[80]}]),scan([],skipped=1),scan([],reasons=["dhcp_cap"]),scan([{"device_id":"dup","name":"A","ip":"192.0.2.2","mac":None,"reachable":True,"open_ports":[80]},{"device_id":"dup","name":"B","ip":"192.0.2.3","mac":None,"reachable":True,"open_ports":[80]}])]:
            result=history.compare_snapshots(old,new)
            self.assertEqual(result["counts"]["not_in_scan"],0)
            self.assertEqual(result["counts"]["new"],0)
            self.assertEqual(result["state"],"partial")
        mac=scan([{ "device_id":None,"name":"MAC","mac":"AA-BB-CC-DD-EE-FF","ip":"192.0.2.4","reachable":True,"open_ports":[80]}])
        self.assertEqual(mac["records"][0]["stable_id"],"mac:aa:bb:cc:dd:ee:ff")

    def test_strict_validation_rejects_tampered_or_unmeasured_snapshots(self):
        good=scan()
        for key,value in [("completed",False),("finished_at","not utc"),("schema",999),("method",{}),("records",[{}]),("target_count",True),("completed_count",99),("coverage","complete")]:
            bad=deepcopy(good);bad[key]=value
            with self.subTest(key=key):
                with self.assertRaises(ValueError): history.validate_snapshot(bad)
        self.assertEqual(history.compare_snapshots(None,good)["state"],"no_data")

    def test_retention_expiry_future_schema_and_wrapper_migration(self):
        rows=[scan(at=NOW-timedelta(days=i)) for i in range(35)]
        loaded,state=history.decode_history({"schema":2,"snapshots":rows[:30]},NOW)
        self.assertEqual(len(loaded),30);self.assertEqual(state,"ready")
        migrated,state=history.decode_history({"schema":1,"scans":rows[:2]},NOW)
        self.assertEqual(len(migrated),2);self.assertEqual(state,"migrated")
        expired,state=history.decode_history({"schema":2,"snapshots":[scan(at=NOW-timedelta(days=31))]},NOW)
        self.assertEqual(expired,[])
        for payload in [{"schema":99,"snapshots":[]},{"schema":2,"snapshots":[{}]},{"schema":2,"snapshots":rows}]:
            with self.assertRaises(ValueError): history.decode_history(payload,NOW)
        self.assertEqual(history.decode_history(None,NOW),([],"empty"))

    def test_devices_without_ip_never_make_the_comparison_partial(self):
        """5.4.4: the sensor said 1 new while the comparison said 0 new, 1 unknown."""
        before = ip_scan([row("a", "192.0.2.1")], no_ip=12, public_ip=1)
        after = ip_scan([row("a", "192.0.2.1"), row("tv", "192.0.2.3")], no_ip=12, public_ip=1, at=NOW+timedelta(seconds=1))
        self.assertEqual(history.replay_new_device_baseline([before, after])["new_ids"], frozenset({"device:tv"}))
        result = history.compare_snapshots(before, after)
        self.assertEqual((result["state"], result["reasons"]), ("success", []))
        self.assertEqual((result["counts"]["new"], result["counts"]["unknown"]), (1, 0))
        # The saved scans are unchanged (5.4.3 validates that field); what is
        # shown follows the shared rule and still says what was skipped.
        self.assertEqual(before["coverage"], "partial")
        for shown in (result["before"], result["after"], history.metadata(before)):
            self.assertEqual((shown["coverage"], shown["skipped"]["no_ip"]), ("full", 12))
        gone = history.compare_snapshots(after, ip_scan([row("a", "192.0.2.1")], no_ip=13, at=NOW+timedelta(seconds=2)))
        self.assertEqual(gone["counts"]["not_in_scan"], 1)

    def test_real_gaps_still_make_the_comparison_partial_and_are_the_only_reasons(self):
        before = ip_scan([row("a", "192.0.2.1")], no_ip=12)
        after = ip_scan([row("a", "192.0.2.1"), row("tv", "192.0.2.3")], no_ip=12, device_cap=1, at=NOW+timedelta(seconds=1))
        result = history.compare_snapshots(before, after)
        self.assertEqual((result["state"], result["reasons"]), ("partial", ["device_cap"]))
        self.assertEqual((result["counts"]["new"], result["counts"]["unknown"]), (0, 1))
        self.assertEqual((result["before"]["coverage"], result["after"]["coverage"]), ("full", "partial"))

class UnknownCounts(unittest.TestCase):
    def test_missing_or_incomparable_pair_has_unknown_delta_counts(self):
        for result in [history.compare_snapshots(None,scan()),history.compare_snapshots(scan(),scan(public=True))]:
            self.assertFalse(result['comparable'])
            self.assertTrue(all(value is None for value in result['counts'].values()))

class TimestampOrder(unittest.TestCase):
    def test_retention_orders_actual_utc_instants_not_iso_string_spelling(self):
        whole=scan(at=NOW);fraction=scan(at=NOW+timedelta(microseconds=500000))
        retained=history.retain([whole,fraction],NOW+timedelta(seconds=1))
        self.assertEqual([row['id'] for row in retained],[fraction['id'],whole['id']])
    def test_default_comparison_selects_previous_instant_across_fraction_boundary(self):
        import ast
        class FrozenDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                return NOW if tz is None else NOW.astimezone(tz)
        path=Path(__file__).parents[1]/'custom_components/ha_network_map/scan_history_store.py'
        tree=ast.parse(path.read_text());nodes=[node for node in tree.body if isinstance(node,ast.ClassDef) and node.name=='ScanHistory']
        namespace={'datetime':FrozenDateTime,'timezone':timezone,'retain':history.retain,'metadata':history.metadata,'compare_snapshots':history.compare_snapshots,'deepcopy':deepcopy,'_utc':history._utc}
        exec(compile(ast.Module(body=nodes,type_ignores=[]),str(path),'exec'),namespace)
        cls=namespace['ScanHistory'];instance=cls.__new__(cls);instance._closed=False;instance._status='ready'
        whole=scan(at=NOW);fraction=scan(at=NOW+timedelta(microseconds=500000));instance._snapshots=[fraction,whole]
        result=instance.comparison()
        self.assertTrue(result['comparable']);self.assertEqual(result['before']['id'],whole['id']);self.assertEqual(result['after']['id'],fraction['id'])
