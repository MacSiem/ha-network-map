"""Owner runs with native HA core. Store I/O mocked: synthetic payload only."""
from copy import deepcopy
from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch
import pytest
from custom_components.ha_network_map.scan_history import build_snapshot
from custom_components.ha_network_map.scan_history_store import ScanHistory
from custom_components.ha_network_map import websocket_api as ws

NOW=datetime.now(timezone.utc).timestamp()
def snapshot():
    return build_snapshot([],started=NOW-1,finished=NOW,ports=(80,),timeout=.7,max_concurrent=16,include_public_ips=False,discovered=0,eligible=0,skipped={},reasons=[])

@pytest.fixture
def hass_storage():
    # The harness mocks all Store writes into a dict. Keep those mocks for HA
    # registries/auth, but qualify this component's real on-disk write hook.
    from homeassistant.helpers.storage import Store as HAStore
    from pytest_homeassistant_custom_component.common import mock_storage
    actual_write = HAStore._async_write_data
    with mock_storage() as data:
        mocked_write = HAStore._async_write_data
        async def selected_write(store, *arguments):
            if store.key == 'ha_network_map.scan_history':
                await actual_write(store, *arguments)
            else:
                await mocked_write(store, *arguments)
        with patch.object(HAStore, '_async_write_data', new=selected_write):
            yield data

@pytest.fixture(autouse=True)
def isolated_history_config(hass, tmp_path):
    # Every case owns its synthetic storage. A preserved corrupt fixture must
    # not become the input of an unrelated restart/write test.
    config = tmp_path / 'ha'
    config.mkdir()
    hass.config.config_dir = str(config)

async def test_restart_reads_are_no_write_and_corrupt_future_payload_fail_closed(hass):
    for raw,expected in [(None,"empty"),({"schema":2,"snapshots":[snapshot()]},"ready"),({"schema":1,"scans":[snapshot()]},"migrated"),({"schema":999,"snapshots":[]},"unavailable"),({"schema":2,"snapshots":[{}]},"unavailable")]:
        store=AsyncMock();store.async_load.return_value=deepcopy(raw)
        with patch("custom_components.ha_network_map.scan_history_store.Store",return_value=store): history=ScanHistory(hass)
        try:
            await history.async_load();self_result=history.history()
            assert self_result["status"]==expected
            history.history();history.comparison(None,None)
            assert store.async_load.await_count==1;store.async_save.assert_not_awaited()
            if expected=="unavailable":
                assert await history.async_append(snapshot())=="unavailable"
                store.async_save.assert_not_awaited()
        finally:
            await history.async_close()

async def test_save_failure_keeps_old_readback_and_unload_blocks_new_save(hass):
    store=AsyncMock();store.async_load.return_value=None
    with patch("custom_components.ha_network_map.scan_history_store.Store",return_value=store): history=ScanHistory(hass)
    await history.async_load();store.async_save.side_effect=OSError("synthetic")
    assert await history.async_append(snapshot())=="save_failed"
    assert history.history()["snapshots"]==[]
    await history.async_close();store.async_save.reset_mock()
    assert await history.async_append(snapshot())=="unloaded";store.async_save.assert_not_awaited()

async def test_private_history_requires_admin_and_unloaded_read_errors(hass,hass_ws_client):
    from custom_components.ha_network_map.const import DOMAIN
    admin=await hass_ws_client(hass)
    ws.async_register_commands(hass)
    await admin.send_json({"id":1,"type":"ha_network_map/scan_history"})
    reply=await admin.receive_json();assert reply["success"] is False
    assert reply["error"]["code"]=="history_unavailable"

async def test_non_admin_cannot_read_private_history(hass,hass_ws_client):
    ws.async_register_commands(hass)
    from homeassistant.auth.const import GROUP_ID_READ_ONLY
    user=await hass.auth.async_create_user("Fixture readonly",group_ids=[GROUP_ID_READ_ONLY])
    token=await hass.auth.async_create_refresh_token(user,client_id="http://127.0.0.1/synthetic-client")
    client=await hass_ws_client(hass,hass.auth.async_create_access_token(token))
    for request_id,command in enumerate(["ha_network_map/scan_history","ha_network_map/compare_scans"],1):
        await client.send_json({"id":request_id,"type":command})
        reply=await client.receive_json()
        assert reply["success"] is False
        assert reply["error"]["code"]=="unauthorized"

