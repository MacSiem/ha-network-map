# Changelog

## 5.4.4 (2026-12-23)

- The **Scan network** action stays available while Network Map is reloading or could not start, so automations that use it stay valid, and running it then shows a clear message in English or Polish. If you disable or remove Network Map, the action is gone after the next Home Assistant restart.
- Fixed: if Network Map failed to start, it could leave its sidebar entry or card behind. It now cleans up, so **Reload** can start it again.
- Small card sizes: warning and error cards now use the same background colour as other HA Tools cards.
- While Network Map is not loaded, the card says so in English or Polish instead of showing a general error: administrators read what to do in Settings, other users are told to ask an administrator.
- Fixed: button, tile and compact cards said "Not scanned yet" and offered a scan while Network Map was not loaded. They now say "Unavailable" and "Network Map is not loaded", without a scan button.
- Fixed: a device missing from the last 30 saved scans could be reported as new again after a Home Assistant restart. Network Map now remembers known devices (up to 4096), also when saved scans expire after 30 days or you change the scan settings. If that memory gets damaged, it is rebuilt from the saved scans and from what Home Assistant knows; the README lists the few cases this cannot cover.
- Fixed: if Network Map was switched off or reloaded just as a scan ended, its new devices were never announced. They are now announced the next time it starts.
- Fixed: the scan comparison could show a new device as "Unknown" while **New device detected** counted it, only because some devices have no IP address. Both now use the same rule for a complete scan, also for scans saved earlier, and devices without an IP address are listed only under **Skipped**, not under **Limitations**.
- The scan comparison counts new devices that did not answer separately and explains why its number can differ from **New device detected**.
- Fixed: on phones and other narrow cards the device search field was several times taller than the lists below it. It now has the same height.
- Compact card: it has the same height for every user, and a line that is cut off shows in full when you hover over it.
- Light and dark theme: status texts, error messages, counts, the active tab, search hints and buttons under the pointer have stronger contrast, so they are easy to read.

## 5.4.3 (2026-12-17)

