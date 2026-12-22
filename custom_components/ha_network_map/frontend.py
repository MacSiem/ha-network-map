"""Serve the bundled card and register it with Lovelace and the sidebar."""

from __future__ import annotations

import asyncio
import logging
from copy import deepcopy
from pathlib import Path
from typing import Any

from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.const import EVENT_CORE_CONFIG_UPDATE, EVENT_PANELS_UPDATED
from homeassistant.core import CoreState, Event, HomeAssistant, callback
from homeassistant.helpers.storage import Store
from homeassistant.helpers.translation import async_get_translations

from .const import (
    CARD_ELEMENT,
    DOMAIN,
    CARD_FILENAME,
    CARD_URL,
    PANEL_ICON,
    PANEL_TITLE,
    PANEL_URL_PATH,
    STATIC_URL_BASE,
    VERSION,
)

_LOGGER = logging.getLogger(__name__)

DATA_STATIC = "ha_network_map_static_registered"
DATA_OWNERSHIP = "ha_network_map_frontend_ownership"
DATA_PANEL_LANGUAGE_LISTENER = "ha_network_map_panel_language_listener"
# Translation of the sidebar title: translations/<lang>.json → selector.panel.options.title.
PANEL_TITLE_KEY = f"component.{DOMAIN}.selector.panel.options.title"
OWNERSHIP_KEY = "ha_network_map.frontend"


