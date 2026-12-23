# Network Map

![Network Map — devices on your home network](banner.png)


<!-- marketing-gallery -->
<p align="center">
  <a href="docs/screenshots/marketing/showcase-01.jpg"><img src="docs/screenshots/marketing/showcase-01-800.jpg" alt="Your network, mapped" width="400"></a>
  <a href="docs/screenshots/marketing/showcase-02.jpg"><img src="docs/screenshots/marketing/showcase-02-800.jpg" alt="New devices, flagged" width="400"></a><br>
  <a href="docs/screenshots/marketing/showcase-03.jpg"><img src="docs/screenshots/marketing/showcase-03-800.jpg" alt="What changed since last scan" width="400"></a>
  <a href="docs/screenshots/marketing/showcase-04.jpg"><img src="docs/screenshots/marketing/showcase-04-800.jpg" alt="Device details" width="400"></a>
</p>
<!-- /marketing-gallery -->

Visualize the devices Home Assistant already knows about, and probe their
reachability from the Home Assistant host itself — not from your browser.
Ships as a Home Assistant integration with a bundled Lovelace card; no manual
resource entry required.

[![Home Assistant](https://img.shields.io/badge/Home%20Assistant-2025.2+-blue.svg?logo=homeassistant)](https://www.home-assistant.io/) [![Version](https://img.shields.io/github/v/release/MacSiem/ha-network-map)](https://github.com/MacSiem/ha-network-map/releases) [![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

Part of the [HA Tools](https://github.com/MacSiem) ecosystem.

## How it works

**Short version: install the integration, add the card, browse.**

1. **Discovery is read-only and server-side.** The bundled Python integration
   reads HA's device and entity registries, `device_tracker.*` states and, where
   available, Zeroconf / DHCP discovery caches. By default it shows only
   devices with a MAC or IP address. HACS repository and service entries with
   no connection are excluded. The optional filter shows Bluetooth, Zigbee
   and other entries with an explicit connection but no network address.
2. **The card is bundled and auto-registered.** The integration serves
   `ha-network-map.js`, registers a storage-mode Lovelace resource and an
   administrator-only sidebar panel. YAML mode uses Home Assistant's frontend
   fallback. You can also add `custom:ha-network-map` to a dashboard.
   Manual resources, including duplicate URLs under the integration path and
   HACS card copies, stay user-owned. Only resources created by this integration
   have durable ID/URL/type receipts and can be updated or removed on unload.
   Editing an owned resource's URL or type relinquishes integration ownership.
   If resource cleanup fails, its receipt is retained and the next setup retries
   safely. For a manually managed resource, update its version query yourself
   when needed, then reload the page; the integration does not rewrite it.
3. **Reachability is probed from the HA host, not your browser.** TCP connect
   attempts against a smart-home port set (`80, 443, 8123, 6053, 1883, 8883,
   554, 22, 631` by default) run from the Home Assistant host, so results are
   consistent no matter where you're viewing the dashboard from (Nabu Casa
   Cloud, mobile data, hotel WiFi). Only RFC1918 / loopback / link-local
   addresses are probed unless `include_public_ips` is explicitly set.
4. **Reading the map is open to every logged-in user; scanning is admin-only.**
   `ha_network_map/list_devices` and `ha_network_map/status` are plain
   WebSocket commands with no admin requirement, so the card renders device
   data for non-admin household members too. `ha_network_map/scan` requires
   an administrator account, because it actively opens TCP connections
   against devices on your network.

### What is automatic vs. manual

| Automatic | Manual |
|---|---|
| Card JS registration (no Lovelace resource entry needed) | Adding the integration once (Settings → Devices & services) |
| Device discovery from HA's registries (all users can view it) | Triggering a scan (admin-only — button, service, or automation) |
| Reachability scope guard (RFC1918 / loopback / link-local only) | Enabling `include_public_ips` if you understand the implications |
| Cache-busting the card on integration upgrades | Adding `custom:ha-network-map` to a dashboard |
| Default MAC/IP filtering | Showing non-network connection types, hiding a device or changing its category |

Hidden devices and category choices use the HA Device Registry ID where
available, so an IP change does not lose the choice. The card links to the
HA device and entity pages.

**Hiding devices.** When an administrator hides a device, the choice is saved
in Home Assistant and applies to every user and browser: the integration leaves
the device out of the device list it sends to cards and out of the device,
online and offline count sensors. Administrators can tick **Show hidden** to see
and un-hide such devices; other users cannot request hidden devices. Hiding does
not change scans: a hidden device is still probed by an explicit scan and still
appears in the administrator-only saved scan comparison. Hiding is an
administrator choice: users who are not administrators see the shared view,
without **Show hidden**; in the device details **Hide device** is greyed out
with the note "Only an administrator can hide devices." After hiding a device
an administrator can press **Undo** for 30 seconds. Hidden choices made in an administrator's browser by 5.3.0 or earlier move into
Home Assistant the first time that administrator opens the card. Category
choices remain stored in the browser.

**Ukrywanie urządzeń.** Urządzenie ukryte przez administratora jest zapisane w
Home Assistant i ukryte dla wszystkich użytkowników i przeglądarek: integracja
pomija je na liście urządzeń i w czujnikach liczby urządzeń. Administrator widzi
je po zaznaczeniu **Pokaż ukryte**. Ukrycie nie zmienia skanowania ani historii
skanów. Ukrywanie jest decyzją administratora: użytkownik bez uprawnień
administratora widzi wspólny widok bez **Pokaż ukryte**, a w szczegółach
urządzenia wyszarzony przycisk **Ukryj urządzenie** z informacją „Tylko
administrator może ukrywać urządzenia”. Po ukryciu urządzenia administrator
może przez 30 sekund nacisnąć **Cofnij**.

## Screenshots

### Saved scan comparison

| English · light | Polski · dark |
|---|---|
| ![Saved scan comparison: new device, absence and an IP change, English light theme](docs/screenshots/scan-comparison-en-light-5.4.4.png) | ![Porównanie zapisanych skanów: nowe urządzenie, brak w skanie i zmiana IP, polski ciemny motyw](docs/screenshots/scan-comparison-pl-dark-5.4.4.png) |

*Captured from the 5.4.4 card with example data. The saved measurements survive a
restart. Counts and changes come first; expand **Measurement and scope details**
for the exact timestamps, method, scope and coverage.*

### Device map

| Desktop · English · light | Mobile (390 px) · Polski · light |
|---|---|
| ![Devices tab on a desktop in English, light theme](docs/screenshots/devices-desktop-en-light-5.4.4.png) | ![Zakładka Urządzenia po polsku na ekranie 390 px, jasny motyw](docs/screenshots/devices-mobile-pl-light-5.4.4.png) |

*Captured from the 5.4.4 card with example data. The Topology tab renders the same
devices as a hub-and-spoke graph. Dark mode follows your Home Assistant theme.*

Table headers support keyboard sorting, and topology nodes expose their full
names when focused. The card supports English and Polish, including categories,
pagination and scan status.

## Installation

1. Open HACS → Integrations → ⋮ → **Custom repositories**.
2. Add `https://github.com/MacSiem/ha-network-map` with category
   **Integration**.
3. Install **Network Map** and restart Home Assistant.
4. **Settings → Devices & services → Add integration → Network Map** (single
   instance, no fields to fill in).
5. Administrators can open **Network Map** in the sidebar. The Lovelace card is
   registered automatically — no resource entry needed. The sidebar entry is
   named in the Home Assistant system language (**Settings → System →
   General**): "Mapa sieci" in Polish, "Network Map" otherwise. Home Assistant
   names custom sidebar panels once for every user, so it follows the system
   language rather than each user's profile; inside the panel the title follows
   the user's language. A name you give the panel in the sidebar settings stays.

Network Map is also available in the default HACS Integration catalog.
Search for **Network Map**; custom repository registration is optional.

If you previously installed v4 as a Lovelace plugin, remove the old
`/local/community/ha-network-map/...` resource entry under *Dashboards →
Resources* — it's superseded by `/ha_network_map/ha-network-map.js`, which
the integration now serves.

## Quick start

```yaml
type: custom:ha-network-map
```

That's it — no options are required. Optionally set a `title` or
`router_ip` (used only as the label under the topology hub):

```yaml
type: custom:ha-network-map
title: Network Map
router_ip: 192.168.1.1
```

## Card sizes for dashboards

Without `variant` the card is the full map, exactly as before. For pages built
from pill buttons (for example bubble-card or button-card) choose a small size.
It shows one summary from the integration's entities: devices online, new or
unknown devices (amber) and the last scan. Tapping it opens the full map in a
window; on a phone the window covers the screen.

```yaml
# One-row pill button, half width on a phone
type: custom:ha-network-map
variant: button
grid_options:
  columns: 6
  rows: 1
```

```yaml
# Full-width pill with the Scan now action (administrators only)
type: custom:ha-network-map
variant: button
appearance: pill
grid_options:
  columns: 12
  rows: 1
```

```yaml
# Tile, 1–2 rows
type: custom:ha-network-map
variant: tile
```

```yaml
# Compact: name and state, one summary line, the action
type: custom:ha-network-map
variant: compact
name: Home network
```

| Option | Values | Default |
|---|---|---|
| `variant` | `button`, `tile`, `compact`, `full` | none (the full map as before) |
| `appearance` | `card`, `flat` (no background, for pop-ups and stacks), `pill` | `card` |
| `accent` | `state`, `theme` | `state` |
| `icon`, `name` | any MDI icon, any text | `mdi:lan`, the title |
| `show_icon`, `show_name`, `show_state` | `true` / `false` | `true` |
| `tap_target` | `full`, `more-info` (with `tap_entity`), `navigate` (with `navigation_path`) | `full` |
| `hold_action`, `double_tap_action` | `none`, `full`, `more-info`, `navigate` | `none` |
| `quick_actions` | `[scan]` or `[]` | `[scan]` |
| `tabs` | any of `devices`, `topology`, `comparison`, `bindings` | all |
| `default_tab` | one of the visible tabs | `devices` |
| `show_header`, `show_help`, `show_support` | `true` / `false` | `true` |

The **Scan now** action appears only for administrators and sends the same
request as the full card's **Rescan**. Other users see the summary read-only;
small sizes never read the device list. Below 240 px (half width on a phone) a
button or tile shows only icon, name and state. Card-mod and themes can set
`--ha-tools-card-background`, `--ha-tools-card-border`, `--ha-tools-card-radius`,
`--ha-tools-pill-height` and `--ha-tools-accent` on the card.

**Polski:** Bez `variant` karta wygląda jak dotąd. `variant: button`, `tile` lub
`compact` pokazuje jedno podsumowanie z encji integracji (urządzenia online, nowe
lub nieznane urządzenia na bursztynowo, ostatni skan); dotknięcie otwiera pełną
mapę w oknie. Akcja **Skanuj teraz** jest tylko dla administratora; pozostali
domownicy widzą podsumowanie tylko do odczytu.

## Bindings: optional links to device trackers

A binding links a device already displayed on the map to a Home Assistant
`device_tracker.*` entity. The card shows this reference in **HA Entity** and
**Bindings**. Devices discovered automatically, including eero trackers, do not
need a manual binding to appear on the map.

In **Bindings**, select the tracker entity, then choose **Bind** and enter the
map device's exact IP (for example `192.168.1.42`) or its displayed name. The name
must identify an existing map row: it is not a new label or a DNS hostname to
resolve. For a reachable device you can also open its details and use **Bind**
to select a tracker for that particular row.

Bindings do not rename devices, assign IP addresses, change tracker states or
change the integration's TCP reachability measurements. They are local to this
browser and origin; another browser does not inherit them. A uniquely matched
device uses its existing stable identity where available, so the link can
survive an IP change. **Unbind** removes the local reference.

## Entities

The integration provides four native sensors on the Network Map device: device,
online and offline counts, and the time of the last successful scan. The device
count is the number of devices the map lists by default: devices with an IP or
MAC address that an administrator has not hidden. Integration and service entries
without an address are not counted. After a Home Assistant restart the four
sensors show the last completed scan again (restored by Home Assistant, counts
and the time only) until the next scan replaces them; they are unknown only if
no scan has ever completed; an unknown sensor then has the attribute
`scan_state: not_scanned`, shown as "No scan yet — run a scan". While Repairs
reports that scans cannot reach the network, **Last successful scan** has the
attribute `scan_issue` (`no_network` or `scan_blocked`) and the button and tile
sizes of the card show the problem instead of the scan time. **New device
detected** is on when the last completed scan proved a newly seen device and
stays on until the next scan. The first full scan (or the first one after the
scan settings changed) becomes the starting point: nothing in it is new, so the
sensor is off. Devices known before a settings change stay known. It is
unknown before the first full scan and after a partial
scan, which cannot prove anything. The `detection` attribute says which case
applies (`not_scanned`, `baseline`, `compared` or `partial`) and
`baseline_since` is the time of the starting-point scan.
Coverage counts only the devices the scan can probe: devices without an IP
address (for example Zigbee or Bluetooth) and public addresses outside the scan
scope are left out. Coverage is partial when the device cap was reached,
discovery was incomplete or a scanned device has no stable identity; a partial
scan reports nothing. Only a new device that answered the scan itself counts as
new. Known devices that do not answer (a sleeping phone, a laptop that is off)
do not block detection and are not reported as new when they wake up, and a known
device that drops out of the list for a while (a phone away from home) is not new
when it comes back; the few exceptions after an update or a damaged file are in
[Known devices](#known-devices). Its attributes carry no device data: the counts
`new_devices` and `unidentified_devices`, `coverage`, `detection` and
`baseline_since`. **Scan in progress**
(diagnostic) is on while a scan runs. It also provides a **Scan network** button, disabled by default in the
entity registry. An administrator may enable it in the device's entity settings;
pressing it invokes the existing administrator-only scan service with the caller's
context. Home Assistant system automations follow the service's usual privilege
model. Setup, reading sensors and changing card settings do not start a scan.

After comparable fully covered completed scans (the same coverage rule as
**New device detected**), `ha_network_map_new_device` is emitted once when new
stable device identities appear. Its payload contains only
`count`, with no device identifiers or addresses; the first eligible scan sets
a baseline. Address-class filters let you select all, IP, MAC, or no-address
devices (MAC means MAC without IP), and the card editor offers optional compact spacing. Category
choices and the selected filter remain browser-local; hidden devices are described above.
Entity names are translated (English and Polish). An upgrade keeps your existing
entity IDs. A new installation gets entity IDs in the Home Assistant language at
setup time, for example `sensor.network_map_devices` in English but
`sensor.network_map_urzadzenia` in Polish. Before copying an example that uses an
entity ID, look up the real ID in **Settings → Devices & services → Network Map →
entities** (or **Settings → Devices & services → Entities**, search "Network
Map").

**Polski:** Integracja udostępnia sensory liczby urządzeń, urządzeń online i
offline oraz czasu ostatniego udanego skanowania. Do pierwszego ukończonego
skanowania wartości są nieznane; po restarcie Home Assistant pokazują wynik
ostatniego ukończonego skanu (same liczby i czas) do następnego skanu.
Nieznany sensor ma wtedy atrybut `scan_state: not_scanned` („Brak skanu —
uruchom skanowanie”). Gdy w Problemach jest zgłoszenie, że skan nie dociera
do sieci, sensor **Ostatni udany skan** ma atrybut `scan_issue` (`no_network`
albo `scan_blocked`), a przycisk i kafelek karty pokazują ten problem zamiast
czasu skanu. **Wykryto nowe urządzenie** jest włączony, gdy
ostatni skan potwierdził nowe urządzenie (atrybuty nie zawierają danych
urządzeń). Pierwszy pełny skan staje się punktem odniesienia: nic w nim nie jest
nowe, więc sensor jest wyłączony. Nieznany jest tylko przed pierwszym pełnym
skanem i po skanie niepełnym; atrybut `detection` mówi, który przypadek zachodzi,
a `baseline_since` podaje czas skanu odniesienia. Sensor
**Skanowanie w toku** (diagnostyczny) jest włączony w trakcie skanu. Przycisk **Scan network** jest domyślnie
wyłączony; administrator może go włączyć w ustawieniach encji urządzenia.
Wywołuje on istniejącą usługę administratora z kontekstem osoby wywołującej;
automatyzacje systemowe podlegają zwykłym zasadom tej usługi. Konfiguracja,
odczyt sensorów i ustawienia karty nie uruchamiają skanowania. Sensor liczby
urządzeń liczy urządzenia, które mapa domyślnie pokazuje: z adresem IP lub MAC,
nieukryte przez administratora; wpisy integracji i usług bez adresu nie są
liczone. Pokrycie skanu liczy tylko urządzenia, które skan może sprawdzić:
urządzenia bez adresu IP (np. Zigbee, Bluetooth) i adresy publiczne poza zakresem
są pomijane. Za nowe uznawane jest tylko urządzenie, które samo odpowiedziało
na skan; znane urządzenia bez odpowiedzi (uśpiony telefon, wyłączony laptop) nie
blokują wykrywania, a znane urządzenie, które na pewien czas znika z listy
(telefon poza domem), po powrocie nie jest nowe, także po restarcie i po
wygaśnięciu zapisanych skanów (patrz [Known devices](#known-devices)). Po porównywalnych
pełnych skanach zdarzenie `ha_network_map_new_device` zgłasza nowe urządzenia
jedynie jako liczbę `count`, bez identyfikatorów i adresów; pierwszy odpowiedni
skan tworzy punkt odniesienia. Filtr klasy adresu i opcjonalny zwarty układ są
dostępne w karcie; filtr i kategorie urządzeń są lokalne dla przeglądarki. Nazwy
encji są tłumaczone (angielski i polski). Aktualizacja zachowuje istniejące
identyfikatory encji. Nowa instalacja tworzy je w języku Home Assistant z chwili
konfiguracji, np. `sensor.network_map_urzadzenia` po polsku zamiast
`sensor.network_map_devices`. Przed skopiowaniem przykładu z identyfikatorem encji
sprawdź właściwy identyfikator w menu **Ustawienia → Urządzenia oraz usługi → Network
Map → encje** (lub **Ustawienia → Urządzenia oraz usługi → Rejestr encji**,
wyszukaj „Network Map”).

Device and reachability data also live in the integration's in-memory state and
are read by the card over the WebSocket commands below. Completed scan history is stored separately in Home Assistant:

| WebSocket command | Access | Description |
|---|---|---|
| `ha_network_map/list_devices` | Any logged-in user | Current device map without hidden devices and the time of the last completed scan, no network probe; `include_hidden: true` is admin only |
| `ha_network_map/status` | Any logged-in user | Last-scan timestamps + device/reachable counts |
| `ha_network_map/scan` | Admin only | Triggers a fresh TCP reachability probe from the HA host |
| `ha_network_map/scan_history` | Admin only | Metadata for retained completed scans, without probing |
| `ha_network_map/compare_scans` | Admin only | Compare two retained scans, without probing |
| `ha_network_map/set_device_hidden` | Admin only | Hide or show one device for every user (`device`: stable ID such as `device:<registry id>`, `hidden`: true/false) |
| `ha_network_map/acknowledge_new_devices` | Admin only | Mark announced new devices as checked (all, or `devices`: list of IDs); removes the notification |
| `ha_network_map/notification_settings` | Admin only | New-device notification settings and the `notify` services to choose from |
| `ha_network_map/set_notification_settings` | Admin only | Save `notifications`: `{enabled, notify_services}` |
| `ha_network_map/send_test_notification` | Admin only | Send one test notification; reports delivered, skipped and failed services |

An administrator's `list_devices` reply also carries `new_devices`: announced
devices not checked yet (name, vendor, IP address, no MAC address).

## Options

**Settings → Devices & services → Network Map → Configure** offers these options:

| Option | Default | Range | Effect |
|---|---|---|---|
| Device list refresh interval | 5 s | 5–600 s | How often an open card re-reads the device list after Home Assistant changes |
| Notify about new devices | On | on/off | A Home Assistant notification when a scan finds a device never seen before (see [Notifications](#notifications)) |
| Also send to phones | none | `notify` services | The same text to the chosen phones or people |
| Send a test notification when saving | off | — | Sends one test notification with the settings being saved |

The new value applies to open cards on their next device-list read, without
restarting Home Assistant or reloading the integration. A refresh only reads
Home Assistant's registries; it never probes the network. Scans still start only
when an administrator presses **Rescan**, the **Scan network** button or calls
the `ha_network_map.scan` service — use an automation (below) for periodic scans.

**Polski:** W opcjach integracji można ustawić okres odświeżania listy urządzeń
(5–600 s, domyślnie 5 s). Zmiana działa bez restartu Home Assistant. Odświeżanie
nie skanuje sieci; okresowe skanowanie ustawisz automatyzacją.

## Notifications

Out of the box, without automations or YAML, Network Map tells you when a scan
finds a device that was never seen on your network before:

- The first scan only sets the starting point and notifies nothing. Devices in
  scans saved before 5.4.3 are never announced after the upgrade.
- If Network Map is switched off or reloaded just as a scan ends, its new devices
  are announced the next time it starts.
- Home Assistant shows **one** notification, "New device on the network", with
  each new device's name, vendor and IP address. The MAC address is never
  included. A later scan with more new devices replaces the notification
  instead of adding another one.
- Each device is announced once. The memory is kept in Home Assistant
  (`.storage/ha_network_map.notifications`), so a restart never notifies again.
  A list that was not checked yet is shown again in Home Assistant after a
  restart; phones are not notified again.
- The notification goes away when an administrator opens **Network Map** in the
  sidebar, presses **Mark as checked** in a card, hides the device, or dismisses
  the notification in Home Assistant.
- Only a device that answered the scan itself, in a scan that covered every
  device it could probe, counts as new; this is the same rule as **New device
  detected** and the `ha_network_map_new_device` event.

**Phones (optional).** In **Settings → Devices & services → Network Map →
Configure**, choose one or more `notify` services, for example the Home
Assistant app on a phone (`notify.mobile_app_…`). The phone gets the same title
and a short list of up to five devices. A service that no longer exists is
skipped with a warning in the log, and an error on one phone does not stop the
others. Tick **Send a test notification when saving** to check the setup.
Switch **Notify about new devices** off to stop all of it; devices found while
it is off are not announced later.

**Polski:** Bez automatyzacji i YAML Mapa sieci powiadamia, gdy skan znajdzie
urządzenie, którego wcześniej nie było w sieci. Pierwszy skan tylko ustala punkt
odniesienia; urządzenia z zapisanych skanów sprzed 5.4.3 nie są zgłaszane po
aktualizacji. Home Assistant pokazuje jedno powiadomienie „Nowe urządzenie w
sieci” z nazwą, producentem i adresem IP (bez adresu MAC); kolejne nowe
urządzenia zastępują to powiadomienie, a nie dodają nowego. Każde urządzenie
jest zgłaszane raz, także po restarcie. Powiadomienie znika, gdy administrator
otworzy **Mapę sieci** na pasku bocznym, naciśnie **Oznacz jako sprawdzone** w
karcie, ukryje urządzenie albo zamknie powiadomienie. W **Konfiguruj** można
wybrać telefony (usługi `notify`), wysłać powiadomienie testowe albo wyłączyć
powiadomienia. Brakująca usługa jest pomijana z ostrzeżeniem w logu.

## Repairs

Network Map adds an issue to **Settings → System → Repairs** only when you have to act:
when a scan could not reach your network at all, so every device would look
offline.

| Issue | Cause | What to do |
|---|---|---|
| Connections are blocked | The system refused permission for every connection attempt (a firewall, AppArmor or a container setting) | Allow Home Assistant to open TCP connections to your home network, then scan again |
| No route to your network | The Home Assistant host has no route to the scanned addresses | Connect the host, container or virtual machine to your home network (host or bridged networking), then scan again |

The next scan that reaches the network removes the issue. Devices that are off
or do not answer are normal and never raise an issue.

**Polski:** W menu **Ustawienia → System → Problemy** pojawia się zgłoszenie tylko wtedy, gdy
skan w ogóle nie dotarł do sieci: system zablokował wszystkie połączenia albo
host Home Assistant nie ma trasy do sieci. Opis mówi, co poprawić; zgłoszenie
znika po skanie, który dotrze do sieci.

## Services

### `ha_network_map.scan`

Probe TCP reachability for every HA-known device with an IP, from the Home
Assistant host itself.

```yaml
service: ha_network_map.scan
data:
  ports: [80, 443, 8123]      # optional, defaults to a smart-home set
  timeout: 0.7                # optional, 0.05 .. 5.0 seconds
  max_concurrent: 16          # optional, 1 .. 64
  include_public_ips: false   # optional, default false
```

Only private addresses (RFC1918 / loopback / link-local) are probed unless
`include_public_ips` is enabled. A scan already in progress causes new calls
to return the current status instead of running twice. A single scan probes
at most 256 devices (`DEFAULT_MAX_DEVICES_PER_SCAN`); on larger networks the
remaining devices are skipped for that run.

A request accepts at most 12 TCP ports. An unmeasured device shows `—`, including
devices without an IP and public addresses skipped by the default scope guard.
The current device map and last-scan status are held in memory and reset when
the integration reloads or Home Assistant restarts. Completed snapshots are
retained separately for the saved comparison described below. A temporary list error preserves the
existing map and offers **Retry**, which only reads the device list and does
not start a scan.

Use active scans only for devices and networks you administer. Reachability is
an informational check, not a security assessment or a guarantee of availability.

## Saved scan comparison

Administrators can open **Scan comparison** and select two completed scans.
The view starts with counts and device changes. Expand **Measurement and scope
details** for each scan’s exact UTC times, source, TCP method, configured scope,
limits and coverage. Devices with a stable registry ID or MAC can be compared
across IP changes. **Not in this scan** means the device was absent from that
measurement; it is not a claim of downtime. Incompatible methods or scopes,
missing identity and capped coverage remain partial or unconfirmed. Addressless
HA service entries are outside the network scope. Devices without an IP and
public addresses outside the scan scope cannot be probed, so they do not make a
scan partial (the same rule as **New device detected**, also for scans saved
earlier); each scan's details list them under **Skipped**, not under
**Limitations**.

**New in scan** means the device is in the later scan but not in the earlier
one; **New, no answer** counts those that did not answer the later scan. The
number can differ from **New device detected**: the comparison looks only at the
two selected scans, while the sensor also remembers earlier scans and counts a
device once, when it first answers a scan.

Completed scans are retained locally in Home Assistant: up to 30 scans from
30 days, with at most 256 measured devices per scan. The private store contains
device identifiers, labels and local addresses. It survives restarts and stays
subject to those limits. Only completed scans are captured; busy, cancelled or
failed requests do not invent history. If saving fails, the previous confirmed
history remains and the unavailable history status is shown. Opening, selecting
or paging through a comparison does not start a scan or rewrite the store.

After updating from HACS, restart Home Assistant to load the integration code,
then reload the browser. No manual history migration is needed. Existing device
preferences, tracker bindings and user-managed dashboard resources are preserved.
Unknown or damaged history is reported as unavailable and is not silently reset.

Before you start a scan in this browser, the status line shows the last
successful scan Home Assistant completed (from any browser, the button, the
service or an automation), or **Not checked** if none has completed since Home
Assistant started. A scan’s **Success** confirms that the scan completed and the device list was
read. It does not mean every device is reachable. **Partial** means the scan
completed but the list could not be refreshed; **Retry** only reads that list.
A busy or unconfirmed response never triggers an automatic repeat scan.

### Known devices

Network Map remembers which devices it has already seen in a private file in
Home Assistant (`.storage/ha_network_map.known_devices`): device registry IDs or
MAC addresses, the scan settings and the result of the last scan, without names
or IP addresses. That is why a device that was away is not reported as new,
even after a restart or when no saved scan contains it any more.

- Saved scans expire after 30 days; known devices do not. If the saved scans are
  gone, the comparison is empty until two new scans, but known devices stay known
  and the next scan still reports only devices never seen before.
- Up to 4096 devices are remembered. Above that, the ones not seen for the
  longest time are forgotten and count as new if they come back.
- When you update from 5.4.3 the file is created by itself from the saved scans,
  the devices already announced and the network devices Home Assistant had before
  those scans. Going back to 5.4.3 is safe: it ignores the file.
- If the file gets damaged, it is rebuilt at the next start from what can still
  be read in it, the saved scans, the devices already announced and the network
  devices Home Assistant had before; the rebuild itself announces nothing. If the
  list of devices is lost and no full scan is saved, devices that Home Assistant
  knows only by their MAC address count as known in the next full scan, also a
  new one. If the list is lost, a device known only by its MAC address that is in
  no saved scan and was never announced may be reported once when it comes back.
- After an update from 5.4.2 or older (also by way of 5.4.3), a device that is in
  the saved scans but has never answered one may not be reported when it answers
  for the first time.
- If only partial scans were saved before the update, a device missing from the
  first full scan may be reported once when it comes back.
- Removing the integration deletes this file. Saved scans that have not expired
  and the list of announced devices stay in Home Assistant, so after adding the
  integration again those devices are still known.

**Polski:** Mapa sieci trwale pamięta znane urządzenia (identyfikatory z rejestru
lub adresy MAC, bez nazw i adresów IP) w prywatnym pliku Home Assistant.
Wygaśnięcie zapisanych skanów po 30 dniach ich nie usuwa. Limit to 4096
urządzeń; po jego przekroczeniu zapominane są te, których najdłużej nie było
w skanach, i po powrocie zostaną zgłoszone jako nowe. Uszkodzony plik jest
odbudowywany przy następnym starcie. Gdy przepadnie w nim lista urządzeń,
urządzenie znane tylko po adresie MAC, którego nie ma w żadnym zapisanym skanie
i które nigdy nie było zgłoszone, może po powrocie zostać raz zgłoszone jako
nowe; a jeśli nie ma też żadnego pełnego zapisanego skanu, urządzenia znane tylko
po adresie MAC (także nowe) są w następnym pełnym skanie uznawane za znane. Po aktualizacji
z 5.4.2 lub starszej (także przez 5.4.3) urządzenie z zapisanych skanów, które
nigdy na skan nie odpowiedziało, może nie zostać zgłoszone, gdy odpowie po raz
pierwszy. Jeśli przed aktualizacją były tylko częściowe skany, urządzenie
nieobecne w pierwszym pełnym skanie może po powrocie zostać raz zgłoszone.
Aktualizacja nie wymaga
żadnych kroków, a usunięcie integracji kasuje ten plik.

## Automation example

```yaml
alias: Nightly network scan
trigger:
  - platform: time
    at: "03:00:00"
action:
  - service: ha_network_map.scan
    data:
      timeout: 1.0
      max_concurrent: 8
```

## Privacy and data

- All active probing happens on the Home Assistant host. The browser never
  fires TCP/HTTP probes against LAN IPs.
- Only RFC1918 / loopback / link-local addresses are probed by default —
  scanning does not leave your LAN unless you explicitly set
  `include_public_ips: true` on a call, and even then the connection
  originates from the HA host, not a third-party service.
- Device names, addresses, categories and entity links come from Home Assistant's
  registries, states and optional discovery caches. Reading the map sends no
  data to a third-party service. Every logged-in household user can read it.
- Explicit scans open TCP connections from the HA host. Enabling
  `include_public_ips: true` also permits connections to public addresses;
  the destination then sees the HA host's network address. No application
  payload, credentials or telemetry are sent by the probe.
- The card uses browser `localStorage` for intro dismissal, bindings and
  categories. Devices hidden by an administrator are stored in Home Assistant
  (`.storage/ha_network_map.hidden_devices`). Scan results are not persisted in
  the browser. Known devices are kept in a private Home Assistant file
  (`.storage/ha_network_map.known_devices`), without names or IP addresses.
- Entities, their attributes and the integration diagnostics carry counts,
  times and settings only: no device names, IP or MAC addresses.
- New-device notifications show the device name, vendor and IP address, never
  the MAC address. The Home Assistant notification stays in Home Assistant and
  is visible to every user, like the map itself. Phone notifications, if an
  administrator chose phones, travel through the phone's push service (for
  example Apple or Google) like any other Home Assistant phone notification.
- No telemetry, no analytics, no CDN-hosted assets.

## FAQ

**Does scanning leave my LAN?**
No. The scanner only probes RFC1918 / loopback / link-local addresses unless
you explicitly pass `include_public_ips: true`, and every probe originates
from the Home Assistant host itself — never from your browser.

**Can non-admin users see the device map?**
Yes, as of 5.0.7. `list_devices` and `status` are open to every logged-in
user, so the card renders for the whole household. Only triggering a new
scan requires an administrator account.

**Why are my Zigbee/Bluetooth devices absent by default?**
The map starts with MAC/IP devices. Select **Show devices without MAC/IP** to
include entries with an explicit connection type, such as Zigbee or Bluetooth.
Addressless service entries stay excluded. Devices without an IP show `—` for
reachability because they cannot be probed.

**A device reachability shows "unreachable" even though it's online.**
A device only counts as unreachable when every probed port times out with no
response at all. A refused connection still proves the host is up, so most
IoT devices, printers and Modbus gear that expose none of the scanned ports
still show as reachable.

**Does this send data anywhere?**
No. Reading the map stays within Home Assistant. There is no telemetry or CDN
asset loading. An explicit scan connects to local addresses by default;
`include_public_ips: true` also permits connections to public addresses.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## Support

If this tool makes your Home Assistant life easier, consider supporting
development:

- [Buy Me a Coffee](https://buymeacoffee.com/macsiem)
- [PayPal](https://www.paypal.com/donate/?hosted_button_id=Y967H4PLRBN8W)

The card shows a small support link to administrators. It can be dismissed in the browser or hidden with `show_support: false` in the card configuration.

## License

MIT — see [LICENSE](LICENSE).