- New: notifications about new devices, on by default and without automations. When a scan finds a device never seen on the network before, Home Assistant shows one notification with its name, vendor and IP address (never the MAC address). The first scan and devices from scans saved before this version are not announced. More new devices replace the notification instead of adding another one, each device is announced once (also after a restart), and the notification goes away when an administrator opens Network Map, marks the list as checked, hides the device or dismisses it. In **Configure** you can switch it off, also send it to phones (`notify` services; missing ones are skipped with a warning) and send a test notification. Administrators also see the list in the card.
- Changed: **New device detected** no longer stays unknown after the first scan. The first full scan is the starting point, so nothing in it is new and the sensor is off (with one saved scan it is off after a restart too). It is unknown only before the first full scan and after an incomplete scan. New attributes say why: `detection` (no scan yet, starting point, compared, incomplete) and `baseline_since` (when the starting point was set). Device, online, offline and last scan sensors that are unknown say "No scan yet — run a scan", and the card explains a missing first scan: administrators are told to press **Scan**, other users that an administrator can run one.
- Fixed: the sidebar entry was always "Network Map". It now uses the Home Assistant system language, so it reads "Mapa sieci" in Polish, and changes when that language changes, without a restart. Home Assistant shows custom sidebar panels with one name for every user; inside the panel, and in cards without their own title, the title follows each user's language.
- New: after hiding a device an administrator can press **Undo** for 30 seconds. Each tap sends one request, also when the card redraws while it is saving. Users who are not administrators now see **Hide device** greyed out in the device details with the reason ("Only an administrator can hide devices.") instead of no control at all; **Show hidden** stays administrator-only.
- New: a Repairs issue when a scan cannot reach your network at all, so every device would look offline: either this system blocks the connections (firewall, AppArmor or a container setting) or the Home Assistant host has no route to the network. The issue says what to check and goes away after the next scan that reaches the network. Devices that are off never raise an issue.
- Fixed: while Repairs reports that scans cannot reach the network, the card no longer shows "✓ Success". It shows a warning with the same problem as Repairs ("Network Map cannot scan: no route to your network" or "… connections are blocked"; administrators are pointed to **Settings → System → Repairs**), and the last successful scan time as extra information. The warning goes away together with the Repairs issue. The button and tile sizes, which showed a green state and "scanned 5 min ago", now show the problem too ("Cannot scan: no route to your network") in the warning colour; they read it from the new `scan_issue` attribute of **Last successful scan** (`no_network` or `scan_blocked`, only while the issue is open), which automations can use as well.
- Fixed: dates in the scan comparison were in UTC with milliseconds. They now use the Home Assistant time zone and clock format like the rest of the card (for example "4 gru 2026, 23:23" in Polish, "Dec 4, 2026, 9:05 PM" in English). Two scans from the same minute also show seconds.
- Fixed: with only one saved scan the comparison offered that scan as both the earlier and the current scan. With fewer than two scans it now says "Comparison needs at least two scans" and compares nothing.
- Fixed: the **HA Entity** column and the **Bound to HA** count only knew links made by hand, so they showed "—" and 0 for devices whose details showed an entity. The column, the count and the details now show the same entity: a link made by hand, otherwise the device's own entity in Home Assistant.
- Fixed: a device without a name or address was listed as "Unknown" in every language; it is now "Device without a name" ("Urządzenie bez nazwy"). The link to the device page under Settings is offered to administrators only. Disabled buttons in the device details no longer light up on hover, the device list pager wraps on narrow cards, and a card name cut off in button and tile sizes shows the full name on hover.
- Fixed: the card could count more devices than the **Devices** sensor (sensor.network_map_devices, for example 42 and 41) when a device appeared after the last scan, because the sensor was only refreshed by a scan. Opening or refreshing the card now refreshes the device, online and offline sensors whenever the device list changed, so both show the same total. The sensors keep their names, IDs and meaning (the devices the map lists by default; online and offline from the last scan); a device found after the scan counts in the total and is neither online nor offline until the next scan.
- Fixed: on a narrow card (for example a phone), opening a device in the list showed only its fields; **Hide device** and **Open HA entity** appeared after a second tap on the name. One tap, or Enter or Space on the device, now opens the device actions too, as one click on a row does on a wide card.
- Changed: the device details now say that the category and the HA entity link are saved only in this browser, for the person using it, and do not change Home Assistant. Every user, administrator or not, can change them for themselves, so the category stays available to everyone; hiding a device is saved in Home Assistant and stays administrator-only.
- Fixed: on medium-width screens (for example a tablet, or the panel next to the sidebar) the device table was wider than the card and scrolled sideways. It now fits: column headers, device names and long entity IDs wrap, IP and MAC addresses stay on one line, and below about 900 px the MAC column, then below about 760 px the manufacturer column, are left out of the table (both remain in the device details).
- Fixed: on medium-width screens the device search field could shrink until only the start of "Search devices..." showed. It now keeps room for the whole hint and moves to a row of its own when the toolbar has less space.
- Version 5.4.3 in the integration and the card; the card file is loaded with the new version, so browsers pick up the update without clearing the cache.

## 5.4.2 (2026-12-07)

- Fixed: the last scan time above the device list ("Last scan:") used the browser's clock format, for example a 12-hour time in a Polish interface, and had no date. Scan times now follow your Home Assistant profile: its language, the 12 or 24-hour setting and the local or server time zone. A scan from an earlier day also shows its date. The last successful scan line and the dates in the scan comparison follow the same setting.
- Changed: hiding devices is now only for administrators. Users who are not administrators no longer see **Show hidden**, **Hide device** or the note about hiding, and see the devices an administrator left visible. Devices such a user had hidden earlier only in their own browser appear again. Administrators see no change.
- When the window that opens from a small card closes after the card has redrawn (for example on a new measurement), keyboard focus goes back to the card. Button and tile cards use the same shadow as Bubble Card's button when the theme sets one; themes without it keep no shadow.
- Correction to the 5.4.1 notes: after a restart, **New device detected** comes back only once at least two scans are saved. With a single saved scan it stays unknown, as it was before the restart, because the first scan only sets the baseline. The device, online and offline counts and the last scan time come back after a single scan.

## 5.4.1 (2026-12-07)