class _ResourceOwnership:
    """Serialize resource changes and retain durable creation receipts."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.lock = asyncio.Lock()

    def store(self) -> Store:
        return Store(self.hass, 1, OWNERSHIP_KEY, private=True, atomic_writes=True)

    async def load(self) -> list[dict[str, str]]:
        data = await self.store().async_load()
        return deepcopy((data or {}).get("owned_resources", []))

    async def save(self, owned: list[dict[str, str]]) -> None:
        # Store logs some disk errors without raising and defers shutdown writes.
        # Read through a fresh instance so pending memory is never a receipt.
        if self.hass.state is CoreState.stopping:
            raise ValueError("Cannot save frontend ownership while HA is stopping")
        data = {"owned_resources": deepcopy(owned)}
        await self.store().async_save(data)
        if await self.store().async_load() != data:
            raise ValueError("Frontend ownership save could not be confirmed")


def _ownership(hass: HomeAssistant) -> _ResourceOwnership:
    if DATA_OWNERSHIP not in hass.data:
        hass.data[DATA_OWNERSHIP] = _ResourceOwnership(hass)
    return hass.data[DATA_OWNERSHIP]


def _receipt(item: dict[str, Any]) -> dict[str, str]:
    return {key: item[key] for key in ("id", "url", "type")}


async def _reconcile_owned(
    state: _ResourceOwnership, resources: Any,
) -> list[dict[str, str]]:
    """Keep only creation receipts whose resource the user has not edited."""
    saved = await state.load()
    # Store I/O yields: read current resources after it, not a stale snapshot.
    current = {item["id"]: item for item in resources.async_items()}
    owned = [record for record in saved if record.get("id") in current
             and all(current[record["id"]].get(key) == record.get(key)
                     for key in ("url", "type"))]
    if owned != saved:
        await state.save(owned)
    return owned


async def _delete_owned(
    state: _ResourceOwnership, resources: Any, owned: list[dict[str, str]],
    record: dict[str, str],
) -> None:
    """Keep the receipt until deletion succeeds, then persist the reduction."""
    remaining = [item for item in owned if item["id"] != record["id"]]
    current = next((item for item in resources.async_items() if item["id"] == record["id"]), None)
    if current is not None and _receipt(current) == record:
        await resources.async_delete_item(record["id"])
    await state.save(remaining)
    owned[:] = remaining


def versioned_card_url() -> str:
    """Return the cache-busting URL of the bundled card."""
    return f"{CARD_URL}?v={VERSION}"


async def async_register_static(hass: HomeAssistant) -> None:
    """Serve custom_components/ha_network_map/www once per HA run."""
    if hass.data.get(DATA_STATIC):
        return
    www = Path(__file__).parent / "www"
    if not await hass.async_add_executor_job((www / CARD_FILENAME).is_file):
        raise FileNotFoundError(f"Bundled Network Map card missing: {CARD_FILENAME}")
    await hass.http.async_register_static_paths(
        [StaticPathConfig(STATIC_URL_BASE, str(www), cache_headers=False)]
    )
    hass.data[DATA_STATIC] = True


def _resources(hass: HomeAssistant) -> Any | None:
    lovelace = hass.data.get("lovelace")
    if lovelace is None:
        return None
    return getattr(lovelace, "resources", None) or (
        lovelace.get("resources") if isinstance(lovelace, dict) else None
    )


def _lovelace_mode(hass: HomeAssistant) -> str | None:
    lovelace = hass.data.get("lovelace")
    if lovelace is None:
        return None
    for attr in ("resource_mode", "mode"):
        if (mode := getattr(lovelace, attr, None)) is not None:
            return mode
    return lovelace.get("mode") if isinstance(lovelace, dict) else None


def _is_ours(url: str) -> bool:
    return url.split("?", 1)[0] == CARD_URL


def _is_foreign_copy(url: str) -> bool:
    path = url.split("?", 1)[0]
    filename = path.rsplit("/", 1)[-1]
    return filename == CARD_FILENAME and not _is_ours(url)


def _has_extra_js_url(hass: HomeAssistant, url: str) -> bool:
    manager = hass.data.get(frontend.DATA_EXTRA_MODULE_URL)
    return manager is not None and url in manager.urls


async def async_register_card(hass: HomeAssistant, created: list[dict[str, str]] | None = None) -> str:
    """Register a card without adopting any resource by its URL.

    ``created`` collects what this call adds, for ``async_discard_card``.
    """
    state = _ownership(hass)
    async with state.lock:
        url = versioned_card_url()
        resources = _resources(hass)
        if resources is None or not hasattr(resources, "async_create_item") or _lovelace_mode(hass) == "yaml":
            if created is not None and not _has_extra_js_url(hass, url):
                created.append({"extra_js_url": url})
            frontend.add_extra_js_url(hass, url)
            return "extra_js_url"
        if not getattr(resources, "loaded", True):
            await resources.async_load()
            resources.loaded = True
        owned = await _reconcile_owned(state, resources)
        items = list(resources.async_items())
        owned_ids = {record["id"] for record in owned}
        foreign = [item for item in items if item["id"] not in owned_ids
                   and (_is_ours(item.get("url", "")) or _is_foreign_copy(item.get("url", "")))]
        if foreign:
            for record in list(owned):
                await _delete_owned(state, resources, owned, record)
            _LOGGER.info("Network Map card already loaded from %s", foreign[0].get("url"))
            return "existing_resource"
        if owned:
            first, *rest = owned
            if first["url"] != url:
                updated = await resources.async_update_item(first["id"], {"res_type": "module", "url": url})
                next_owned = [_receipt(updated), *rest]
                await state.save(next_owned)
                owned[:] = next_owned
            for record in rest:
                await _delete_owned(state, resources, owned, record)
            return "resource"
        item = await resources.async_create_item({"res_type": "module", "url": url})
        if not isinstance(item.get("id"), str) or not item["id"]:
            raise ValueError("Lovelace did not return a created resource ID")
        record = _receipt(item)
        if created is not None:
            created.append(record)
        try:
            await state.save([record])
        except Exception:
            # Store I/O yields; a user may have edited this same ID meanwhile.
            current = next((item for item in resources.async_items() if item["id"] == record["id"]), None)
            if current is not None and _receipt(current) == record:
                await resources.async_delete_item(record["id"])
            raise
        return "resource"


async def async_discard_card(hass: HomeAssistant, created: list[dict[str, str]]) -> None:
    """Remove only what one ``async_register_card`` call added (failed setup)."""
    state = _ownership(hass)
    async with state.lock:
        for record in created:
            if url := record.get("extra_js_url"):
                if _has_extra_js_url(hass, url):
                    frontend.remove_extra_js_url(hass, url)
                continue
            resources = _resources(hass)
            if resources is None:
                continue
            # Already rolled back, or edited by the user since: leave it alone.
            if any(item["id"] == record["id"] and _receipt(item) == record
                   for item in resources.async_items()):
                await _delete_owned(state, resources, await state.load(), record)


async def async_unregister_card(hass: HomeAssistant) -> None:
    """Delete only resources with still-valid durable creation receipts."""
    state = _ownership(hass)
    async with state.lock:
        resources = _resources(hass)
        if resources is None or not hasattr(resources, "async_delete_item"):
            # A missing collection does not prove the resources were removed.
            if await state.load():
                raise ValueError("Lovelace resources unavailable for ownership cleanup")
            return
        if not getattr(resources, "loaded", True):
            await resources.async_load()
            resources.loaded = True
        owned = await _reconcile_owned(state, resources)
        for record in list(owned):
            await _delete_owned(state, resources, owned, record)


async def async_panel_title(hass: HomeAssistant, language: str | None = None) -> str:
    """Sidebar title in the Home Assistant system language ("Mapa sieci" in Polish).

    Home Assistant's frontend translates only its own built-in panel titles; a
    custom panel shows the title it was registered with to every user. The
    title therefore follows the system language (Settings → System → General),
    not each user's profile language, and changes when that setting changes.
    """
    language = language or getattr(hass.config, "language", None) or "en"
    try:
        strings = await async_get_translations(hass, language, "selector", [DOMAIN])
    except Exception:  # noqa: BLE001 - a title must never block setup
        _LOGGER.debug("Sidebar title translation unavailable", exc_info=True)
        strings = {}
    title = strings.get(PANEL_TITLE_KEY)
    return title if isinstance(title, str) and title.strip() else PANEL_TITLE


async def async_register_panel(hass: HomeAssistant) -> bool:
    """Add the admin-only sidebar panel unless the URL path is already taken."""
    panels = hass.data.get(frontend.DATA_PANELS, {})
    if PANEL_URL_PATH in panels:
        _LOGGER.info("Sidebar path /%s is already in use; not adding the Network Map panel", PANEL_URL_PATH)
        return False
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_URL_PATH,
        webcomponent_name=CARD_ELEMENT,
        sidebar_title=await async_panel_title(hass),
        sidebar_icon=PANEL_ICON,
        module_url=versioned_card_url(),
        embed_iframe=False,
        require_admin=True,
        config={},
    )
    _listen_for_language_changes(hass)
    return True


def _listen_for_language_changes(hass: HomeAssistant) -> None:
    """Follow a change of the system language without a restart."""
    if hass.data.get(DATA_PANEL_LANGUAGE_LISTENER) is not None:
        return

    async def _update(_event: Event) -> None:
        panel = hass.data.get(frontend.DATA_PANELS, {}).get(PANEL_URL_PATH)
        if panel is None or getattr(panel, "frontend_url_path", None) != PANEL_URL_PATH:
            return
        title = await async_panel_title(hass)
        if panel.sidebar_title != title:
            panel.sidebar_title = title
            hass.bus.async_fire(EVENT_PANELS_UPDATED)

    hass.data[DATA_PANEL_LANGUAGE_LISTENER] = hass.bus.async_listen(EVENT_CORE_CONFIG_UPDATE, _update)


@callback
def _stop_language_listener(hass: HomeAssistant) -> None:
    if (unsub := hass.data.pop(DATA_PANEL_LANGUAGE_LISTENER, None)) is not None:
        unsub()


def async_unregister_panel(hass: HomeAssistant) -> None:
    """Remove the sidebar panel this integration added (callers track ownership)."""
    _stop_language_listener(hass)
    if PANEL_URL_PATH in hass.data.get(frontend.DATA_PANELS, {}):
        frontend.async_remove_panel(hass, PANEL_URL_PATH, warn_if_unknown=False)


def async_discard_panel(hass: HomeAssistant) -> None:
    """Remove the panel after a failed setup, only if it is this integration's."""
    panel = hass.data.get(frontend.DATA_PANELS, {}).get(PANEL_URL_PATH)
    custom = (getattr(panel, "config", None) or {}).get("_panel_custom") or {}
    if custom.get("name") == CARD_ELEMENT:
        async_unregister_panel(hass)
    else:
        _stop_language_listener(hass)
