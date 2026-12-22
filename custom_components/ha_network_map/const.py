DOMAIN = "ha_network_map"
VERSION = "5.4.4"
CARD_FILENAME = "ha-network-map.js"
CARD_URL = f"/{DOMAIN}/{CARD_FILENAME}"
STATIC_URL_BASE = f"/{DOMAIN}"
CARD_ELEMENT = "ha-network-map"
PANEL_URL_PATH = "ha-network-map"
# English fallback; the sidebar title comes from translations (frontend.async_panel_title).
PANEL_TITLE = "Network Map"
PANEL_ICON = "mdi:lan"

# Defaults — every value here is overridable through the config entry options.
DEFAULT_PORTS = (80, 443, 8123, 6053, 1883, 8883, 554, 22, 631)
DEFAULT_PROBE_TIMEOUT_SECONDS = 0.7
DEFAULT_MAX_CONCURRENT_PROBES = 16
DEFAULT_MAX_DEVICES_PER_SCAN = 256

CONF_PORTS = "ports"
CONF_PROBE_TIMEOUT = "probe_timeout"
CONF_MAX_CONCURRENT = "max_concurrent"
CONF_INCLUDE_PUBLIC = "include_public_ips"
# How often open cards re-read the device list after Home Assistant changes.
# Reads never probe the network; scans stay explicit (service, button, card).
CONF_REFRESH_INTERVAL = "refresh_interval"
DEFAULT_REFRESH_INTERVAL_SECONDS = 5
MIN_REFRESH_INTERVAL_SECONDS = 5
MAX_REFRESH_INTERVAL_SECONDS = 600

# New-device notifications (5.4.3): on by default, optional notify.* phones.
CONF_NOTIFY_NEW_DEVICES = "notify_new_devices"
CONF_NOTIFY_SERVICES = "notify_services"

DATA_SCANNER = "scanner"
DATA_NOTIFIER = "notifier"
DATA_HIDDEN = "hidden_devices"
DATA_REFRESH_INTERVAL = "refresh_interval"
DATA_FRONTEND_REGISTERED = "_frontend_registered"
DATA_PANEL_REGISTERED = "_panel_registered"
DATA_WS_REGISTERED = "_ws_registered"

# Native observability is passive until an administrator explicitly starts the
# existing scan action.  The event deliberately contains only a count.
EVENT_NEW_DEVICE = f"{DOMAIN}_new_device"