- Fixed: after a Home Assistant restart the device, online and offline counts and the last successful scan time could stay unknown, and dashboard summaries read "Not scanned yet", even though the last scan was saved. They now come back from the last saved scan right after the restart, without scanning, together with the online/offline status in the device list and the **New device detected** state. The next scan replaces them. Scans are kept for 30 days.
- Changed: household members who are not administrators no longer see administrator-only controls greyed out. The **Rescan** button, the note that only an administrator can scan and the **Scan comparison** tab are hidden for them; a card set to open on the comparison opens on the device list. Administrators see no change.
- Fixed: on phones the **Network Map** sidebar panel now shows Home Assistant's toolbar with the menu button and the title, so the sidebar opens without the browser's back button. The panel looks the same as before on wider screens.
- The window that opens the full map from a small card shows its title once, in the window header, and keeps the **Rescan** button for administrators. Keyboard focus stays inside the window while it is open, Esc closes it and returns focus to the card, and entity details open on top of it. The panel on phones likewise shows its title only in the toolbar.
- Button and tile cards now match Bubble Card's button (icon circle, text sizes and height), so they line up next to Bubble buttons on a dashboard. Very narrow ones keep the earlier layout.

## 5.4.0 (2026-12-06)

- New card sizes for dashboards: `variant: button`, `tile` and `compact` show one summary line, for example "24 devices online · 1 new", in the style of dashboard pill buttons. New or unknown devices turn the summary amber. Administrators get a **Scan now** action; other users see the summary read-only, built from the integration's entities without administrator requests. Tapping opens the full map in a window (a full-screen sheet on phones).
- New appearance options for the small sizes: `appearance: card | flat | pill`, colour by state or theme, own icon and name, and tap, hold and double-tap actions. The full card also accepts `tabs`, `show_header` and `show_help`.
- The visual card editor now uses Home Assistant's form: size, appearance, visible tabs, first tab, support link, router IP and compact spacing. Saved YAML stays minimal, and clearing the size restores the earlier layout.
- Cards without `variant` look and size exactly as in 5.3, including `compact: true`.
- New entities: **New device detected** (on when the last completed scan proved a newly seen device; counts of new and unidentified devices and the scan coverage as attributes, never names or addresses) and **Scan in progress** (diagnostic). Existing entities and their IDs are unchanged.
- The device, online and offline counts and the last successful scan time now survive a Home Assistant restart: until the next scan they show the last completed scan, so the summary reads for example "24 devices online · scanned 3 hr. ago" instead of "Not scanned yet". Only a setup that never completed a scan shows "Not scanned yet".
- Changed: new-device detection now counts coverage only over devices the scan can probe. Devices without an IP address (Zigbee, Bluetooth) and out-of-scope public addresses no longer make every scan partial, so the `ha_network_map_new_device` event and **New device detected** now work in homes with such devices. Devices that do not answer (a sleeping phone, a laptop that is off) no longer block detection either, and only a device that answered the scan itself can be reported as new; a known device that was asleep, or away and missing from the device list, comes back without an event. Incomplete discovery, the device cap or a device without a stable identity still make the scan partial and silent, and the first scan only sets the baseline. Saved scan comparisons are unchanged.
- Entity icons for every entity, and privacy-safe diagnostics (counts and settings only).
- Fixed: sorting the device table by IP now orders addresses numerically (192.168.1.9 before 192.168.1.10); the integration's device list uses the same order.

## 5.3.1 (2026-12-05)