async def test_scan_websocket_requires_admin_and_calls_scanner_once(hass, hass_ws_client):
    from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_READ_ONLY
    from custom_components.ha_network_map.const import DATA_SCANNER, DOMAIN

    scanner = AsyncMock()
    scanner.scan.return_value = {"device_count": 0}
    hass.data[DOMAIN] = {DATA_SCANNER: scanner}
    ws.async_register_commands(hass)
    clients = []
    for group in (GROUP_ID_READ_ONLY, GROUP_ID_ADMIN):
        user = await hass.auth.async_create_user("Fixture " + group, group_ids=[group])
        token = await hass.auth.async_create_refresh_token(user, client_id="http://127.0.0.1/synthetic-client")
        clients.append(await hass_ws_client(hass, hass.auth.async_create_access_token(token)))
    await clients[0].send_json({"id": 1, "type": "ha_network_map/scan"})
    denied = await clients[0].receive_json()
    assert denied["success"] is False
    assert denied["error"]["code"] == "unauthorized"
    scanner.scan.assert_not_awaited()
    await clients[1].send_json({"id": 1, "type": "ha_network_map/scan"})
    allowed = await clients[1].receive_json()
    assert allowed["success"] is True
    assert allowed["result"] == {"device_count": 0}
    scanner.scan.assert_awaited_once()

async def test_native_store_corrupt_file_is_unchanged_and_never_recaptured(hass):
    from pathlib import Path
    file=Path(hass.config.path(".storage","ha_network_map.scan_history"))
    file.parent.mkdir(parents=True,exist_ok=True)
    file.write_text("{corrupt synthetic fixture")
    history=ScanHistory(hass)
    await history.async_load()
    assert history.history()["status"]=="unavailable"
    assert await history.async_append(snapshot())=="unavailable"
    assert file.read_text()=="{corrupt synthetic fixture"
    assert not list(file.parent.glob("ha_network_map.scan_history.corrupt.*"))

async def test_native_store_failed_io_is_not_reported_as_saved(hass):
    from custom_components.ha_network_map.scan_history_store import Store
    from homeassistant.util.file import WriteError
    history=ScanHistory(hass)
    await history.async_load()
    with patch.object(history._store,"_async_write_data",side_effect=WriteError("synthetic failure")):
        assert await history.async_append(snapshot())=="save_failed"
    assert history.history()["snapshots"]==[]

async def test_native_store_restart_retains_saved_and_cap_is_thirty(hass):
    from pathlib import Path
    import json
    history=ScanHistory(hass);restored=None
    try:
        await history.async_load()
        for _ in range(32): assert await history.async_append(snapshot())=="saved"
        assert len(history.history()["snapshots"])==30
        file=Path(history._store.path)
        assert file.is_file()
        assert len(json.loads(file.read_text())["data"]["snapshots"])==30
        restored=ScanHistory(hass);await restored.async_load()
        assert restored.history()["snapshots"]==history.history()["snapshots"]
        await restored.async_close()
        assert restored.history()["snapshots"]==[]
    finally:
        await history.async_close()
        if restored is not None:
            await restored.async_close()

async def test_retention_cleanup_runs_from_lifecycle_not_comparison_open(hass):
    from datetime import timedelta
    old=snapshot()
    expired=datetime.now(timezone.utc)-timedelta(days=31)
    old["started_at"]=(expired-timedelta(seconds=1)).isoformat().replace("+00:00","Z")
    old["finished_at"]=expired.isoformat().replace("+00:00","Z")
    store=AsyncMock();store.async_load.return_value={"schema":2,"snapshots":[old]}
    with patch("custom_components.ha_network_map.scan_history_store.Store",return_value=store): history=ScanHistory(hass)
    await history.async_load()
    store.async_save.assert_awaited_once_with({"schema":2,"snapshots":[]})
    store.async_save.reset_mock();history.history();history.comparison()
    store.async_save.assert_not_awaited()
    await history.async_close()

async def test_restored_new_device_baseline_replays_saved_scans_with_the_live_rule(hass):
    def scan(rows,at,no_ip=5,cap=0):
        return build_snapshot(rows,started=at-1,finished=at,ports=(80,),timeout=.7,max_concurrent=16,include_public_ips=False,discovered=len(rows)+no_ip+cap,eligible=len(rows)+cap,skipped={"no_ip":no_ip,"public_ip":0,"device_cap":cap},reasons=[])
    def row(device_id,reachable=True):
        return {"device_id":device_id,"name":device_id,"mac":None,"ip":"192.0.2."+str(ord(device_id[0])%200),"reachable":reachable,"open_ports":[80] if reachable else []}
    policy=((80,),.7,16,False)
    history=ScanHistory(hass);restored=None
    try:
        await history.async_load()
        # Baseline scan with Zigbee devices and a sleeping phone: the phone is known.
        assert await history.async_append(scan([row("a"),row("phone",False)],NOW-30))=="saved"
        # A new TV that did not answer is not known yet; a capped scan is ignored.
        assert await history.async_append(scan([row("a"),row("phone"),row("tv",False)],NOW-20))=="saved"
        assert await history.async_append(scan([row("a"),row("phone"),row("zz")],NOW-10,cap=1))=="saved"
        restored=ScanHistory(hass);await restored.async_load()
        assert restored.event_baseline()==(frozenset({"device:a","device:phone"}),policy)
    finally:
        await history.async_close()
        if restored is not None:
            await restored.async_close()