- Live updates no longer redraw the whole map: unchanged data leaves the card untouched, and changed devices update only their part, keeping scroll position, focus, typed search text, open rows and the selected device.
- A running scan now keeps the current map visible underneath its progress overlay.
- Devices hidden by an administrator are saved in Home Assistant and hidden for every user, browser and the device count sensors. Administrators can show them again with **Show hidden**; hidden choices from an administrator's browser move into Home Assistant automatically. Other users can still hide devices in their own browser.
- New integration option: device list refresh interval (5–600 seconds, default 5). Changes apply without restarting Home Assistant.
- Entity, option and scan service names are translated into Polish. Upgrades keep existing entity IDs; new installations get entity IDs in the Home Assistant language (the README says where to look them up).
- The card no longer depends on a browser feature missing before Safari 15.4 (older iPhones, iPads and companion-app web views), is listed only once in the card picker and checks the dark theme only when the Home Assistant theme changes.
- On narrow cards and phones, text wraps between words and status badges stay on one line; narrow layout also follows the card width in dashboard sections.
- Polish label for the optional support link.
- The Devices sensor now counts exactly the devices the map lists (with an IP or MAC address, not hidden) instead of every Home Assistant integration and service entry.
- The status line above the device list shows the last successful scan from Home Assistant, including scans started from another browser, the button, the service or an automation, instead of "Not checked".
- Prepared for Home Assistant 2027.9: the device list no longer uses a device registry access that Home Assistant deprecated, so the deprecation warning is gone from the log.

## 5.3.0 (2026-12-01)

- Add passive device, online, offline and last successful scan sensors; values remain unknown until a completed scan.
- Add an optional native scan button, disabled by default, using the existing administrator-guarded service and caller context.
- Emit a count-only new-device event for comparable, fully covered completed scans.
- Add address-class filtering and an optional compact card layout; preserve browser-local device preferences.

## 5.1.0 (2026-10-13)

- Exclude addressless HA service records from scan coverage so complete network scans can confirm new and missing devices; real devices without IPs still report partial coverage.
- Put comparison counts and device changes first, with readable localized UTC selectors and expandable full measurement evidence.
- Compare two saved, completed TCP scans by stable device identity, with new devices, devices absent from a scan and IP changes. Show actual source, times, scope, method and coverage; absence from a scan does not mean offline.
- Keep bounded scan history in Home Assistant across restarts, with admin-only history and comparison reads. Opening comparison never starts a probe.
- Show explicit scan outcomes for completed, empty, busy, malformed, denied and partial results, with safe error guidance in English and Polish.
- Clear incompatible device data and comparison results after account, connection or Home Assistant instance changes, including late replies.
- Keep all tabs, device details, sorting and actions accessible in narrow cards, with larger controls, keyboard focus and preserved editor drafts.
- Explain optional browser-local tracker bindings without changing device names, addresses or network settings.

## 5.0.21 (2026-10-08)

- Preserve a resource edited during an ownership write failure; rollback rechecks its current ID, URL and type before deletion.
- Preserve manually added Lovelace resources, including duplicate integration URLs and HACS card copies, through setup, upgrade and unload.
- Persist creation receipts with resource ID, URL and type; update or remove only still-owned resources, and relinquish ownership after a user edit.
- Serialize resource and integration lifecycle changes, confirm Store writes and retain ownership after failed cleanup so normal setup/unload can recover.
- Keep existing map, preference, binding and scan behavior unchanged. Manual version queries remain under the user's control.

## 5.0.20 (2026-10-08)

- Refresh the canonical device map after ordinary Home Assistant state and registry changes without reloading the card; throttle bursts and ignore superseded replies while retaining search, page and focus.
- Migrate unambiguous legacy binding aliases to stable device IDs, so rebinding and unbinding cannot restore an older tracker. Preserve unrelated bindings and device preferences.

- Report temporary device-list failures accurately and provide a read-only retry that preserves the existing map.
- Never invent a scan completion time; completed scans no longer report themselves as queued.
- Make table sorting available through native keyboard buttons, retain focus and expose the sorting direction.
- Translate categories, pagination, entity and last-scan labels into Polish; category overrides also update device icons.

- Render tracker names and dashboard titles as literal text; validate stored categories and malformed binding maps.
- Validate timeout, concurrency, public-IP opt-in and ports at the shared scan boundary. The scan service now accepts its documented options with the same schema as WebSocket requests.
- Preserve legacy IP bindings and keep new device bindings through IP changes using the stable device ID.
- Ignore results for removed devices or changed IPs during scans, preserving correct reachability.
- Verify the runtime against HA 2025.2.0, stable 2026.10.0 and current beta 2026.10.0b7.

- Update existing English/Polish labels and administrator scan controls immediately when Home Assistant changes language or permissions, including while editing and during the render throttle. Preserve search text, focus and the full selection.

## 5.0.17 (2026-09-29)

- Name the per-device unhide action clearly in English and Polish, separately from the list-wide hidden-device filter.

- Show the full topology device name when navigating with the keyboard, and expose individual named nodes to accessibility tools instead of treating the entire diagram as one image.

- Keep the existing device map readable for household users, disable administrator-only network scans with English/Polish guidance, and reject direct scan attempts before a server request. Render scan errors as text.

- Validate IP literals and MAC hex digits before classifying network devices; URL paths and mislabeled tracker hostnames are not addresses. IPv6 configuration URLs are supported.

- Register one storage-mode Lovelace resource and an administrator-only sidebar panel; preserve an existing HACS resource, refresh the owned resource on upgrade and remove owned UI entries on unload. YAML mode keeps the frontend fallback.
- Require Home Assistant 2025.2 for Lovelace resource and panel APIs.
- Default map now includes only MAC/IP devices; HACS repositories and service entries without connection evidence stay out. Optional filter includes explicit non-network connections.
- Use the integration as the sole discovery source, avoiding duplicate browser tracker rows. Preserve reachability across list refreshes and remove stale registry rows.
- Hide/unhide devices and override category using a stable registry ID in local browser storage. Link to HA device and entity pages.
- Keep dense topology nodes and category summaries inside the canvas, limit visible nodes to 24, and expose full names through hover/focus labels instead of overlapping text.
- Leave gateway IP optional instead of inventing a default router address; empty topology points to registry/filter setup.
- A 600-entry registry fixture verifies that 50 addressed devices remain in the default view.

## 5.0.16 (2026-08-28)

- Isolation: Bento CSS is component-local and cannot be captured from `window.HAToolsBentoCSS` by load order.
- Isolation: removed the suite-wide DOM injector and all shared global escape-helper references.
- Security: card and editor values use local String-before-escape helpers.
- Tests: added deterministic residual checks for both defect classes.
- UX: restored the donate footer within the Network Map card's own shadow root.

## 5.0.15 (2026-08-21)

- Security: require Home Assistant administrator privileges for the
  `ha_network_map.scan` service, matching the existing admin-only WebSocket
  scan command.
- Compatibility: raise the minimum Home Assistant version to 2024.7, where
  the integration's `StaticPathConfig` frontend registration API is available.
- Chore: align the bundled card version header with the integration release.

## 5.0.14 (2026-08-20)

- Fix: move the bundled card existence check to Home Assistant's executor so
  integration setup no longer performs a synchronous filesystem call in the
  event loop.

## 5.0.13 (2026-07-18)

- Fix: remove the Subnets tab. Since v5 the bundled integration owns scanning server-side and never received the client-side subnet list, so the tab looked like a setting but changed nothing.

## 5.0.12 (2026-07-18)

- Fix (UI): the small accent dot before section titles no longer detaches from the title text (it was pushed to the opposite edge by the header's flex space-between); it is now pinned next to the title.

## 5.0.11 (2026-07-17)

- Fix (UI): responsive tab bar — tabs stretch to fill the card width and wrap on narrow layouts instead of being pinned to content width and clipped (shared HA Tools tab styling).

## 5.0.11 (2026-07-17)

- Fix (UI): responsive tab bar — tabs stretch to fill the card width and wrap on narrow layouts instead of being pinned to content width and clipped (shared HA Tools tab styling).

## 5.0.9 (2026-07-12)

- Fix: manifest version for the card cache-bust URL is now read through HA's
  integration loader instead of a blocking `open()` inside the event loop
  (removes the "Detected blocking call" warning on setup).

## [5.0.8] - 2026-07-12

- Fix: corrected the stale `websocket_api.py` docstring — `list_devices` and `status` are open read commands; only `scan` is admin-only.
- Docs: README now documents that a single scan probes at most 256 devices (`DEFAULT_MAX_DEVICES_PER_SCAN`); on larger networks the remaining devices are skipped for that run.
- Chore: removed the `country` key from `hacs.json` — it hid the repository from HACS users outside PL/GB/US/DE.
- Chore: aligned card JS version header with `manifest.json` (5.0.8).

## [5.0.7] - 2026-07-12

- Fix: the card now renders for non-admin Home Assistant users — read-only `list_devices` and `status` websocket commands no longer require admin. `scan` stays admin-only — it actively probes the network.

## [5.0.6] - 2026-06-15

- Theme: dark/light now follows the active Home Assistant theme (luminance of --card-background-color) instead of OS prefers-color-scheme.


## [5.0.5] - 2026-06-15

- Theme: dark/light now follows the active Home Assistant theme (luminance of --card-background-color) instead of OS prefers-color-scheme.


## [5.0.4] - 2026-06-15

- Theme: dark/light now follows the active Home Assistant theme (luminance of --card-background-color) instead of OS prefers-color-scheme.


## [5.0.3] - 2026-06-15

- Theme: dark/light now follows the active Home Assistant theme (luminance of --card-background-color) instead of OS prefers-color-scheme.


## 5.0.2 — 2026-06-13

### Fixed
- **Reachability no longer flags live devices as "unreachable" just because they expose no scanned port.** A refused TCP connection now counts as "host up" (only a total no-response/timeout on every port means unreachable), so most online IoT / Modbus / printer devices show reachable. Devices with no IP (Zigbee, Z-Wave, serial Modbus, etc.) stay "—" (not IP-scannable), never red.
- **Card no longer drops input focus or resets the device list to page 1 on every refresh.** A full re-render on each `hass` update (very frequent on large networks) was wiping the focused field ("one character at a time" when typing an IP/subnet) and snapping pagination back to page 1 every second. The card now preserves focus + caret across re-renders, defers rebuilding while you are typing, and only resets the page on an explicit search/filter/sort change.

## 5.0.1 — 2026-06-13

### Added
- `getGridOptions()` for correct sizing in Home Assistant's sections (grid) dashboard layout.

### Fixed
- Clear the pending render-debounce timer in `disconnectedCallback`.

## 5.0.0 — 2026-05-14

**Breaking architectural rewrite.** The card no longer scans the network from the browser. Reachability is now probed by a bundled Python integration that runs from the Home Assistant host itself, so probes always target the home LAN regardless of how the dashboard is being accessed.

### Added
- `custom_components/ha_network_map/` Python integration with `config_flow` setup.
- WebSocket API: `ha_network_map/list_devices`, `/scan`, `/status` (admin-only).
- Service: `ha_network_map.scan` with `ports`, `timeout`, `max_concurrent`, `include_public_ips` fields.
- Server-side discovery from HA's device registry, entity registry, `device_tracker.*` states, and (where available) Zeroconf / DHCP discovery caches.
- Server-side TCP probe on a smart-home port set (`80, 443, 8123, 6053, 1883, 8883, 554, 22, 631`).
- RFC1918 / loopback / link-local scope guard. Public IPs are listed but skipped at scan time unless `include_public_ips: true` is passed explicitly.
- Concurrency cap (16 by default, hard cap 64) and a scan lock so duplicate `scan` calls coalesce.
- Bundled card is auto-registered as a frontend resource on setup.

### Removed
- Browser-side `_pingIp` / `_scanSubnet` path that fired `fetch('http://IP:port/')` HEAD probes against `[80, 443, 8080, 8123]` for every IP on the configured subnet. The integration's server-side probe replaces it.
- Browser-side `localStorage` cache of scan results (`ha-tools-net-scan`). The integration is the source of truth.
- Reliance on `device_tracker.*` alone for device discovery. The integration reads the full device registry, so Bluetooth / Zigbee / Z-Wave / MQTT / ESPHome / cloud-integration devices now show up.

### Migration
- v4 was a HACS `plugin` install. v5 is a HACS `integration`. After upgrading, remove the old `/local/community/ha-network-map/ha-network-map.js` Lovelace resource entry — the integration now serves the card from `/ha_network_map/ha-network-map.js`.
- The legacy "Subnets" input in the card settings tab is kept for visual compatibility but does not affect scan scope in v5. It will be removed in a future minor.

## 4.1.4 — 2026-05-12
- Donate / intro / prereq injector cleanup; release readiness pass.

## 4.0.0 — 2026-05-10
- HA Tools monorepo split — Network Map extracted into its own HACS-installable repo.
