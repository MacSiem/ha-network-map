/* HA Tools split — ha-network-map v5.4.4 (2026-12-23) — single-tool standalone repo */
(function() {
'use strict';

// BEGIN canonical W4 factory: shared/ha-tools-ui.js SHA256 2c39772dd10de708e6c133b3bfaa4b3466b3298d85989df762ebfdcf249aa3a7
// HA Tools v3: vendored inside each consumer's own closure, never a window API.
function createUiV3({ language = 'en' } = {}) {
  const pl = String(language).startsWith('pl');
  const states = {
    success: ['Success', 'Sukces', '✓'],
    partial: ['Partial', 'Częściowo', '½'],
    unconfirmed: ['Unconfirmed', 'Niepotwierdzony', '?'],
    error: ['Error', 'Błąd', '✕'],
    not_checked: ['Not checked', 'Nie sprawdzono', '–'],
    no_data: ['No data', 'Brak danych', '∅'],
  };
  const status = (value) => {
    const code = typeof value === 'string' && Object.prototype.hasOwnProperty.call(states, value) ? value : 'not_checked';
    const row = states[code];
    return { code, label: row[pl ? 1 : 0], icon: row[2], countsAsSuccess: code === 'success' };
  };
  const statusHtml = (value) => {
    const result = status(value);
    return `<span class="ht-result-state ht-result-state--${result.code}" data-result-state="${result.code}"><span aria-hidden="true">${result.icon}</span> ${result.label}</span>`;
  };
  const css = `
.ht-result-state { display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border:1px solid currentColor;border-radius:6px;font-size:12px;line-height:1.4;white-space:normal; }
.ht-result-state--success { color:#237b3d;background:rgba(35,123,61,.10); }
.ht-result-state--partial { color:#966400;background:rgba(150,100,0,.10); }
.ht-result-state--unconfirmed { color:#ad5200;background:rgba(173,82,0,.10); }
.ht-result-state--error { color:#c32b2b;background:rgba(195,43,43,.10); }
.ht-result-state--not_checked,.ht-result-state--no_data { color:var(--secondary-text-color,#666);background:transparent; }
.ht-result-state--no_data { border-style:dashed; }
:host(.bento-dark) .ht-result-state--success { color:#81cf99; }
:host(.bento-dark) .ht-result-state--partial { color:#efd080; }
:host(.bento-dark) .ht-result-state--unconfirmed { color:#ffb97b; }
:host(.bento-dark) .ht-result-state--error { color:#ff9999; }
`;
  return { status, statusHtml, css };
}
// END canonical W4 factory
// Provenance: ha-tools-shared shared/ha-tools-card-layout.js 1.0.4 SHA256 d20f816edec8c73720bcc5c4726f1997be417d1387d1d00f165248f4156010bd
// HA_CARD_LAYOUT_START
// HA Tools card layout DB1 1.0.4 (ha-tools-shared shared/ha-tools-card-layout.js):
// variants, sections grid, appearance, tap/hold/double actions, small-card
// summary rendering, full-card dialog, ha-form editor schema and guarded
// registration. Vendored inside each consumer's closure, never a window API.
//
// Contract for consumers (one card):
//   const L = createCardLayoutV1();
//   setConfig(raw)      { this._raw = raw; this._layout = L.normalizeCardLayoutConfig(raw, SPEC); }
//   getGridOptions()    { return L.cardGridOptions(this._layout, SPEC); }
//   getCardSize()       { return L.cardSize(this._layout, SPEC); }
//   render small        root.innerHTML = `<style>${L.layoutCss}</style>` +
//                         L.renderSummary(this._layout, SPEC.summary(hass, this._layout), esc);
//                       L.bindCardActions(root.querySelector('[data-hat-open]'), {
//                         tap: () => L.fireTapAction(this, L.tapAction(this._layout), {tagName, config: L.fullConfigFor(this._raw), hass}),
//                         hold: ..., doubleTap: ... });
//   full card         reads showTitle(config): false inside the full-card dialog, where
//                       only the card's own title text is hidden (actions, status stay).
//   `variant` absent (normalized.variant === null) means the tool's own legacy
//   rendering and SPEC.fullGrid: existing YAML must render exactly as before.
//   Persist the raw config; the normalized object is runtime-only.
//
// State colours (1.0.4, one rule for the portfolio): ok and idle colour only
// the icon. warn and error also tint the card background with the theme's
// --warning-color / --error-color at STATE_TINT % over the card background
// (a translucent layer, so `flat` tints whatever is behind it the same way);
// text on a tinted card keeps >= 4.5:1 in HA's light and dark themes.
// accent: theme opts out (theme colour instead of state colour). Themes and
// card-mod override the layer with --ha-tools-warn-tint / --ha-tools-error-tint.
// Tools must not add their own state background on top of it.
// Compact (1.0.4): its height does not depend on width or the user's role.
// Every line is one line with an ellipsis and its full text in `title`;
// action buttons never wrap; when quick actions are configured but none is
// offered to this user (e.g. administrator-only actions for a household
// member) the empty action row keeps its height. The one exception is a
// notice (summary.notice, e.g. a missing entity): it wraps below the lines,
// because a warning cut by an ellipsis hides what to do.
// Missing entities (1.0.4): entityRefs / missingEntities / missingEntityNotice
// name an entity of the card's own YAML that no longer exists, with the
// editor's label of its field (never the raw key such as `tap_entity`).
function createCardLayoutV1() {
  // Not named VERSION: frontend publish checks take a plugin's own version from
  // a version constant of that name in the asset, and this module is vendored into plugins.
  const LAYOUT_VERSION = '1.0.4';
  const VARIANTS = ['button', 'tile', 'compact', 'full'];
  const TAP_KINDS = ['full', 'more-info', 'navigate'];
  const GESTURE_KINDS = ['none', 'full', 'more-info', 'navigate'];
  const APPEARANCES = ['card', 'flat', 'pill'];
  const ACCENTS = ['state', 'theme'];
  const STATES = ['ok', 'warn', 'error', 'idle'];
  const BOOLEANS = ['show_header', 'show_help', 'show_support', 'show_icon', 'show_name', 'show_state'];
  const MAX_QUICK_ACTIONS = 3;
  const BASE_DEFAULTS = {show_header:true, show_help:true, show_support:true, show_icon:true, show_name:true,
    show_state:true, appearance:'card', accent:'state', tap_target:'full', hold_action:'none', double_tap_action:'none'};
  const GRID = {
    button: {columns:6, rows:1, min_columns:3, min_rows:1, max_rows:1},
    tile: {columns:6, rows:1, min_columns:3, min_rows:1, max_rows:2},
    compact: {columns:12, rows:'auto', min_rows:2, min_columns:6},
  };
  const DEFAULT_FULL_GRID = {columns:12, min_rows:3, min_columns:6};
  // Shared by layoutCss and estimateRows: every text line is nowrap+ellipsis
  // and actions never wrap, so heights do not depend on the card width.
  const METRICS = {row:56, gap:8, pad:8, icon:36, line:20, small:16, action:36, lineGap:4};
  // Button and tile wider than 140 px follow Bubble Card's button (measured on
  // a live dashboard): 42 px icon circle, 24 px glyph, 10 px to the text, 13/18
  // name, 12/18 state at 70 % opacity, 16 px after the text.
  const BUTTON = {icon:42, glyph:24, textGap:10, name:13, state:12, line:18, end:16, stateOpacity:0.7};
  // Background tint of warn and error cards, in % of the state colour.
  const STATE_TINT = 16;
  const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;
  const ICON = /^[a-z0-9-]+:[a-z0-9-]+$/;
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const copy = value => Array.isArray(value) ? value.map(copy) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)])) : value;
  const label = (value, language) => {
    if (value && typeof value === 'object') return String(String(language).startsWith('pl') ? value.pl ?? value.en ?? '' : value.en ?? value.pl ?? '');
    return value == null ? '' : String(value);
  };
  const validPath = value => typeof value === 'string' && value.length <= 512 && /^\/(?!\/)[^\s\\\u0000-\u001f\u007f]*$/.test(value);

  // ---- spec ---------------------------------------------------------------
  function checkSpec(spec = {}) {
    if (!spec || typeof spec !== 'object') throw new TypeError('card layout spec must be an object');
    const tabs = spec.tabs || [];
    if (!Array.isArray(tabs) || new Set(tabs).size !== tabs.length || tabs.some(id => typeof id !== 'string' || !id)) throw new TypeError('spec.tabs must be unique tab ids');
    if (spec.defaultTab !== undefined && !tabs.includes(spec.defaultTab)) throw new TypeError('spec.defaultTab must be one of spec.tabs');
    const variants = spec.variants || VARIANTS;
    if (!Array.isArray(variants) || !variants.length || variants.some(v => !VARIANTS.includes(v))) throw new TypeError('spec.variants must be a subset of ' + VARIANTS.join(', '));
    const quick = spec.quickActions || [];
    if (!Array.isArray(quick) || new Set(quick.map(a => a?.id)).size !== quick.length || quick.some(a => typeof a?.id !== 'string' || !a.id)) throw new TypeError('spec.quickActions must have unique ids');
    for (const [key, scope] of Object.entries(spec.scope || {})) {
      if (!['entity', 'area', 'select', 'text'].includes(scope?.selector)) throw new TypeError(`spec.scope.${key}.selector must be entity / area / select / text`);
      if (scope.selector === 'select' && !Array.isArray(scope.options)) throw new TypeError(`spec.scope.${key}.options must be a list`);
    }
    return {tabs, variants, quick, defaults:{...BASE_DEFAULTS, ...(spec.defaults || {})}, lenient:new Set(spec.lenientKeys || [])};
  }
  const defaultQuickActions = s => s.quick.filter(a => a.default === true).map(a => a.id).slice(0, MAX_QUICK_ACTIONS);
  const defaultTabFor = (spec, visible) => spec.defaultTab !== undefined && visible.includes(spec.defaultTab) ? spec.defaultTab : visible[0];

  // ---- normalization ------------------------------------------------------
  // Throws only for keys this module introduces. Keys listed in
  // spec.lenientKeys existed in the tool before DB1: an invalid value falls
  // back to the default exactly as the tool tolerated it. `title` never throws.
  function normalizeCardLayoutConfig(config, spec = {}) {
    if (config === undefined) config = {};
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Invalid configuration: expected an object');
    const s = checkSpec(spec);
    const out = {...config};
    const fail = (key, message) => { if (!s.lenient.has(key)) throw new Error(`${key}: ${message}`); return undefined; };
    const given = key => own(config, key) && config[key] !== undefined;

    // Variant. compact:true is the legacy flag; spec.legacyCompact keeps the
    // tool's old compact rendering (variant stays null, config.compact passes through).
    let variant = null;
    if (given('variant')) {
      variant = s.variants.includes(config.variant) ? config.variant : fail('variant', `expected one of ${s.variants.join(' / ')}`) ?? null;
    } else if (config.compact === true && !spec.legacyCompact && s.variants.includes('compact')) variant = 'compact';
    out.variant = variant;

    for (const key of BOOLEANS) out[key] = given(key) ? (typeof config[key] === 'boolean' ? config[key] : fail(key, 'expected true or false') ?? s.defaults[key]) : s.defaults[key];
    out.appearance = given('appearance') ? (APPEARANCES.includes(config.appearance) ? config.appearance : fail('appearance', 'expected card / flat / pill') ?? s.defaults.appearance) : s.defaults.appearance;
    out.accent = given('accent') ? (ACCENTS.includes(config.accent) ? config.accent : fail('accent', 'expected state / theme') ?? s.defaults.accent) : s.defaults.accent;
    if (given('icon') && !(typeof config.icon === 'string' && ICON.test(config.icon))) { fail('icon', 'expected an icon such as mdi:shield'); delete out.icon; }
    if (given('name') && typeof config.name !== 'string') { fail('name', 'expected text'); delete out.name; }
    if (given('title') && typeof config.title !== 'string' && typeof config.title !== 'number') delete out.title;

    // Entity and path used by tap/hold/double. spec.entityKey names a legacy
    // key (EO: `entity`) read when tap_entity is absent.
    const entity = given('tap_entity') ? config.tap_entity : spec.entityKey && given(spec.entityKey) ? config[spec.entityKey] : undefined;
    out.tap_entity = null;
    if (entity !== undefined) {
      if (typeof entity === 'string' && ENTITY_ID.test(entity)) out.tap_entity = entity;
      else if (given('tap_entity')) fail('tap_entity', 'expected an entity id such as sensor.example');
    }
    out.navigation_path = null;
    if (given('navigation_path')) {
      if (validPath(config.navigation_path)) out.navigation_path = config.navigation_path;
      else fail('navigation_path', 'expected a Home Assistant path starting with a single /');
    }
    const gesture = (key, kinds) => {
      if (!given(key)) return s.defaults[key];
      let value = config[key];
      if (typeof value === 'string' && value.startsWith('/') && kinds === TAP_KINDS) {
        // DH/Baby shipped `tap_target: /panel` before DB1.
        return validPath(value) ? {action:'navigate', navigation_path:value} : fail(key, 'path must start with a single /') ?? s.defaults[key];
      }
      if (typeof value === 'string' && spec.tapAliases && own(spec.tapAliases, value)) value = spec.tapAliases[value];
      if (typeof value === 'string') return kinds.includes(value) ? value : fail(key, `expected one of ${kinds.join(' / ')}`) ?? s.defaults[key];
      if (value && typeof value === 'object' && !Array.isArray(value) && kinds.includes(value.action)) {
        if (value.entity !== undefined && !(typeof value.entity === 'string' && ENTITY_ID.test(value.entity))) return fail(key, 'entity must be an entity id') ?? s.defaults[key];
        if (value.navigation_path !== undefined && !validPath(value.navigation_path)) return fail(key, 'navigation_path must start with a single /') ?? s.defaults[key];
        return {...value};
      }
      return fail(key, `expected one of ${kinds.join(' / ')}`) ?? s.defaults[key];
    };
    out.tap_target = gesture('tap_target', TAP_KINDS);
    out.hold_action = gesture('hold_action', GESTURE_KINDS);
    out.double_tap_action = gesture('double_tap_action', GESTURE_KINDS);
    for (const key of ['tap_target', 'hold_action', 'double_tap_action']) {
      const kind = typeof out[key] === 'string' ? out[key] : out[key].action;
      if (kind === 'more-info' && !(out[key].entity || out.tap_entity)) fail(key, 'more-info needs tap_entity');
      if (kind === 'navigate' && !(out[key].navigation_path || out.navigation_path)) fail(key, 'navigate needs navigation_path');
    }

    // Tabs exist only for tools that declare them; otherwise the keys pass through.
    if (s.tabs.length) {
      let visible = s.tabs;
      if (given('tabs')) {
        const tabs = config.tabs;
        if (Array.isArray(tabs) && tabs.length && new Set(tabs).size === tabs.length && tabs.every(id => s.tabs.includes(id))) visible = [...tabs];
        else fail('tabs', `expected a non-empty list of unique tabs from ${s.tabs.join(', ')}`);
      }
      out.tabs = visible;
      out.default_tab = defaultTabFor(spec, visible);
      if (given('default_tab')) {
        if (visible.includes(config.default_tab)) out.default_tab = config.default_tab;
        else fail('default_tab', `must be one of the visible tabs (${visible.join(', ')})`);
      }
    }

    if (s.quick.length) {
      out.quick_actions = defaultQuickActions(s);
      if (given('quick_actions')) {
        const ids = config.quick_actions, known = s.quick.map(a => a.id);
        if (Array.isArray(ids) && ids.length <= MAX_QUICK_ACTIONS && new Set(ids).size === ids.length && ids.every(id => known.includes(id))) out.quick_actions = [...ids];
        else fail('quick_actions', `expected up to ${MAX_QUICK_ACTIONS} unique actions from ${known.join(', ')}`);
      }
    }

    for (const [key, scope] of Object.entries(spec.scope || {})) {
      if (!given(key)) continue;
      const value = config[key], list = Array.isArray(value) ? value : [value];
      const ok = (scope.multiple ? Array.isArray(value) : !Array.isArray(value)) && list.every(item =>
        scope.selector === 'entity' ? typeof item === 'string' && ENTITY_ID.test(item) && (!scope.domain || item.startsWith(scope.domain + '.'))
          : scope.selector === 'select' ? scope.options.some(option => (option?.value ?? option) === item)
            : typeof item === 'string' && item.length > 0);
      // A lenient (pre-DB1) scope key keeps the tool's own handling of its value.
      if (!ok) fail(key, `invalid ${scope.selector}${scope.multiple ? ' list' : ''}`);
    }
    return out;
  }

  // ---- grid ---------------------------------------------------------------
  function cardGridOptions(normalized, spec = {}, state = {}) {
    const variant = normalized?.variant ?? null;
    if (state.expanded !== true && GRID[variant]) return {...GRID[variant]};
    if (variant === null && normalized?.compact === true && spec.legacyCompact?.grid) return {...spec.legacyCompact.grid};
    return {...(spec.fullGrid || DEFAULT_FULL_GRID)};
  }
  function cardSize(normalized, spec = {}, state = {}) {
    const variant = normalized?.variant ?? null;
    if (state.expanded !== true && (variant === 'button' || variant === 'tile')) return 1;
    if (state.expanded !== true && variant === 'compact') return spec.compactCardSize ?? 3;
    if (variant === null && normalized?.compact === true && spec.legacyCompact?.cardSize) return spec.legacyCompact.cardSize;
    return spec.fullCardSize ?? 6;
  }
  // Rows the small variant needs in a sections grid (56 px rows, 8 px gaps).
  function estimateRows(variant, shape = {}) {
    const m = METRICS;
    let height;
    if (variant === 'button' || variant === 'tile') height = m.row;
    else if (variant === 'compact') {
      height = m.pad * 2 + m.icon;
      if (shape.secondary) height += m.lineGap + m.line;
      if (Math.min(shape.actions || 0, MAX_QUICK_ACTIONS) > 0) height += m.lineGap + m.action;
    } else return null;
    return Math.max(1, Math.ceil((height + m.gap) / (m.row + m.gap)));
  }

  // ---- actions ------------------------------------------------------------
  // Descriptor: {kind:'open-full'|'more-info'|'navigate'|'none', entityId?, path?}
  function tapAction(normalized, which = 'tap') {
    const key = which === 'hold' ? 'hold_action' : which === 'double_tap' ? 'double_tap_action' : 'tap_target';
    const value = normalized?.[key] ?? (key === 'tap_target' ? 'full' : 'none');
    const kind = typeof value === 'string' ? value : value?.action;
    if (kind === 'more-info') {
      const entityId = value?.entity || normalized.tap_entity;
      return entityId ? {kind:'more-info', entityId} : {kind:'none'};
    }
    if (kind === 'navigate') {
      const path = value?.navigation_path || normalized.navigation_path;
      return validPath(path) ? {kind:'navigate', path} : {kind:'none'};
    }
    if (kind === 'full') return {kind:'open-full'};
    return {kind:'none'};
  }
  // Dispatches HA's own frontend events; never calls services. Returns true
  // when handled. 'open-full' needs fullCard = {tagName, config, hass?, title?, language?};
  // the dialog title is the small card's name, title or tool name (displayNameFor).
  function fireTapAction(host, descriptor, fullCard) {
    const win = host?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (!win || !descriptor) return false;
    const Custom = win.CustomEvent || (typeof CustomEvent !== 'undefined' ? CustomEvent : null);
    if (descriptor.kind === 'more-info' && typeof descriptor.entityId === 'string' && ENTITY_ID.test(descriptor.entityId)) {
      host.dispatchEvent(new Custom('hass-more-info', {detail:{entityId:descriptor.entityId}, bubbles:true, composed:true}));
      return true;
    }
    if (descriptor.kind === 'navigate' && validPath(descriptor.path)) {
      win.history.pushState(null, '', descriptor.path);
      win.dispatchEvent(new Custom('location-changed', {detail:{replace:false}}));
      return true;
    }
    if (descriptor.kind === 'open-full' && fullCard?.tagName) return !!openFullCardDialog(host, fullCard.tagName, fullCard.config, fullCard);
    return false;
  }
  // Pointer, click and keyboard (Enter/Space) on the [data-hat-open] element.
  // Without a doubleTap handler a tap fires immediately.
  function bindCardActions(element, handlers = {}, options = {}) {
    const holdMs = options.holdMs ?? 500, doubleMs = options.doubleMs ?? 250;
    let holdTimer = null, tapTimer = null, held = false;
    const clearHold = () => { if (holdTimer !== null) clearTimeout(holdTimer); holdTimer = null; };
    const tap = () => {
      if (!handlers.doubleTap) { handlers.tap?.(); return; }
      if (tapTimer !== null) { clearTimeout(tapTimer); tapTimer = null; handlers.doubleTap(); return; }
      tapTimer = setTimeout(() => { tapTimer = null; handlers.tap?.(); }, doubleMs);
    };
    const down = event => {
      if (!handlers.hold || (event.button !== undefined && event.button !== 0)) return;
      held = false; clearHold();
      holdTimer = setTimeout(() => { holdTimer = null; held = true; handlers.hold(); }, holdMs);
    };
    const click = event => { clearHold(); if (held) { held = false; event.preventDefault?.(); return; } tap(); };
    const key = event => {
      if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault?.(); handlers.tap?.();
    };
    const menu = event => { if (handlers.hold) event.preventDefault?.(); };
    const listeners = [['pointerdown', down], ['pointerup', clearHold], ['pointercancel', clearHold], ['pointerleave', clearHold], ['click', click], ['keydown', key], ['contextmenu', menu]];
    for (const [type, fn] of listeners) element.addEventListener(type, fn);
    return () => { clearHold(); if (tapTimer !== null) clearTimeout(tapTimer); tapTimer = null; for (const [type, fn] of listeners) element.removeEventListener(type, fn); };
  }
  // The config given to the full card inside the dialog: same tool settings,
  // full layout, no small-card keys (prevents a dialog opening a dialog).
  // The dialog header already shows the title, so show_title: false asks the
  // card to hide only its own title text; its header actions and status stay.
  // show_header is never set here: an explicit value in the YAML passes through.
  // A card that ignores show_title shows the title twice, which is harmless.
  function fullConfigFor(config = {}) {
    const out = copy(config);
    for (const key of ['compact', 'tap_target', 'tap_entity', 'navigation_path', 'hold_action', 'double_tap_action', 'appearance', 'accent', 'show_icon', 'show_name', 'show_state', 'icon', 'name', 'quick_actions']) delete out[key];
    out.variant = 'full';
    out.show_title = config?.show_title === true;
    return out;
  }
  // Whether a card shows its own title text (false only for show_title: false).
  const showTitle = config => config?.show_title !== false;
  // The full-card dialog title of a small card: its `name`, then its `title`,
  // then the tool's name, as renderSummary writes it on the [data-hat-open]
  // element; '' when absent.
  function displayNameFor(host) {
    const el = host?.shadowRoot?.querySelector?.('[data-hat-open][data-hat-name]');
    return el ? el.getAttribute('data-hat-name') || '' : '';
  }

  // ---- full card dialog ---------------------------------------------------
  const DIALOG_TAG = 'ha-tools-full-card-dialog-v1';
  // Behaviour revision of the dialog element. A window defines the element
  // once; when an older bundle defined it first, this copy uses its own tag
  // (DIALOG_TAG-r<revision>) instead of the older behaviour.
  const DIALOG_REVISION = 2;
  const DIALOG_CSS = `:host{position:fixed;inset:0;z-index:8;pointer-events:none}
dialog{pointer-events:auto;box-sizing:border-box;inline-size:min(calc(100vw - 32px),960px);max-inline-size:none;max-block-size:calc(100dvh - 32px);padding:0;border:var(--ha-card-border-width,1px) solid var(--ha-card-border-color,var(--divider-color,#e0e0e0));border-radius:var(--ha-dialog-border-radius,var(--ha-card-border-radius,12px));background:var(--ha-dialog-surface-background,var(--card-background-color,#fff));color:var(--primary-text-color,#212121);overflow:hidden;display:flex;flex-direction:column}
dialog:not([open]){display:none}
dialog::backdrop{background:var(--ha-dialog-scrim-color,var(--dialog-backdrop-color,rgba(0,0,0,.32)))}
header{display:flex;align-items:center;gap:8px;padding:8px 8px 8px 16px;border-block-end:1px solid var(--divider-color,#e0e0e0)}
h2{flex:1;min-inline-size:0;margin:0;font-size:18px;line-height:24px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
button{display:grid;place-items:center;inline-size:44px;block-size:44px;padding:0;border:0;border-radius:50%;background:transparent;color:inherit;font:inherit;cursor:pointer}
button:focus-visible{outline:2px solid var(--primary-color,#03a9f4);outline-offset:2px}
.body{overflow:auto;overscroll-behavior:contain;padding:8px;min-block-size:0}
[data-hat-guard]{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;opacity:0}
@media (max-width:599px){dialog{inline-size:100vw;block-size:100dvh;max-block-size:100dvh;margin:0;border:0;border-radius:0}}`;
  // Sequential focus order of a subtree, across open shadow roots and slots
  // (flat tree order). Hidden, disabled and inert elements are skipped.
  function tabbableElements(root) {
    const out = [];
    const visible = el => typeof el.checkVisibility === 'function' ? el.checkVisibility({visibilityProperty:true, checkVisibilityCSS:true}) : el.getClientRects?.().length > 0;
    const tabbable = el => el.tabIndex >= 0 && el.disabled !== true && !el.matches?.(':disabled') && !el.inert && !el.hasAttribute?.('data-hat-guard') && visible(el);
    const children = node => {
      if (node.shadowRoot) return [...node.shadowRoot.children];
      if (node.localName === 'slot' && typeof node.assignedElements === 'function') {
        const assigned = node.assignedElements({flatten:true});
        if (assigned.length) return assigned;
      }
      return [...(node.children || [])];
    };
    const visit = node => { for (const el of children(node)) { if (el.inert) continue; if (tabbable(el)) out.push(el); visit(el); } };
    visit(root);
    return out;
  }
  // Where Tab / Shift+Tab must move focus so it never leaves the modal dialog;
  // null lets the browser move it. `inside` = focus is in the dialog,
  // `active` = the deepest focused element, `list` = tabbableElements(dialog).
  function tabTrapTarget({shift = false, inside = true, active = null, list = []} = {}) {
    if (!list.length) return null;
    const first = list[0], last = list[list.length - 1];
    if (!inside) return shift ? last : first;
    if (!shift && active === last) return first;
    if (shift && active === first) return last;
    return null;
  }
  // Where focus goes when the dialog closes: the opener while it is still in
  // the page; after the small card re-rendered (opener replaced), the
  // [data-hat-open] element of the same card, then the card itself.
  function returnTarget(opener, host) {
    if (opener?.isConnected) return opener;
    if (!host?.isConnected) return null;
    const open = host.shadowRoot?.querySelector?.('[data-hat-open]');
    return open?.isConnected ? open : host;
  }
  // Focused elements from the document down through open shadow roots.
  function activeChain(doc) {
    const chain = [];
    for (let a = doc.activeElement; a; a = a.shadowRoot?.activeElement) chain.push(a);
    return chain;
  }
  // True when `el` sits inside an open modal <dialog> other than `own`.
  function inOtherModal(el, own) {
    for (let n = el; n; n = n.parentNode || n.host) if (n !== own && n.localName === 'dialog' && n.matches?.(':modal')) return true;
    return false;
  }
  // Defined once per window, whichever bundle loads first.
  function defineFullCardDialog(win) {
    const existing = win.customElements.get(DIALOG_TAG);
    if (existing && (existing.haToolsRevision || 0) >= DIALOG_REVISION) return DIALOG_TAG;
    const tag = existing ? `${DIALOG_TAG}-r${DIALOG_REVISION}` : DIALOG_TAG;
    if (win.customElements.get(tag)) return tag;
    win.customElements.define(tag, class extends win.HTMLElement {
      static get haToolsRevision() { return DIALOG_REVISION; }
      open({tagName, config, hass, title, language, opener, host}) {
        const doc = this.ownerDocument, view = doc.defaultView, pl = String(language || '').startsWith('pl');
        const root = this.shadowRoot || this.attachShadow({mode:'open'});
        root.innerHTML = `<style>${DIALOG_CSS}</style><dialog aria-labelledby="t" aria-modal="true"><header><h2 id="t"></h2><button type="button" data-close autofocus><ha-icon icon="mdi:close" aria-hidden="true"></ha-icon></button></header><div class="body"></div><span data-hat-guard tabindex="0" aria-hidden="true"></span></dialog>`;
        root.querySelector('h2').textContent = title ? String(title) : '';
        const close = root.querySelector('[data-close]');
        close.setAttribute('aria-label', pl ? 'Zamknij' : 'Close');
        const card = doc.createElement(tagName);
        card.setConfig(copy(config || {}));
        if (hass) card.hass = hass;
        root.querySelector('.body').append(card);
        this._card = card; this._opener = opener || null; this._host = host || null;
        this._id = Math.random().toString(36).slice(2);
        this._popstate = () => { if (view.history.state?.haToolsFullCard !== this._id) this.close(true); };
        const dialog = root.querySelector('dialog');
        dialog.addEventListener('cancel', event => { event.preventDefault(); this.close(); });
        close.addEventListener('click', () => this.close());
        // Focus trap: Tab after the last control and Shift+Tab before the close
        // button wrap around, so focus never reaches the page or browser chrome.
        // A dialog Home Assistant opens on top (more-info from a row in the
        // full card) keeps its own focus; ours resumes when it closes.
        this._keydown = event => {
          if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
          const chain = activeChain(doc), active = chain[chain.length - 1] || null, inside = chain.includes(this);
          if (!inside && inOtherModal(active, dialog)) return;
          const target = tabTrapTarget({shift:event.shiftKey, inside, active, list:tabbableElements(dialog)});
          if (target) { event.preventDefault(); target.focus(); }
        };
        this._lastFocus = null;
        dialog.addEventListener('focusin', event => { this._lastFocus = event.composedPath()[0] || null; });
        this._dialogClosed = () => setTimeout(() => {
          if (!this._id) return;
          const chain = activeChain(doc), active = chain[chain.length - 1] || null;
          if (chain.includes(this) || inOtherModal(active, dialog)) return;
          (this._lastFocus?.isConnected ? this._lastFocus : close).focus({preventScroll:true});
        }, 0);
        // Navigation from inside the full card leaves the dialog behind.
        this._href = view.location.href;
        this._location = () => { if (view.location.href !== this._href) this.close(true); };
        root.querySelector('[data-hat-guard]').addEventListener('focus', () => close.focus());
        doc.addEventListener('keydown', this._keydown, true);
        view.history.pushState({...(view.history.state || {}), haToolsFullCard:this._id}, '', view.location.href);
        view.addEventListener('popstate', this._popstate);
        view.addEventListener('location-changed', this._location);
        view.addEventListener('dialog-closed', this._dialogClosed);
        dialog.showModal();
        this._setBackground(true);
        if (root.activeElement !== close) close.focus();
        return this;
      }
      // The page behind the modal is inert and hidden from assistive technology
      // while it is open; only what this dialog changed is restored. Mounted in
      // Home Assistant's root, that is the branch holding the page and the
      // opener plus the other body children; HA's own dialogs mounted beside
      // it stay usable, so more-info opened from the full card works.
      _backgroundTargets() {
        const doc = this.ownerDocument, mount = this.parentNode;
        const skip = el => el === this || el.inert || ['script', 'style', 'link', 'template', 'meta'].includes(el.localName);
        if (!mount || mount === doc.body) return [...doc.body.children].filter(el => !skip(el));
        let branch = null;
        for (let n = this._opener; n; n = n.parentNode || n.host) if (n.parentNode === mount) { branch = n; break; }
        return [...[...mount.children].filter(el => !skip(el) && (el === branch || el.localName === 'home-assistant-main')),
          ...[...doc.body.children].filter(el => el !== mount.host && !skip(el))];
      }
      _setBackground(hidden) {
        if (hidden) {
          this._background = [];
          for (const el of this._backgroundTargets()) {
            this._background.push([el, el.getAttribute('aria-hidden')]);
            el.inert = true; el.setAttribute('aria-hidden', 'true');
          }
          return;
        }
        for (const [el, aria] of this._background || []) {
          el.inert = false;
          if (aria === null) el.removeAttribute('aria-hidden'); else el.setAttribute('aria-hidden', aria);
        }
        this._background = [];
      }
      set hass(value) { if (this._card) this._card.hass = value; }
      get card() { return this._card || null; }
      disconnectedCallback() { if (this._id) this.close(true); }
      close(fromHistory = false) {
        if (!this._id) return;
        const doc = this.ownerDocument, view = doc.defaultView, id = this._id;
        this._id = null;
        view.removeEventListener('popstate', this._popstate);
        view.removeEventListener('location-changed', this._location);
        view.removeEventListener('dialog-closed', this._dialogClosed);
        doc.removeEventListener('keydown', this._keydown, true);
        this._setBackground(false);
        this.shadowRoot?.querySelector('dialog')?.close();
        if (!fromHistory && view.history.state?.haToolsFullCard === id) view.history.back();
        this.remove();
        returnTarget(this._opener, this._host)?.focus({preventScroll:true});
        this.dispatchEvent(new view.CustomEvent('closed'));
      }
    });
    return tag;
  }
  const openDialogs = new WeakMap();
  // Native <dialog>.showModal() plus a focus trap and an inert page behind it:
  // Tab wraps inside, Esc and browser back close it, focus returns to the
  // opener, full-screen sheet below 600 px. Forward hass with handle.hass = hass.
  // Mounted where Home Assistant mounts its own dialogs (the home-assistant
  // shadow root; document.body elsewhere), so the frontend events of the full
  // card (hass-more-info, hass-action, show-dialog, hass-notification,
  // context-request ...) reach HA's root listeners on their normal path.
  // The title is the small card's name, then its title, then the tool's name
  // (displayNameFor), then options.title, then the config's title.
  function openFullCardDialog(host, tagName, fullConfig, options = {}) {
    const doc = host.ownerDocument, win = doc.defaultView;
    const current = openDialogs.get(host);
    if (current?.isConnected) return current;
    const element = doc.createElement(defineFullCardDialog(win));
    const ha = doc.querySelector('home-assistant');
    (ha?.shadowRoot || doc.body).append(element);
    const opener = options.opener || host.shadowRoot?.activeElement || host;
    try {
      element.open({tagName, config:fullConfig, hass:options.hass ?? host.hass ?? host._hass,
        title:displayNameFor(host) || options.title || fullConfig?.title, language:options.language ?? (host.hass ?? host._hass)?.language, opener, host});
    } catch (error) { element.remove(); throw error; }
    openDialogs.set(host, element);
    element.addEventListener('closed', () => { if (openDialogs.get(host) === element) openDialogs.delete(host); });
    return element;
  }

  // ---- appearance and small-card rendering --------------------------------
  // Inline custom properties for the .hat-l root. Theme and card-mod users
  // override --ha-tools-* on the card host; defaults produce no overrides.
  function appearanceVars(normalized = {}) {
    const vars = {};
    if (normalized.appearance === 'pill') vars['--hat-l-radius'] = 'var(--ha-tools-card-radius,999px)';
    if (normalized.appearance === 'flat') {
      vars['--hat-l-bg'] = 'var(--ha-tools-card-background,transparent)';
      vars['--hat-l-border'] = 'var(--ha-tools-card-border,none)';
      vars['--hat-l-shadow'] = 'var(--ha-tools-card-box-shadow,none)';
    }
    if (normalized.accent === 'theme') {
      vars['--hat-l-accent'] = 'var(--ha-tools-accent,var(--primary-color,#03a9f4))';
      vars['--hat-l-glyph'] = 'var(--hat-l-accent)';
      vars['--hat-l-tint'] = 'transparent';
    }
    return vars;
  }
  const styleAttr = vars => Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';');
  const m = METRICS, b = BUTTON;
  const layoutCss = `.hat-l{container-type:inline-size;box-sizing:border-box;min-inline-size:0;block-size:100%;overflow:hidden;font:inherit;color:var(--primary-text-color,#212121);
--hat-l-state:var(--secondary-text-color,#727272);
--hat-l-bg:var(--ha-tools-card-background,var(--ha-card-background,var(--card-background-color,#fff)));
--hat-l-border:var(--ha-tools-card-border,var(--ha-card-border-width,1px) solid var(--ha-card-border-color,var(--divider-color,#e0e0e0)));
--hat-l-radius:var(--ha-tools-card-radius,var(--ha-card-border-radius,12px));
--hat-l-shadow:var(--ha-tools-card-box-shadow,var(--bubble-button-box-shadow,var(--bubble-box-shadow,var(--ha-card-box-shadow,none))));
--hat-l-pill-h:var(--ha-tools-pill-height,${m.row}px);
--hat-l-accent:var(--ha-tools-accent,var(--hat-l-state));
--hat-l-icon-bg:var(--ha-tools-icon-background,var(--bubble-button-icon-background-color,var(--bubble-icon-background-color,var(--secondary-background-color,#e5e5e5))));
--hat-l-glyph:var(--ha-tools-icon-color,var(--bubble-icon-color,var(--primary-text-color,#212121)));
background:var(--hat-l-bg);border:var(--hat-l-border);border-radius:var(--hat-l-radius);box-shadow:var(--hat-l-shadow);display:flex;align-items:center;gap:8px;padding:0 ${m.pad}px}
.hat-l[data-state=ok]{--hat-l-state:var(--success-color,#43a047)}
.hat-l[data-state=warn]{--hat-l-state:var(--warning-color,#ffa600)}
.hat-l[data-state=error]{--hat-l-state:var(--error-color,#db4437)}
.hat-l[data-state=idle]{--hat-l-state:var(--disabled-text-color,var(--secondary-text-color,#727272))}
.hat-l[data-state=warn],.hat-l[data-state=error]{--hat-l-glyph:var(--hat-l-accent)}
.hat-l[data-state=warn]{--hat-l-tint:var(--ha-tools-warn-tint,color-mix(in srgb,var(--hat-l-state) ${STATE_TINT}%,transparent))}
.hat-l[data-state=error]{--hat-l-tint:var(--ha-tools-error-tint,color-mix(in srgb,var(--hat-l-state) ${STATE_TINT}%,transparent))}
.hat-l[data-state=warn],.hat-l[data-state=error]{background:linear-gradient(var(--hat-l-tint),var(--hat-l-tint)),var(--hat-l-bg)}
.hat-l[data-variant=compact][data-state=warn] .hat-l-line,.hat-l[data-variant=compact][data-state=error] .hat-l-line,.hat-l[data-state=warn] .hat-l-summary,.hat-l[data-state=error] .hat-l-summary{color:color-mix(in srgb,var(--primary-text-color,#212121) 80%,transparent)}
.hat-l[data-variant=button]{block-size:var(--hat-l-pill-h)}
.hat-l-main{flex:1 1 auto;min-inline-size:0;display:flex;align-items:center;gap:${b.textGap}px;align-self:stretch;cursor:pointer;border-radius:inherit;outline:none;-webkit-tap-highlight-color:transparent;user-select:none}
.hat-l-main:focus-visible,.hat-l button:focus-visible{outline:2px solid var(--primary-color,#03a9f4);outline-offset:-2px}
.hat-l-icon{flex:none;display:grid;place-items:center;inline-size:${m.icon}px;block-size:${m.icon}px;border-radius:50%;color:var(--hat-l-accent);background:color-mix(in srgb,var(--hat-l-accent) 18%,transparent);--mdc-icon-size:22px}
.hat-l-text{flex:1 1 auto;min-inline-size:0;display:grid}
.hat-l-name,.hat-l-line,.hat-l-secondary{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-inline-size:0}
.hat-l-name{font-size:14px;line-height:${m.line}px;font-weight:500}
.hat-l-line{font-size:12px;line-height:${m.small}px;color:var(--secondary-text-color,#727272)}
.hat-l-value{font-weight:600;color:var(--primary-text-color,#212121)}
.hat-l[data-variant=button] .hat-l-icon,.hat-l[data-variant=tile] .hat-l-icon{inline-size:${b.icon}px;block-size:${b.icon}px;--mdc-icon-size:${b.glyph}px;color:var(--hat-l-glyph);background:var(--hat-l-icon-bg)}
.hat-l[data-variant=button] .hat-l-text,.hat-l[data-variant=tile] .hat-l-text{padding-inline-end:${b.end - m.pad}px}
.hat-l[data-variant=button] .hat-l-name,.hat-l[data-variant=tile] .hat-l-name{font-size:${b.name}px;line-height:${b.line}px;font-weight:600}
.hat-l[data-variant=button] .hat-l-line,.hat-l[data-variant=tile] .hat-l-line{font-size:${b.state}px;line-height:${b.line}px;color:var(--primary-text-color,#212121);opacity:${b.stateOpacity}}
.hat-l[data-variant=button] .hat-l-value,.hat-l[data-variant=tile] .hat-l-value{font-weight:400;color:inherit}
.hat-l-line .hat-l-secondary::before{content:" · "}
.hat-l-actions{flex:none;display:flex;flex-wrap:nowrap;gap:4px;min-inline-size:0}
.hat-l-actions button{display:inline-flex;align-items:center;justify-content:center;gap:6px;block-size:${m.action}px;min-inline-size:${m.action}px;padding:0 8px;border:0;border-radius:var(--ha-tools-action-radius,999px);background:color-mix(in srgb,var(--hat-l-accent) 14%,transparent);color:var(--primary-text-color,#212121);font:inherit;font-size:13px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;--mdc-icon-size:20px}
.hat-l-actions button:disabled{opacity:.5;cursor:default}
.hat-l[data-variant=button] .hat-l-actions button{padding:0;inline-size:${m.action}px;border-radius:50%}
.hat-l[data-variant=button] .hat-l-action-label{display:none}
.hat-l[data-variant=compact]{display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:${m.lineGap}px;padding:${m.pad}px}
.hat-l[data-variant=compact] .hat-l-main{align-self:auto;block-size:${m.icon}px}
.hat-l[data-variant=compact] .hat-l-text{grid-template-columns:minmax(0,1fr) auto;column-gap:8px;align-items:baseline}
.hat-l[data-variant=compact] .hat-l-line{font-size:14px;line-height:${m.line}px;text-align:end}
.hat-l-summary{font-size:13px;line-height:${m.line}px;color:var(--secondary-text-color,#727272);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hat-l-notice{margin:0;font-size:13px;line-height:${m.line}px;color:var(--primary-text-color,#212121);white-space:normal;overflow-wrap:anywhere;min-inline-size:0}
.hat-l[data-variant=compact] .hat-l-actions button{flex:1 1 0;min-inline-size:0}
.hat-l[data-variant=compact] .hat-l-actions[data-hat-reserved]{block-size:${m.action}px}
@container (max-width:239px){.hat-l[data-variant=button] .hat-l-actions,.hat-l[data-variant=tile] .hat-l-actions,.hat-l[data-variant=button] .hat-l-line .hat-l-secondary,.hat-l[data-variant=tile] .hat-l-line .hat-l-secondary{display:none}.hat-l-action-label{display:none}}
@container (max-width:140px){.hat-l-name,.hat-l-line .hat-l-secondary,.hat-l[data-variant=button] .hat-l-actions,.hat-l[data-variant=tile] .hat-l-actions{display:none}.hat-l-main{gap:6px}.hat-l[data-variant=button] .hat-l-icon,.hat-l[data-variant=tile] .hat-l-icon{inline-size:${m.icon}px;block-size:${m.icon}px;--mdc-icon-size:22px}.hat-l[data-variant=button] .hat-l-text,.hat-l[data-variant=tile] .hat-l-text{padding-inline-end:0}.hat-l[data-variant=button] .hat-l-line,.hat-l[data-variant=tile] .hat-l-line{line-height:${m.small}px}}
@container (max-width:90px){.hat-l-icon{display:none}}`;

  function sanitizeSummary(summary = {}) {
    const text = value => value == null ? '' : typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
    return {
      icon: typeof summary.icon === 'string' && ICON.test(summary.icon) ? summary.icon : 'mdi:information-outline',
      name: text(summary.name), value: text(summary.value), secondary: text(summary.secondary), notice: text(summary.notice),
      state: STATES.includes(summary.state) ? summary.state : 'idle',
      actions: (Array.isArray(summary.actions) ? summary.actions : []).filter(a => a && typeof a.id === 'string' && a.id)
        .map(a => ({id:a.id, label:text(a.label) || a.id, icon:typeof a.icon === 'string' && ICON.test(a.icon) ? a.icon : '', disabled:a.disabled === true})),
    };
  }
  // Renders the button / tile / compact surface from one tool summary.
  // `esc` must escape & < > " ' (the tool's own HTML escaper). The
  // [data-hat-open] element is role=button tabindex=0: the consumer binds
  // bindCardActions() (click, hold, double tap, Enter and Space) to it, and
  // delegated clicks on [data-hat-action] buttons run quick actions.
  function renderSummary(normalized, summary, esc) {
    if (typeof esc !== 'function') throw new TypeError('renderSummary needs an HTML escape function');
    const n = normalized || {}, s = sanitizeSummary(summary);
    const variant = ['button', 'tile', 'compact'].includes(n.variant) ? n.variant : 'tile';
    const icon = typeof n.icon === 'string' && ICON.test(n.icon) ? n.icon : s.icon;
    const name = typeof n.name === 'string' && n.name ? n.name : s.name;
    // Dialog title: the card's name, then its title, then the tool's name.
    const title = (typeof n.title === 'string' || typeof n.title === 'number') ? String(n.title) : '';
    const dialogName = typeof n.name === 'string' && n.name ? n.name : title || s.name;
    const showIcon = n.show_icon !== false, showName = n.show_name !== false, showState = n.show_state !== false;
    const limit = variant === 'tile' ? 1 : MAX_QUICK_ACTIONS;
    const allowed = Array.isArray(n.quick_actions) ? n.quick_actions : null;
    const actions = (allowed ? allowed.map(id => s.actions.find(a => a.id === id)).filter(Boolean) : s.actions).slice(0, limit);
    const spoken = [name, s.value, s.secondary].filter(Boolean).join(', ');
    const style = styleAttr(appearanceVars(n));
    const compact = variant === 'compact', tip = text => compact && text ? ` title="${esc(text)}"` : '';
    const line = showState && (s.value || s.secondary) ? `<span class="hat-l-line"${tip(s.value)}>${s.value ? `<span class="hat-l-value">${esc(s.value)}</span>` : ''}${s.secondary && variant !== 'compact' ? `<span class="hat-l-secondary">${esc(s.secondary)}</span>` : ''}</span>` : '';
    const main = `<div class="hat-l-main" role="button" tabindex="0" data-hat-open data-hat-name="${esc(dialogName)}" aria-label="${esc(spoken || name || icon)}">`
      + (showIcon ? `<span class="hat-l-icon" aria-hidden="true"><ha-icon icon="${esc(icon)}"></ha-icon></span>` : '')
      + `<span class="hat-l-text">${showName && name ? `<span class="hat-l-name" title="${esc(name)}">${esc(name)}</span>` : ''}${line}</span></div>`;
    const summaryRow = variant === 'compact' && showState && s.secondary ? `<div class="hat-l-summary"${tip(s.secondary)}>${esc(s.secondary)}</div>` : '';
    // Compact only: the notice wraps (whole text visible); button and tile keep it in the tool's tooltip.
    const noticeRow = compact && s.notice ? `<p class="hat-l-notice" role="status">${esc(s.notice)}</p>` : '';
    const buttons = actions.length ? `<div class="hat-l-actions">${actions.map(a => `<button type="button" data-hat-action="${esc(a.id)}" aria-label="${esc(a.label)}"${variant === 'button' || compact ? ` title="${esc(a.label)}"` : ''}${a.disabled ? ' disabled' : ''}>${a.icon ? `<ha-icon icon="${esc(a.icon)}" aria-hidden="true"></ha-icon>` : ''}<span class="hat-l-action-label">${esc(a.label)}</span></button>`).join('')}</div>`
      : compact && Array.isArray(n.quick_actions) && n.quick_actions.length ? '<div class="hat-l-actions" data-hat-reserved aria-hidden="true"></div>' : '';
    return `<div class="hat-l" data-variant="${variant}" data-appearance="${esc(APPEARANCES.includes(n.appearance) ? n.appearance : 'card')}" data-state="${s.state}"${style ? ` style="${esc(style)}"` : ''}>${main}${summaryRow}${noticeRow}${buttons}</div>`;
  }
  // The original DB1 tile API: one value, one secondary line, one action.
  function tileMarkup({icon, name, value, secondary, state, actionLabel} = {}, esc) {
    return renderSummary({variant:'tile'}, {icon, name, value, secondary, state, actions:actionLabel ? [{id:'primary', label:actionLabel}] : []}, esc);
  }
  // Calls spec.summary(hass, normalized) and renders it; a throwing summary
  // renders an idle surface instead of breaking the dashboard.
  function renderCardSummary(spec, hass, normalized, esc) {
    let summary;
    try { summary = typeof spec?.summary === 'function' ? spec.summary(hass, normalized) : null; } catch (_) { summary = null; }
    return renderSummary(normalized, summary || {state:'idle'}, esc);
  }

  // ---- editor ---------------------------------------------------------------
  const LABELS = {
    title:['Title', 'Tytuł'], variant:['Card size', 'Rozmiar karty'], appearance_group:['Appearance', 'Wygląd'],
    interactions_group:['Interactions', 'Interakcje'], content_group:['Content', 'Zawartość'],
    appearance:['Style', 'Styl'], accent:['Colour', 'Kolor'], icon:['Icon', 'Ikona'], name:['Name', 'Nazwa'],
    show_icon:['Show icon', 'Pokaż ikonę'], show_name:['Show name', 'Pokaż nazwę'], show_state:['Show state', 'Pokaż stan'],
    show_header:['Show header', 'Pokaż nagłówek'], show_help:['Show help', 'Pokaż pomoc'], show_support:['Show support (administrator)', 'Pokaż wsparcie (administrator)'],
    tap_target:['Tap action', 'Akcja dotknięcia'], hold_action:['Hold action', 'Akcja przytrzymania'], double_tap_action:['Double tap action', 'Akcja podwójnego dotknięcia'],
    tap_entity:['Entity for details', 'Encja do szczegółów'], navigation_path:['Navigation path', 'Ścieżka widoku'],
    tabs:['Visible tabs', 'Widoczne zakładki'], default_tab:['First tab', 'Pierwsza zakładka'], quick_actions:['Quick actions (max 3)', 'Szybkie akcje (maks. 3)'],
  };
  const OPTION_LABELS = {
    button:['Button', 'Przycisk'], tile:['Tile', 'Kafelek'], compact:['Compact', 'Kompaktowa'], full:['Full', 'Pełna'],
    card:['Card', 'Karta'], flat:['Flat (no background)', 'Płaska (bez tła)'], pill:['Pill', 'Pigułka'],
    state:['By state', 'Według stanu'], theme:['Theme colour', 'Kolor motywu'],
    none:['Nothing', 'Nic'], 'more-info':['Entity details', 'Szczegóły encji'], navigate:['Open view', 'Otwórz widok'],
  };
  const OPTION_LABEL_FULL_ACTION = ['Open full card', 'Otwórz pełną kartę'];
  function editorLabels(language = 'en') {
    const i = String(language).startsWith('pl') ? 1 : 0;
    return Object.fromEntries(Object.entries(LABELS).map(([k, v]) => [k, v[i]]));
  }
  // ha-form schema. Pass {config} to hide fields that do not apply (entity
  // only for more-info, path only for navigate); omit it for the full list.
  function editorSchema(spec = {}, options = {}) {
    const s = checkSpec(spec), language = options.language || 'en', i = String(language).startsWith('pl') ? 1 : 0;
    const config = options.config, opt = id => ({value:id, label:OPTION_LABELS[id][i]});
    const action = id => id === 'full' ? {value:'full', label:OPTION_LABEL_FULL_ACTION[i]} : opt(id);
    const select = (ids, make = opt, extra = {}) => ({select:{mode:'dropdown', options:ids.map(make), ...extra}});
    const kinds = config ? ['tap_target', 'hold_action', 'double_tap_action'].map(k => typeof config[k] === 'string' ? config[k] : config[k]?.action) : null;
    const content = [{name:'title', selector:{text:{}}}];
    if (s.tabs.length) {
      const tabOptions = s.tabs.map(id => ({value:id, label:label(spec.tabLabels?.[id] ?? id, language)}));
      const visible = config && Array.isArray(config.tabs) && config.tabs.length ? tabOptions.filter(o => config.tabs.includes(o.value)) : tabOptions;
      content.push({name:'tabs', selector:{select:{multiple:true, mode:'list', options:tabOptions}}}, {name:'default_tab', selector:{select:{mode:'dropdown', options:visible}}});
    }
    for (const [key, scope] of Object.entries(spec.scope || {})) {
      const selector = scope.selector === 'entity' ? {entity:{multiple:!!scope.multiple, ...(scope.domain ? {filter:{domain:scope.domain}} : {})}}
        : scope.selector === 'area' ? {area:{multiple:!!scope.multiple}}
          : scope.selector === 'select' ? {select:{multiple:!!scope.multiple, mode:'dropdown', options:scope.options.map(o => typeof o === 'object' ? {value:o.value, label:label(o.label ?? o.value, language)} : {value:o, label:String(o)})}}
            : {text:{}};
      content.push({name:key, selector});
    }
    if (s.quick.length) content.push({name:'quick_actions', selector:{select:{multiple:true, mode:'list', options:s.quick.map(a => ({value:a.id, label:label(a.label ?? a.id, language)}))}}});
    content.push({name:'show_header', selector:{boolean:{}}}, {name:'show_help', selector:{boolean:{}}}, {name:'show_support', selector:{boolean:{}}});
    const appearance = [
      {name:'appearance', selector:select(APPEARANCES)}, {name:'accent', selector:select(ACCENTS)},
      {name:'icon', selector:{icon:{}}}, {name:'name', selector:{text:{}}},
      {name:'show_icon', selector:{boolean:{}}}, {name:'show_name', selector:{boolean:{}}}, {name:'show_state', selector:{boolean:{}}},
    ];
    const interactions = [
      {name:'tap_target', selector:select(TAP_KINDS, action)},
      {name:'hold_action', selector:select(GESTURE_KINDS, action)},
      {name:'double_tap_action', selector:select(GESTURE_KINDS, action)},
    ];
    if (!kinds || kinds.includes('more-info')) interactions.push({name:'tap_entity', selector:{entity:{}}});
    if (!kinds || kinds.includes('navigate')) interactions.push({name:'navigation_path', selector:{navigation:{}}});
    return [
      {name:'variant', selector:select(s.variants)},
      {name:'content_group', type:'expandable', flatten:true, schema:content},
      {name:'appearance_group', type:'expandable', flatten:true, schema:appearance},
      {name:'interactions_group', type:'expandable', flatten:true, schema:interactions},
    ];
  }
  const fieldNames = schema => schema.flatMap(item => item.type === 'expandable' ? fieldNames(item.schema) : [item.name]);
  // HA getConfigForm() result (HA 2025.2+): {schema, computeLabel, assertConfig}.
  function configForm(spec = {}, options = {}) {
    const labels = editorLabels(options.language);
    return {schema:editorSchema(spec, options), computeLabel:item => labels[item.name] ?? item.name,
      assertConfig:config => { normalizeCardLayoutConfig(config, spec); }};
  }
  // Applies an ha-form value-changed value to the stored config and removes
  // every DB1 key that equals its default, so YAML stays minimal. Keys the
  // form does not own (type, tool options, unknown legacy keys) are kept.
  function mergeEditorValue(config = {}, value = {}, spec = {}) {
    const s = checkSpec(spec), out = {...config}, owned = fieldNames(editorSchema(spec));
    for (const key of owned) {
      if (own(value, key) && value[key] !== undefined && value[key] !== null && value[key] !== '') out[key] = copy(value[key]);
      else delete out[key];
    }
    for (const [key, item] of Object.entries(value)) if (!owned.includes(key) && item !== undefined) out[key] = copy(item);
    // A chosen size wins over legacy compact:true at render time, so compact is kept:
    // clearing the size brings the card back to its earlier layout. Only a pure
    // alias (variant compact on a tool without legacy compact rendering) is dropped.
    if (out.variant === 'compact' && !spec.legacyCompact) delete out.compact;
    for (const key of [...BOOLEANS, 'appearance', 'accent', 'tap_target', 'hold_action', 'double_tap_action']) if (own(out, key) && out[key] === s.defaults[key]) delete out[key];
    const kinds = ['tap_target', 'hold_action', 'double_tap_action'].map(k => typeof out[k] === 'string' ? out[k] : out[k]?.action ?? (k === 'tap_target' ? 'full' : 'none'));
    if (!kinds.includes('more-info')) delete out.tap_entity;
    if (!kinds.includes('navigate')) delete out.navigation_path;
    if (s.tabs.length) {
      const visible = Array.isArray(out.tabs) && out.tabs.length ? out.tabs : s.tabs;
      if (Array.isArray(out.tabs) && (!out.tabs.length || (out.tabs.length === s.tabs.length && out.tabs.every((id, n) => id === s.tabs[n])))) delete out.tabs;
      if (own(out, 'default_tab') && (out.default_tab === defaultTabFor(spec, visible) || !visible.includes(out.default_tab))) delete out.default_tab;
    }
    if (Array.isArray(out.quick_actions)) {
      const fallback = defaultQuickActions(s);
      if (out.quick_actions.length === fallback.length && out.quick_actions.every((id, n) => id === fallback[n])) delete out.quick_actions;
    }
    for (const key of Object.keys(spec.scope || {})) if (Array.isArray(out[key]) && !out[key].length) delete out[key];
    return out;
  }

  // ---- missing entities -----------------------------------------------------
  // Entities named in the card's own YAML: tap_entity and the entity of a
  // more-info tap, hold or double tap. Statistic ids and tool options are the
  // tool's business. Keys are config paths ('tap_entity', 'hold_action.entity').
  const ENTITY_REF_LABEL = {tap_entity:'tap_entity', 'tap_target.entity':'tap_target', 'hold_action.entity':'hold_action', 'double_tap_action.entity':'double_tap_action'};
  function entityRefs(raw) {
    const out = [], c = raw && typeof raw === 'object' ? raw : {};
    const add = (key, id) => { id = typeof id === 'string' ? id.trim() : ''; if (ENTITY_ID.test(id) && !out.some(ref => ref.id === id)) out.push({key, id}); };
    add('tap_entity', c.tap_entity);
    for (const key of ['tap_target', 'hold_action', 'double_tap_action']) if (c[key] && typeof c[key] === 'object' && !Array.isArray(c[key])) add(`${key}.entity`, c[key].entity);
    return out;
  }
  // Nothing is reported before Home Assistant has sent its states.
  function missingEntities(raw, hass) {
    const states = hass?.states;
    if (!states || typeof states !== 'object') return [];
    let loaded = false; for (const _ in states) { loaded = true; break; }
    return loaded ? entityRefs(raw).filter(ref => !own(states, ref.id)) : [];
  }
  // {short, line, long}: short heading, line for a button or tile, long text for
  // the tooltip, the spoken label, Compact's notice and the full card. Each id is
  // followed by the editor's label of its field in the user's language.
  function missingEntityNotice(missing, options = {}) {
    const list = Array.isArray(missing) ? missing.filter(ref => ref && typeof ref.id === 'string') : [];
    const i = String(options.language || 'en').startsWith('pl') ? 1 : 0, t = (en, pl) => i ? pl : en;
    const many = list.length > 1;
    const short = many ? t('Entities not found', 'Nie znaleziono encji') : t('Entity not found', 'Nie znaleziono encji');
    const line = many ? t('Missing entities', 'Brak encji') : t('Missing entity', 'Brak encji');
    const field = key => { const text = LABELS[ENTITY_REF_LABEL[key]]?.[i]; return text ? text.charAt(0).toLocaleLowerCase(i ? 'pl' : 'en') + text.slice(1) : ''; };
    const names = list.map(ref => field(ref.key) ? `${ref.id} (${field(ref.key)})` : ref.id).join(', ');
    const help = options.admin === true
      ? t('Edit this card and choose an existing entity in the visual editor, or correct the entity id in YAML.', 'Edytuj tę kartę i wybierz istniejącą encję w edytorze wizualnym albo popraw identyfikator encji w YAML.')
      : t('Ask an administrator to update this card.', 'Poproś administratora o aktualizację tej karty.');
    return {short, line, long:`${short}: ${names}. ${many ? t('They may have been renamed or removed.', 'Mogły zostać przemianowane lub usunięte.') : t('It may have been renamed or removed.', 'Mogła zostać przemianowana lub usunięta.')} ${help}`};
  }

  // ---- registration -------------------------------------------------------
  // A resource loaded twice (HACS + manual, two dashboards) must not throw.
  function registerCardOnce(win, tag, ctor, customCardEntry) {
    let defined = false, listed = false;
    if (!win.customElements.get(tag)) { win.customElements.define(tag, ctor); defined = true; }
    if (customCardEntry) {
      if (!Array.isArray(win.customCards)) win.customCards = [];
      if (!win.customCards.some(card => card && card.type === customCardEntry.type)) { win.customCards.push({...customCardEntry}); listed = true; }
    }
    return {defined, listed};
  }

  return {
    VERSION:LAYOUT_VERSION, VARIANTS, METRICS, BUTTON_METRICS:copy(BUTTON), GRID:copy(GRID), DIALOG_TAG, DIALOG_REVISION, layoutCss, tileCss:layoutCss,
    normalizeCardLayoutConfig, cardGridOptions, cardSize, estimateRows,
    tapAction, fireTapAction, bindCardActions, fullConfigFor, showTitle, displayNameFor, defineFullCardDialog, openFullCardDialog, tabbableElements, tabTrapTarget, returnTarget,
    appearanceVars, renderSummary, renderCardSummary, tileMarkup,
    editorSchema, editorLabels, configForm, mergeEditorValue, registerCardOnce,
    entityRefs, missingEntities, missingEntityNotice,
  };
}
// HA_CARD_LAYOUT_END


// XSS protection helper
const _asText = (s) => String(s ?? '');
const _escBase = (s) => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const _esc = (s) => _escBase(_asText(s));
// Object.hasOwn is missing in older Safari and companion-app WebViews.
const _hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
// Background refreshes patch only changed segments, so rebinding must replace,
// never stack, a handler on an element that survived the patch.
function _nmOn(el, type, fn) {
  if (!el) return;
  const handlers = el.__nmHandlers || (el.__nmHandlers = {});
  if (handlers[type]) el.removeEventListener(type, handlers[type]);
  handlers[type] = fn;
  el.addEventListener(type, fn);
}
// Inner scroll containers of replaced segments get their offsets back
// synchronously (before paint), matched by id or by tag + class in the segment.
function _nmScrollSnapshot(root) {
  const saved = [];
  if (!root?.querySelectorAll) return saved;
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (!(el.scrollTop > 0 || el.scrollLeft > 0)) continue;
    const seg = el.closest?.('[data-nm-seg]')?.getAttribute('data-nm-seg') || '';
    saved.push({ seg, id: el.id || '', tag: el.tagName, cls: el.getAttribute('class') || '', top: el.scrollTop, left: el.scrollLeft });
  }
  return saved;
}
function _nmRestoreScroll(shadowRoot, saved) {
  for (const item of saved || []) {
    const scope = item.seg ? Array.from(shadowRoot.querySelectorAll('[data-nm-seg]')).find(el => el.getAttribute('data-nm-seg') === item.seg) : null;
    const el = item.id ? shadowRoot.getElementById(item.id)
      : scope ? [scope, ...scope.querySelectorAll('*')].find(c => c.tagName === item.tag && (c.getAttribute('class') || '') === item.cls) : null;
    if (!el) continue;
    if (el.scrollTop !== item.top) el.scrollTop = item.top;
    if (el.scrollLeft !== item.left) el.scrollLeft = item.left;
  }
}
// Mark a segment's single root element so _doRender can patch it in place.
// IPv4 addresses sort numerically per octet (192.168.1.9 before .10); other
// addresses follow as text and devices without an address come last.
function _nmIpKey(ip) {
  const text = typeof ip === 'string' ? ip.trim() : '';
  const octets = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
  if (octets && octets.slice(1).every(n => Number(n) <= 255)) return [0, ...octets.slice(1).map(Number)];
  return text ? [1, text] : [2];
}
function _nmCompareIp(a, b) {
  const x = _nmIpKey(a), y = _nmIpKey(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] === y[i]) continue;
    if (x[i] === undefined) return -1;
    if (y[i] === undefined) return 1;
    return x[i] < y[i] ? -1 : 1;
  }
  return 0;
}
const _nmSeg = (key, html) => html ? html.replace(/^<([a-z][a-z0-9]*)/i, '<$1 data-nm-seg="' + key + '"') : '';
const SUPPORT_DISMISSED_KEY = 'ha-network-map-support-dismissed';
const supportDismissed = () => { try { return localStorage.getItem(SUPPORT_DISMISSED_KEY) === '1'; } catch (_) { return false; } };
const ownDonateFooter = (label, dismissLabel) => `<section class="donate-section" data-source="own-card" style="margin:8px 0 0;padding:4px 0;background:none;border:0;box-shadow:none;min-height:0;display:flex;gap:8px;align-items:center;flex-wrap:wrap;flex-direction:row;justify-content:flex-start;text-align:left"><a href="https://buymeacoffee.com/macsiem" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:var(--secondary-text-color,#64748b);font-weight:400;text-decoration:underline">${_esc(label)}</a><button type="button" class="support-dismiss" aria-label="${_esc(dismissLabel)}" style="margin-left:auto;padding:2px 6px;min-height:0;line-height:1;border:0;background:none;color:var(--secondary-text-color,#64748b);cursor:pointer">×</button></section>`;

/* ===== HA Tools split — inline shared infrastructure ===== */
// Bento Design System CSS (inline copy — keeps tool standalone)
const HA_NETWORK_MAP_BENTO_CSS = `
/* ═══════════════════════════════════════════════
   HA Tools — Bento Design System v2.0 (Premium)
   ═══════════════════════════════════════════════ */


/* keyboard a11y */
:focus-visible { outline: 2px solid var(--bento-primary, #6366f1); outline-offset: 2px; border-radius: 3px; }
:host {
  /* Brand palette — diamond top, gradient-friendly */
  --bento-primary: #6366f1;
  --bento-primary-2: #8b5cf6;
  --bento-primary-3: #ec4899;
  --bento-primary-hover: #4f46e5;
  --bento-primary-light: rgba(99, 102, 241, 0.08);
  --bento-primary-glow: rgba(99, 102, 241, 0.35);
  --bento-success: #10B981;
  --bento-success-light: rgba(16, 185, 129, 0.10);
  --bento-success-border: rgba(16, 185, 129, 0.25);
  --bento-error: #EF4444;
  --bento-error-light: rgba(239, 68, 68, 0.10);
  --bento-error-border: rgba(239, 68, 68, 0.25);
  --bento-warning: #F59E0B;
  --bento-warning-light: rgba(245, 158, 11, 0.10);
  --bento-warning-border: rgba(245, 158, 11, 0.25);
  --bento-info: #06b6d4;
  --bento-info-light: rgba(6, 182, 212, 0.10);
  --bento-info-border: rgba(6, 182, 212, 0.25);
  /* Text needs 4.5:1 on the light tints; the fills and borders keep the bright colours. */
  --primary-text: #4f46e5;
  --success-text: #047857;
  --warning-text: #92400e;
  --error-text: #b91c1c;

  /* Theme */
  --bento-bg:     var(--primary-background-color, #fafaf9);
  --bento-bg-2:   var(--card-background-color, #f5f5f4);
  --bento-card:   var(--card-background-color, #ffffff);
  --bento-glass:  rgba(255, 255, 255, 0.7);
  --bento-border: var(--divider-color, #e7e5e4);
  --bento-border-strong: rgba(0, 0, 0, 0.08);
  --bento-text:           var(--primary-text-color,   #0c0a09);
  --bento-text-secondary: var(--secondary-text-color, #57534e);
  --bento-text-muted:     var(--disabled-text-color,  #a8a29e);

  /* Radii */
  --bento-radius-xs: 8px;
  --bento-radius-sm: 12px;
  --bento-radius-md: 18px;
  --bento-radius-lg: 24px;
  --bento-radius-pill: 999px;

  /* Shadows — modern, layered */
  --bento-shadow-sm: 0 1px 2px rgba(0,0,0,0.04), 0 1px 3px rgba(0,0,0,0.02);
  --bento-shadow-md: 0 4px 12px rgba(0,0,0,0.05), 0 2px 6px rgba(0,0,0,0.03);
  --bento-shadow-lg: 0 24px 48px -12px rgba(0,0,0,0.10), 0 12px 24px -8px rgba(0,0,0,0.05);
  --bento-shadow-glow: 0 0 0 1px rgba(99,102,241,0.15), 0 8px 32px -8px rgba(99,102,241,0.25);

  /* Gradients */
  --bento-grad-primary: linear-gradient(135deg, #6366f1, #8b5cf6);
  --bento-grad-rainbow: linear-gradient(135deg, #6366f1 0%, #8b5cf6 50%, #ec4899 100%);
  --bento-grad-success: linear-gradient(135deg, #10b981, #34d399);
  --bento-grad-error:   linear-gradient(135deg, #ef4444, #f87171);
  --bento-grad-warning: linear-gradient(135deg, #f59e0b, #fbbf24);

  /* Motion */
  --bento-trans-fast: 0.15s cubic-bezier(0.4, 0, 0.2, 1);
  --bento-trans:      0.25s cubic-bezier(0.4, 0, 0.2, 1);
  --bento-trans-slow: 0.4s cubic-bezier(0.4, 0, 0.2, 1);

  /* Typography */
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", system-ui, sans-serif;
  font-feature-settings: "cv11" 1, "ss01" 1;
  letter-spacing: -0.01em;
  display: block;
  color: var(--bento-text);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* ── Dark mode ───────────────────────────────── */
:host(.bento-dark) {
    --bento-bg:     var(--primary-background-color, #0a0a0f);
    --bento-bg-2:   var(--card-background-color,    #111119);
    --bento-card:   var(--card-background-color,    #16161f);
    --bento-glass:  rgba(22, 22, 31, 0.7);
    --bento-border: var(--divider-color,            #27272f);
    --bento-border-strong: rgba(255, 255, 255, 0.08);
    --bento-text:           var(--primary-text-color,   #fafaf9);
    --bento-text-secondary: var(--secondary-text-color, #d6d3d1);
    --bento-text-muted:     var(--disabled-text-color,  #78716c);
    --bento-primary:        #818cf8;
    --bento-primary-2:      #a78bfa;
    --bento-primary-3:      #f472b6;
    --bento-primary-light:  rgba(129, 140, 248, 0.12);
    --bento-primary-glow:   rgba(129, 140, 248, 0.45);
    --bento-success: #34d399;
    --bento-success-light:  rgba(52, 211, 153, 0.12);
    --bento-success-border: rgba(52, 211, 153, 0.30);
    --bento-error:   #f87171;
    --bento-error-light:    rgba(248, 113, 113, 0.12);
    --bento-error-border:   rgba(248, 113, 113, 0.30);
    --bento-warning: #fbbf24;
    --bento-warning-light:  rgba(251, 191, 36, 0.12);
    --bento-warning-border: rgba(251, 191, 36, 0.30);
    --bento-info:    #22d3ee;
    --bento-info-light:     rgba(34, 211, 238, 0.12);
    --bento-info-border:    rgba(34, 211, 238, 0.30);
    --primary-text: var(--bento-primary);
    --success-text: var(--bento-success);
    --warning-text: var(--bento-warning);
    --error-text: var(--bento-error);
    --bento-shadow-sm: 0 1px 2px rgba(0,0,0,0.4);
    --bento-shadow-md: 0 4px 12px rgba(0,0,0,0.4), 0 2px 6px rgba(0,0,0,0.2);
    --bento-shadow-lg: 0 24px 48px -12px rgba(0,0,0,0.6), 0 12px 24px -8px rgba(0,0,0,0.3);
    --bento-shadow-glow: 0 0 0 1px rgba(129,140,248,0.2), 0 8px 32px -8px rgba(129,140,248,0.5);
    --bento-grad-primary: linear-gradient(135deg, #818cf8, #a78bfa);
    --bento-grad-rainbow: linear-gradient(135deg, #818cf8, #a78bfa 50%, #f472b6);
    color-scheme: dark !important;
  }
:host(.bento-dark) .card, :host(.bento-dark) .card-container, :host(.bento-dark) .main-card, :host(.bento-dark) .panel-card {
    background: var(--bento-card) !important; color: var(--bento-text) !important; border-color: var(--bento-border) !important;
  }
:host(.bento-dark) input, :host(.bento-dark) select, :host(.bento-dark) textarea { background: var(--bento-bg-2); color: var(--bento-text); border-color: var(--bento-border); }
:host(.bento-dark) table th { background: var(--bento-bg-2); color: var(--bento-text-secondary); border-color: var(--bento-border); }
:host(.bento-dark) table td { color: var(--bento-text); border-color: var(--bento-border); }
:host(.bento-dark) pre, :host(.bento-dark) code { background: #1e1e2e !important; color: #e2e8f0 !important; }

/* ── Reset & motion preferences ──────────────── */
* { box-sizing: border-box; }
@media (prefers-reduced-motion: reduce) { * { animation-duration: 0s !important; transition-duration: 0s !important; } }

/* ── Main Card Wrapper ───────────────────────── */
.card {
  background: var(--bento-card);
  border: 1px solid var(--bento-border);
  border-radius: var(--bento-radius-md);
  box-shadow: var(--bento-shadow-md);
  color: var(--bento-text);
  font-family: "Inter", -apple-system, BlinkMacSystemFont, sans-serif;
  position: relative;
  transition: box-shadow var(--bento-trans), border-color var(--bento-trans);
}

/* ── Header ──────────────────────────────────── */
.header {
  padding: 20px 24px 0;
  display: flex; align-items: center; gap: 12px;
}
.header-icon { font-size: 24px; }
.header-title {
  font-size: 18px; font-weight: 700; letter-spacing: -0.02em;
  color: var(--bento-text);
}
.header-badge {
  margin-left: auto;
  background: var(--bento-grad-primary); color: #fff;
  font-size: 11px; padding: 4px 10px; border-radius: var(--bento-radius-pill);
  font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;
  box-shadow: 0 4px 14px -2px var(--bento-primary-glow);
}
.content { padding: 20px 24px 24px; }

/* ── Tabs (modern pill style) ────────────────── */
.tabs, .tab-bar, .tab-nav, .tab-header {
  display: flex !important; gap: 4px !important;
  padding: 4px !important;
  background: var(--bento-bg-2) !important;
  border-radius: var(--bento-radius-pill) !important;
  margin-bottom: 20px !important;
  overflow: visible !important;
  -webkit-overflow-scrolling: touch !important;
  flex-wrap: wrap !important; border-bottom: 0 !important;
  width: 100%; max-width: 100%; box-sizing: border-box;
}
.tab, .tab-btn, .tab-button, .dtab {
  padding: 8px 16px !important;
  border: none !important; background: transparent !important; cursor: pointer !important;
  font-size: 13px !important; font-weight: 600 !important;
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif !important;
  color: var(--bento-text-secondary) !important;
  border-radius: var(--bento-radius-pill) !important;
  margin-bottom: 0 !important;
  transition: all var(--bento-trans) !important;
  white-space: nowrap !important; flex: 1 1 auto !important; text-align: center !important; min-height: 40px !important;
  letter-spacing: -0.005em !important;
}
.tab:hover, .tab-btn:hover, .tab-button:hover, .dtab:hover {
  color: var(--bento-text) !important;
  background: var(--bento-card) !important;
}
.tab.active, .tab-btn.active, .tab-button.active, .dtab.active {
  background: var(--bento-card) !important;
  color: var(--primary-text) !important;
  box-shadow: var(--bento-shadow-sm) !important;
  font-weight: 700 !important;
}
.tab-content { display: block; }
.tab-content.active { animation: bentoFadeIn 0.35s cubic-bezier(0.4, 0, 0.2, 1); }
@keyframes bentoFadeIn {
  from { opacity: 0; transform: translateY(8px); }
  to   { opacity: 1; transform: translateY(0); }
}

/* ── Stat / KPI cards (premium) ──────────────── */
.stat-card, .stat-item, .metric-card, .kpi-card {
  background: var(--bento-bg-2) !important;
  border: 1px solid var(--bento-border) !important;
  border-radius: var(--bento-radius-sm) !important;
  padding: 18px !important;
  text-align: left !important;
  transition: transform var(--bento-trans), box-shadow var(--bento-trans), border-color var(--bento-trans);
  position: relative; overflow: hidden;
}
.stat-card::before, .metric-card::before, .kpi-card::before {
  content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px;
  background: var(--bento-grad-primary);
  opacity: 0; transition: opacity var(--bento-trans);
}
.stat-card:hover, .stat-item:hover, .metric-card:hover, .kpi-card:hover {
  transform: translateY(-2px); box-shadow: var(--bento-shadow-lg); border-color: var(--bento-primary-light);
}
.stat-card:hover::before, .metric-card:hover::before, .kpi-card:hover::before { opacity: 1; }
.stat-icon { font-size: 22px; margin-bottom: 6px; opacity: 0.85; }
.stat-value, .stat-val, .metric-value, .kpi-val {
  font-size: 26px; font-weight: 800; line-height: 1.1;
  letter-spacing: -0.02em; color: var(--bento-text);
  font-feature-settings: "tnum" 1;
}
.stat-label, .stat-lbl, .metric-label, .kpi-lbl {
  font-size: 11px; color: var(--bento-text-secondary);
  margin-top: 4px; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600;
}
.stat-num {
  font-size: 24px; font-weight: 800; color: var(--bento-primary);
  font-feature-settings: "tnum" 1; letter-spacing: -0.02em;
}
.stat-sub { font-size: 12px; color: var(--bento-text-muted); font-weight: 500; }

/* ── Overview grid ───────────────────────────── */
.overview-grid, .stats-grid, .summary-grid, .stat-cards, .kpi-grid, .metrics-grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 12px; margin-bottom: 20px;
}

/* ── Section headers ─────────────────────────── */
.section-header, .section-title {
  display: flex; align-items: center; justify-content: space-between;
  position: relative; padding-left: 12px;
  font-size: 12px; font-weight: 700; color: var(--bento-text-secondary);
  text-transform: uppercase; letter-spacing: 0.08em;
  margin: 16px 0 10px;
}
.section-header::before, .section-title::before {
  content: ""; width: 4px; height: 4px; border-radius: 50%; background: var(--bento-primary);
  position: absolute; left: 0; top: 50%; transform: translateY(-50%); flex-shrink: 0;
}

/* ── Loading / Empty / Info ──────────────────── */
.loading-bar {
  height: 3px; border-radius: var(--bento-radius-pill);
  background: linear-gradient(90deg, var(--bento-primary), var(--bento-primary-2), transparent);
  background-size: 200% 100%;
  animation: bentoLoad 1.5s linear infinite; margin-bottom: 12px;
}
@keyframes bentoLoad { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

.empty-state, .no-data, .no-results {
  text-align: center; color: var(--bento-text-secondary);
  padding: 40px 20px; font-size: 14px;
  background: var(--bento-bg-2); border-radius: var(--bento-radius-md);
  border: 1px dashed var(--bento-border);
}
.info-note, .tip-box {
  font-size: 13px; color: var(--bento-text-secondary);
  background: var(--bento-primary-light);
  border-radius: var(--bento-radius-sm); padding: 12px 14px;
  border-left: 3px solid var(--bento-primary); margin-top: 12px;
  line-height: 1.55;
}
.last-updated {
  font-size: 11px; color: var(--bento-text-muted);
  text-align: right; margin-top: 12px; font-feature-settings: "tnum" 1;
}

/* ── Buttons (premium) ───────────────────────── */
.refresh-btn {
  background: var(--bento-bg-2); border: 1px solid var(--bento-border);
  border-radius: var(--bento-radius-pill); padding: 6px 14px;
  font-size: 12px; color: var(--bento-text-secondary);
  cursor: pointer; font-weight: 600; transition: all var(--bento-trans);
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif;
}
.refresh-btn:hover {
  background: var(--bento-card); color: var(--bento-primary);
  border-color: var(--bento-primary); transform: translateY(-1px);
  box-shadow: var(--bento-shadow-sm);
}
.toggle-btn, .action-btn {
  background: var(--bento-grad-primary); border: none;
  border-radius: var(--bento-radius-xs); padding: 8px 16px;
  font-size: 13px; color: #fff; cursor: pointer; font-weight: 600;
  transition: all var(--bento-trans); font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif;
  letter-spacing: -0.005em;
  box-shadow: 0 4px 12px -2px var(--bento-primary-glow);
}
.toggle-btn:hover, .action-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 8px 20px -4px var(--bento-primary-glow);
}
.send-btn, .btn-primary {
  width: 100%;
  background: var(--bento-grad-primary); color: #fff;
  border: none; border-radius: var(--bento-radius-sm);
  padding: 12px 20px; font-size: 14px; font-weight: 700;
  cursor: pointer; font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif;
  letter-spacing: -0.01em;
  transition: all var(--bento-trans);
  box-shadow: 0 4px 14px -2px var(--bento-primary-glow);
}
.send-btn:hover, .btn-primary:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 28px -6px var(--bento-primary-glow);
}
.send-btn:active, .btn-primary:active { transform: translateY(0); }
.send-btn:disabled, .btn-primary:disabled {
  opacity: 0.5; cursor: not-allowed; transform: none; box-shadow: none;
}

/* ── Badges / Status (modern pill) ───────────── */
.badge, .status-badge, .tag, .chip {
  padding: 4px 12px; border-radius: var(--bento-radius-pill);
  font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; gap: 5px;
  letter-spacing: 0.04em; text-transform: uppercase;
  border: 1px solid;
}
.badge-ok, .badge-success { background: var(--bento-success-light); color: var(--bento-success); border-color: var(--bento-success-border); }
.badge-er, .badge-error   { background: var(--bento-error-light);   color: var(--bento-error);   border-color: var(--bento-error-border); }
.badge-warn, .badge-warning { background: var(--bento-warning-light); color: var(--bento-warning); border-color: var(--bento-warning-border); }
.badge-info { background: var(--bento-info-light); color: var(--bento-info); border-color: var(--bento-info-border); }

.count-badge {
  font-size: 11px; font-weight: 700; padding: 3px 10px;
  border-radius: var(--bento-radius-pill); display: inline-flex; align-items: center;
  font-feature-settings: "tnum" 1;
}
.error-badge { background: var(--bento-error-light); color: var(--bento-error); border: 1px solid var(--bento-error-border); }
.warn-badge  { background: var(--bento-warning-light); color: var(--bento-warning); border: 1px solid var(--bento-warning-border); }
.info-badge  { background: var(--bento-primary-light); color: var(--bento-primary); border: 1px solid var(--bento-border); }
.ok-badge    { background: var(--bento-success-light); color: var(--bento-success); border: 1px solid var(--bento-success-border); }

/* ── Tables (modern) ─────────────────────────── */
table { width: 100%; border-collapse: separate; border-spacing: 0; }
th {
  background: var(--bento-bg-2); color: var(--bento-text-secondary);
  font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;
  padding: 12px 16px; text-align: left;
  border-bottom: 1px solid var(--bento-border);
}
th:first-child { border-top-left-radius: var(--bento-radius-sm); }
th:last-child  { border-top-right-radius: var(--bento-radius-sm); }
td {
  padding: 14px 16px; border-bottom: 1px solid var(--bento-border);
  color: var(--bento-text); font-size: 13px;
}
tr { transition: background var(--bento-trans-fast); }
tr:hover td { background: var(--bento-primary-light); }
tr:last-child td { border-bottom: 0; }

/* ── Forms / Inputs ──────────────────────────── */
input, select, textarea {
  padding: 10px 14px; border: 1.5px solid var(--bento-border);
  border-radius: var(--bento-radius-xs);
  background: var(--bento-card); color: var(--bento-text);
  font-size: 14px; font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif;
  transition: all var(--bento-trans); outline: none;
  letter-spacing: -0.005em;
}
input:focus, select:focus, textarea:focus {
  border-color: var(--bento-primary);
  box-shadow: 0 0 0 4px var(--bento-primary-light);
}
input::placeholder, textarea::placeholder { color: var(--bento-text-secondary); }

/* ── Code blocks ─────────────────────────────── */
code {
  background: var(--bento-bg-2); padding: 2px 6px;
  border-radius: 4px; font-size: 12px;
  font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, monospace;
  border: 1px solid var(--bento-border);
}
pre {
  background: #1e1e2e; color: #e2e8f0;
  padding: 16px; border-radius: var(--bento-radius-sm);
  font-size: 12.5px; overflow-x: auto; line-height: 1.65;
  white-space: pre-wrap; word-break: break-word;
  font-family: "JetBrains Mono", ui-monospace, monospace;
  box-shadow: var(--bento-shadow-md);
}

/* ── Grid layouts ────────────────────────────── */
.schedule-grid, .send-grid {
  display: grid; grid-template-columns: 1fr 1fr; gap: 12px;
}
.schedule-card, .send-card, .info-card {
  background: var(--bento-bg-2); border: 1px solid var(--bento-border);
  border-radius: var(--bento-radius-sm); padding: 16px;
  transition: all var(--bento-trans);
}
.schedule-card:hover, .send-card:hover, .info-card:hover {
  border-color: var(--bento-primary-light); transform: translateY(-1px);
  box-shadow: var(--bento-shadow-md);
}

/* ── Log entries ─────────────────────────────── */
.log-entry {
  display: flex; flex-wrap: wrap; align-items: flex-start;
  gap: 4px 8px; padding: 10px 12px;
  border-radius: var(--bento-radius-sm); margin-bottom: 6px;
  font-size: 12.5px; min-width: 0; overflow: hidden;
  border: 1px solid transparent; transition: all var(--bento-trans-fast);
}
.error-entry { background: var(--bento-error-light); border-color: var(--bento-error-border); }
.warn-entry  { background: var(--bento-warning-light); border-color: var(--bento-warning-border); }
.log-time { color: var(--bento-text-muted); font-feature-settings: "tnum" 1; flex-shrink: 0; font-family: "JetBrains Mono", monospace; }
.log-domain {
  font-weight: 700; flex-shrink: 1; min-width: 0; max-width: 100%;
  overflow: hidden; text-overflow: ellipsis; word-break: break-all;
}
.error-domain { color: var(--bento-error); }
.warn-domain  { color: var(--bento-warning); }
.log-msg {
  color: var(--bento-text-secondary); flex-basis: 100%;
  overflow-wrap: break-word;
  white-space: pre-wrap; min-width: 0; line-height: 1.55;
}

/* ── Send status ─────────────────────────────── */
.send-status {
  padding: 12px 16px; border-radius: var(--bento-radius-sm);
  margin-top: 14px; font-size: 13px; font-weight: 600;
  text-align: center; letter-spacing: -0.005em;
  border: 1px solid;
}
.send-status.sending { background: var(--bento-primary-light); color: var(--bento-primary); border-color: var(--bento-border); }
.send-status.success { background: var(--bento-success-light); color: var(--bento-success); border-color: var(--bento-success-border); }
.send-status.error   { background: var(--bento-error-light);   color: var(--bento-error);   border-color: var(--bento-error-border); }

/* ── Scrollbar ───────────────────────────────── */
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--bento-border); border-radius: var(--bento-radius-pill); border: 2px solid transparent; background-clip: content-box; }
::-webkit-scrollbar-thumb:hover { background: var(--bento-text-muted); background-clip: content-box; }

/* ── Animations ──────────────────────────────── */
@keyframes bentoSpin  { to { transform: rotate(360deg); } }
@keyframes bentoPulse { 0%,100% { opacity: 1; } 50% { opacity: .5; } }
@keyframes bentoSlideIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
@keyframes bentoStaggerIn { from { opacity: 0; transform: translateY(12px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }

/* Apply stagger to grids of stat-cards */
.stats-grid > *, .overview-grid > *, .summary-grid > * {
  animation: bentoStaggerIn 0.35s cubic-bezier(0.4, 0, 0.2, 1) both;
}
.stats-grid > *:nth-child(1)  { animation-delay: 0.02s; }
.stats-grid > *:nth-child(2)  { animation-delay: 0.06s; }
.stats-grid > *:nth-child(3)  { animation-delay: 0.10s; }
.stats-grid > *:nth-child(4)  { animation-delay: 0.14s; }
.stats-grid > *:nth-child(5)  { animation-delay: 0.18s; }
.stats-grid > *:nth-child(6)  { animation-delay: 0.22s; }

/* ── Mobile — 768 px ─────────────────────────── */
@media (max-width: 768px) {
  .content { padding: 16px; }
  .header { padding: 16px 16px 0; }
  .tabs { gap: 2px !important; padding: 3px !important; }
  .tab, .tab-button, .tab-btn { padding: 6px 12px !important; font-size: 12px !important; }
  .overview-grid, .stats-grid, .summary-grid, .stat-cards, .kpi-grid, .metrics-grid {
    grid-template-columns: repeat(2, 1fr); gap: 10px;
  }
  .stat-value, .stat-val, .kpi-val, .metric-val { font-size: 22px; }
  .stat-label, .stat-lbl, .kpi-lbl, .metric-lbl { font-size: 10px; }
  .send-grid, .schedule-grid { grid-template-columns: 1fr; }
  .log-entry { flex-wrap: wrap; gap: 2px 6px; padding: 8px 10px; }
  .log-domain { max-width: 60%; font-size: 11.5px; }
  .log-msg { flex-basis: 100%; max-width: 100%; font-size: 11.5px; }
  pre { padding: 12px; font-size: 11.5px; }
  h2 { font-size: 18px; }
  h3 { font-size: 15px; }
  table { font-size: 12.5px; }
  th, td { padding: 10px 12px; }
}
@media (max-width: 480px) {
  .tabs { gap: 1px !important; padding: 2px !important; }
  .tab, .tab-button, .tab-btn { padding: 5px 10px !important; font-size: 11px !important; }
  .overview-grid, .stats-grid, .summary-grid { grid-template-columns: 1fr 1fr; }
  .stat-value, .stat-val, .kpi-val { font-size: 18px; }
}
`;
/* ============================================================ */

const FAMILY_NAV='.tabs',FAMILY_ATTR='data-tab',FAMILY_ACTIVE='active';

// Adapted from Config/YAML family15: options come only from current native buttons.
// Observe the actual navigation parent's content box, not the global viewport.
function _rememberFamilyFocus(card) {
  const active = card.shadowRoot?.activeElement;
  const nav = card.shadowRoot?.querySelector(FAMILY_NAV);
  if (active?.id === 'ha-tools-tab-picker') return { picker:true };
  if (nav?.contains(active)) return { tab:active.getAttribute(FAMILY_ATTR) };
  return null;
}
function _disconnectFamilyNavigation(card) {
  card._familyNavObserver?.disconnect();card._familyNavObserver=null;card._familyNavTarget=null;
}
function _bindFamilyNavigation(card, restoreFocus=null) {
  const root=card.shadowRoot, nav=root?.querySelector(FAMILY_NAV);
  if (!nav) { _disconnectFamilyNavigation(card);return; }
  let label=root.querySelector('.ht-tab-picker');
  if (!label) {
    label=card.ownerDocument.createElement('div');label.className='ht-tab-picker';
    const text=card.ownerDocument.createElement('label');text.htmlFor='ha-tools-tab-picker';label.append(text);
    const select=card.ownerDocument.createElement('select');select.id='ha-tools-tab-picker';label.append(select);nav.before(label);
    select.addEventListener('change',()=>{
      const button=Array.from(root.querySelectorAll(FAMILY_NAV+' button['+FAMILY_ATTR+']')).find(item=>item.getAttribute(FAMILY_ATTR)===select.value&&!item.disabled&&!item.hidden);
      if(button)button.click(); // The original handler owns navigation, history and guards.
      _bindFamilyNavigation(card);
    });
  }
  // Write only real changes: this runs on every render, including skipped ones.
  const pickerLabel=card._lang==='pl'?'Zakładka':'Tab';
  if(label.firstElementChild.textContent!==pickerLabel)label.firstElementChild.textContent=pickerLabel;
  const select=label.querySelector('select');
  const buttons=Array.from(nav.querySelectorAll('button['+FAMILY_ATTR+']')).filter(button=>!button.hidden&&!button.disabled);
  const options=Array.from(select.options);
  if(options.length!==buttons.length||buttons.some((button,index)=>options[index]?.value!==button.getAttribute(FAMILY_ATTR))) {
    select.replaceChildren(...buttons.map(button=>{const option=card.ownerDocument.createElement('option');option.value=button.getAttribute(FAMILY_ATTR);return option;}));
  }
  buttons.forEach((button,index)=>{const text=button.getAttribute('aria-label')||button.textContent.trim();if(select.options[index].textContent!==text)select.options[index].textContent=text;});
  const selected=buttons.find(button=>button.classList.contains(FAMILY_ACTIVE));select.value=selected?.getAttribute(FAMILY_ATTR)||'';
  const target=nav.parentElement;
  const applyWidth=width=>{
    const currentNav=root.querySelector(FAMILY_NAV),currentLabel=root.querySelector('.ht-tab-picker');if(!currentNav||!currentLabel)return;
    const input=currentLabel.querySelector('select'),active=root.activeElement;
    const style=getComputedStyle(currentNav);
    const available=width-(parseFloat(style.paddingLeft)||0)-(parseFloat(style.paddingRight)||0)-(parseFloat(style.borderLeftWidth)||0)-(parseFloat(style.borderRightWidth)||0);
    const narrow=available>0&&available<280,fromTab=currentNav.contains(active),fromPicker=active===input;
    if(currentNav.hidden!==narrow)currentNav.hidden=narrow;if(currentLabel.hidden!==!narrow)currentLabel.hidden=!narrow;
    if(narrow&&fromTab)input.focus({preventScroll:true});
    else if(!narrow&&fromPicker)currentNav.querySelector('button.'+FAMILY_ACTIVE)?.focus({preventScroll:true});
  };
  if(card._familyNavTarget!==target) {
    _disconnectFamilyNavigation(card);
    const style=getComputedStyle(target);
    const measured=target.getBoundingClientRect().width-(parseFloat(style.paddingLeft)||0)-(parseFloat(style.paddingRight)||0)-(parseFloat(style.borderLeftWidth)||0)-(parseFloat(style.borderRightWidth)||0);
    if(measured>0)card._familyNavWidth=measured;
    if(typeof ResizeObserver==='function'&&card.isConnected) {
      card._familyNavTarget=target;
      const observer=new ResizeObserver(entries=>{
        if(!card.isConnected||card._familyNavObserver!==observer||card._familyNavTarget!==target)return;
        const entry=entries.find(item=>item.target===target);if(!entry)return;
        card._familyNavWidth=entry.contentRect.width;applyWidth(card._familyNavWidth);
      });
      card._familyNavObserver=observer;
      observer.observe(target);
    }
  }
  // Without ResizeObserver neither control is hidden, so do not transfer its focus.
  if(typeof ResizeObserver!=='function') { if(nav.hidden)nav.hidden=false;if(label.hidden)label.hidden=false; }
  else applyWidth(card._familyNavWidth||900);
  if(restoreFocus) {
    const button=buttons.find(item=>item.getAttribute(FAMILY_ATTR)===restoreFocus.tab)||selected;
    if(nav.hidden||(restoreFocus.picker&&!label.hidden))select.focus({preventScroll:true});else button?.focus({preventScroll:true});
  }
}

// W3: Data Exporter's container-local name/state and labelled record-fields pattern.
// Unlike a CSS-only switch, move the original cells/actions so focus and handlers
// survive a breakpoint. Neither observer nor disclosure reads or rebuilds data.
function _rememberFamilyRecords(card) {
  const root = card.shadowRoot, active = root?.activeElement;
  card._familyRecordOpen ||= new Set();
  root?.querySelectorAll('.ht-device-records > details').forEach(detail => {
    if (detail.open) card._familyRecordOpen.add(detail.dataset.recordKey);
    else card._familyRecordOpen.delete(detail.dataset.recordKey);
  });
  if (active?.dataset.recordSort) return { sort: active.dataset.recordSort };
  const record = active?.closest('[data-record-key]');
  return record ? { key: record.dataset.recordKey, id: active.id || null } : null;
}
function _disconnectFamilyRecords(card) {
  card._familyRecordObserver?.disconnect();
  card._familyRecordObserver = null;
}
function _focusFamilyRecord(card, key, id = null) {
  const mount = card._familyRecordMount;
  const item = mount?.items.find(item => item.key === key);
  if (!item) return false;
  const action = id && card.shadowRoot.getElementById(id);
  if (mount.narrow) {
    if (action && item.detail.contains(action)) {
      item.detail.open = true; card._familyRecordOpen.add(key);
      action.focus({ preventScroll: true });
    } else item.summary.focus({ preventScroll: true });
  } else {
    const target = action || item.row.querySelector('button,a[href],input,select');
    if (target) target.focus({ preventScroll: true });
    else { item.row.tabIndex = -1; item.row.focus({ preventScroll: true }); }
  }
  return true;
}
function _bindFamilyRecords(card, restoreFocus = null) {
  const root = card.shadowRoot, table = root?.querySelector('table[data-device-records]');
  if (!table) { _disconnectFamilyRecords(card); card._familyRecordMount = null; return; }
  let mount = card._familyRecordMount;
  if (mount?.table !== table) {
    _disconnectFamilyRecords(card);
    card._familyRecordOpen ||= new Set();
    const doc = card.ownerDocument, wide = table.parentElement;
    const layout = doc.createElement('div'); layout.className = 'ht-device-layout';
    const sorts = doc.createElement('div'); sorts.className = 'ht-record-sorts'; sorts.hidden = true;
    sorts.setAttribute('role', 'group'); sorts.setAttribute('aria-label', card._lang === 'pl' ? 'Sortowanie urządzeń' : 'Device order');
    const list = doc.createElement('div'); list.className = 'ht-device-records'; list.hidden = true;
    wide.before(layout); layout.append(wide, sorts, list);
    const headers = Array.from(table.tHead.rows[0].cells);
    const sortItems = headers.flatMap((header, index) => Array.from(header.querySelectorAll('button'), button => {
      button.dataset.recordSort = String(index);
      // Sorting is still owned by the existing header handler in both tools.
      button.addEventListener('click', () => { if (!header.contains(button)) header.click(); });
      return { header, button, label: button.getAttribute('aria-label') };
    }));
    const items = Array.from(table.tBodies[0].rows, row => {
      const key = row.dataset.recordKey;
      const detail = doc.createElement('details'); detail.dataset.recordKey = key;
      const summary = doc.createElement('summary');
      const name = doc.createElement('strong'); name.textContent = row.dataset.recordName;
      const state = doc.createElement('span'); state.textContent = row.dataset.recordState;
      summary.append(name, state); detail.append(summary);
      const fields = doc.createElement('dl'); fields.className = 'record-fields'; detail.append(fields);
      const cells = Array.from(row.cells, (cell, index) => {
        const label = doc.createElement('dt'); label.textContent = headers[index].textContent.trim();
        const value = doc.createElement('dd'); fields.append(label, value);
        return { cell, value, nodes: Array.from(cell.childNodes) };
      });
      // Network's existing row selection handler remains the sole action owner.
      row.querySelectorAll('.device-detail-button').forEach(button => {
        button.addEventListener('click', () => { if (!row.contains(button)) row.click(); });
      });
      detail.open = card._familyRecordOpen.has(key);
      // 5.4.3 (NM-O2): opening a record by hand (pointer, Enter or Space on the
      // summary) also opens the device actions, as one click on a wide row does.
      // Programmatic opening (restored state, focus return) does not.
      let openedByHand = false;
      summary.addEventListener('click', () => { openedByHand = !detail.open; });
      detail.addEventListener('toggle', () => {
        if (!detail.isConnected) return;
        if (detail.open) card._familyRecordOpen.add(key); else card._familyRecordOpen.delete(key);
        const select = openedByHand && detail.open;
        openedByHand = false;
        if (select && card._familyRecordMount?.narrow) row.click();
      });
      list.append(detail);
      return { key, row, detail, summary, cells };
    });
    mount = { table, layout, wide, sorts, list, sortItems, items, narrow: false };
    card._familyRecordMount = mount;
  }
  const applyWidth = width => {
    if (!Number.isFinite(width) || width <= 0) return;
    const narrow = width < 500;
    if (mount.narrow === narrow) return;
    const active = root.activeElement;
    const focusedItem = mount.items.find(item => item.row.contains(active) || item.detail.contains(active));
    const wasSummary = focusedItem?.summary === active || focusedItem?.row === active;
    // Reveal the destination before moving any focused node into it.
    if (narrow) { mount.list.hidden = false; mount.sorts.hidden = false; }
    else mount.wide.hidden = false;
    mount.sortItems.forEach(({ header, button, label }) => {
      (narrow ? mount.sorts : header).append(button);
      const order = header.getAttribute('aria-sort');
      if (narrow && ['ascending', 'descending'].includes(order)) {
        const spokenOrder = card._lang === 'pl' ? (order === 'ascending' ? 'rosnąco' : 'malejąco') : order;
        button.setAttribute('aria-label', (label || button.textContent.trim()) + ': ' + spokenOrder);
      } else if (label === null) button.removeAttribute('aria-label');
      else button.setAttribute('aria-label', label);
    });
    mount.items.forEach(item => item.cells.forEach(({ cell, value, nodes }) => (narrow ? value : cell).append(...nodes)));
    mount.narrow = narrow;
    if (focusedItem) {
      if (wasSummary) _focusFamilyRecord(card, focusedItem.key);
      else if (active) {
        if (narrow) { focusedItem.detail.open = true; card._familyRecordOpen.add(focusedItem.key); }
        active.focus({ preventScroll: true });
      }
    } else if (mount.sortItems.some(item => item.button === active)) active.focus({ preventScroll: true });
    mount.wide.hidden = narrow; mount.list.hidden = !narrow; mount.sorts.hidden = !narrow;
  };
  if (!card._familyRecordObserver && typeof ResizeObserver === 'function' && card.isConnected) {
    const style = getComputedStyle(mount.layout);
    const measured = mount.layout.getBoundingClientRect().width - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0) - (parseFloat(style.borderLeftWidth) || 0) - (parseFloat(style.borderRightWidth) || 0);
    if (measured > 0) card._familyRecordWidth = measured;
    const observer = new ResizeObserver(entries => {
      if (!card.isConnected || card._familyRecordObserver !== observer || card._familyRecordMount !== mount) return;
      const entry = entries.find(item => item.target === mount.layout);
      if (!entry) return;
      card._familyRecordWidth = entry.contentRect.width;
      applyWidth(card._familyRecordWidth);
    });
    card._familyRecordObserver = observer; observer.observe(mount.layout);
  }
  applyWidth(typeof ResizeObserver === 'function' ? card._familyRecordWidth || 900 : 900);
  if (restoreFocus?.sort) mount.sortItems.find(item => item.button.dataset.recordSort === restoreFocus.sort)?.button.focus({ preventScroll: true });
  else if (restoreFocus?.key && !_focusFamilyRecord(card, restoreFocus.key, restoreFocus.id)) {
    root.querySelector('#sI,.search-box')?.focus({ preventScroll: true });
  }
}

const _FAMILY_RECORD_CSS = `
/* Container content width controls only presentation. Wide table cells stay intact. */
 :host,.card {min-width:0;max-width:100%;}
.card.compact .stats-bar {gap:6px;margin-bottom:8px;}
.card.compact .stat-mini {padding:6px;}
.card.compact .toolbar {gap:4px;margin-bottom:6px;}
.card.compact td,.card.compact th {padding:6px 8px;}
.card.compact .ht-device-records > details {padding:4px 0;}
.card.compact .ht-device-records .record-fields {gap:2px;margin:4px;}
.card.compact .pg {margin-top:8px;padding:6px 0;}
.card.compact .tree-group {margin-bottom:4px;}
/* Rendered children are replaced on data updates; keep scroll anchoring on stable ancestors. */
.card {overflow-wrap:break-word;overflow-anchor:none;container:nm-card / inline-size;}
.tw {max-width:100%;}
.ht-device-layout {min-width:0;max-width:100%;}
.ht-device-layout [hidden] {display:none !important;}
.ht-record-sorts {display:flex;flex-wrap:wrap;gap:8px;margin-block:8px;}
.ht-record-sorts button {white-space:normal;overflow-wrap:break-word;padding:8px !important;}
.ht-device-records > details {min-width:0;padding:8px 0;border-bottom:1px solid var(--bento-border);}
.ht-device-records summary {cursor:pointer;min-height:44px;padding:8px;overflow-wrap:break-word;white-space:normal;}
.ht-device-records summary strong,.ht-device-records summary > span {display:block;min-width:0;overflow-wrap:break-word;}
.ht-device-records summary > span {margin-top:4px;}
.ht-device-records .record-fields {display:grid;grid-template-columns:minmax(0,1fr);gap:4px;margin:8px;}
.ht-device-records dt {font-size:12px;color:var(--bento-text-secondary);margin-top:8px;}
.ht-device-records dd {margin:0;min-width:0;white-space:normal;overflow-wrap:break-word;}
.ht-device-records .device-detail-button {white-space:normal;text-align:start;max-width:100%;}
.ht-device-records .dn {white-space:normal;overflow-wrap:break-word;}
`;

const _FAMILY_CONTROL_CSS = `
/* Family15: native touch targets; checkbox indicators remain small inside labels. */
:host button,:host summary,:host a[href],:host [role=button],
:host input:not([type=checkbox]):not([type=radio]),:host select,:host textarea {
  box-sizing:border-box;min-height:44px !important;min-width:44px !important;max-width:100%;flex-shrink:0;
}
:host button,:host summary,:host a[href] { white-space:normal !important;overflow-wrap:break-word; }
:host a[href] { display:inline-flex;align-items:center; }
:host label:has(input[type=checkbox]) { min-height:44px !important;min-width:44px;display:flex;align-items:center;gap:8px;cursor:pointer; }
:host input[type=checkbox] { width:18px !important;height:18px !important;min-width:18px !important;min-height:18px !important;flex:none; }
:host button:focus-visible,:host summary:focus-visible,:host a:focus-visible,:host input:focus-visible,:host select:focus-visible,:host textarea:focus-visible,:host [role=button]:focus-visible {
  outline:3px solid var(--primary-color,#1769aa) !important;outline-offset:2px;
}
.intro-banner { padding-right:64px !important; }
.ht-tab-picker { min-width:0;display:flex;flex-direction:column;gap:6px;padding:8px;margin:0 0 8px; }
.ht-tab-picker select { width:100%;font:inherit;color:var(--primary-text-color,inherit);background:var(--card-background-color,transparent);padding:8px;border:1px solid var(--divider-color,#aaa);border-radius:8px; }
.ht-tab-picker[hidden],.tabs[hidden],.det-tabs[hidden] { display:none !important; }
.tabs,.det-tabs { display:flex;box-sizing:border-box;flex-wrap:wrap !important;overflow:visible !important;min-width:0;max-width:100%; }
:host .tabs button,:host .det-tabs button { min-height:44px !important;min-width:44px !important;white-space:normal !important;overflow-wrap:break-word;flex:1 1 auto; }
`;

// Card sizes (button / tile / compact / full) from the shared layout module.
// No `variant` keeps the 5.3 full card; `compact: true` keeps its 5.3 spacing.
const LAYOUT = createCardLayoutV1();
const NM_TAG = 'ha-network-map';
const NM_DOMAIN = 'ha_network_map';
const NM_TABS = ['devices', 'topology', 'comparison', 'bindings'];
const NM_FULL_GRID = { columns: 12, min_rows: 3, min_columns: 6 };
const NM_LAYOUT = {
  tabs: NM_TABS, defaultTab: 'devices',
  tabLabels: { devices: { en: 'Devices', pl: 'Urządzenia' }, topology: { en: 'Topology', pl: 'Topologia' }, comparison: { en: 'Scan comparison', pl: 'Porównanie skanów' }, bindings: { en: 'Bindings', pl: 'Powiązania' } },
  quickActions: [{ id: 'scan', label: { en: 'Scan now', pl: 'Skanuj teraz' }, default: true }],
  scope: { router_ip: { selector: 'text' } },
  // Keys read before 5.4 never start throwing; their own handling stays in setConfig.
  lenientKeys: ['title', 'compact', 'default_tab', 'show_support', 'router_ip'],
  legacyCompact: { grid: NM_FULL_GRID, cardSize: 8 },
  fullGrid: NM_FULL_GRID, fullCardSize: 8, compactCardSize: 3,
  summary: (hass, config) => nmSummary(hass, config),
};
const NM_SMALL_VARIANTS = ['button', 'tile', 'compact'];
// 5.4.3: how long hiding a device can be undone.
const NM_UNDO_MS = 30000;
// Default entity ids, used only when the frontend entity registry is not available.
const NM_DEFAULT_ENTITIES = {
  devices: 'sensor.network_map_devices', online: 'sensor.network_map_online',
  last_successful_scan: 'sensor.network_map_last_successful_scan',
  new_device: 'binary_sensor.network_map_new_device_detected', scan_in_progress: 'binary_sensor.network_map_scan_in_progress',
};
const nmEntityIndex = new WeakMap();
function nmEntities(hass) {
  const registry = hass?.entities;
  if (!registry || typeof registry !== 'object') return { ...NM_DEFAULT_ENTITIES };
  let index = nmEntityIndex.get(registry);
  if (!index) {
    index = {};
    for (const item of Object.values(registry)) {
      if (!item || item.platform !== NM_DOMAIN || typeof item.entity_id !== 'string') continue;
      if (Object.prototype.hasOwnProperty.call(NM_DEFAULT_ENTITIES, item.translation_key) && !index[item.translation_key]) index[item.translation_key] = item.entity_id;
    }
    nmEntityIndex.set(registry, index);
  }
  return index;
}
const nmCount = state => {
  const value = state && /^\d+$/.test(String(state.state)) ? Number(state.state) : null;
  return Number.isSafeInteger(value) ? value : null;
};
function nmPlural(pl, count, forms) {
  if (!pl) return count === 1 ? forms.one : forms.other;
  const tens = count % 100, ones = count % 10;
  if (count === 1) return forms.one;
  return ones >= 2 && ones <= 4 && !(tens >= 12 && tens <= 14) ? forms.few : forms.many;
}
function nmSince(timestamp, language, now = Date.now()) {
  const time = Date.parse(timestamp);
  if (!Number.isFinite(time)) return '';
  const seconds = Math.round((time - now) / 1000);
  const steps = [['day', 86400], ['hour', 3600], ['minute', 60]];
  try {
    const format = new Intl.RelativeTimeFormat(language, { numeric: 'auto', style: 'short' });
    for (const [unit, size] of steps) if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
    return format.format(0, 'minute');
  } catch (_) { return ''; }
}
// Dates and times follow the Home Assistant profile like HA's own frontend:
// its language, the 12/24-hour setting (12, 24, language default or system)
// and the local or server time zone. A moment that is not today also shows the
// date. `options.timeZone` forces a zone (UTC evidence), `options.seconds` adds
// seconds, `options.withDate` always shows the date.
function nmTimeProfile(hass) {
  const locale = hass?.locale || {};
  const nav = typeof navigator !== 'undefined' ? navigator.language : '';
  let language = String(locale.language || hass?.language || nav || 'en');
  try { new Intl.DateTimeFormat(language); } catch (_) { language = 'en'; }
  let hour12;
  if (locale.time_format === '12') hour12 = true;
  else if (locale.time_format === '24') hour12 = false;
  else {
    const probe = locale.time_format === 'system' ? undefined : language;
    try { hour12 = new Intl.DateTimeFormat(probe, { hour: 'numeric' }).resolvedOptions().hour12 === true; } catch (_) { hour12 = false; }
  }
  const timeZone = locale.time_zone === 'server' && hass?.config?.time_zone ? String(hass.config.time_zone) : undefined;
  return { language, hour12, timeZone };
}
function nmFormatWhen(value, hass, options = {}, now = Date.now()) {
  const date = new Date(typeof value === 'string' ? Date.parse(value) : value);
  if (!Number.isFinite(date.getTime())) return '';
  const profile = nmTimeProfile(hass);
  const timeZone = options.timeZone || profile.timeZone;
  const format = (fields, at) => {
    try { return new Intl.DateTimeFormat(profile.language, { ...fields, timeZone }).format(at); }
    catch (_) { return new Intl.DateTimeFormat(profile.language, fields).format(at); }
  };
  const time = {
    hour: profile.hour12 ? 'numeric' : '2-digit', minute: '2-digit',
    hourCycle: profile.hour12 ? 'h12' : 'h23',
    ...(options.seconds ? { second: '2-digit' } : {})
  };
  const day = { year: 'numeric', month: '2-digit', day: '2-digit' };
  if (!options.withDate && format(day, date) === format(day, new Date(now))) return format(time, date);
  return format({ year: 'numeric', month: 'short', day: 'numeric', ...time }, date);
}
// One summary for the button, tile and compact sizes, read only from the
// integration's own entities (every user, no administrator WebSocket calls).
// `local` carries this card's own scan request state.
function nmSummary(hass, config = {}, local = {}) {
  const language = String(hass?.language || hass?.locale?.language || 'en');
  const pl = language.startsWith('pl');
  const title = typeof config?.title === 'number' ? String(config.title) : typeof config?.title === 'string' ? config.title.trim() : '';
  const name = title || (pl ? 'Mapa sieci' : 'Network Map');
  const ids = nmEntities(hass), states = hass?.states || {};
  const state = key => ids[key] ? states[ids[key]] : undefined;
  const admin = hass?.user?.is_admin === true && hass.user.is_active !== false;
  const scanning = state('scan_in_progress')?.state === 'on' || local.pending === true;
  const actions = admin ? [{ id: 'scan', label: pl ? 'Skanuj teraz' : 'Scan now', icon: 'mdi:lan-connect', disabled: scanning }] : [];
  const main = ['devices', 'online'].map(state), gone = item => !item || item.state === 'unavailable';
  // 5.4.4: both main entities unavailable means the integration is not loaded,
  // not that a scan is missing; a scan request could not work either. `unknown`
  // still means no scan yet, and one unavailable entity is not an outage.
  if (local.notLoaded || (main.some(Boolean) && main.every(gone))) {
    return { icon: 'mdi:lan-disconnect', name, value: pl ? 'Niedostępna' : 'Unavailable', secondary: pl ? 'Mapa sieci nie jest załadowana' : 'Network Map is not loaded', state: 'error', actions: [] };
  }
  if (!main.some(Boolean)) {
    return { icon: 'mdi:lan-disconnect', name, value: pl ? 'Niedostępna' : 'Unavailable', secondary: pl ? 'Integracja Network Map nie odpowiada' : 'Network Map integration is not available', state: 'error', actions: [] };
  }
  const total = nmCount(state('devices')), online = nmCount(state('online'));
  const newDevice = state('new_device');
  const newCount = newDevice?.state === 'on' ? Math.max(1, Number.isSafeInteger(newDevice.attributes?.new_devices) ? newDevice.attributes.new_devices : 1) : 0;
  const unidentified = Number.isSafeInteger(newDevice?.attributes?.unidentified_devices) ? newDevice.attributes.unidentified_devices : 0;
  const since = nmSince(state('last_successful_scan')?.state, language);
  // 5.4.3: the problem Repairs reports (the attribute comes from the same
  // issue registry). A recent scan time must not read as a healthy scan.
  const issueKey = state('last_successful_scan')?.attributes?.scan_issue;
  const issue = issueKey === 'no_network' ? (pl ? 'Nie można skanować: brak trasy do sieci' : 'Cannot scan: no route to your network')
    : issueKey === 'scan_blocked' ? (pl ? 'Nie można skanować: połączenia są blokowane' : 'Cannot scan: connections are blocked') : '';
  const parts = [];
  if (local.error) parts.push(pl ? 'Skanowanie nie powiodło się' : 'Scan failed');
  if (issue && !scanning) parts.push(issue);
  if (newCount) parts.push(`${newCount} ${nmPlural(pl, newCount, pl ? { one: 'nowe', few: 'nowe', many: 'nowych' } : { one: 'new', other: 'new' })}`);
  if (unidentified) parts.push(`${unidentified} ${nmPlural(pl, unidentified, pl ? { one: 'nieznane', few: 'nieznane', many: 'nieznanych' } : { one: 'unknown', other: 'unknown' })}`);
  const noScan = online === null && total === null
    || (online === null && !gone(main[1])) || (total === null && !gone(main[0]));
  let value;
  if (scanning) value = pl ? 'Skanowanie…' : 'Scanning…';
  else if (noScan) value = pl ? 'Brak skanu' : 'Not scanned yet';
  else if (online === null) value = pl ? `${total} ${nmPlural(true, total, { one: 'urządzenie', few: 'urządzenia', many: 'urządzeń' })}` : `${total} ${total === 1 ? 'device' : 'devices'}`;
  else value = pl ? `${online} ${nmPlural(true, online, { one: 'urządzenie', few: 'urządzenia', many: 'urządzeń' })} online` : `${online} ${online === 1 ? 'device' : 'devices'} online`;
  // 5.4.3: an unknown count says why and what to do, not only "Not scanned yet".
  if (!parts.length && !scanning && noScan) {
    parts.push(admin ? (pl ? 'Uruchom skanowanie, aby zobaczyć urządzenia' : 'Run a scan to see your devices') : (pl ? 'Skanowanie może uruchomić administrator' : 'An administrator can run a scan'));
  }
  if (!parts.length) {
    if (!scanning && total !== null && online !== null && total !== online) parts.push(pl ? `${total} łącznie` : `${total} total`);
    if (since) parts.push(pl ? `skan ${since}` : `scanned ${since}`);
  }
  const warn = newCount > 0 || unidentified > 0 || (!!issue && !scanning);
  return { icon: issue && !scanning ? 'mdi:lan-disconnect' : warn ? 'mdi:lan-pending' : scanning ? 'mdi:radar' : 'mdi:lan', name, value, secondary: parts.join(' · '),
    state: local.error ? 'error' : warn ? 'warn' : noScan ? 'idle' : 'ok', actions };
}
// Consumer styles for the small sizes. The warn and error tint comes from the card layout module.
const NM_SMALL_CSS = `:host{display:block;block-size:100%;font-family:var(--ha-font-family-body,var(--paper-font-body1_-_font-family,inherit))}
[data-nm-small]{block-size:100%}
@container (min-width:300px){.hat-l[data-variant=button] .hat-l-actions button[data-nm-short]{inline-size:auto;block-size:30px;min-inline-size:44px;padding:0 10px;gap:4px;border-radius:var(--ha-tools-action-radius,999px);font-size:12px;font-weight:600;--mdc-icon-size:16px}.hat-l[data-variant=button] .hat-l-actions button[data-nm-short]::after{content:attr(data-nm-short)}}`;
// Short text for the pill sub-button of a wide button; the full label stays the accessible name.
const NM_SHORT_LABELS = { scan: { en: 'Scan', pl: 'Skanuj' } };
const _nmEscAttr = s => _esc(s).replace(/'/g, '&#39;');
const nmShortLabels = (html, pl) => html.replace(/ data-hat-action="([a-z0-9_]+)"/g, (match, id) => NM_SHORT_LABELS[id] ? `${match} data-nm-short="${_esc(NM_SHORT_LABELS[id][pl ? 'pl' : 'en'])}"` : match);

// HA_PANEL_TOOLBAR_START
// HA Tools panel toolbar 1.0.0: self-contained, no dependencies; copy as is.
// A sidebar panel registered with panel_custom (embed_iframe: false) receives
// hass, narrow and panel from Home Assistant but no header of its own. On a
// phone (narrow) or with the sidebar hidden, Home Assistant's own panels show
// a toolbar with ha-menu-button and the title; this adds the same toolbar and
// leaves the wide layout untouched. Usage in the panel element:
//   this._toolbar = createPanelToolbar();
//   set panel(v) / set narrow(v) / set hass(v): store the value, then sync;
//   after every render that replaces the shadow root's content: sync again.
//   sync: this._toolbar.sync(this.shadowRoot, { hass, narrow, panel, title })
// Cards (no panel property) never get a toolbar.
const createPanelToolbar = () => {
  const CSS = '.hat-panel-toolbar{display:flex;align-items:center;box-sizing:border-box;' +
    'height:calc(var(--header-height,56px) + var(--safe-area-inset-top,0px));padding:var(--safe-area-inset-top,0px) 12px 0;' +
    'position:sticky;top:0;z-index:4;font-size:20px;font-weight:400;' +
    'background:var(--app-header-background-color,var(--primary-color));color:var(--app-header-text-color,var(--text-primary-color,#fff));' +
    'border-bottom:var(--app-header-border-bottom,none)}' +
    '.hat-panel-toolbar .hat-panel-title{margin-inline-start:24px;flex:1;min-width:0;line-height:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}';
  let bar = null, menu = null, heading = null;
  return {
    sync(root, { hass, narrow, panel, title } = {}) {
      const wanted = !!root && !!panel && !!hass && (narrow === true || hass.dockedSidebar === 'always_hidden');
      if (!wanted) { if (bar?.parentNode) bar.remove(); return false; }
      if (!bar) {
        const doc = root.ownerDocument || document;
        bar = doc.createElement('div');
        bar.className = 'hat-panel-toolbar';
        const style = doc.createElement('style');
        style.textContent = CSS;
        menu = doc.createElement('ha-menu-button');
        heading = doc.createElement('div');
        heading.className = 'hat-panel-title';
        bar.append(style, menu, heading);
      }
      menu.hass = hass;
      menu.narrow = narrow === true;
      const text = String(title || panel.title || '');
      if (heading.textContent !== text) heading.textContent = text;
      if (root.firstChild !== bar) root.prepend(bar);
      return true;
    },
  };
};
// HA_PANEL_TOOLBAR_END

class HaNetworkMap extends HTMLElement {
  constructor() {
    super();
    this._toolId = this.tagName.toLowerCase().replace('ha-', '');
    this._lang = (navigator.language || '').startsWith('pl') ? 'pl' : 'en';
    this.attachShadow({ mode: 'open' });
    this._hass = null;
    this._comparisonEpoch = 0;
    this._comparisonHistoryContext = null;
    this._comparisonRequest = null;
    this._comparisonWire = null;
    this._comparisonConnection = null;
    this._comparisonListenersBound = false;
    this._comparisonConnectionReady = false;
    this._comparisonBrowserOnline = navigator.onLine !== false;
    this._comparisonReady = () => { this._comparisonConnectionReady=this._hass?.connection?.connected === true;this._comparisonBoundary('context_changed'); };
    this._comparisonDisconnected = () => { this._comparisonConnectionReady=false;this._comparisonBoundary('connection'); };
    this._comparison = { history: [], historyLoaded: false, data: null, state: 'not_checked', error: '', before: '', after: '', page: 1, detail: null };
    this._comparisonConnectivity = event => {
      this._comparisonBrowserOnline = event.type === 'online';
      this._comparisonBoundary(this._comparisonBrowserOnline ? 'context_changed' : 'offline');
    };
    this.activeTab = 'devices';
    this._title = 'Network Map';
    this._routerIp = '';
    this.config = {};

    // Data
    this.devices = [];
    this.filteredDevices = [];
    this._bindings = {}; // ip/name → entity_id
    this._subnets = []; // list of subnet prefixes to scan
    this._scanResults = {}; // ip → true/false (reachable)
    this._scanInProgress = false;
    this._scanProgress = { current: 0, total: 0 };
    this._lastScanTime = null;
    this._serverScanAt = null; // last completed server scan (any user/browser), ms
    // 5.4.3: announced new devices not checked yet (administrators only).
    this._newDevices = [];
    this._newDevicesChecked = false;
    this._ackInFlight = false;
    this._listError = false;
    this._scanError = null;
    this._scanAction = { state: 'not_checked', reason: null };
    this._deviceRegistry = [];
    this._includeNonNetwork = false;
    this._addressFilter = 'all';
    this._devicePrefs = {};
    this._readEpoch = 0;
    this._readRequest = null;
    this._lastReadAt = null;
    this._refreshTimer = null;
    this._readDirty = false;
    this._dataSession = null;
    this._registryEpoch = 0;
    this._registryUnsubs = [];
    this._disconnected = false;

    // UI State
    this.searchQuery = '';
    this._catFilter = null;
    this.sortBy = 'name';
    this.sortDesc = false;
    this._pageSize = 20;
    this._currentPage = 1;
    this.selectedDevice = null;
    this._suggestedBindings = [];

    // Rendering
    this._lastHtml = '';
    this._lastRenderTime = 0;
    this._renderScheduled = false;
    this._firstHassRender = false;
  }

  static get _translations() {
    return {
      en: {
        supportLabel: 'Optional support for HA Tools', supportDismiss: 'Dismiss support link',
        // Tabs
        comparisonTab: 'Scan comparison', comparisonAdmin: 'An administrator can view private saved scan history.', comparisonRead: 'Read saved scans', comparisonLoading: 'Reading saved scans…', comparisonBefore: 'Earlier scan', comparisonAfter: 'Current saved scan', comparisonSource: 'Source', comparisonMethod: 'Method', comparisonScope: 'Configured scope', comparisonCoverage: 'Coverage', comparisonCounts: 'Targets / completed / discovered / eligible', comparisonSkipped: 'Skipped', comparisonUnknown: 'Identity unknown', comparisonNoData: 'Two completed saved scans are needed. Opening this view does not start a scan.', comparisonAbsence: 'Not in this scan does not mean offline. TCP no-response can mean timeout or filtering.', comparisonReasons: 'Limitations', comparisonNew: 'New in scan', comparisonMissing: 'Not in this scan', comparisonIp: 'IP changed', comparisonSame: 'Same IP', comparisonUnknownRow: 'Unknown', comparisonFull: 'Full', comparisonPartial: 'Partial', comparisonOldIp: 'Earlier IP', comparisonNewIp: 'Current IP', comparisonTCP: 'TCP response / open ports', comparisonIdentity: 'Stable identity', comparisonDetails: 'Scan record details', comparisonStatus: 'History status', devicesTab: 'Devices', topologyTab: 'Topology', subnetsTab: 'Subnets', bindingsTab: 'Bindings',
        // Devices tab
        searchPlaceholder: 'Search devices...', allCategories: 'All', filterCategory: 'Filter:',
        deviceName: 'Device Name', ipAddress: 'IP Address', macAddress: 'MAC', manufacturer: 'Manufacturer',
        reachable: 'Reachable', haEntity: 'HA Entity', totalDevices: 'Total', reachableCount: 'Reachable',
        unreachableCount: 'Unreachable', boundCount: 'Bound to HA',
        noDevicesFound: 'No matching devices in Home Assistant. Check the filters or add a device with a MAC/IP address.',
        scanningNetwork: 'Scanning network...', scanProgress: 'Progress',
        scanAdminRequired: 'Only an administrator can start a network scan.',
        // Topology tab
        networkTopology: 'Network Topology', router: 'Router', gateway: 'Gateway',
        // Subnets tab
        currentSubnets: 'Current Subnets', addSubnetLabel: 'Add subnet (e.g., 192.168.1)', rescanAll: 'Scan All',
        rescan: 'Rescan', remove: 'Remove', defaultSubnet: 'Default (auto-detected)',
        // Bindings tab
        deviceBindings: 'Device Bindings', suggestedBindings: 'Suggested Bindings', accept: 'Accept',
        reject: 'Reject', manualBind: 'Manual Bind', selectEntity: '— Select entity —',
        bindingHelp: 'A binding is an optional link between a device already on this map and a device_tracker entity. Automatic discovery (for example eero) does not require it. The link adds a tracker reference in this card; it does not change the device name, IP address, tracker state or TCP scan. Choose a tracker, then enter the mapped device’s exact IP or displayed name. The name identifies an existing row, not a custom label or DNS host. Links are saved only in this browser.',
        bindingTargetPrompt: 'IP or exact displayed name of a device already on this map (not a new label):',
        noBoundDevices: 'No manual tracker links yet. Device discovery works without them.',
        bind: 'Bind',
        // Status
        reachableStatus: 'Reachable', unreachableStatus: 'Unreachable',
        // Detail
        details: 'Details', bind: 'Bind', unbind: 'Unbind', close: 'Close',
        category: 'Category', status: 'Status', lastSeen: 'Last Seen',
        showOtherDevices: 'Show devices without MAC/IP', hideDevice: 'Hide device', showDevice: 'Show device', showHidden: 'Show hidden',
        hiddenSharedHint: 'Hiding is saved in Home Assistant and applies to all users and to the device count sensors.',
        hiddenSaveFailed: 'The hidden device choice could not be saved. Try again.',
        openDevice: 'Open HA device', openEntity: 'Open HA entity',
        entity: 'Entity', scanned: 'Last scan:', lastSuccessfulScan: 'Last successful scan:', previous: 'Previous', next: 'Next', unknownStatus: 'Not measured',
        listFailed: 'Could not load devices. Try again.', retry: 'Retry',
        defaultTitle: 'Network Map',
        hideAdminOnly: 'Only an administrator can hide devices.', hiddenUndoText: '{name} is hidden for everyone.', undo: 'Undo',
        newDeviceTitle: 'New device on the network', newDevicesTitle: 'New devices on the network', markChecked: 'Mark as checked', noVendor: 'unknown vendor',
        newDevicesChecked: 'Marked as checked because you opened Network Map. The Home Assistant notification was removed.',
        noScanYetAdmin: 'No scan yet — press Rescan to check which devices answer.', noScanYetUser: 'No scan yet — an administrator can run a scan.',
        localPrefsHint: 'Category and the HA entity link are saved in this browser only, for you; they do not change Home Assistant.',
        unnamedDevice: 'Device without a name', scanWarning: 'Warning', scanIssueNoNetwork: 'Network Map cannot scan: no route to your network.', scanIssueBlocked: 'Network Map cannot scan: connections are blocked.', scanIssueRepairs: 'Details in Settings → System → Repairs.',
        comparisonNewSilent: 'New, no answer', comparisonNewHint: 'This view compares only the two selected scans. The “New device detected” sensor remembers earlier scans too and counts a device once, when it first answers a scan, so its number can differ.',
        comparisonNeedsTwo: 'Comparison needs at least two scans.', comparisonNeedsTwoHint: 'Only one scan is saved so far. The next scan can be compared with it.',
        categoryPhone: 'Phone', categoryTablet: 'Tablet', categoryComputer: 'Computer', categoryRouter: 'Router', categoryCamera: 'Camera', categorySmartHome: 'Smart Home', categoryMedia: 'Media', categoryOther: 'Other',
      },
      pl: {
        supportLabel: 'Opcjonalne wsparcie dla HA Tools', supportDismiss: 'Ukryj link wsparcia',
        // Tabs
        comparisonTab: 'Porównanie skanów', comparisonAdmin: 'Administrator może odczytać prywatną historię zapisanych skanów.', comparisonRead: 'Odczytaj zapisane skany', comparisonLoading: 'Odczytywanie zapisanych skanów…', comparisonBefore: 'Wcześniejszy skan', comparisonAfter: 'Bieżący zapisany skan', comparisonSource: 'Źródło', comparisonMethod: 'Metoda', comparisonScope: 'Skonfigurowany zakres', comparisonCoverage: 'Pokrycie', comparisonCounts: 'Cele / ukończone / odkryte / kwalifikujące się', comparisonSkipped: 'Pominięte', comparisonUnknown: 'Niepewna tożsamość', comparisonNoData: 'Potrzebne są dwa ukończone zapisane skany. Otwarcie widoku nie uruchamia skanowania.', comparisonAbsence: 'Brak w tym skanie nie oznacza offline. Brak odpowiedzi TCP może oznaczać timeout lub filtrowanie.', comparisonReasons: 'Ograniczenia', comparisonNew: 'Nowe w skanie', comparisonMissing: 'Brak w tym skanie', comparisonIp: 'Zmiana IP', comparisonSame: 'Ten sam IP', comparisonUnknownRow: 'Nieznane', comparisonFull: 'Pełne', comparisonPartial: 'Częściowe', comparisonOldIp: 'Wcześniejszy IP', comparisonNewIp: 'Bieżący IP', comparisonTCP: 'Odpowiedź TCP / otwarte porty', comparisonIdentity: 'Stały identyfikator', comparisonDetails: 'Szczegóły pomiaru', comparisonStatus: 'Stan historii', devicesTab: 'Urządzenia', topologyTab: 'Topologia', subnetsTab: 'Sieci', bindingsTab: 'Powiązania',
        // Devices tab
        searchPlaceholder: 'Szukaj urządzeń...', allCategories: 'Wszystkie', filterCategory: 'Filtr:',
        deviceName: 'Nazwa urządzenia', ipAddress: 'Adres IP', macAddress: 'MAC', manufacturer: 'Producent',
        reachable: 'Dostępne', haEntity: 'Encja HA', totalDevices: 'Razem', reachableCount: 'Dostępne',
        unreachableCount: 'Niedostępne', boundCount: 'Powiązane z HA',
        noDevicesFound: 'Brak pasujących urządzeń w Home Assistant. Sprawdź filtry lub dodaj urządzenie z adresem MAC/IP.',
        scanningNetwork: 'Skanowanie sieci...', scanProgress: 'Postęp',
        scanAdminRequired: 'Tylko administrator może uruchomić skanowanie sieci.',
        // Topology tab
        networkTopology: 'Topologia sieci', router: 'Router', gateway: 'Brama',
        // Subnets tab
        currentSubnets: 'Bieżące sieci', addSubnetLabel: 'Dodaj sieć (np. 192.168.1)', rescanAll: 'Skanuj wszystko',
        rescan: 'Skanuj', remove: 'Usuń', defaultSubnet: 'Domyślna (auto-wykryta)',
        // Bindings tab
        deviceBindings: 'Powiązania urządzeń', suggestedBindings: 'Sugerowane powiązania', accept: 'Zaakceptuj',
        reject: 'Odrzuć', manualBind: 'Powiąż ręcznie', selectEntity: '— Wybierz encję —',
        bindingHelp: 'Powiązanie to opcjonalny odnośnik między urządzeniem już widocznym na mapie a encją device_tracker. Automatyczne wykrywanie (np. eero) go nie wymaga. Powiązanie dodaje odniesienie do trackera w tej karcie; nie zmienia nazwy urządzenia, IP, stanu trackera ani skanu TCP. Wybierz tracker, a następnie wpisz dokładne IP lub nazwę urządzenia widoczną na mapie. Nazwa wskazuje istniejący wiersz, nie jest nową etykietą ani hostem DNS. Powiązania są zapisane tylko w tej przeglądarce.',
        bindingTargetPrompt: 'IP lub dokładna nazwa urządzenia już widocznego na mapie (nie nowa etykieta):',
        noBoundDevices: 'Brak ręcznych powiązań z trackerami. Wykrywanie urządzeń działa bez nich.',
        bind: 'Powiąż',
        // Status
        reachableStatus: 'Dostępne', unreachableStatus: 'Niedostępne',
        // Detail
        details: 'Szczegóły', bind: 'Powiąż', unbind: 'Rozpowiąż', close: 'Zamknij',
        category: 'Kategoria', status: 'Stan', lastSeen: 'Ostatnio widoczne',
        showOtherDevices: 'Pokaż urządzenia bez MAC/IP', hideDevice: 'Ukryj urządzenie', showDevice: 'Pokaż urządzenie', showHidden: 'Pokaż ukryte',
        hiddenSharedHint: 'Ukrycie jest zapisane w Home Assistant i dotyczy wszystkich użytkowników oraz czujników liczby urządzeń.',
        hiddenSaveFailed: 'Nie udało się zapisać ukrycia urządzenia. Spróbuj ponownie.',
        openDevice: 'Otwórz urządzenie HA', openEntity: 'Otwórz encję HA',
        entity: 'Encja', scanned: 'Ostatni skan:', lastSuccessfulScan: 'Ostatni udany skan:', previous: 'Poprzednia', next: 'Następna', unknownStatus: 'Nie zmierzono',
        listFailed: 'Nie udało się pobrać urządzeń. Spróbuj ponownie.', retry: 'Spróbuj ponownie',
        defaultTitle: 'Mapa sieci',
        hideAdminOnly: 'Tylko administrator może ukrywać urządzenia.', hiddenUndoText: 'Urządzenie {name} jest ukryte dla wszystkich.', undo: 'Cofnij',
        newDeviceTitle: 'Nowe urządzenie w sieci', newDevicesTitle: 'Nowe urządzenia w sieci', markChecked: 'Oznacz jako sprawdzone', noVendor: 'nieznany producent',
        newDevicesChecked: 'Oznaczono jako sprawdzone, bo otwarto Mapę sieci. Powiadomienie w Home Assistant zostało usunięte.',
        noScanYetAdmin: 'Brak skanu — naciśnij Skanuj, aby sprawdzić, które urządzenia odpowiadają.', noScanYetUser: 'Brak skanu — skanowanie może uruchomić administrator.',
        localPrefsHint: 'Kategoria i powiązanie z encją HA są zapisywane tylko w tej przeglądarce, dla Ciebie; nie zmieniają Home Assistant.',
        unnamedDevice: 'Urządzenie bez nazwy', scanWarning: 'Ostrzeżenie', scanIssueNoNetwork: 'Mapa sieci nie może skanować: brak trasy do sieci.', scanIssueBlocked: 'Mapa sieci nie może skanować: połączenia są blokowane.', scanIssueRepairs: 'Szczegóły w menu Ustawienia → System → Problemy.',
        comparisonNewSilent: 'Nowe, bez odpowiedzi', comparisonNewHint: 'Ten widok porównuje tylko dwa wybrane skany. Sensor „Wykryto nowe urządzenie” pamięta też wcześniejsze skany i liczy urządzenie raz, gdy pierwszy raz odpowie na skan, dlatego jego liczba może być inna.',
        comparisonNeedsTwo: 'Porównanie wymaga co najmniej dwóch skanów.', comparisonNeedsTwoHint: 'Na razie zapisany jest jeden skan. Następny skan będzie można z nim porównać.',
        categoryPhone: 'Telefon', categoryTablet: 'Tablet', categoryComputer: 'Komputer', categoryRouter: 'Router', categoryCamera: 'Kamera', categorySmartHome: 'Inteligentny dom', categoryMedia: 'Multimedia', categoryOther: 'Inne',
      }
    };
  }

  _t(key) {
    const lang = this._hass?.language || this._lang || 'en';
    const T = HaNetworkMap._translations;
    return (T[String(lang).startsWith('pl') ? 'pl' : 'en'] || T['en'])[key] || T['en'][key] || key;
  }

  setConfig(config) {
    // Only keys added with the card sizes throw; older keys keep their 5.3 tolerance.
    const layout = LAYOUT.normalizeCardLayoutConfig(config, NM_LAYOUT);
    const wasSmall = this._isSmall();
    this._raw = config;
    this._layout = layout;
    // A chosen size wins over legacy compact spacing; the stored YAML keeps it.
    if (layout.variant !== null && config.compact === true) { const { compact, ...rest } = config; config = rest; }
    this.config = config;
    if (this._isSmall()) {
      if (!wasSmall) this._suspendFullCard();
      this._lastSmallHtml = null;
      if (this._hass) this._renderSmall();
      return;
    }
    if (wasSmall) { this._unbindSmall?.(); this._unbindSmall = null; this._lastSmallHtml = null; this.shadowRoot.innerHTML = ''; this._renderedShell = null; this._segmentHtml = null; }
    this.shadowRoot.querySelector('.card')?.classList.toggle('compact', config.compact === true);
    this._title = config.title || 'Network Map';
    this._titleConfigured = !!config.title;
    this._routerIp = typeof config.router_ip === 'string' ? config.router_ip.trim() : '';
    if (!this._firstHassRender && layout.tabs.includes(config.default_tab)) this.activeTab = config.default_tab;
    if (!layout.tabs.includes(this.activeTab)) this.activeTab = layout.default_tab;
    this._lastHtml = '';
    if (wasSmall && this._hass) this.hass = this._hass;
  }

  _isSmall() { return NM_SMALL_VARIANTS.includes(this._layout?.variant); }

  // Leaving the full card for a small size: stop background reads and
  // subscriptions; a later full layout reloads its data from scratch.
  _suspendFullCard() {
    this._readEpoch++;
    this._readRequest = null;
    this._readDirty = false;
    clearTimeout(this._refreshTimer);
    clearTimeout(this._renderTimer);
    this._refreshTimer = null;
    this._renderTimer = null;
    this._renderScheduled = false;
    this._stopRegistryUpdates();
    this._unbindComparisonConnection?.();
    _disconnectFamilyNavigation(this);
    _disconnectFamilyRecords(this);
    this._firstHassRender = false;
    this._dataSession = null;
    this._lastHtml = '';
    this._renderedShell = null;
    this._segmentHtml = null;
  }

  _smallGesture(which) {
    const descriptor = LAYOUT.tapAction(this._layout, which);
    if (descriptor.kind === 'open-full') {
      const title = nmSummary(this._hass, this.config).name;
      this._fullDialog = LAYOUT.openFullCardDialog(this, NM_TAG, LAYOUT.fullConfigFor(this._raw), { hass: this._hass, title, language: this._hass?.language });
      return true;
    }
    return LAYOUT.fireTapAction(this, descriptor, null);
  }

  // The same administrator request as the full card's Rescan button.
  async _runSmallAction(id) {
    if (id !== 'scan' || this._smallScan?.pending || !this._canScan() || !this._hass?.callWS) return false;
    clearTimeout(this._smallScan?.timer);
    const hass = this._hass;
    this._smallScan = { pending: true, error: false, timer: null };
    this._renderSmall();
    let failed = false, notLoaded = false;
    try { await hass.callWS({ type: 'ha_network_map/scan' }); }
    catch (err) { failed = true; notLoaded = err?.code === 'entry_not_loaded'; }
    if (!this._isSmall()) { this._smallScan = null; return !failed; }
    this._smallScan = { pending: false, error: failed, notLoaded, timer: failed ? setTimeout(() => { this._smallScan = null; if (this._isSmall()) this._renderSmall(); }, 15000) : null };
    this._renderSmall();
    return !failed;
  }

  _renderSmall() {
    const root = this.shadowRoot;
    if (!root.querySelector('[data-nm-small]')) {
      this._unbindSmall?.(); this._unbindSmall = null;
      root.innerHTML = `<style>${LAYOUT.layoutCss}${NM_SMALL_CSS}</style><div data-nm-small></div>`;
      this._lastSmallHtml = null;
    }
    const host = root.querySelector('[data-nm-small]');
    const summary = nmSummary(this._hass, this.config, { pending: this._smallScan?.pending === true, error: this._smallScan?.error === true, notLoaded: this._smallScan?.notLoaded === true });
    const html = nmShortLabels(LAYOUT.renderSummary(this._layout, summary, _nmEscAttr), this._lang === 'pl');
    if (html === this._lastSmallHtml) return;
    const active = root.activeElement, focusAction = active?.dataset?.hatAction, focusOpen = active?.hasAttribute?.('data-hat-open');
    this._unbindSmall?.();
    this._lastSmallHtml = html; host.innerHTML = html;
    const open = host.querySelector('[data-hat-open]');
    const gesture = which => LAYOUT.tapAction(this._layout, which).kind !== 'none' ? () => this._smallGesture(which) : undefined;
    this._unbindSmall = open ? LAYOUT.bindCardActions(open, { tap: () => this._smallGesture('tap'), hold: gesture('hold'), doubleTap: gesture('double_tap') }) : null;
    host.querySelectorAll('[data-hat-action]').forEach(button => button.addEventListener('click', event => { event.stopPropagation(); this._runSmallAction(button.dataset.hatAction); }));
    const refocus = focusAction ? host.querySelector(`[data-hat-action="${focusAction}"]:not([disabled])`) || open : focusOpen ? open : null;
    if (refocus) refocus.focus({ preventScroll: true });
  }

  _applyTheme(hass) {
    // Reads computed CSS, so it runs only on connect and when HA hands over a
    // new themes object (or selected theme); ordinary state pushes reuse both.
    this._themeApplied = this.isConnected;
    this._themeRef = hass?.themes;
    this._selectedThemeRef = hass?.selectedTheme;
    try {
      const style = this.isConnected ? getComputedStyle(this) : null;
      var _bg = style ? (style.getPropertyValue('--card-background-color') || style.getPropertyValue('--primary-background-color') || '').trim() : '';
      var _d = false;
      if (_bg) {
        var _h, _r, _g, _b, _m;
        if (_bg.charAt(0) === '#') { _h = _bg.slice(1); if (_h.length === 3) _h = _h.replace(/(.)/g, '$1$1'); _r = parseInt(_h.slice(0,2),16); _g = parseInt(_h.slice(2,4),16); _b = parseInt(_h.slice(4,6),16); }
        else { _m = _bg.match(/[\d.]+/g); if (_m) { _r = +_m[0]; _g = +_m[1]; _b = +_m[2]; } }
        if (_r != null) _d = (0.2126*_r + 0.7152*_g + 0.0722*_b) / 255 < 0.5;
      } else if (hass && hass.themes) { _d = !!hass.themes.darkMode; }
      this.classList.toggle('bento-dark', _d);
    } catch (e) {}
  }

  _refreshMs() {
    // Options flow value from list_devices; 5 s keeps the previous behaviour.
    return (this._refreshIntervalSeconds || 5) * 1000;
  }

  // Sidebar panel: Home Assistant sets panel and narrow (cards get neither).
  set panel(panel) { this._panel = panel || null; this._syncPanelToolbar(); }
  get panel() { return this._panel || null; }
  set narrow(narrow) { this._narrow = narrow === true; this._syncPanelToolbar(); }
  get narrow() { return this._narrow === true; }

  // 5.4.3: without its own title the card is "Mapa sieci" in Polish. The
  // sidebar title follows the Home Assistant system language; inside the
  // panel the toolbar follows the user's language unless the panel was renamed.
  _displayTitle() { return this._titleConfigured ? this._title : this._t('defaultTitle'); }

  _panelTitle() {
    const title = this._panel?.title;
    return !title || title === 'Network Map' || title === 'Mapa sieci' ? this._displayTitle() : title;
  }

  _syncPanelToolbar() {
    if (!this._panel && !this._panelToolbar) return;
    if (!this._panelToolbar) this._panelToolbar = createPanelToolbar();
    const shown = this._panelToolbar.sync(this.shadowRoot, { hass: this._hass, narrow: this._narrow, panel: this._panel, title: this._panelTitle() });
    // The toolbar carries the title, so the card's own title text is left out.
    if (this._panelToolbarShown !== shown) {
      this._panelToolbarShown = shown;
      if (this._segmentHtml && !this._isSmall()) this._doRender();
    }
  }

  // Card layout 1.0.1 show_title: false (set by the full-card dialog, whose
  // header carries the title) hides only the title text; Scan and status stay.
  _showTitle() {
    return LAYOUT.showTitle(this.config) && this._panelToolbarShown !== true;
  }

  set hass(hass) {
    if (this._fullDialog?.isConnected) this._fullDialog.hass = hass; else this._fullDialog = null;
    if (this._isSmall()) {
      if (!hass) return;
      this._hass = hass;
      this._lang = String(hass.language || this._lang || 'en').startsWith('pl') ? 'pl' : 'en';
      this._renderSmall();
      return;
    }
    if (!this._themeApplied || this._themeRef !== hass?.themes || this._selectedThemeRef !== hass?.selectedTheme) this._applyTheme(hass);
    if (!hass) return;
    if (hass?.language) this._lang = hass.language.startsWith('pl') ? 'pl' : 'en';
    const previousComparisonContext = this._comparisonLastContext || this._comparisonContext();
    const previousStates = this._hass?.states;
    const session = this._readSession(hass);
    const sessionChanged = this._dataSession && !this._sameReadSession(this._dataSession, session);
    this._hass = hass;
    this._syncPanelToolbar();
    this._bindComparisonConnection();
    this._comparisonLastContext = this._comparisonContext();
    if (!this._sameComparisonContext(previousComparisonContext, this._comparisonContext())) {
      this._invalidateComparison();
      this._scanEpoch = (this._scanEpoch || 0) + 1;
      this._scanInProgress = false;
      this._scanAction = { state: 'not_checked', reason: null };
      if (this.activeTab === 'comparison') this._doRender();
    }
    this._dataSession = session;
    if (sessionChanged) {
      this._readEpoch++;
      this._readRequest = null;
      this._stopRegistryUpdates();
      this._integrationDevices = [];
      this._deviceRegistry = [];
      this._scanResults = {};
      this._lastScanTime = null;
      this._serverScanAt = null;
      this._serverScanRead = false;
      this._newDevices = [];
      this._newDevicesChecked = false;
      this._listError = false;
      this._scanError = null;
      this.selectedDevice = null;
      this._buildDeviceList();
      this._doRender();
    }
    this._subscribeRegistryUpdates();

    if (!this._firstHassRender) {
      this._firstHassRender = true;
      // v5: no client-side subnet config / cached scan results. The
      // bundled Python integration owns the canonical device list and
      // reachability data; subsequent HA events schedule bounded fresh reads.
      this._loadBindings();
      this._loadDevicePrefs();
      this._loadViewPrefs();
      this._loadDeviceRegistry().then(() => this._reloadFromApi()).then(() => this._migrateHiddenPrefs()).then(() => {
        this._doRender();
      });
      return;
    }

    if (sessionChanged || previousStates !== hass.states) this._queueDeviceRefresh();

    // Locale and scan permissions must not wait for editing or the data-render
    // throttle. Compare rendered scalars because HA may reuse a mutable user.
    if (this._renderedLang !== this._lang || this._renderedCanScan !== this._canScan()) {
      this._doRender();
    }

    // Skip DOM rebuilds while the user is typing in a field. A full re-render
    // on every hass update drops focus + wipes unbound inputs (the "one char at
    // a time" report on networks with many devices). Resume after blur.
    if (this._isEditing()) return;

    const now = Date.now();
    const interval = this._refreshMs();
    if (now - (this._lastRenderTime || 0) < interval) {
      if (!this._renderScheduled) {
        this._renderScheduled = true;
        this._renderTimer = setTimeout(() => {
          this._renderTimer = null;
          this._renderScheduled = false;
          if (this._isEditing()) return;
          this._buildDeviceList();
          this._doRender();
          this._lastRenderTime = Date.now();
        }, interval - (now - (this._lastRenderTime || 0)));
      }
      return;
    }
    this._buildDeviceList();
    this._doRender();
    this._lastRenderTime = now;
  }

  async _loadDeviceRegistry() {
    if (!this._hass) return;
    const session = this._readSession();
    const epoch = this._registryEpoch;
    const current = () => !this._disconnected && epoch === this._registryEpoch && this._sameReadSession(session, this._readSession());
    try {
      const rows = await this._hass.callWS({ type: 'config/device_registry/list' });
      if (current()) this._deviceRegistry = Array.isArray(rows) ? rows : [];
    } catch (e) {
      if (current()) this._deviceRegistry = [];
    }
  }

  _getRegistryInfo() {
    const lookup = {};
    (this._deviceRegistry || []).forEach(d => {
      const mac = d.connections?.find(c => c[0] === 'mac')?.[1] || null;
      const ipMatch = d.configuration_url ? d.configuration_url.match(/(\d+\.\d+\.\d+\.\d+)/) : null;
      const ip = ipMatch ? ipMatch[1] : null;
      if (mac || ip) {
        const name = (d.name_by_user || d.name || '').toLowerCase();
        lookup[name] = { mac, ip, manufacturer: d.manufacturer || null, model: d.model || null };
      }
    });
    return lookup;
  }

  _loadSubnets() {
    try {
      const stored = localStorage.getItem('ha-tools-net-subnets');
      if (stored) {
        this._subnets = JSON.parse(stored);
      } else {
        this._subnets = [this._detectDefaultSubnet()];
        this._saveSubnets();
      }
    } catch (e) {
      this._subnets = [this._detectDefaultSubnet()];
    }
  }

  _saveSubnets() {
    try {
      localStorage.setItem('ha-tools-net-subnets', JSON.stringify(this._subnets));
    } catch (e) { console.debug('[ha-network-map] caught:', e); }
  }

  _loadBindings() {
    try {
      const stored = localStorage.getItem('ha-tools-net-bindings');
      const bindings = stored ? JSON.parse(stored) : {};
      this._bindings = bindings && typeof bindings === 'object' && !Array.isArray(bindings) ? bindings : {};
    } catch (e) {
      this._bindings = {};
    }
  }

  _saveBindings() {
    try {
      localStorage.setItem('ha-tools-net-bindings', JSON.stringify(this._bindings));
    } catch (e) { console.debug('[ha-network-map] caught:', e); }
  }

  _bindingAliases(device) {
    return [...new Set([this._preferenceId(device), device.mac, device.key, device.ip, device.name].filter(Boolean))];
  }

  _bindingDevice(key) {
    const matches = (this._integrationDevices || []).filter(d => d && this._bindingAliases(d).includes(key));
    const ids = new Set(matches.map(d => this._preferenceId(d)));
    return ids.size === 1 ? matches[0] : null;
  }

  _migrateBindings() {
    let changed = false;
    for (const device of this._integrationDevices || []) {
      if (!device) continue;
      const id = this._preferenceId(device);
      const aliases = this._bindingAliases(device).filter(key => key !== id && this._bindingDevice(key) && this._preferenceId(this._bindingDevice(key)) === id);
      // A persisted null records explicit unbind, including ambiguous aliases
      // which may only become uniquely identifiable after another row disappears.
      const explicit = _hasOwn(this._bindings, id);
      const entity = explicit ? this._bindings[id] : aliases.map(key => this._bindings[key]).find(Boolean);
      if (!entity && !explicit) continue;
      if (!explicit) { this._bindings[id] = entity; changed = true; }
      for (const key of aliases) if (_hasOwn(this._bindings, key)) { delete this._bindings[key]; changed = true; }
    }
    if (changed) this._saveBindings();
  }

  _setBinding(key, entity) {
    const device = this._bindingDevice(key);
    if (device) {
      const id = this._preferenceId(device);
      for (const alias of this._bindingAliases(device)) {
        const owner = this._bindingDevice(alias);
        if (owner && this._preferenceId(owner) === id) delete this._bindings[alias];
      }
      this._bindings[id] = entity || null;
    } else {
      if (entity) this._bindings[key] = entity;
      else delete this._bindings[key];
    }
    this._saveBindings();
  }

  _loadDevicePrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem('ha-network-map-device-prefs') || '{}');
      this._devicePrefs = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch (e) { this._devicePrefs = {}; }
  }

  _saveDevicePrefs() {
    try { localStorage.setItem('ha-network-map-device-prefs', JSON.stringify(this._devicePrefs)); }
    catch (e) { console.warn('[ha-network-map] Device preferences could not be saved', e); }
  }

  _loadViewPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem('ha-network-map-view-prefs') || '{}');
      if (['all', 'ip', 'mac_only', 'no_address'].includes(saved.address)) this._addressFilter = saved.address;
      this._includeNonNetwork = saved.includeNonNetwork === true;
    } catch (_) { /* Keep defaults for invalid or unavailable storage. */ }
  }

  _saveViewPrefs() {
    try { localStorage.setItem('ha-network-map-view-prefs', JSON.stringify({address: this._addressFilter, includeNonNetwork: this._includeNonNetwork})); }
    catch (_) { /* The current view remains usable without storage. */ }
  }

  _preferenceId(device) { return device.device_id ? `device:${device.device_id}` : device.mac ? `mac:${device.mac.toLowerCase()}` : `key:${device.key}`; }

  async _migrateHiddenPrefs() {
    // 5.0.20–5.3.0 kept hidden devices only in the browser. An administrator's
    // flags move into Home Assistant once; a failure keeps them in the browser.
    if (this._hiddenMigrated || !this._canScan() || !this._hass?.callWS) return;
    this._hiddenMigrated = true;
    const ids = Object.keys(this._devicePrefs || {}).filter(id => this._devicePrefs[id]?.hidden === true && /^(device|mac|key):./.test(id));
    if (!ids.length) return;
    let moved = 0;
    for (const id of ids) {
      try { await this._hass.callWS({ type: 'ha_network_map/set_device_hidden', device: id, hidden: true }); }
      catch (_) { break; }
      const { hidden: _legacy, ...rest } = this._devicePrefs[id];
      this._devicePrefs[id] = rest;
      moved++;
    }
    if (!moved) return;
    this._saveDevicePrefs();
    await this._reloadFromApi();
  }

  _detectDefaultSubnet() {
    // Try to detect subnet from router IP config
    if (this._routerIp && /^\d+\.\d+\.\d+\.\d+$/.test(this._routerIp)) {
      const parts = this._routerIp.split('.');
      return parts.slice(0, 3).join('.');
    }
    // Try to detect from current browser URL (HA instance IP)
    try {
      const host = window.location.hostname;
      if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
        return host.split('.').slice(0, 3).join('.');
      }
    } catch (e) { console.debug('[ha-network-map] caught:', e); }
    return '192.168.1';
  }

  _initSubnetsOnly() {
    if (this._subnets.length === 0) {
      this._subnets = [this._detectDefaultSubnet()];
      this._saveSubnets();
    }
  }

  async _startAutoScan() {
    // Retained for backward compat; now only used when explicitly invoked.
    this._initSubnetsOnly();
    await this._scanAllSubnets();
  }

  _canScan() {
    return this._hass?.user?.is_admin === true && this._hass.user.is_active !== false;
  }

  _scanMessage(code) {
    if (code === 'entry_not_loaded') return this._notLoadedMessage();
    const pl = this._lang === 'pl';
    const messages = {
      unauthorized: ['Administrator permission is required. Try again after checking permissions.', 'Wymagane są uprawnienia administratora. Sprawdź uprawnienia i spróbuj ponownie.'],
      scan_failed: ['Scan completion could not be confirmed. Check the connection before scanning again.', 'Nie potwierdzono zakończenia skanu. Sprawdź połączenie przed ponownym skanowaniem.'],
      unconfirmed: ['Scan completion could not be confirmed. Check the connection before scanning again.', 'Nie potwierdzono zakończenia skanu. Sprawdź połączenie przed ponownym skanowaniem.'],
      queued: ['Another scan is active. This request did not confirm a new completed scan. No retry was sent.', 'Inny skan trwa. To żądanie nie potwierdziło nowego zakończonego skanu. Nie wysłano ponownej próby.'],
      partial: ['The scan completed, but the device list could not be read. Retry the device read.', 'Skan zakończono, ale nie udało się odczytać listy urządzeń. Ponów odczyt urządzeń.'],
      success: ['Scan completed. Device availability remains a separate measurement.', 'Skan zakończono. Dostępność urządzeń pozostaje osobnym pomiarem.'],
      no_data: ['Scan completed with no devices in the discovered scope.', 'Skan zakończono bez urządzeń w wykrytym zakresie.'],
    };
    if (code === 'unknown_command') return this._integrationMissingHint();
    if (code === 'list_failed' || code === 'invalid_response') return this._t('listFailed');
    return (messages[code] || messages.unconfirmed)[pl ? 1 : 0];
  }

  _scanFailureCode(error) {
    return ['unknown_command', 'unauthorized', 'scan_failed', 'list_failed', 'entry_not_loaded'].includes(error?.code)
      ? error.code : 'unconfirmed';
  }

  _completedScan(status) {
    // scan() returns queued:false only after finishing; the lock response can
    // carry an older finished timestamp and must never prove this request.
    return !!status && typeof status === 'object' && !Array.isArray(status)
      && status.queued === false
      && Number.isFinite(status.last_scan_started_at) && status.last_scan_started_at > 0
      && Number.isFinite(status.last_scan_finished_at) && status.last_scan_finished_at >= status.last_scan_started_at
      && ['device_count', 'with_ip', 'reachable'].every(key => Number.isInteger(status[key]) && status[key] >= 0)
      && status.with_ip <= status.device_count && status.reachable <= status.with_ip;
  }

  async _scanAllSubnets() {
    // v5: delegate to the bundled Python integration's server-side scan.
    // The previous browser-side path (per-IP fetch() HEAD probes against
    // [80, 443, 8080, 8123]) was rejected by the HACS reviewer for three
    // reasons: 1) it claimed "no external network calls" in the README
    // while in fact firing real outbound HTTP requests; 2) it probed
    // whatever LAN the user's browser happened to be on, not the home
    // LAN (Nabu Casa Cloud, mobile data, coffee-shop WiFi); 3) the port
    // list was HTTP-only and missed ESPHome / MQTT / RTSP / SSH / IPP.
    //
    // The Python integration handles all three: probes run from the HA
    // host (always the home LAN), use a smart-home port set, and skip
    // public IPs by default.
    if (this._scanInProgress || this._scanTransportPending || !this._canScan()) return;
    if (navigator.onLine === false || this._hass?.connection?.connected === false || this._disconnected) return;
    if (!this._hass) {
      this._scanError = 'unknown_command';
      this._doRender();
      return;
    }
    const scanHass = this._hass;
    const scanContext = this._comparisonContext();
    const scanEpoch = this._scanEpoch = (this._scanEpoch || 0) + 1;
    const currentScan = () => !this._disconnected && scanEpoch === this._scanEpoch && this._sameComparisonContext(scanContext, this._comparisonContext());
    this._scanTransportPending = true;
    this._scanInProgress = true;
    this._listError = false;
    this._scanError = null;
    this._scanProgress = { current: 0, total: 0 };
    this._scanAction = { state: 'not_checked', reason: null };
    this._doRender();

    try {
      const status = await scanHass.callWS({ type: 'ha_network_map/scan' });
      if (!currentScan()) return;
      this._invalidateComparison();
      this._comparison.error = 'context_changed';
      const completed = this._completedScan(status);
      const scanAction = completed
        ? { state: status.device_count === 0 ? 'no_data' : 'success', reason: status.device_count === 0 ? 'no_data' : 'success' }
        : { state: 'unconfirmed', reason: status?.queued === true ? 'queued' : 'unconfirmed' };
      this._scanAction = completed ? { state: 'not_checked', reason: null } : scanAction;
      if (completed) this._lastScanTime = Math.floor(status.last_scan_finished_at * 1000);
      const refreshed = await this._reloadFromApi();
      if (!currentScan()) return;
      this._scanAction = completed && (!refreshed || this._listError)
        ? { state: 'partial', reason: 'partial' } : scanAction;
    } catch (e) {
      if (!currentScan()) return;
      const code = this._scanFailureCode(e);
      this._scanAction = { state: ['unauthorized', 'unknown_command', 'entry_not_loaded'].includes(code) ? 'error' : 'unconfirmed', reason: code };
    } finally {
      this._scanTransportPending = false;
      if (!currentScan()) return;
      this._scanInProgress = false;
      this._scanProgress = { current: 0, total: 0 };
      this._doRender();
    }
  }

  connectedCallback() {
    this._disconnected = false;
    if (this._isSmall()) { if (this._hass) this._renderSmall(); return; }
    if (this._hass) this._applyTheme(this._hass);
    _bindFamilyNavigation(this);
    _bindFamilyRecords(this);
    this._bindComparisonConnection();
    window.addEventListener('offline', this._comparisonConnectivity);
    window.addEventListener('online', this._comparisonConnectivity);
    if (this._hass && this._firstHassRender) {
      this._subscribeRegistryUpdates();
      this._queueDeviceRefresh();
    }
  }

  disconnectedCallback() {
    _disconnectFamilyNavigation(this);
    _disconnectFamilyRecords(this);
    this._familyRecordWidth = null;
    this._familyNavWidth = null;
    this._disconnected = true;
    this._unbindComparisonConnection();
    window.removeEventListener('offline', this._comparisonConnectivity);
    window.removeEventListener('online', this._comparisonConnectivity);
    this._invalidateComparison();
    this._scanEpoch = (this._scanEpoch || 0) + 1;
    this._scanInProgress = false;
    this._readEpoch++;
    this._readRequest = null;
    this._readDirty = false;
    clearTimeout(this._refreshTimer);
    clearTimeout(this._renderTimer);
    this._refreshTimer = null;
    this._renderTimer = null;
    this._renderScheduled = false;
    this._stopRegistryUpdates();
  }

  _readSession(hass = this._hass) {
    return { connection: hass?.connection, userId: hass?.user?.id, admin: hass?.user?.is_admin,
      instanceId: hass?.config?.instance_id };
  }

  _sameReadSession(a, b) {
    return a.connection === b.connection && a.userId === b.userId && a.admin === b.admin && a.instanceId === b.instanceId;
  }

  _stopRegistryUpdates() {
    this._registryEpoch++;
    this._registryConnection = null;
    for (const unsubscribe of this._registryUnsubs) unsubscribe();
    this._registryUnsubs = [];
  }

  _subscribeRegistryUpdates() {
    const connection = this._hass?.connection;
    if (!this.isConnected || this._disconnected || !connection?.subscribeEvents || this._registryConnection === connection) return;
    this._registryConnection = connection;
    const epoch = this._registryEpoch;
    for (const type of ['device_registry_updated', 'entity_registry_updated']) {
      Promise.resolve(connection.subscribeEvents(() => {
        if (epoch === this._registryEpoch) this._queueDeviceRefresh();
      }, type)).then(unsubscribe => {
        if (epoch !== this._registryEpoch || this._disconnected) unsubscribe();
        else this._registryUnsubs.push(unsubscribe);
      }).catch(e => console.debug('[ha-network-map] Registry subscription unavailable', e));
    }
  }

  _queueDeviceRefresh() {
    if (!this.isConnected || this._disconnected || !this._hass?.callWS) return;
    this._readDirty = true;
    if (this._refreshTimer !== null || this._readRequest) return;
    const elapsed = Date.now() - (this._lastReadAt ?? Date.now());
    this._refreshTimer = setTimeout(async () => {
      this._refreshTimer = null;
      if (this._disconnected) return;
      if (await this._reloadFromApi()) this._doRender();
    }, Math.max(0, this._refreshMs() - elapsed));
  }

  _reloadFromApi() {
    // Read-only canonical discovery. A burst or slow response gets at most one
    // pending read per context; superseded sessions/filters never apply replies.
    if (!this._hass?.callWS || this._disconnected) return Promise.resolve(false);
    const hass = this._hass;
    const session = this._readSession(hass);
    const includeNonNetwork = this._includeNonNetwork;
    // Hidden devices are filtered by the integration; only an administrator
    // managing them asks for the hidden rows.
    const includeHidden = this._showHidden === true && this._canScan();
    const previous = this._readRequest;
    if (previous && previous.epoch === this._readEpoch && previous.includeNonNetwork === includeNonNetwork && previous.includeHidden === includeHidden && this._sameReadSession(previous.session, session)) return previous.promise;
    const request = { epoch: ++this._readEpoch, session, includeNonNetwork, includeHidden };
    this._readRequest = request;
    this._lastReadAt = Date.now();
    this._readDirty = false;
    clearTimeout(this._refreshTimer);
    this._refreshTimer = null;
    const current = () => !this._disconnected && request.epoch === this._readEpoch && includeNonNetwork === this._includeNonNetwork && includeHidden === (this._showHidden === true && this._canScan()) && this._sameReadSession(session, this._readSession());
    request.promise = (async () => {
      try {
        const command = { type: 'ha_network_map/list_devices', include_non_network: includeNonNetwork };
        if (includeHidden) command.include_hidden = true;
        const res = await hass.callWS(command);
        if (!current()) return false;
        if (!Array.isArray(res?.devices) || res.devices.some(d => !d || typeof d !== 'object' || Array.isArray(d))) throw { code: 'invalid_response' };
        const interval = res.refresh_interval;
        if (Number.isInteger(interval) && interval >= 5 && interval <= 600) this._refreshIntervalSeconds = interval;
        // Server scan state rides on the regular device read (no extra polling),
        // so the status badge reflects scans started anywhere, not only here.
        const finished = res.last_scan_finished_at;
        this._serverScanAt = Number.isFinite(finished) && finished > 0 ? Math.floor(finished * 1000) : null;
        this._serverScanRead = true;
        this._scanIssue = ['scan_blocked', 'no_network'].includes(res.scan_issue) ? res.scan_issue : null;
        if (this._serverScanAt && !(this._lastScanTime >= this._serverScanAt)) this._lastScanTime = this._serverScanAt;
        // Only an administrator's read carries the announced new devices.
        // A list marked as checked by opening the panel stays until Close.
        const incoming = this._canScan() && Array.isArray(res.new_devices)
          ? res.new_devices.filter(d => d && typeof d.id === 'string' && typeof d.name === 'string').slice(0, 50) : [];
        if (incoming.length) { this._newDevices = incoming; this._newDevicesChecked = false; }
        else if (!this._newDevicesChecked) this._newDevices = [];
        const list = res.devices;
        this._integrationDevices = list;
        const reachMap = {};
        for (const d of list) if (d?.ip) reachMap[d.ip] = d.reachable === true;
        this._scanResults = reachMap;
        this._buildDeviceList();
        this._listError = false;
        this._scanError = null;
        this._autoAcknowledgeNewDevices();
        return true;
      } catch (e) {
        if (!current()) return false;
        this._listError = true;
        this._scanError = ['unknown_command', 'unauthorized', 'entry_not_loaded'].includes(e?.code) ? e.code : 'list_failed';
        return true;
      } finally {
        if (this._readRequest === request) {
          this._readRequest = null;
          if (this._readDirty) this._queueDeviceRefresh();
        }
      }
    })();
    return request.promise;
  }

  // Opening the Network Map panel marks the announced devices as checked and
  // removes the Home Assistant notification; dashboard cards ask first.
  _autoAcknowledgeNewDevices() {
    if (!this._panel || !this._canScan() || !this._newDevices.length || this._newDevicesChecked) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    this._acknowledgeNewDevices(true);
  }

  async _acknowledgeNewDevices(automatic = false) {
    // One tap is one request: further taps wait for the answer.
    if (this._ackInFlight || !this._newDevices.length || !this._canScan() || !this._hass?.callWS) return;
    this._ackInFlight = true;
    const ids = this._newDevices.map(d => d.id);
    try {
      await this._hass.callWS({ type: 'ha_network_map/acknowledge_new_devices', devices: ids });
      if (automatic) this._newDevicesChecked = true;
      else this._newDevices = [];
    } catch (err) {
      // The list stays; the administrator can try again.
      if (err?.code === 'entry_not_loaded') this._scanError = err.code;
    } finally {
      this._ackInFlight = false;
      if (!this._disconnected) this._doRender();
    }
  }

  _newDevicesHtml() {
    if (!this._canScan() || !this._newDevices.length) return '';
    const items = this._newDevices.map(d => '<li><strong>' + _esc(d.name) + '</strong> (' + _esc(d.vendor || this._t('noVendor')) + '), <span class="mn">' + _esc(d.ip || '—') + '</span></li>').join('');
    const action = this._newDevicesChecked
      ? '<p>' + _esc(this._t('newDevicesChecked')) + '</p><button type="button" class="rb" id="closeNewDevices">' + _esc(this._t('close')) + '</button>'
      : '<button type="button" class="rb" id="ackNewDevices"' + (this._ackInFlight ? ' disabled' : '') + '>' + _esc(this._t('markChecked')) + '</button>';
    return '<div class="new-devices" data-nm-seg="new-devices" role="status" style="margin:8px 12px;padding:10px 14px;border:1px solid var(--bento-warning-border,var(--warning-color,#b45309));border-radius:var(--bento-radius-sm);font-size:13px;">' +
      '<strong>' + _esc(this._t(this._newDevices.length === 1 ? 'newDeviceTitle' : 'newDevicesTitle')) + '</strong><ul style="margin:6px 0;padding-inline-start:18px">' + items + '</ul>' + action + '</div>';
  }

  _comparisonBoundary(reason) {
    this._invalidateComparison();this._comparison.error=reason;
    if (this._scanInProgress) this._scanAction = { state: 'unconfirmed', reason: 'unconfirmed' };
    this._scanEpoch=(this._scanEpoch||0)+1;this._scanInProgress=false;
    if (!this._disconnected) this._doRender();
  }

  _unbindComparisonConnection() {
    this._comparisonConnection?.removeEventListener?.('ready',this._comparisonReady);
    this._comparisonConnection?.removeEventListener?.('disconnected',this._comparisonDisconnected);
    this._comparisonConnection=null;this._comparisonListenersBound=false;this._comparisonConnectionReady=false;
  }

  _bindComparisonConnection() {
    const connection=this._hass?.connection;
    if (connection!==this._comparisonConnection) {
      const hadConnection=Boolean(this._comparisonConnection);
      this._unbindComparisonConnection();this._comparisonConnection=connection;
      this._comparisonConnectionReady=connection?.connected === true;
      if(hadConnection)this._invalidateComparison();
    }
    if(this.isConnected && connection?.addEventListener && !this._comparisonListenersBound){
      connection.addEventListener('ready',this._comparisonReady);
      connection.addEventListener('disconnected',this._comparisonDisconnected);
      this._comparisonListenersBound=true;
    }
  }

  _comparisonContext() {
    const hass = this._hass;
    return { connection: hass?.connection, connected: hass?.connection?.connected === true && this._comparisonConnectionReady === true,
      callWS: hass?.callWS, user: hass?.user?.id, admin: hass?.user?.is_admin === true && hass.user.is_active !== false,
      active: hass?.user?.is_active, owner: hass?.user?.is_owner === true, groups: JSON.stringify(hass?.user?.group_ids || []),
      language: hass?.language || this._lang, source: location.origin, instanceId: hass?.config?.instance_id,
      online: this._comparisonBrowserOnline && navigator.onLine !== false };
  }

  _sameComparisonContext(a, b) {
    return Object.keys(a).every(key => a[key] === b[key]);
  }

  _invalidateComparison() {
    this._comparisonEpoch++;
    this._comparisonHistoryContext = null;
    this._comparisonRequest?.cancel();
    this._comparisonRequest = null;
    this._comparison = { history: [], historyLoaded: false, data: null, state: 'not_checked', error: '', before: '', after: '', page: 1, detail: null };
  }

  _validComparisonProof(data) {
    if (!data || typeof data.comparable !== 'boolean' || !Array.isArray(data.changes)) return false;
    const keys=['new','not_in_scan','ip_changed','unchanged','unknown'];
    if (!data.counts || Object.keys(data.counts).length!==keys.length || keys.some(key=>!_hasOwn(data.counts,key))) return false;
    const validMetadata=snapshot=>{
      if (!snapshot || typeof snapshot.id!=='string' || !snapshot.id || snapshot.source!=='ha_server_tcp' || snapshot.mode!=='tcp' || !['full','partial'].includes(snapshot.coverage)) return false;
      const start=Date.parse(snapshot.started_at),end=Date.parse(snapshot.finished_at);
      if (typeof snapshot.started_at!=='string' || !snapshot.started_at.endsWith('Z') || typeof snapshot.finished_at!=='string' || !snapshot.finished_at.endsWith('Z') || !Number.isFinite(start) || !Number.isFinite(end) || end<start) return false;
      const m=snapshot.method,scope=snapshot.scope,caps=snapshot.caps;
      return m?.protocol==='tcp_connect_v1' && Array.isArray(m.ports) && m.ports.length>0 && m.ports.every(port=>Number.isInteger(port)&&port>0&&port<=65535)
        && Number.isFinite(m.timeout)&&m.timeout>0&&Number.isInteger(m.max_concurrent)&&m.max_concurrent>0
        && scope?.discovery==='ha_known_devices_v1'&&typeof scope.include_public_ips==='boolean'
        && Number.isInteger(caps?.devices)&&caps.devices>0&&Number.isInteger(caps.optional_cache)&&caps.optional_cache>0;
    };
    if ([data.before,data.after].some(snapshot=>snapshot!==null && snapshot!==undefined && !validMetadata(snapshot))) return false;
    if (!data.comparable) return ['unconfirmed','no_data'].includes(data.state) && data.changes.length===0 && keys.every(key=>data.counts[key]===null);
    if (!['success','partial'].includes(data.state) || !validMetadata(data.before) || !validMetadata(data.after)) return false;
    const signature=snapshot=>JSON.stringify([snapshot.source,snapshot.method.protocol,snapshot.method.ports,snapshot.method.timeout,snapshot.method.max_concurrent,snapshot.scope.discovery,snapshot.scope.include_public_ips,snapshot.mode,snapshot.caps.devices,snapshot.caps.optional_cache]);
    if (signature(data.before)!==signature(data.after)) return false;
    const complete=data.before.coverage==='full' && data.after.coverage==='full';
    if (data.state!==(complete ? 'success' : 'partial')) return false;
    return keys.every(key=>Number.isInteger(data.counts[key])&&data.counts[key]>=0&&data.counts[key]<=1024)
      && keys.reduce((sum,key)=>sum+data.counts[key],0)===data.changes.length;
  }

  _loadComparison() {
    // Read-only commands only; no automatic retry on failure or context change.
    this._bindComparisonConnection();
    const context = this._comparisonContext();
    if (this._disconnected || !context.admin || !context.callWS || !context.online || !context.connected) {
      this._invalidateComparison();
      this._comparison.state = 'not_checked';
      this._comparison.error = !context.admin ? 'role' : !context.online ? 'offline' : 'connection';
      this._doRender();
      return Promise.resolve(false);
    }
    if (this._comparisonHistoryContext && !this._sameComparisonContext(this._comparisonHistoryContext,context)) this._invalidateComparison();
    if (this._comparisonWire) {
      const wire=this._comparisonWire;
      if (wire.before!==this._comparison.before || wire.after!==this._comparison.after || !this._sameComparisonContext(wire.context,context)) {
        this._comparisonRequest?.cancel();this._comparisonRequest=null;
        this._comparison.state='not_checked';this._comparison.error='context_changed';this._doRender();
      }
      return wire.promise;
    }

    const before = this._comparison.before, after = this._comparison.after;
    const previous = this._comparisonRequest;
    if (previous && previous.before === before && previous.after === after && this._sameComparisonContext(context,previous.context)) return previous.promise;
    previous?.cancel();
    const request = { epoch: ++this._comparisonEpoch, context, before, after };
    const current = () => !this._disconnected && this._comparisonRequest === request && request.epoch === this._comparisonEpoch && request.before === this._comparison.before && request.after === this._comparison.after && this._sameComparisonContext(context,this._comparisonContext());
    const hass = this._hass;
    let timeoutId;
    const expired = new Promise((_, reject) => {
      request.cancel = () => { clearTimeout(timeoutId); reject({ code: 'cancelled' }); };
      timeoutId = setTimeout(() => reject({code:'deadline'}),10000);
    });
    this._comparisonRequest = request;
    this._comparison.state = 'loading';
    this._comparison.data = null;
    this._comparison.detail = null;
    this._comparison.error = '';
    const work = async () => {
      if (!this._comparison.historyLoaded) {
        const history = await hass.callWS({ type: 'ha_network_map/scan_history' });
        if (!current()) return false;
        if (!history || !Array.isArray(history.snapshots) || history.snapshots.length > 30 || history.snapshots.some(s => !s || typeof s.id !== 'string' || typeof s.finished_at !== 'string')) throw {code:'invalid_response'};
        this._comparison.history = history.snapshots;
        this._comparison.historyStatus = history.status;
        this._comparison.historyLoaded = true;
        this._comparisonHistoryContext = {...context};
      }
      if (!current()) return false;
      if (this._comparison.history.length < 2) {
        this._comparison.state = ['unavailable','save_failed','unloaded'].includes(this._comparison.historyStatus) ? 'error' : 'no_data';
        this._comparison.error = this._comparison.state === 'error' ? 'history_unavailable' : '';
        return true;
      }
      const command = {type:'ha_network_map/compare_scans'};
      if (before) command.before_id = before;
      if (after) command.after_id = after;
      const data = await hass.callWS(command);
      if (!current()) return false;
      if (!this._validComparisonProof(data) || !Array.isArray(data.changes) || data.changes.length > 1024 || !Array.isArray(data.reasons) || data.reasons.some(r => typeof r !== 'string') || !data.counts || Object.values(data.counts).some(n => (data.comparable === false && n === null) ? false : !Number.isInteger(n) || n < 0) || data.changes.some(row => !row || !['new','not_in_scan','ip_changed','unchanged','unknown'].includes(row.kind) || [row.before,row.after].some(r => r && (!Array.isArray(r.open_ports) || typeof r.reachable !== 'boolean'))) || !['success','partial','unconfirmed','no_data'].includes(data.state)) throw {code:'invalid_response'};
      // Show the actual server-selected pair, including default latest/previous.
      for (const key of ['before','after']) {
        const actualId=data[key]?.id;
        if (typeof actualId==='string' && this._comparison.history.some(snapshot=>snapshot.id===actualId)) this._comparison[key]=actualId;
      }
      request.before=this._comparison.before;request.after=this._comparison.after;
      wire.before=request.before;wire.after=request.after;
      this._comparison.data = data;
      this._comparison.state = data.state;
      this._comparison.page = 1;
      return true;
    };
    const wire={before,after,context,promise:null};this._comparisonWire=wire;
    const transport=work();
    const releaseWire=()=>{if(this._comparisonWire===wire){this._comparisonWire=null;if(!this._disconnected)this._doRender();}};
    transport.then(releaseWire,releaseWire);
    request.promise = Promise.race([transport,expired]).catch(error => {
      if (!current()) return false;
      this._comparison.state = error.code === 'cancelled' ? 'not_checked' : 'error';
      this._comparison.error = ['deadline','unauthorized','unknown_command','history_unavailable','invalid_response','entry_not_loaded'].includes(error?.code) ? error.code : 'read_failed';
      return true;
    }).finally(() => {
      clearTimeout(timeoutId);
      // Closing the local request rejects any late transport reply; HA WS
      // promises have no cancellation API, and are never retried here.
      if (this._comparisonRequest === request) {
        this._comparisonRequest = null;
        this._doRender();
      }
    });
    wire.promise=request.promise;
    this._doRender();
    return request.promise;
  }

  _comparisonReason(reason) {
    if (reason === 'entry_not_loaded') return this._notLoadedMessage();
    const text = {
      no_ip:['No IP; target skipped','Brak IP; cel pominięty'], public_ip:['Public IP skipped by policy','Publiczny IP pominięty zgodnie z ustawieniem'], device_cap:['Device limit reached','Osiągnięto limit urządzeń'], zeroconf_cap:['Zeroconf cache limit','Limit cache Zeroconf'], dhcp_cap:['DHCP cache limit','Limit cache DHCP'], zeroconf_unreadable:['Zeroconf cache unreadable','Nie udało się odczytać cache Zeroconf'], dhcp_unreadable:['DHCP cache unreadable','Nie udało się odczytać cache DHCP'], unknown_identity:['Missing or ambiguous identity','Brakująca lub niejednoznaczna tożsamość'], missing_pair:['Two saved scans needed','Potrzebne dwa zapisane skany'], method_mismatch:['Different scan methods','Różne metody skanowania'], scope_mismatch:['Different configured scopes','Różne skonfigurowane zakresy'], mode_mismatch:['Different modes','Różne tryby'], caps_mismatch:['Different limits','Różne limity'], invalid_order:['Select an earlier baseline','Wybierz wcześniejszy skan'], selection_expired:['Selected scan expired','Wybrany skan wygasł'], offline:['Browser offline. Read again when connected.','Przeglądarka offline. Odczytaj ponownie po połączeniu.'], connection:['HA connection unavailable','Brak połączenia z HA'], deadline:['Read deadline reached; no retry was sent','Przekroczono czas odczytu; nie wysłano kolejnej próby'], unauthorized:['History requires administrator permission','Historia wymaga uprawnień administratora'], role:['History requires administrator permission','Historia wymaga uprawnień administratora'], unknown_command:['Update the Network Map integration to read history','Zaktualizuj integrację Network Map, aby odczytać historię'], history_unavailable:['Saved history unavailable','Zapisana historia niedostępna'], invalid_response:['Invalid history response','Nieprawidłowa odpowiedź historii'], context_changed:['Context changed. Read again.','Kontekst się zmienił. Odczytaj ponownie.'], read_failed:['Could not read saved scans','Nie udało się odczytać zapisanych skanów']
    };
    return text[reason]?.[this._lang === 'pl' ? 1 : 0] || reason;
  }

  _comparisonDate(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return String(value || '—');
    // 5.4.3: Home Assistant time zone and clock format, like the rest of the card.
    return nmFormatWhen(date.getTime(), this._hass, { withDate: true });
  }

  _comparisonMeta(snapshot, title) {
    if (!snapshot) return '';
    const pl = this._lang === 'pl';
    const source = snapshot.source === 'ha_server_tcp' ? (pl ? 'Pomiar TCP z hosta HA' : 'TCP measurement from HA host') : snapshot.source;
    const scope = (pl ? 'Urządzenia znane HA; publiczne IP: ' : 'HA-known devices; public IPs: ') + (snapshot.scope?.include_public_ips ? (pl ? 'włączone' : 'included') : (pl ? 'pomijane' : 'excluded'));
    // 5.4.4: devices without an IP and public addresses do not limit a scan; "Skipped" counts them.
    const pairs = [[this._t('comparisonSource'),source], [this._t('comparisonMethod'), 'TCP connect v1; ' + (snapshot.method?.ports || []).join(', ') + '; ' + snapshot.method?.timeout + ' s; ' + snapshot.method?.max_concurrent], [this._t('comparisonScope'),scope], [pl ? 'Tryb / limity' : 'Mode / limits', (snapshot.mode || '') + ' / ' + snapshot.caps?.devices + ' / ' + snapshot.caps?.optional_cache], [this._t('comparisonCoverage'),this._t(snapshot.coverage === 'full' ? 'comparisonFull' : 'comparisonPartial')], [this._t('comparisonCounts'),[snapshot.target_count,snapshot.completed_count,snapshot.discovered_count,snapshot.eligible_count].join(' / ')], [this._t('comparisonSkipped'),Object.entries(snapshot.skipped || {}).map(([key,value]) => this._comparisonReason(key) + ': ' + value).join('; ') || '0'], [this._t('comparisonUnknown'),snapshot.unknown_identity_count], [this._t('comparisonReasons'),(snapshot.reasons || []).filter(r => !['no_ip','public_ip'].includes(r)).map(r => this._comparisonReason(r)).join('; ') || '—']];
    return `<section class="comparison-meta"><h3>${_esc(title)}</h3><p><time datetime="${_esc(snapshot.started_at)}">${_esc(this._comparisonDate(snapshot.started_at))}</time> → <time datetime="${_esc(snapshot.finished_at)}">${_esc(this._comparisonDate(snapshot.finished_at))}</time></p><dl>${pairs.map(([key,value]) => `<div><dt>${_esc(key)}</dt><dd>${_esc(value)}</dd></div>`).join('')}</dl></section>`;
  }

  _renderComparisonTab() {
    if (!this._canScan()) return `<section id="comparison"><p>${_esc(this._t('comparisonAdmin'))}</p></section>`;
    const c = this._comparison, data = c.data;
    const ui = createUiV3({language:this._lang});
    const labels = {new:'comparisonNew',not_in_scan:'comparisonMissing',ip_changed:'comparisonIp',unchanged:'comparisonSame',unknown:'comparisonUnknownRow'};
    // Scans finished in the same minute get seconds, so no two choices read the same.
    const minuteLabels = c.history.map(s => this._comparisonDate(s.finished_at));
    const when = (s, index) => minuteLabels.filter(label => label === minuteLabels[index]).length > 1
      ? nmFormatWhen(Date.parse(s.finished_at), this._hass, { withDate: true, seconds: true }) || minuteLabels[index] : minuteLabels[index];
    const option = (s, index) => `<option value="${_esc(s.id)}">${_esc(when(s, index))} · ${_esc(this._t(s.coverage === 'full' ? 'comparisonFull' : 'comparisonPartial'))}</option>`;
    const select = (id,title,value) => `<label for="${id}">${_esc(title)}<select id="${id}"><option value="">${_esc(title)}</option>${c.history.map(option).join('')}</select></label>`;
    // 5.4.3: fewer than two saved scans is an empty state, never one scan
    // offered (or compared) against itself.
    const needsTwo = c.historyLoaded && c.history.length < 2 && c.state !== 'error' && c.state !== 'loading';
    const status = needsTwo
      ? `<div class="comparison-empty" data-comparison-empty><p><strong>${_esc(this._t('comparisonNeedsTwo'))}</strong></p>${c.history.length === 1 ? `<p>${_esc(this._t('comparisonNeedsTwoHint'))}</p>` : ''}</div>`
      : `${ui.statusHtml(c.state === 'loading' ? 'not_checked' : c.state)}${c.error ? '<p>' + _esc(this._comparisonReason(c.error)) + '</p>' : ''}`;
    let h = `<section id="comparison" aria-labelledby="comparison-title"><h2 id="comparison-title">${_esc(this._t('comparisonTab'))}</h2><div class="comparison-controls"><button type="button" id="comparison-read" ${c.state === 'loading' || this._comparisonWire ? 'disabled' : ''}>${_esc(this._t(c.state === 'loading' ? 'comparisonLoading' : 'comparisonRead'))}</button>${c.history.length >= 2 ? select('comparison-before',this._t('comparisonBefore'),c.before) + select('comparison-after',this._t('comparisonAfter'),c.after) : ''}</div><div aria-live="polite">${status}</div>${needsTwo ? '' : `<p>${_esc(this._t('comparisonAbsence'))}</p>`}`;
    if (c.historyStatus) h += `<p>${_esc(this._t('comparisonStatus'))}: ${_esc({ready:this._lang === 'pl' ? 'Gotowa' : 'Ready',empty:this._lang === 'pl' ? 'Pusta' : 'Empty',migrated:this._lang === 'pl' ? 'Odczyt po migracji w pamięci' : 'Read after in-memory migration',unavailable:this._comparisonReason('history_unavailable'),unloaded:this._comparisonReason('history_unavailable'),save_failed:this._lang === 'pl' ? 'Ostatni zapis nieudany' : 'Last save failed'}[c.historyStatus] || c.historyStatus)}</p>`;
    if (!data) return h + (needsTwo ? '' : `<p>${_esc(this._t('comparisonNoData'))}</p>`) + '</section>';
    if (data.reasons.length) h += `<p>${_esc(this._t('comparisonReasons'))}: ${_esc(data.reasons.map(r => this._comparisonReason(r)).join('; '))}</p>`;
    // 5.4.4: a new device that did not answer is counted apart, because "New
    // device detected" reports a device only once it answers.
    const silentNew = row => row.kind === 'new' && row.after?.reachable === false;
    const rowLabel = row => this._t(silentNew(row) ? 'comparisonNewSilent' : labels[row.kind] || 'comparisonUnknownRow');
    const silent = data.changes.filter(silentNew).length;
    const counts = Object.entries(data.counts).flatMap(([key,count]) => key === 'new' && silent ? [['new',count - silent],['comparisonNewSilent',silent]] : [[key,count]]);
    h += `<div class="comparison-counts">${counts.map(([key,count]) => `<span><strong>${_esc(data.comparable === true ? count : '—')}</strong>${_esc(this._t(labels[key] || key))}</span>`).join('')}</div>`;
    if (data.comparable === true) h += `<p data-comparison-new-hint>${_esc(this._t('comparisonNewHint'))}</p>`;
    const pageCount = Math.max(1,Math.ceil(data.changes.length/20));
    c.page = Math.max(1,Math.min(c.page,pageCount));
    const rows = data.changes.slice((c.page-1)*20,c.page*20);
    h += `<ul class="comparison-records">${rows.map((row,index) => `<li><button id="comparison-row-${(c.page-1)*20+index}" data-comparison-detail="${(c.page-1)*20+index}"><strong>${_esc(row.after?.name || row.before?.name || '—')}</strong><span>${_esc(rowLabel(row))}</span><span class="mn">${_esc(row.before?.ip || '—')} → ${_esc(row.after?.ip || '—')}</span></button></li>`).join('')}</ul><nav class="comparison-controls" aria-label="${_esc(this._t('comparisonTab'))}"><button id="comparison-prev" ${c.page <= 1 ? 'disabled' : ''}>${_esc(this._t('previous'))}</button><span>${c.page} / ${pageCount} · ${data.changes.length}</span><button id="comparison-next" ${c.page >= pageCount ? 'disabled' : ''}>${_esc(this._t('next'))}</button></nav>`;
    if (c.detail !== null && data.changes[c.detail]) {
      const row = data.changes[c.detail];
      h += `<section id="comparison-detail" aria-labelledby="comparison-detail-title"><h3 id="comparison-detail-title">${_esc(this._t('comparisonDetails'))}</h3><p>${_esc(this._t('comparisonIdentity'))}: ${_esc(row.stable_id || this._t('comparisonUnknownRow'))}</p><p>${_esc(this._t('comparisonOldIp'))}: ${_esc(row.before?.ip || '—')} → ${_esc(this._t('comparisonNewIp'))}: ${_esc(row.after?.ip || '—')}</p><p>${_esc(this._t('comparisonTCP'))}: ${_esc(row.before ? String(row.before.reachable) + ' / ' + row.before.open_ports.join(', ') : '—')} → ${_esc(row.after ? String(row.after.reachable) + ' / ' + row.after.open_ports.join(', ') : '—')}</p><button id="comparison-close">${_esc(this._t('close'))}</button></section>`;
    }
    h += `<details id="comparison-evidence" ${c.evidenceOpen ? 'open' : ''}><summary>${_esc(this._lang === 'pl' ? 'Szczegóły pomiarów i zakresu' : 'Measurement and scope details')}</summary><div class="comparison-metadata">${this._comparisonMeta(data.before,this._t('comparisonBefore'))}${this._comparisonMeta(data.after,this._t('comparisonAfter'))}</div></details>`;
    return h + '</section>';
  }

  _bindComparisonEvents() {
    const c = this._comparison;
    const evidence = this.shadowRoot.querySelector('#comparison-evidence');
    _nmOn(evidence, 'toggle', () => { c.evidenceOpen = evidence.open; });
    _nmOn(this.shadowRoot.querySelector('#comparison-read'), 'click', () => {
      this._invalidateComparison(); this._loadComparison();
    });
    for (const key of ['before','after']) {
      const select = this.shadowRoot.querySelector('#comparison-' + key);
      if (!select) continue;
      select.value = c[key];
      _nmOn(select, 'change', () => { c[key] = select.value; c.detail = null; this._loadComparison(); });
    }
    for (const [id,delta] of [['comparison-prev',-1],['comparison-next',1]]) {
      _nmOn(this.shadowRoot.querySelector('#'+id), 'click', () => {c.page += delta;c.detail = null;this._doRender();});
    }
    this.shadowRoot.querySelectorAll('[data-comparison-detail]').forEach(button => _nmOn(button, 'click', () => {c.detail=Number(button.dataset.comparisonDetail);this._doRender();}));
    _nmOn(this.shadowRoot.querySelector('#comparison-close'), 'click', () => {const index=c.detail;c.detail=null;this._doRender();this.shadowRoot.querySelector('#comparison-row-'+index)?.focus();});
  }

  _categoryLabel(category) {
    const keys = { Phone: 'categoryPhone', Tablet: 'categoryTablet', Computer: 'categoryComputer', Router: 'categoryRouter', Camera: 'categoryCamera', 'Smart Home': 'categorySmartHome', Media: 'categoryMedia', Other: 'categoryOther' };
    return keys[category] ? this._t(keys[category]) : category;
  }

  // Administrators: same wording as the integration's `entry_not_loaded`
  // translation. Other users cannot open Settings, so they are told whom to ask.
  _notLoadedMessage() {
    const pl = this._lang === 'pl';
    if (!this._canScan()) {
      return pl ? 'Mapa sieci nie jest załadowana. Poproś administratora o sprawdzenie integracji.'
        : 'Network Map is not loaded. Ask an administrator to check the integration.';
    }
    return pl
      ? 'Mapa sieci nie jest załadowana. W menu Ustawienia → Urządzenia oraz usługi znajdź integrację „Network Map” i dodaj ją, włącz albo przeładuj.'
      : 'Network Map is not loaded. In Settings → Devices & services, find “Network Map” and add, enable or reload it.';
  }

  _integrationMissingHint() {
    if (!this._canScan()) {
      return (this._lang === 'pl')
        ? 'Brak integracji Network Map. Poproś administratora o jej sprawdzenie.'
        : 'The Network Map integration is missing. Ask an administrator to check it.';
    }
    return (this._lang === 'pl')
      ? 'Brak integracji ha_network_map. Zainstaluj ją z HACS i dodaj w menu Ustawienia → Urządzenia oraz usługi.'
      : 'The ha_network_map integration is missing. Install it from HACS and add it under Settings → Devices & services.';
  }

  // v5: the v4 browser-side _scanSubnet/_pingIp/_persistScanResults path
  // is gone — see comment on _scanAllSubnets above. These stubs only
  // exist so any caller that wasn't migrated never blows up.
  async _scanSubnet() { return; }
  async _pingIp() { return false; }
  _persistScanResults() { /* no-op in v5 */ }
  _loadCachedScanResults() { /* no-op in v5 */ }

  _cat(name, attr) {
    const a = (name + ' ' + ((attr && attr.model) || '') + ' ' + ((attr && attr.manufacturer) || '')).toLowerCase();
    if (/phone|iphone|android|mobile|pixel|galaxy/.test(a)) return 'Phone';
    if (/tablet|ipad/.test(a)) return 'Tablet';
    if (/computer|laptop|pc|mac|desktop/.test(a)) return 'Computer';
    if (/router|gateway|access.?point|ap |mesh|wifi/.test(a)) return 'Router';
    if (/camera|doorbell|ring/.test(a)) return 'Camera';
    if (/light|bulb|lamp/.test(a)) return 'Smart Home';
    if (/sensor|motion|temperature/.test(a)) return 'Smart Home';
    if (/tv|media|kodi|plex/.test(a)) return 'Media';
    if (/voice|echo|alexa/.test(a)) return 'Smart Home';
    return 'Other';
  }

  _icon(name, attr, category = this._cat(name, attr)) {
    const c = category;
    return ({
      Phone: '📱', Tablet: '📲', Computer: '💻', Router: '📡',
      Camera: '📷', 'Smart Home': '🏠', Media: '📺', Other: '📡'
    })[c] || '📡';
  }

  _buildDeviceList() {
    const selectedId = this.selectedDevice?.preferenceId;
    this._migrateBindings();
    this.devices = [];
    const seen = new Set();
    const admin = this._canScan();
    // The integration is the only discovery source. Mixing its rows with
    // browser-side trackers duplicated devices and admitted addressless rows.
    if (Array.isArray(this._integrationDevices)) {
      for (const d of this._integrationDevices) {
        if (!d) continue;
        const dedupeKey = d.mac || d.ip || d.key;
        if (!dedupeKey || seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        if (d.ip) seen.add(d.ip);
        const name = d.name || d.ip || d.mac || this._t('unnamedDevice');
        const preferenceId = this._preferenceId(d);
        const preference = this._devicePrefs[preferenceId] || {};
        // d.hidden arrives only when an administrator asked for hidden rows;
        // otherwise the integration has already left hidden devices out.
        // Hiding is an administrator choice (5.4.2): a household member sees
        // the shared view, and older browser-only flags no longer apply.
        const hidden = d.hidden === true || (admin && preference.hidden === true);
        if (hidden && !(admin && this._showHidden)) continue;
        const category = ['Phone', 'Tablet', 'Computer', 'Router', 'Camera', 'Smart Home', 'Media', 'Other'].includes(preference.category) ? preference.category : this._cat(name, { manufacturer: d.manufacturer, model: d.model });
        this.devices.push({
          key: d.key, device_id: d.device_id || null, kind: d.kind || 'network', preferenceId,
          ip: d.ip || null,
          mac: d.mac || null,
          manufacturer: d.manufacturer || null,
          model: d.model || null,
          name,
          category,
          icon: this._icon(name, { manufacturer: d.manufacturer, model: d.model }, category),
          reachable: (d.reachable === true) ? true : (d.reachable === false ? false : null),
          entity_id: (d.entity_ids && d.entity_ids[0]) || null,
          entity_ids: d.entity_ids || [],
          state: null,
          source_type: null,
          sources: d.sources || [],
          open_ports: d.open_ports || [],
          lastSeen: null,
          hidden,
          binding: this._bindings[preferenceId] || null
        });
        // 5.4.3: one HA entity per device for the column, the counter and the
        // details: a manual link wins, otherwise the integration's own entity.
        const row = this.devices[this.devices.length - 1];
        row.haEntity = row.binding || row.entity_id || null;
      }
    }

    if (selectedId) this.selectedDevice = this.devices.find(d => d.preferenceId === selectedId) || null;
    this._filterSort();
  }

  _filterSort() {
    let f = this.devices.slice();
    if (this._addressFilter === 'ip') f = f.filter(d => !!d.ip);
    if (this._addressFilter === 'mac_only') f = f.filter(d => !!d.mac && !d.ip);
    if (this._addressFilter === 'no_address') f = f.filter(d => !d.mac && !d.ip);
    if (this._catFilter && this._catFilter !== 'all') {
      f = f.filter(d => d.category === this._catFilter);
    }
    if (this.searchQuery) {
      const q = this.searchQuery.toLowerCase();
      f = f.filter(d =>
        (d.name && d.name.toLowerCase().includes(q)) ||
        (d.ip && d.ip.includes(q)) ||
        (d.mac && d.mac.toLowerCase().includes(q)) ||
        (d.manufacturer && d.manufacturer.toLowerCase().includes(q))
      );
    }

    f.sort((a, b) => {
      let av, bv;
      if (this.sortBy === 'reachable') {
        av = a.reachable ? 0 : 1;
        bv = b.reachable ? 0 : 1;
      } else if (this.sortBy === 'category') {
        av = a.category;
        bv = b.category;
      } else if (this.sortBy === 'ip') {
        const r = _nmCompareIp(a.ip, b.ip);
        return this.sortDesc ? -r : r;
      } else {
        av = a.name;
        bv = b.name;
      }
      const r = av < bv ? -1 : av > bv ? 1 : 0;
      return this.sortDesc ? -r : r;
    });

    this.filteredDevices = f;
    // Do NOT reset the page here. _filterSort() runs on every hass-driven
    // rebuild, so resetting would snap the table back to page 1 ~every second
    // on busy networks. Page reset lives in the search/filter/sort handlers.
    const _tp = Math.max(1, Math.ceil(f.length / this._pageSize));
    if (this._currentPage > _tp) this._currentPage = _tp;
  }

  _isEditing() {
    const ae = this.shadowRoot && this.shadowRoot.activeElement;
    if (!ae) return false;
    const t = (ae.tagName || '').toUpperCase();
    return t === 'INPUT' || t === 'TEXTAREA';
  }

  _scanActionHtml(ui) {
    const action = this._scanAction?.state || 'not_checked';
    // Without an outcome from this browser, show the server's last completed
    // scan instead of "Not checked" (a scan may have run from elsewhere).
    // 5.4.3: while Repairs reports that scans cannot reach the network, the
    // card says so too; the last successful scan is extra information only.
    const issue = this._scanIssue;
    if (issue && (action === 'success' || (action === 'not_checked' && this._serverScanAt))) {
      const last = this._serverScanAt ? ' <span class="scan-last">' + _esc(this._t('lastSuccessfulScan') + ' ' + nmFormatWhen(this._serverScanAt, this._hass)) + '</span>' : '';
      return '<span class="ht-result-state ht-result-state--unconfirmed" data-result-state="warning"><span aria-hidden="true">⚠</span> ' + _esc(this._t('scanWarning')) + '</span>'
        + ' <span class="scan-issue" data-scan-issue="' + _esc(issue) + '">' + _esc(this._t(issue === 'scan_blocked' ? 'scanIssueBlocked' : 'scanIssueNoNetwork') + (this._canScan() ? ' ' + this._t('scanIssueRepairs') : '')) + '</span>' + last;
    }
    if (action === 'not_checked' && this._serverScanAt) {
      const when = nmFormatWhen(this._serverScanAt, this._hass);
      return ui.statusHtml('success') + ' ' + _esc(this._t('lastSuccessfulScan') + ' ' + when);
    }
    // 5.4.3: before the first scan anywhere, say so and what to do.
    if (action === 'not_checked' && this._serverScanRead && !this._serverScanAt) {
      return ui.statusHtml(action) + ' <span class="no-scan-hint">' + _esc(this._t(this._canScan() ? 'noScanYetAdmin' : 'noScanYetUser')) + '</span>';
    }
    return ui.statusHtml(action) + (this._scanAction?.reason ? ' ' + _esc(this._scanMessage(this._scanAction.reason)) : '');
  }

  _renderSegments() {
    // Ordered [key, html]; each html is one element marked data-nm-seg=key, so
    // a background refresh replaces only the segments whose markup changed.
    const ui = createUiV3({language:this._lang});
    let content;
    // Administrator-only controls and views are left out for other users, not
    // shown disabled. Saved scan comparison is administrator-only.
    const admin = this._canScan();
    const tab = this.activeTab === 'comparison' && !admin ? 'devices' : this.activeTab;
    // A scan overlays the current content instead of replacing it.
    switch (tab) {
      case 'devices': content = this._deviceSegments(); break;
      case 'topology': content = [['tab-topology', '<div data-nm-seg="tab-topology">' + this._renderTopologyTab() + '</div>']]; break;
      case 'bindings': content = [['tab-bindings', '<div data-nm-seg="tab-bindings">' + this._renderBindingsTab() + '</div>']]; break;
      case 'comparison': content = [['tab-comparison', '<div data-nm-seg="tab-comparison">' + this._renderComparisonTab() + '</div>']]; break;
      default: content = [];
    }
    const visibleTabs = this._layout?.tabs || NM_TABS;
    const tabButton = (id, label) => visibleTabs.includes(id) && (id !== 'comparison' || admin) ? '<button class="tab-btn ' + (tab === id ? 'active' : '') + '" id="tab-' + id + '" data-tab="' + id + '">' + label + '</button>' : '';
    const headerFooter = (this._lastScanTime ? '<span style="font-size:11px;color:var(--bento-text-secondary);">' + this._t('scanned') + ' ' + _esc(nmFormatWhen(this._lastScanTime, this._hass)) + '</span>' : '') +
      (admin ? '<button class="rb" id="rescanBtn"' + (this._scanInProgress ? ' disabled' : '') + '>🔄 ' + (this._lang === 'pl' ? 'Skanuj' : 'Rescan') + '</button>' : '');
    const segments = [
      // Without the administrator's Scan button the empty row is left out too.
      ['header', '<div class="card-header-wrapper" data-nm-seg="header">' +
        (this._showTitle() ? '<div class="card-header">📡 ' + _esc(this._displayTitle()) + '</div>' : '') +
        (headerFooter ? '<div class="header-footer">' + headerFooter + '</div>' : '') +
        '</div>'],
      ['tabs', '<div class="tabs" data-nm-seg="tabs">' +
        tabButton('devices', this._t('devicesTab')) +
        tabButton('topology', this._t('topologyTab')) +
        tabButton('comparison', this._t('comparisonTab')) +
        tabButton('bindings', this._t('bindingsTab')) +
        '</div>'],
    ];
    // show_header: false drops the title row (and its Rescan button); the tabs stay.
    if (this._layout?.show_header === false) segments.shift();
    if (this._scanError) segments.push(['error', '<div data-nm-seg="error" style="margin:8px 12px;padding:10px 14px;background:var(--bento-error-light);color:var(--error-text);border:1px solid var(--bento-error-border);border-radius:var(--bento-radius-sm);font-size:13px;">⚠️ ' + ui.statusHtml('error') + ' ' + _esc(this._scanMessage(this._scanError)) + (this._listError ? ' <button type="button" class="rb" id="retryDevices">' + this._t('retry') + '</button>' : '') + '</div>']);
    if (this._hiddenError) segments.push(['hidden-error', '<div role="alert" data-nm-seg="hidden-error" style="margin:8px 12px;padding:10px 14px;background:var(--bento-error-light);color:var(--error-text);border:1px solid var(--bento-error-border);border-radius:var(--bento-radius-sm);font-size:13px;">' + ui.statusHtml('error') + ' ' + _esc(this._hiddenError === 'entry_not_loaded' ? this._notLoadedMessage() : this._t('hiddenSaveFailed')) + '</div>']);
    const undo = this._undoHideHtml();
    if (undo) segments.push(['undo', undo]);
    const newDevices = this._newDevicesHtml();
    if (newDevices) segments.push(['new-devices', newDevices]);
    segments.push(['action', '<div id="scanActionResult" data-nm-seg="action" role="status" style="margin:8px 12px;">' + this._scanActionHtml(ui) + '</div>']);
    segments.push(...content);
    if (this._scanInProgress) segments.push(['overlay', _nmSeg('overlay', this._renderScanOverlay())]);
    return segments;
  }

  _patchSegments(card, segments, support) {
    // Returns saved scroll positions, or null when a full render is required.
    const previous = this._segmentHtml;
    if (!previous || new Set(segments.map(([key]) => key)).size !== segments.length) return null;
    const nodes = new Map();
    for (const el of Array.from(card.children)) { const key = el.getAttribute('data-nm-seg'); if (key) nodes.set(key, el); }
    for (const key of previous.keys()) if (!nodes.has(key)) return null;
    // Parse every changed segment before touching the live DOM.
    const template = this.ownerDocument.createElement('template');
    const fresh = new Map();
    for (const [key, html] of segments) {
      if (nodes.has(key) && previous.get(key) === html) continue;
      template.innerHTML = html;
      const node = template.content.firstElementChild;
      if (!node || template.content.childNodes.length !== 1 || node.getAttribute('data-nm-seg') !== key) return null;
      fresh.set(key, node);
    }
    const wanted = new Set(segments.map(([key]) => key));
    const scroll = [];
    for (const [key, el] of nodes) if (!wanted.has(key)) { el.remove(); nodes.delete(key); }
    let prev = null;
    for (const [key] of segments) {
      let el = nodes.get(key);
      const node = fresh.get(key);
      if (node && el) { scroll.push(..._nmScrollSnapshot(el)); el.replaceWith(node); el = node; }
      else if (node) { el = node; if (prev) prev.after(el); else card.prepend(el); }
      prev = el;
    }
    if (support !== this._supportHtml) {
      const old = Array.from(this.shadowRoot.children).find(el => el.classList?.contains('donate-section'));
      template.innerHTML = support;
      const node = template.content.firstElementChild;
      if (old && node) old.replaceWith(node); else if (old) old.remove(); else if (node) card.after(node);
    }
    return scroll;
  }

  _doRender() {
    if (!this._hass) return;
    if (this._isSmall()) { this._renderSmall(); return; }
    const familyFocus = _rememberFamilyFocus(this);
    const recordFocus = _rememberFamilyRecords(this);
    const css = this._css();
    const segments = this._renderSegments();
    const shell = css + '<div class="card' + (this.config.compact === true ? ' compact' : '') + '">';
    const html = shell + segments.map(([, segment]) => segment).join('') + '</div>';

    const support = this._hass?.user?.is_admin && this.config?.show_support !== false && !supportDismissed() ? ownDonateFooter(this._t('supportLabel'), this._t('supportDismiss')) : '';
    this._renderedLang = this._lang;
    this._renderedCanScan = this._canScan();
    if (this._lastHtml === html + support) { _bindFamilyNavigation(this); _bindFamilyRecords(this); return; }
    // Preserve focus + caret across the full innerHTML rebuild so typing in an
    // input (search / subnet / config) survives data-driven re-renders instead
    // of dropping a character per refresh.
    const _ae = this.shadowRoot.activeElement;
    const _fid = _ae && _ae.id;
    let _ss = null, _se = null, _sd = null;
    try { if (_ae) { _ss = _ae.selectionStart; _se = _ae.selectionEnd; _sd = _ae.selectionDirection; } } catch (e) {}
    // Stale-while-revalidate: with an unchanged shell, replace only changed
    // segments; untouched nodes keep focus, open details, scroll and hover.
    const card = this._lastHtml && this._renderedShell === shell
      ? Array.from(this.shadowRoot.children).find(el => el.classList?.contains('card')) : null;
    let scroll = card ? this._patchSegments(card, segments, support) : null;
    const patched = scroll !== null;
    if (!patched) {
      scroll = _nmScrollSnapshot(this.shadowRoot);
      this.shadowRoot.innerHTML = html + support;
      this._syncPanelToolbar();
    }
    this._lastHtml = html + support;
    this._renderedShell = shell;
    this._segmentHtml = new Map(segments);
    this._supportHtml = support;
    this._bindEvents();
    const lost = !patched || (_ae && !_ae.isConnected);
    if (_fid && lost) {
      const _el = this.shadowRoot.getElementById(_fid) || ((_fid.startsWith('device-detail-') || _fid.startsWith('topology-device-')) ? this.shadowRoot.getElementById('sI') || this.shadowRoot.getElementById('tab-' + this.activeTab) : null);
      if (_el) { try { _el.focus({ preventScroll: true }); if (_ss != null && _el.setSelectionRange) _el.setSelectionRange(_ss, _se, _sd || 'none'); } catch (e) {} }
    }
    _bindFamilyNavigation(this, lost ? familyFocus : null);
    _bindFamilyRecords(this, lost ? recordFocus : null);
    _nmRestoreScroll(this.shadowRoot, scroll);
  }

  _renderScanOverlay() {
    const prog = Math.round((this._scanProgress.current / (this._scanProgress.total || 1)) * 100);
    return '<div style="position:absolute;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,.3);display:flex;align-items:center;justify-content:center;z-index:1000;border-radius:var(--bento-radius-md)">' +
      '<div style="background:var(--bento-card);padding:32px;border-radius:var(--bento-radius-md);text-align:center">' +
      '<div style="font-size:32px;margin-bottom:16px">⏳</div>' +
      '<div style="font-size:16px;font-weight:500;margin-bottom:16px;color:var(--bento-text)">' + this._t('scanningNetwork') + '</div>' +
      '<div style="width:200px;height:4px;background:var(--bento-border);border-radius:2px;margin-bottom:8px;overflow:hidden">' +
      '<div style="width:' + prog + '%;height:100%;background:var(--bento-primary);transition:width .3s"></div>' +
      '</div>' +
      '<div style="font-size:12px;color:var(--bento-text-secondary)">' + this._scanProgress.current + '/' + this._scanProgress.total + '</div>' +
      '</div>' +
      '</div>';
  }

  _renderDevicesTab() {
    return this._deviceSegments().map(([, html]) => html).join('');
  }

  _deviceSegments() {
    const segments = [];
    const total = this.devices.length;
    const reachable = this.devices.filter(d => d.reachable === true).length;
    const unreachable = this.devices.filter(d => d.reachable === false).length;
    const unknown = total - reachable - unreachable;
    const bound = this.devices.filter(d => d.haEntity).length;
    const cats = [...new Set(this.devices.map(d => d.category))].sort();

    segments.push(['stats', '<div class="stats-bar" data-nm-seg="stats">' +
      '<div class="stat-mini"><div class="sv">' + total + '</div><div class="sl">' + this._t('totalDevices') + '</div></div>' +
      '<div class="stat-mini so"><div class="sv">' + reachable + '</div><div class="sl">' + this._t('reachableCount') + '</div></div>' +
      '<div class="stat-mini sa"><div class="sv">' + unreachable + '</div><div class="sl">' + this._t('unreachableCount') + '</div></div>' +
      '<div class="stat-mini sz"><div class="sv">' + bound + '</div><div class="sl">' + this._t('boundCount') + '</div></div>' +
      '</div>']);

    // "Show hidden" reveals devices an administrator hid for everyone; only an
    // administrator can read them, so it is left out for other users (5.4.2).
    const showHidden = this._canScan() ? '<label><input id="showHidden" type="checkbox"' + (this._showHidden ? ' checked' : '') + '> ' + this._t('showHidden') + '</label>' : '';
    if (!this.devices.length) {
      segments.push(['toolbar', '<div class="toolbar" data-nm-seg="toolbar"><label><input id="showOther" type="checkbox"' + (this._includeNonNetwork ? ' checked' : '') + '> ' + this._t('showOtherDevices') + '</label>' + showHidden + '</div>']);
      segments.push(['empty', '<div class="es" data-nm-seg="empty">' + this._t('noDevicesFound') + '</div>']);
      return segments;
    }

    if (this.selectedDevice) {
      segments.push(['detail', _nmSeg('detail', this._renderDeviceDetail(this.selectedDevice))]);
    }

    const addressOptions = [['all', this._lang === 'pl' ? 'Wszystkie adresy' : 'All addresses'], ['ip', this._lang === 'pl' ? 'Z adresem IP' : 'Has IP address'], ['mac_only', this._lang === 'pl' ? 'MAC bez IP' : 'MAC without IP'], ['no_address', this._lang === 'pl' ? 'Bez MAC i IP' : 'No MAC or IP']].map(([value, label]) => '<option value="' + value + '"' + (this._addressFilter === value ? ' selected' : '') + '>' + _esc(label) + '</option>').join('');
    const catOpts = cats.map(c => '<option value="' + _esc(c) + '"' + (this._catFilter === c ? ' selected' : '') + '>' + _esc(this._categoryLabel(c)) + '</option>').join('');
    segments.push(['toolbar', '<div class="toolbar" data-nm-seg="toolbar"><input type="text" class="si" id="sI" aria-label="' + _esc(this._t('searchPlaceholder')) + '" placeholder="' + this._t('searchPlaceholder') + '" value="' + _esc(this.searchQuery || '') + '">' +
      '<select class="fs" id="addressFilter" aria-label="' + (this._lang === 'pl' ? 'Filtr adresów' : 'Address filter') + '">' + addressOptions + '</select>' +
      '<select class="fs" id="cF" aria-label="' + _esc(this._t('category')) + '"><option value="all">' + this._t('allCategories') + '</option>' + catOpts + '</select>' +
      '<label><input id="showOther" type="checkbox"' + (this._includeNonNetwork ? ' checked' : '') + '> ' + this._t('showOtherDevices') + '</label>' +
      showHidden + '</div>']);

    const ps = this._pageSize;
    const tp = Math.max(1, Math.ceil(this.filteredDevices.length / ps));
    const pg = Math.min(this._currentPage, tp);
    this._currentPage = pg;
    const items = this.filteredDevices.slice((pg - 1) * ps, pg * ps);

    const sa = (c) => this.sortBy === c ? (this.sortDesc ? ' ▼' : ' ▲') : '';
    let rows = '';
    items.forEach((d, i) => {
      const dot = d.reachable === true ? '<span style="color:var(--success-text)">\u25CF</span>' : d.reachable === false ? '<span style="color:#EF4444">\u25CF</span>' : '<span style="color:var(--bento-text-secondary)">\u2014</span>';
      rows += '<tr data-record-key="' + _esc(d.preferenceId) + '" data-record-name="' + _esc(d.name) + '" data-record-state="' + _esc(d.reachable == null ? this._t('unknownStatus') : d.reachable ? this._t('reachableStatus') : this._t('unreachableStatus')) + '" data-i="' + i + '"><td><button type="button" class="device-detail-button" id="device-detail-' + _esc(d.preferenceId) + '"><span class="di" aria-hidden="true">' + _esc(d.icon) + '</span><span class="dn">' + _esc(d.name) + '</span></button></td>' +
        '<td>' + _esc(this._categoryLabel(d.category)) + '</td>' +
        '<td class="mn">' + _esc(d.ip || '—') + '</td>' +
        '<td class="mn">' + _esc(d.mac || '—') + '</td>' +
        '<td>' + _esc(d.manufacturer || '—') + '</td>' +
        '<td style="text-align:center">' + dot + '</td>' +
        '<td class="ent"><small>' + _esc(d.haEntity || '—') + '</small></td>' +
        '</tr>';
    });

    // The wrapper keeps the family records layout (inserted around .tw) inside
    // this segment, so replacing it never leaves a stale layout behind.
    segments.push(['records', '<div data-nm-seg="records"><div class="tw"><table data-device-records><thead><tr>' +
      '<th data-s="name" aria-sort="' + (this.sortBy === 'name' ? (this.sortDesc ? 'descending' : 'ascending') : 'none') + '"><button type="button" id="sort-name" style="font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:inherit">' + this._t('deviceName') + sa('name') + '</button></th>' +
      '<th data-s="category" aria-sort="' + (this.sortBy === 'category' ? (this.sortDesc ? 'descending' : 'ascending') : 'none') + '"><button type="button" id="sort-category" style="font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:inherit">' + this._t('category') + sa('category') + '</button></th>' +
      '<th data-s="ip" aria-sort="' + (this.sortBy === 'ip' ? (this.sortDesc ? 'descending' : 'ascending') : 'none') + '"><button type="button" id="sort-ip" style="font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:inherit">' + this._t('ipAddress') + sa('ip') + '</button></th>' +
      '<th data-s="mac" aria-sort="' + (this.sortBy === 'mac' ? (this.sortDesc ? 'descending' : 'ascending') : 'none') + '"><button type="button" id="sort-mac" style="font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:inherit">' + this._t('macAddress') + sa('mac') + '</button></th>' +
      '<th data-s="manufacturer" aria-sort="' + (this.sortBy === 'manufacturer' ? (this.sortDesc ? 'descending' : 'ascending') : 'none') + '"><button type="button" id="sort-manufacturer" style="font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:inherit">' + this._t('manufacturer') + sa('manufacturer') + '</button></th>' +
      '<th data-s="reachable" aria-sort="' + (this.sortBy === 'reachable' ? (this.sortDesc ? 'descending' : 'ascending') : 'none') + '"><button type="button" id="sort-reachable" style="font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-align:inherit">' + this._t('reachable') + sa('reachable') + '</button></th>' +
      '<th>' + this._t('haEntity') + '</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div></div>']);

    if (tp > 1) {
      segments.push(['pager', '<div class="pg" data-nm-seg="pager"><button class="pb" id="page-previous" data-p="' + (pg - 1) + '"' + (pg <= 1 ? ' disabled' : '') + '>‹ ' + this._t('previous') + '</button>' +
        '<span class="pi2">' + pg + ' / ' + tp + ' (' + this.filteredDevices.length + ')</span>' +
        '<button class="pb" id="page-next" data-p="' + (pg + 1) + '"' + (pg >= tp ? ' disabled' : '') + '>' + this._t('next') + ' ›</button></div>']);
    }

    return segments;
  }

  _applyHidden(id, hide) {
    // The shared choice replaces any older browser-only flag for this device.
    if (this._devicePrefs[id]?.hidden !== undefined) {
      const { hidden: _legacy, ...rest } = this._devicePrefs[id];
      this._devicePrefs[id] = rest;
      this._saveDevicePrefs();
    }
    for (const row of this._integrationDevices || []) if (row && this._preferenceId(row) === id) row.hidden = hide;
  }

  _offerUndoHide(id, name) {
    this._clearUndoHide();
    this._undoHide = { id, name, inFlight: false };
    this._undoTimer = setTimeout(() => { this._undoTimer = null; this._undoHide = null; if (!this._disconnected) this._doRender(); }, NM_UNDO_MS);
  }

  _clearUndoHide() {
    clearTimeout(this._undoTimer);
    this._undoTimer = null;
    this._undoHide = null;
  }

  async _undoHideDevice() {
    const undo = this._undoHide;
    // One tap is one request; the offer ends with the answer.
    if (!undo || undo.inFlight || !this._canScan() || !this._hass?.callWS) return;
    undo.inFlight = true;
    this._doRender();
    try {
      await this._hass.callWS({ type: 'ha_network_map/set_device_hidden', device: undo.id, hidden: false });
    } catch (err) {
      undo.inFlight = false;
      this._hiddenError = err?.code === 'entry_not_loaded' ? err.code : true;
      if (this._undoHide === undo) this._doRender();
      return;
    }
    this._hiddenError = false;
    if (this._undoHide === undo) this._clearUndoHide();
    this._applyHidden(undo.id, false);
    this._buildDeviceList();
    this._doRender();
    await this._reloadFromApi(); this._doRender();
  }

  _undoHideHtml() {
    const undo = this._undoHide;
    if (!undo || !this._canScan()) return '';
    return '<div data-nm-seg="undo" role="status" class="undo-hide" style="margin:8px 12px;padding:8px 14px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;border:1px solid var(--bento-border,var(--divider-color));border-radius:var(--bento-radius-sm);font-size:13px;">' +
      '<span>' + _esc(this._t('hiddenUndoText').replace('{name}', undo.name || '')) + '</span>' +
      '<button type="button" class="rb" id="undoHide"' + (undo.inFlight ? ' disabled' : '') + '>' + _esc(this._t('undo')) + '</button></div>';
  }

  _renderDeviceDetail(d) {
    let rows = [
      [this._t('deviceName'), _esc(d.icon) + ' ' + _esc(d.name)],
      [this._t('category'), _esc(this._categoryLabel(d.category))],
      [this._t('status'), d.reachable == null ? this._t('unknownStatus') : d.reachable ? this._t('reachableStatus') : this._t('unreachableStatus')],
      [this._t('ipAddress'), _esc(d.ip || '—')],
      [this._t('macAddress'), _esc(d.mac || '—')]
    ];
    if (d.manufacturer) rows.push([this._t('manufacturer'), _esc(d.manufacturer + (d.model ? ' ' + d.model : ''))]);
    if (d.haEntity) rows.push([this._t('entity'), _esc(d.haEntity)]);

    const rh = rows.map(r => '<div class="dr"><span class="dl">' + r[0] + '</span><span class="dv">' + r[1] + '</span></div>').join('');
    const bindHtml = d.reachable ? '<button class="rb" id="bindBtn" data-ip="' + _esc(d.ip || d.name) + '">🔗 ' + this._t('bind') + '</button>' : '';
    const categories = ['Phone', 'Tablet', 'Computer', 'Router', 'Camera', 'Smart Home', 'Media', 'Other'];
    const categorySelect = '<label>' + this._t('category') + ' <select id="deviceCategory" aria-describedby="localPrefsHint">' + categories.map(c => '<option value="' + _esc(c) + '"' + (d.category === c ? ' selected' : '') + '>' + _esc(this._categoryLabel(c)) + '</option>').join('') + '</select></label>';
    // Device pages under /config open only for administrators (5.4.3).
    const links = (d.device_id && this._canScan() ? '<a href="/config/devices/device/' + encodeURIComponent(d.device_id) + '">' + this._t('openDevice') + '</a> ' : '') +
      (d.haEntity ? '<button type="button" class="rb" id="openEntity" data-entity="' + _esc(d.haEntity) + '">' + this._t('openEntity') + '</button>' : '');
    // Hiding is saved in Home Assistant for all users, so only an administrator
    // gets the button; other users see the shared view (5.4.2).
    // 5.4.3: other users see the control greyed out with the reason.
    const admin = this._canScan();
    const hidden = d.hidden === true || !!this._devicePrefs[d.preferenceId]?.hidden;
    const hideButton = admin
      ? '<button class="rb" id="hideDevice"' + (this._hideInFlight ? ' disabled' : '') + '>' + (hidden ? this._t('showDevice') : this._t('hideDevice')) + '</button> '
      : '<button type="button" class="rb" id="hideDeviceLocked" disabled aria-describedby="hideDeviceReason">' + this._t('hideDevice') + '</button> <span id="hideDeviceReason" class="admin-reason">' + _esc(this._t('hideAdminOnly')) + '</span> ';

    return '<div class="dd" id="dD"><button class="dc" id="cD">✕ ' + this._t('close') + '</button><div style="clear:both"></div>' +
      rh + '<div style="margin-top:12px">' + categorySelect + ' ' + hideButton + links + ' ' + bindHtml + '</div>' +
      // 5.4.3 (NM-O3): category and link are this browser's own choice, open
      // to every user; say so, so they do not read as a shared setting.
      '<p class="local-hint" id="localPrefsHint">' + _esc(this._t('localPrefsHint')) + '</p>' +
      (admin ? '<p class="hidden-hint">' + _esc(this._t('hiddenSharedHint')) + '</p>' : '') + '</div>';
  }

  _renderTopologyTab() {
    // ── Empty state ──────────────────────────────────────────────────────────
    if (!this.devices.length) {
      return '<div class="es" style="padding:60px 20px;">' +
        '<div style="font-size:40px;margin-bottom:12px;">🔍</div>' +
        '<div style="font-weight:600;font-size:15px;margin-bottom:6px;color:var(--bento-text);">' +
        (this._lang === 'pl' ? 'Brak urządzeń w topologii' : 'No registry devices in the map') +
        '</div>' +
        '<div style="font-size:12px;color:var(--bento-text-secondary);">' +
        (this._lang === 'pl' ? 'Sprawdź integrację i filtry urządzeń.' : 'Check the integration and device filters.') +
        '</div></div>';
    }

    // ── Category colour palette (Bento tokens) ───────────────────────────────
    const CAT_COLOR = {
      'Router':     { fill: 'var(--bento-primary)',        stroke: 'var(--bento-primary)' },
      'Computer':   { fill: 'var(--bento-info)',           stroke: 'var(--bento-info)' },
      'Phone':      { fill: 'var(--bento-success)',        stroke: 'var(--bento-success)' },
      'Tablet':     { fill: 'var(--bento-success)',        stroke: 'var(--bento-success)' },
      'Camera':     { fill: 'var(--bento-warning)',        stroke: 'var(--bento-warning)' },
      'Smart Home': { fill: 'var(--bento-primary-2)',      stroke: 'var(--bento-primary-2)' },
      'Media':      { fill: 'var(--bento-primary-3)',      stroke: 'var(--bento-primary-3)' },
      'Other':      { fill: 'var(--bento-text-secondary)', stroke: 'var(--bento-text-secondary)' }
    };
    const COLOR_UNREACHABLE_FILL   = 'var(--bento-text-muted)';
    const COLOR_UNREACHABLE_STROKE = 'var(--bento-border)';

    // ── Clutter handling: cap at 24 visible device nodes ────────────────────
    const MAX_NODES = 24;
    let deviceNodes = this.devices.slice();
    let groupNodes  = [];

    if (deviceNodes.length > MAX_NODES) {
      deviceNodes.sort((a, b) => {
        const ar = a.reachable === true ? 0 : a.reachable === false ? 1 : 2;
        const br = b.reachable === true ? 0 : b.reachable === false ? 1 : 2;
        return ar - br;
      });
      const shown  = deviceNodes.slice(0, MAX_NODES);
      const hidden = deviceNodes.slice(MAX_NODES);
      deviceNodes  = shown;
      const byCat  = {};
      hidden.forEach(d => {
        const c = d.category || 'Other';
        byCat[c] = (byCat[c] || 0) + 1;
      });
      Object.keys(byCat).forEach(cat => {
        groupNodes.push({ isSummary: true, category: cat, count: byCat[cat] });
      });
    }

    // ── SVG canvas geometry ──────────────────────────────────────────────────
    // viewBox 800×520 — scales to card width via CSS width:100%.
    // Inner ring (r=155): individual device nodes.
    // Outer ring (r=210): category summary nodes when >40 devices.
    const VW = 800, VH = 520;
    const cx = VW / 2, cy = VH / 2;
    const INNER_R   = 155;
    const OUTER_R   = 210;
    const NODE_R    = 18;
    const HUB_R     = 28;
    const SUMMARY_R = 22;

    // Assign polar angles starting at 12 o'clock (−π/2)
    const total = deviceNodes.length;
    deviceNodes.forEach((d, i) => {
      const angle = (i / total) * Math.PI * 2 - Math.PI / 2;
      d._x = cx + Math.cos(angle) * INNER_R;
      d._y = cy + Math.sin(angle) * INNER_R;
    });
    const gTotal = groupNodes.length;
    groupNodes.forEach((g, i) => {
      const angle = (i / (gTotal || 1)) * Math.PI * 2 - Math.PI / 2;
      g._x = cx + Math.cos(angle) * OUTER_R;
      g._y = cy + Math.sin(angle) * OUTER_R;
    });

    // ── SVG build ────────────────────────────────────────────────────────────
    let svg = '<svg viewBox="0 0 ' + VW + ' ' + VH + '" xmlns="http://www.w3.org/2000/svg"' +
      ' style="width:100%;display:block;background:var(--bento-bg);' +
      'border:1px solid var(--bento-border);border-radius:var(--bento-radius-sm);"' +
      ' role="group" aria-label="Network topology graph">';

    // Defs: hub glow gradient
    svg += '<defs>' +
      '<radialGradient id="nmHubGlow" cx="50%" cy="50%" r="50%">' +
      '<stop offset="0%"   stop-color="var(--bento-primary)" stop-opacity="0.25"/>' +
      '<stop offset="100%" stop-color="var(--bento-primary)" stop-opacity="0"/>' +
      '</radialGradient>' +
      '</defs>';

    // Hub glow halo
    svg += '<circle cx="' + cx + '" cy="' + cy + '" r="52" fill="url(#nmHubGlow)"/>';

    // Connector lines: devices → hub
    deviceNodes.forEach(d => {
      const isReach  = d.reachable === true;
      const isUnknwn = d.reachable === null || d.reachable === undefined;
      const opacity  = isUnknwn ? '0.25' : isReach ? '0.45' : '0.2';
      const dash     = isReach ? '' : ' stroke-dasharray="4 3"';
      svg += '<line x1="' + cx + '" y1="' + cy + '" x2="' + d._x + '" y2="' + d._y + '"' +
        ' stroke="var(--bento-border)" stroke-width="1.5" opacity="' + opacity + '"' + dash + '/>';
    });

    // Connector lines: group summaries → hub
    groupNodes.forEach(g => {
      svg += '<line x1="' + cx + '" y1="' + cy + '" x2="' + g._x + '" y2="' + g._y + '"' +
        ' stroke="var(--bento-border)" stroke-width="1" opacity="0.25" stroke-dasharray="5 4"/>';
    });

    // Device nodes
    deviceNodes.forEach(d => {
      const cat      = d.category || 'Other';
      const catColor = CAT_COLOR[cat] || CAT_COLOR['Other'];
      const isReach  = d.reachable === true;
      const isUnreach = d.reachable === false;
      const fill     = isUnreach ? COLOR_UNREACHABLE_FILL   : catColor.fill;
      const stroke   = isUnreach ? COLOR_UNREACHABLE_STROKE : catColor.stroke;
      const fillOp   = isUnreach ? '0.08' : '0.18';

      svg += '<g id="topology-device-' + _esc(d.preferenceId) + '" tabindex="0" role="img" aria-label="' + _esc(d.name || d.ip || '') + '"><title>' + _esc(d.name || d.ip || '') + '</title>';
      svg += '<circle cx="' + d._x + '" cy="' + d._y + '" r="' + NODE_R + '"' +
        ' fill="' + fill + '" fill-opacity="' + fillOp + '"' +
        ' stroke="' + stroke + '" stroke-width="' + (isReach ? '2' : '1.5') + '"' +
        (isUnreach ? ' stroke-dasharray="3 2"' : '') + '/>';

      // Emoji icon centred in node
      svg += '<text x="' + d._x + '" y="' + d._y + '"' +
        ' text-anchor="middle" dominant-baseline="central"' +
        ' font-size="13" font-family="Apple Color Emoji,Segoe UI Emoji,Noto Color Emoji,sans-serif">' +
        _esc(d.icon || '📡') + '</text>';

      // Dense maps use full hover/focus names instead of overlapping labels.
      if (total <= 12) {
      // Name label below node (max 12 chars)
      const label = String(d.name || d.ip || '').substring(0, 12);
      svg += '<text x="' + d._x + '" y="' + (d._y + NODE_R + 11) + '"' +
        ' text-anchor="middle" font-size="9.5"' +
        ' font-family="Inter,SF Pro,system-ui,sans-serif"' +
        ' fill="var(--bento-text-secondary)" font-weight="500">' +
        _esc(label) + '</text>';
      }

      // Reachability dot (top-right quadrant of node)
      if (d.reachable === true || d.reachable === false) {
        const dotColor = d.reachable ? 'var(--bento-success)' : 'var(--bento-error)';
        svg += '<circle cx="' + (d._x + NODE_R * 0.7) + '" cy="' + (d._y - NODE_R * 0.7) + '"' +
          ' r="4.5" fill="' + dotColor + '" stroke="var(--bento-card)" stroke-width="1.5"/>';
      }
      svg += '</g>';
    });

    // Summary group nodes (outer ring)
    groupNodes.forEach(g => {
      const catColor = CAT_COLOR[g.category] || CAT_COLOR['Other'];
      svg += '<circle cx="' + g._x + '" cy="' + g._y + '" r="' + SUMMARY_R + '"' +
        ' fill="' + catColor.fill + '" fill-opacity="0.12"' +
        ' stroke="' + catColor.stroke + '" stroke-width="1.5" stroke-dasharray="4 3"/>';
      svg += '<text x="' + g._x + '" y="' + g._y + '"' +
        ' text-anchor="middle" dominant-baseline="central"' +
        ' font-size="11" font-weight="700" font-family="Inter,system-ui,sans-serif"' +
        ' fill="color-mix(in srgb,' + catColor.fill + ' 45%,var(--bento-text))">+' + g.count + '</text>';
      svg += '<text x="' + g._x + '" y="' + (g._y + SUMMARY_R + 11) + '"' +
        ' text-anchor="middle" font-size="9" font-family="Inter,system-ui,sans-serif"' +
        ' fill="var(--bento-text-secondary)">' + _esc(this._categoryLabel(g.category)) + '</text>';
    });

    // Hub node (router / HA gateway)
    svg += '<circle cx="' + cx + '" cy="' + cy + '" r="' + HUB_R + '"' +
      ' fill="var(--bento-primary)" fill-opacity="0.18"' +
      ' stroke="var(--bento-primary)" stroke-width="2.5"/>';
    svg += '<text x="' + cx + '" y="' + cy + '"' +
      ' text-anchor="middle" dominant-baseline="central"' +
      ' font-size="18" font-family="Apple Color Emoji,Segoe UI Emoji,Noto Color Emoji,sans-serif">📡</text>';
    const routerLabel = this._routerIp || (this._lang === 'pl' ? 'Mapa urządzeń' : 'Device map');
    svg += '<text x="' + cx + '" y="' + (cy + HUB_R + 12) + '"' +
      ' text-anchor="middle" font-size="9.5" font-weight="600"' +
      ' font-family="SF Mono,Fira Code,monospace" fill="var(--primary-text)">' +
      _esc(routerLabel) + '</text>';

    svg += '</svg>';

    // ── Legend ────────────────────────────────────────────────────────────────
    const reachable   = this.devices.filter(d => d.reachable === true).length;
    const unreachable = this.devices.filter(d => d.reachable === false).length;
    const unknown     = this.devices.length - reachable - unreachable;
    const clipped     = this.devices.length > MAX_NODES ? this.devices.length - MAX_NODES : 0;

    let legend = '<div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:10px;' +
      'font-size:11px;color:var(--bento-text-secondary);align-items:center;">';
    legend += '<span style="display:flex;align-items:center;gap:4px;white-space:nowrap;flex:0 0 auto;">' +
      '<span style="width:8px;height:8px;border-radius:50%;background:var(--bento-success);display:inline-block;"></span>' +
      reachable + ' ' + (this._lang === 'pl' ? 'dostępnych' : 'reachable') + '</span>';
    legend += '<span style="display:flex;align-items:center;gap:4px;white-space:nowrap;flex:0 0 auto;">' +
      '<span style="width:8px;height:8px;border-radius:50%;background:var(--bento-error);display:inline-block;"></span>' +
      unreachable + ' ' + (this._lang === 'pl' ? 'niedostępnych' : 'unreachable') + '</span>';
    if (unknown > 0) {
      legend += '<span style="display:flex;align-items:center;gap:4px;white-space:nowrap;flex:0 0 auto;">' +
        '<span style="width:8px;height:8px;border-radius:50%;background:var(--bento-text-muted);display:inline-block;"></span>' +
        unknown + ' ' + (this._lang === 'pl' ? 'nieznanych' : 'unknown') + '</span>';
    }
    if (clipped > 0) {
      legend += '<span style="margin-left:auto;font-style:italic;">' +
        (this._lang === 'pl' ? 'Pokazano ' + MAX_NODES + ' z ' + this.devices.length : 'Showing ' + MAX_NODES + ' of ' + this.devices.length + ' devices') +
        '</span>';
    }
    legend += '</div>';

    // ── Category key ──────────────────────────────────────────────────────────
    const usedCats = [...new Set(this.devices.map(d => d.category || 'Other'))].sort();
    const catIcons = {
      'Router': '📡', 'Computer': '💻', 'Phone': '📱', 'Tablet': '📲',
      'Camera': '📷', 'Smart Home': '🏠', 'Media': '📺', 'Other': '📡'
    };
    let catKey = '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;">';
    usedCats.forEach(cat => {
      catKey += '<span style="display:flex;align-items:center;gap:4px;font-size:10px;white-space:nowrap;flex:0 0 auto;' +
        'color:var(--bento-text-secondary);background:var(--bento-bg);' +
        'border:1px solid var(--bento-border);border-radius:var(--bento-radius-pill);padding:2px 8px;">' +
        (catIcons[cat] || '📡') + ' ' + _esc(this._categoryLabel(cat)) + '</span>';
    });
    catKey += '</div>';

    const focusedName = '<div class="topology-node-name" role="status" aria-live="polite"' +
      ' style="min-height:1.4em;margin-top:8px;font-size:13px;overflow-wrap:break-word;color:var(--bento-text-secondary)">' +
      (this._lang === 'pl' ? 'Przejdź klawiszem Tab do urządzenia, aby zobaczyć pełną nazwę.' : 'Use Tab to show a device’s full name.') + '</div>';
    return svg + focusedName + legend + catKey;
  }
  _renderSubnetsTab() {
    let h = '<div class="tree-view">';

    h += '<div class="tree-group"><div class="tree-group-header">' +
      '<span class="tree-toggle">▼</span>' +
      '<span class="tree-status-label">' + this._t('currentSubnets') + '</span>' +
      '</div><div class="tree-group-items">';

    if (this._subnets.length === 0) {
      h += '<div class="tree-item"><span style="color:var(--bento-text-secondary)">— ' + this._t('noDevicesFound') + '</span></div>';
    } else {
      this._subnets.forEach(subnet => {
        const isDefault = subnet === this._detectDefaultSubnet();
        h += '<div class="tree-item"><span class="tree-item-name">' + subnet + '.0/24</span>' +
          (isDefault ? '<span style="font-size:10px;color:var(--bento-text-secondary)">(' + this._t('defaultSubnet') + ')</span>' : '') +
          '<button class="rb" style="float:right;font-size:11px" aria-label="' + (this._lang === 'pl' ? 'Usuń podsieć' : 'Remove subnet') + '" data-remove-subnet="' + subnet + '">✕</button>' +
          '</div>';
      });
    }

    h += '</div></div>';

    h += '<div style="margin-top:16px"><div style="display:flex;gap:8px">' +
      '<input type="text" class="si" id="subnetInput" aria-label="' + _esc(this._t('addSubnetLabel')) + '" placeholder="' + this._t('addSubnetLabel') + '" style="flex:1">' +
      '<button class="rb" id="addSubnetBtn">' + (this._lang === 'pl' ? 'Dodaj' : 'Add') + '</button>' +
      (this._canScan() ? '<button class="rb" id="rescanSubnetBtn"' + (this._scanInProgress ? ' disabled' : '') + '>🔄 ' + this._t('rescanAll') + '</button>' : '') +
      '</div></div>';

    return h + '</div>';
  }

  _renderBindingsTab() {
    let h = '<div>' + (this._layout?.show_help === false ? '' : '<p class="bindings-help" style="line-height:1.6;overflow-wrap:break-word">' + _esc(this._t('bindingHelp')) + '</p>');

    // Suggested bindings
    if (this._suggestedBindings.length > 0) {
      h += '<div class="tree-group" style="margin-bottom:16px"><div class="tree-group-header">' +
        '<span class="tree-toggle">▼</span>' +
        '<span class="tree-status-label">' + this._t('suggestedBindings') + ' (' + this._suggestedBindings.length + ')</span>' +
        '</div><div class="tree-group-items">';

      this._suggestedBindings.forEach(sug => {
        h += '<div class="tree-item" style="gap:4px">' +
          '<span class="tree-item-name">' + _esc(sug.deviceName) + ' → ' + _esc(sug.entityName) + '</span>' +
          '<button class="rb" style="font-size:11px" aria-label="' + (this._lang === 'pl' ? 'Akceptuj sugestię powiązania' : 'Accept binding suggestion') + '" data-accept-suggestion="' + _esc(sug.key) + '">✓</button>' +
          '<button class="rb" style="font-size:11px" aria-label="' + (this._lang === 'pl' ? 'Odrzuć sugestię powiązania' : 'Reject binding suggestion') + '" data-reject-suggestion="' + _esc(sug.key) + '">✕</button>' +
          '</div>';
      });

      h += '</div></div>';
    }

    // Current bindings
    const currentBindings = Object.entries(this._bindings).filter(([, entityId]) => entityId);
    if (currentBindings.length > 0) {
      h += '<div class="tree-group"><div class="tree-group-header">' +
        '<span class="tree-toggle">▼</span>' +
        '<span class="tree-status-label">' + this._t('deviceBindings') + ' (' + currentBindings.length + ')</span>' +
        '</div><div class="tree-group-items">';

      currentBindings.forEach(([key, entityId]) => {
        const device = this.devices.find(d => d.preferenceId === key || d.mac === key || d.key === key || d.ip === key || d.name === key);
        const devName = device ? device.name : key;
        h += '<div class="tree-item">' +
          '<span class="tree-item-name">' + _esc(devName) + '</span>' +
          '<span style="color:var(--bento-text-secondary);flex:1">' + _esc(entityId) + '</span>' +
          '<button class="rb" style="font-size:11px" id="unbind-' + _esc(key) + '" aria-label="' + (this._lang === 'pl' ? 'Usuń powiązanie' : 'Remove binding') + '" data-unbind="' + _esc(key) + '">✕</button>' +
          '</div>';
      });

      h += '</div></div>';
    } else {
      h += '<div class="es">' + this._t('noBoundDevices') + '</div>';
    }

    // Manual bind
    if (Object.keys(this._hass?.states || {}).some(e => e.startsWith('device_tracker.'))) {
      h += '<div style="margin-top:16px;padding:16px;background:var(--bento-bg);border-radius:var(--bento-radius-sm)">' +
        '<div style="font-weight:500;margin-bottom:8px">' + this._t('manualBind') + '</div>' +
        '<select class="fs" id="deviceSelect" aria-label="' + _esc(this._t('haEntity')) + '" style="width:100%;margin-bottom:8px">' +
        '<option value="">— ' + this._t('selectEntity') + '</option>';

      Object.keys(this._hass.states).filter(e => e.startsWith('device_tracker.')).forEach(e => {
        h += '<option value="' + _esc(e) + '">' + _esc(this._hass.states[e].attributes?.friendly_name || e) + '</option>';
      });

      h += '</select><button class="rb" id="manualBindBtn" style="width:100%">' + this._t('bind') + '</button>' +
        '</div>';
    }

    return h + '</div>';
  }

  _bindEvents() {
    this._bindComparisonEvents();
    this.shadowRoot.querySelectorAll('svg g[tabindex="0"]').forEach(node => {
      const showName = () => {
        const label = this.shadowRoot.querySelector('.topology-node-name');
        if (label) label.textContent = node.getAttribute('aria-label') || '';
      };
      _nmOn(node, 'focus', showName);
      _nmOn(node, 'mouseover', showName);
    });
    _nmOn(this.shadowRoot.querySelector('.support-dismiss'), 'click', () => {
      try { localStorage.setItem(SUPPORT_DISMISSED_KEY, '1'); } catch (_) {}
      this._doRender();
    });
    // Tab switching
    this.shadowRoot.querySelectorAll('.tab-btn').forEach(btn => {
      _nmOn(btn, 'click', () => {
        const tabId = btn.dataset.tab;
        if (this.activeTab === 'comparison' && tabId !== 'comparison') { this._comparisonEpoch++; this._comparisonRequest?.cancel(); this._comparisonRequest = null; if (this._comparison.state === 'loading') this._comparison.state = 'not_checked'; }
        this.activeTab = tabId;
        if (tabId === 'comparison' && !this._comparison.data && this._comparison.state === 'not_checked') this._loadComparison();
        // Keep the current history state: the full-card window records itself there.
        history.replaceState(history.state, '', location.pathname + '#' + this._toolId + '/' + tabId);
        this._doRender();
      });
    });

    const openEntity = this.shadowRoot.querySelector('#openEntity');
    if (openEntity) {
      _nmOn(openEntity, 'click', () => {
        this.dispatchEvent(new CustomEvent('hass-more-info', {
          detail: { entityId: openEntity.dataset.entity }, bubbles: true, composed: true
        }));
      });
    }

    _nmOn(this.shadowRoot.querySelector('#ackNewDevices'), 'click', () => this._acknowledgeNewDevices(false));
    _nmOn(this.shadowRoot.querySelector('#closeNewDevices'), 'click', () => { this._newDevices = []; this._newDevicesChecked = false; this._doRender(); });

    const retryDevices = this.shadowRoot.querySelector('#retryDevices');
    if (retryDevices) _nmOn(retryDevices, 'click', async () => {
      await this._reloadFromApi();
      this._doRender();
    });

    // Rescan button
    const rescanBtn = this.shadowRoot.querySelector('#rescanBtn');
    if (rescanBtn) {
      _nmOn(rescanBtn, 'click', () => this._scanAllSubnets());
    }

    // Devices tab events
    const sI = this.shadowRoot.querySelector('#sI');
    if (sI) {
      _nmOn(sI, 'input', (e) => {
        this.searchQuery = e.target.value;
        this._currentPage = 1;
        this._filterSort();
        this._doRender();
      });
    }

    const cF = this.shadowRoot.querySelector('#cF');
    if (cF) {
      _nmOn(cF, 'change', (e) => {
        this._catFilter = e.target.value === 'all' ? null : e.target.value;
        this._currentPage = 1;
        this._filterSort();
        this._doRender();
      });
    }

    const addressFilter = this.shadowRoot.querySelector('#addressFilter');
    if (addressFilter) _nmOn(addressFilter, 'change', e => {
      this._addressFilter = e.target.value;
      this._saveViewPrefs();
      this._filterSort();
      this._doRender();
    });

    const showOther = this.shadowRoot.querySelector('#showOther');
    if (showOther) _nmOn(showOther, 'change', async e => {
      this._includeNonNetwork = e.target.checked;
      this._saveViewPrefs();
      await this._reloadFromApi();
      this._doRender();
    });
    const showHidden = this.shadowRoot.querySelector('#showHidden');
    if (showHidden && this._canScan()) _nmOn(showHidden, 'change', async e => {
      this._showHidden = e.target.checked;
      this._buildDeviceList();
      this._doRender();
      await this._reloadFromApi(); this._doRender();
    });
    const deviceCategory = this.shadowRoot.querySelector('#deviceCategory');
    if (deviceCategory && this.selectedDevice) _nmOn(deviceCategory, 'change', e => {
      const id = this.selectedDevice.preferenceId;
      this._devicePrefs[id] = { ...this._devicePrefs[id], category: e.target.value };
      this._saveDevicePrefs();
      this._buildDeviceList();
      this.selectedDevice = this.devices.find(d => d.preferenceId === id) || null;
      this._doRender();
    });
    const hideDevice = this.shadowRoot.querySelector('#hideDevice');
    if (hideDevice && this.selectedDevice && this._canScan()) _nmOn(hideDevice, 'click', async () => {
      const device = this.selectedDevice;
      const id = device.preferenceId;
      const hide = !device.hidden;
      // Only an administrator gets the button; this guards a stale click.
      // One tap is one request: a redraw while saving cannot send another.
      if (!this._canScan() || !this._hass?.callWS || this._hideInFlight) return;
      this._hideInFlight = true;
      hideDevice.disabled = true;
      try {
        await this._hass.callWS({ type: 'ha_network_map/set_device_hidden', device: id, hidden: hide });
      } catch (err) {
        this._hideInFlight = false;
        this._hiddenError = err?.code === 'entry_not_loaded' ? err.code : true;
        hideDevice.disabled = false;
        this._doRender();
        return;
      }
      this._hideInFlight = false;
      this._hiddenError = false;
      this._applyHidden(id, hide);
      // 5.4.3: hiding can be undone for 30 seconds.
      if (hide) this._offerUndoHide(id, device.name);
      else if (this._undoHide?.id === id) this._clearUndoHide();
      this.selectedDevice = null;
      this._buildDeviceList();
      this._doRender();
      await this._reloadFromApi(); this._doRender();
    });
    const undoHide = this.shadowRoot.querySelector('#undoHide');
    if (undoHide && this._undoHide) _nmOn(undoHide, 'click', () => this._undoHideDevice());

    this.shadowRoot.querySelectorAll('th[data-s]').forEach(th => {
      _nmOn(th, 'click', () => {
        const s = th.dataset.s;
        if (this.sortBy === s) this.sortDesc = !this.sortDesc;
        else { this.sortBy = s; this.sortDesc = false; }
        this._currentPage = 1;
        this._filterSort();
        this._doRender();
      });
    });

    this.shadowRoot.querySelectorAll('tbody tr[data-i]').forEach(tr => {
      _nmOn(tr, 'click', () => {
        const idx = parseInt(tr.dataset.i);
        const ps = (this._currentPage - 1) * this._pageSize;
        this.selectedDevice = this.filteredDevices[ps + idx];
        this._doRender();
        this.shadowRoot.querySelector('#cD')?.focus();
      });
    });

    const cD = this.shadowRoot.querySelector('#cD');
    if (cD) {
      _nmOn(cD, 'click', () => {
        const preferenceId = this.selectedDevice?.preferenceId;
        this.selectedDevice = null;
        this._doRender();
        const index = this.filteredDevices.findIndex(d => d.preferenceId === preferenceId);
        const pageStart = (this._currentPage - 1) * this._pageSize;
        if (index >= pageStart && index < pageStart + this._pageSize) {
          _focusFamilyRecord(this, preferenceId, 'device-detail-' + preferenceId);
        } else {
          this.shadowRoot.querySelector('#sI')?.focus();
        }
      });
    }

    this.shadowRoot.querySelectorAll('.pb:not([disabled])').forEach(btn => {
      _nmOn(btn, 'click', () => {
        const p = parseInt(btn.dataset.p);
        if (p > 0) {
          this._currentPage = p;
          this._doRender();
        }
      });
    });

    const bindBtn = this.shadowRoot.querySelector('#bindBtn');
    if (bindBtn) {
      _nmOn(bindBtn, 'click', () => {
        const ip = bindBtn.dataset.ip;
        const trackerEntities = Object.keys(this._hass?.states || {}).filter(e => e.startsWith('device_tracker.'));
        if (trackerEntities.length > 0) {
          const choice = prompt((this._lang === 'pl' ? 'Wybierz ID encji:' : 'Select entity ID:') + '\n\n' + trackerEntities.join('\n'));
          if (choice && trackerEntities.includes(choice)) {
            this._setBinding(this.selectedDevice?.preferenceId || ip, choice);
            this._buildDeviceList();
            this._doRender();
          }
        }
      });
    }

    // Subnets tab events
    const addSubnetBtn = this.shadowRoot.querySelector('#addSubnetBtn');
    if (addSubnetBtn) {
      _nmOn(addSubnetBtn, 'click', () => {
        const input = this.shadowRoot.querySelector('#subnetInput');
        if (input && input.value) {
          if (!this._subnets.includes(input.value)) {
            this._subnets.push(input.value);
            this._saveSubnets();
            input.value = '';
            this._doRender();
          }
        }
      });
    }

    this.shadowRoot.querySelectorAll('[data-remove-subnet]').forEach(btn => {
      _nmOn(btn, 'click', () => {
        const subnet = btn.dataset.removeSubnet;
        this._subnets = this._subnets.filter(s => s !== subnet);
        this._saveSubnets();
        this._doRender();
      });
    });

    const rescanSubnetBtn = this.shadowRoot.querySelector('#rescanSubnetBtn');
    if (rescanSubnetBtn) {
      _nmOn(rescanSubnetBtn, 'click', () => this._scanAllSubnets());
    }

    // Bindings tab events
    this.shadowRoot.querySelectorAll('[data-accept-suggestion]').forEach(btn => {
      _nmOn(btn, 'click', () => {
        const key = btn.dataset.acceptSuggestion;
        const sug = this._suggestedBindings.find(s => s.key === key);
        if (sug) {
          this._setBinding(sug.deviceKey, sug.entityId);
          this._suggestedBindings = this._suggestedBindings.filter(s => s.key !== key);
          this._buildDeviceList();
          this._doRender();
        }
      });
    });

    this.shadowRoot.querySelectorAll('[data-reject-suggestion]').forEach(btn => {
      _nmOn(btn, 'click', () => {
        const key = btn.dataset.rejectSuggestion;
        this._suggestedBindings = this._suggestedBindings.filter(s => s.key !== key);
        this._doRender();
      });
    });

    this.shadowRoot.querySelectorAll('[data-unbind]').forEach(btn => {
      _nmOn(btn, 'click', () => {
        const key = btn.dataset.unbind;
        this._setBinding(key, null);
        this._buildDeviceList();
        this._doRender();
      });
    });

    const manualBindBtn = this.shadowRoot.querySelector('#manualBindBtn');
    if (manualBindBtn) {
      _nmOn(manualBindBtn, 'click', () => {
        const deviceSelect = this.shadowRoot.querySelector('#deviceSelect');
        if (deviceSelect && deviceSelect.value) {
          const entityId = deviceSelect.value;
          const ip = prompt(this._t('bindingTargetPrompt'));
          if (ip) {
            this._setBinding(ip, entityId);
            deviceSelect.value = '';
            this._buildDeviceList();
            this._doRender();
          }
        }
      });
    }
  }

  setActiveTab(tabId) {
    if (NM_TABS.includes(tabId) && this._layout && !this._layout.tabs.includes(tabId)) return;
    if (this.activeTab === 'comparison' && tabId !== 'comparison') { this._comparisonEpoch++; this._comparisonRequest?.cancel(); this._comparisonRequest = null; if (this._comparison.state === 'loading') this._comparison.state = 'not_checked'; }
    this.activeTab = tabId;
    if (tabId === 'comparison' && !this._comparison.data && this._comparison.state === 'not_checked') this._loadComparison();
    this._doRender();
  }

  _css() {
    const NARROW_RULES =
    '  .stats-bar { grid-template-columns: repeat(2, 1fr); }' +
    '  .stat-mini .sv { font-size: 18px; }' +
    '  table { min-width: 400px; }' +
    '  th:nth-child(4), td:nth-child(4),' +
    '  th:nth-child(5), td:nth-child(5),' +
    '  th:nth-child(7), td:nth-child(7) { display: none; }' +
    '  .tab-btn { padding: 8px 12px; font-size: 12px; }' +
    '  .card-header { font-size: 16px; }' +
    '  .toolbar { flex-direction: column; }' +
    // In a column the wide rule's 240 px basis (".toolbar .si") would be a height.
    '  .toolbar input.si { flex: 0 0 auto; }' +
    '  .si { min-width: 0; }';
    const MEDIUM_RULES =
    '  table { min-width: 0; }' +
    '  th, td { padding: 8px; }' +
    '  th, th button { white-space: normal !important; overflow-wrap: break-word; }' +
    '  td.mn { white-space: nowrap; }' +
    '  td.ent { overflow-wrap: anywhere; }';
    return '<style>' + HA_NETWORK_MAP_BENTO_CSS + '\n' + createUiV3({language:this._lang}).css + `
#comparison { min-width:0;overflow-wrap:break-word; }
/* Narrow cards: status pills never wrap; prose breaks only between words when possible. */
.ht-result-state { white-space:nowrap;flex:0 0 auto; }
/* The shared label colours are slightly too light on a tinted background. */
.ht-result-state--success { color:#1e6b35; }
.ht-result-state--partial { color:#835700; }
.ht-result-state--unconfirmed { color:#9a4900; }
.ht-result-state--error { color:#a81f1f; }
.dr { flex-wrap:wrap;gap:4px 12px; }
.dl { flex:0 1 auto;min-width:0; }
.dv { flex:1 1 140px;min-width:0;overflow-wrap:break-word; }
.hidden-hint,.local-hint { margin:8px 0 0;font-size:12px;color:var(--bento-text-secondary);overflow-wrap:break-word; }
.admin-reason { font-size:12px;color:var(--bento-text-secondary);overflow-wrap:break-word; }
#hideDeviceLocked:disabled { opacity:.5;cursor:not-allowed; }
#comparison h2 {font-size:18px;}
.comparison-controls {display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:12px 0;}
#comparison button,#comparison select {min-height:44px;min-width:44px;padding:8px 12px;border:1px solid var(--bento-border);border-radius:8px;background:var(--bento-card);color:var(--bento-text);font:inherit;max-width:100%;}
#comparison button {cursor:pointer;}
#comparison button:disabled {opacity:.6;cursor:default;}
#comparison :focus-visible {outline:2px solid var(--bento-primary);outline-offset:2px;}
#comparison select {font-size:16px !important;}
#comparison label {flex:1 1 220px;min-width:0;display:flex;flex-direction:column;gap:4px;}
#comparison select {width:100%;}
.comparison-metadata {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:12px;}
.comparison-meta,#comparison-detail {border:1px solid var(--bento-border);border-radius:10px;padding:12px;background:var(--bento-bg);min-width:0;}
.comparison-meta h3 {font-size:14px;}
.comparison-meta dl {margin:0;}
.comparison-meta dl>div {display:flex;flex-wrap:wrap;gap:8px;border-top:1px solid var(--bento-border);padding:6px 0;}
.comparison-meta dt {flex:1 1 120px;color:var(--bento-text-secondary);}
.comparison-meta dd {flex:2 1 160px;margin:0;}
.comparison-counts {display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:8px;margin:16px 0;}
.comparison-counts>span {display:flex;flex-direction:column;gap:5px;padding:12px;border:1px solid var(--divider-color,#ccc);border-radius:10px;font-size:12px;}
.comparison-counts strong {font-size:24px;line-height:1.2;font-variant-numeric:tabular-nums;color:var(--primary-text-color);}
#comparison-evidence {margin-top:18px;border-top:1px solid var(--divider-color,#ccc);}
#comparison-evidence summary {cursor:pointer;padding:16px 0;font-weight:600;}
#comparison-evidence summary:focus-visible {outline:2px solid var(--primary-color);outline-offset:2px;}
#comparison .comparison-controls label {flex:1 1 260px;min-width:0;}
#comparison .comparison-controls select {width:100%;min-width:0;}
.comparison-records {list-style:none;margin:0;padding:0;}
.comparison-records li {margin:4px 0;}
.comparison-records button {width:100%;display:flex;flex-wrap:wrap;gap:8px;text-align:left;align-items:center;}
.comparison-records strong {flex:1 1 180px;min-width:0;}
.comparison-records .mn {flex:1 1 220px;min-width:0;overflow-wrap:anywhere;}
@media(max-width:500px) {#comparison .comparison-controls>* {flex:1 1 100%;}#comparison .comparison-records button>* {flex-basis:100%;}}
` +
    '* { box-sizing: border-box; }' +
    ':host { --bp: var(--bento-primary); --bs: var(--bento-success); --be: var(--bento-error); ' +
    '--bbg: var(--bento-bg); --bcard: var(--bento-card); --btxt: var(--bento-text); ' +
    '--btxt2: var(--bento-text-secondary); --brmd: var(--bento-radius-md); ' +
    'font-family: Inter, -apple-system, sans-serif; }' +
    '.card { background: var(--bento-card); border: 1px solid var(--bento-border); ' +

    ':host(.bento-dark) { --bento-bg: var(--primary-background-color, #1a1a2e); --bento-card: var(--card-background-color, #16213e); --bento-text: var(--primary-text-color, #e2e8f0); --bento-text-secondary: var(--secondary-text-color, #94a3b8); --bento-border: var(--divider-color, #334155); --bento-shadow-sm: 0 1px 3px rgba(0,0,0,0.3); }' +    'border-radius: var(--bento-radius-md); box-shadow: var(--bento-shadow-sm); ' +
    'padding: 20px; color: var(--bento-text); position: relative; }' +
    '.card-header-wrapper { border-bottom: 1px solid var(--bento-border); ' +
    'padding-bottom: 12px; margin-bottom: 16px; }' +
    '.card-header { font-size: 20px; font-weight: 600; color: var(--bento-text); ' +
    'margin-bottom: 12px; }' +
    '.header-footer { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }' +
    '.tabs { display: flex; gap: 4px; border-bottom: 2px solid var(--bento-border); ' +
    'margin-bottom: 20px; overflow-x: auto; }' +
    '.tab-btn { padding: 10px 18px; border: none; background: transparent; cursor: pointer; ' +
    'font-size: 13px; font-weight: 500; color: var(--bento-text-secondary); ' +
    'border-bottom: 2px solid transparent; margin-bottom: -2px; white-space: nowrap; }' +
    '.tab-btn:hover { color: var(--primary-text); background: rgba(59,130,246,.08); }' +
    '.tab-btn.active { color: var(--primary-text); border-bottom-color: var(--bento-primary); ' +
    'font-weight: 600; }' +
    '.stats-bar { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); ' +
    'gap: 10px; margin-bottom: 16px; }' +
    '.stat-mini { background: var(--bento-bg); border: 1px solid var(--bento-border); ' +
    'border-radius: var(--bento-radius-sm); padding: 12px; text-align: center; }' +
    '.stat-mini .sv { font-size: 24px; font-weight: 700; color: var(--bento-text); }' +
    '.stat-mini .sl { font-size: 11px; color: var(--bento-text-secondary); ' +
    'text-transform: uppercase; margin-top: 2px; }' +
    '.stat-mini.so .sv { color: var(--success-text); }' +
    '.stat-mini.sa .sv { color: var(--warning-text); }' +
    '.stat-mini.sz .sv { color: var(--primary-text); }' +
    '.toolbar { display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap; }' +
    '.si, .fs { padding: 8px 12px; border: 1.5px solid var(--bento-border); ' +
    'border-radius: var(--bento-radius-xs); font-size: 13px; background: var(--bento-card); ' +
    'color: var(--bento-text); outline: none; }' +
    '.si { flex: 1; min-width: 150px; }' +
    '.si:focus { border-color: var(--bento-primary); box-shadow: 0 0 0 3px rgba(59,130,246,.1); }' +
    '.tw { overflow-x: auto; margin: 0 -4px; padding: 0 4px; }' +
    'table { width: 100%; border-collapse: separate; border-spacing: 0; min-width: 600px; }' +
    'th { background: var(--bento-bg); color: var(--bento-text-secondary); font-size: 11px; ' +
    'font-weight: 600; text-transform: uppercase; padding: 10px 12px; text-align: left; ' +
    'border-bottom: 2px solid var(--bento-border); cursor: pointer; }' +
    'th:hover { color: var(--primary-text); }' +
    'td { padding: 10px 12px; border-bottom: 1px solid var(--bento-border); ' +
    'color: var(--bento-text); font-size: 13px; }' +
    'tr:hover td { background: rgba(59,130,246,.04); }' +
    'tr { cursor: pointer; }' +
    '.di { font-size: 20px; margin-right: 4px; vertical-align: middle; }' +
    '.device-detail-button { padding: 4px 2px; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }' +
    '.dn { font-weight: 500; }' +
    '.ds { font-size: 11px; color: var(--bento-text-muted); }' +
    '.mn { font-family: "SF Mono", monospace; font-size: 12px; color: var(--bento-text-secondary); }' +
    '.dd { background: var(--bento-bg); border: 1px solid var(--bento-border); padding: 16px; ' +
    'border-radius: var(--bento-radius-sm); margin-top: 12px; animation: bf .2s ease-out; }' +
    '@keyframes bf { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; } }' +
    '.dr { display: flex; justify-content: space-between; padding: 6px 0; ' +
    'border-bottom: 1px solid var(--bento-border); }' +
    '.dr:last-child { border-bottom: none; }' +
    '.dl { color: var(--bento-text-secondary); font-size: 12px; font-weight: 500; }' +
    '.dv { color: var(--bento-text); font-size: 12px; text-align: right; }' +
    '.dc { float: right; background: none; border: 1px solid var(--bento-border); ' +
    'border-radius: var(--bento-radius-xs); padding: 4px 10px; cursor: pointer; ' +
    'color: var(--bento-text-secondary); font-size: 12px; }' +
    '.dc:hover { background: var(--bento-error-light); color: var(--error-text); }' +
    '.pg { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px; ' +
    'margin-top: 16px; padding: 12px 0; border-top: 1px solid var(--bento-border); }' +
    '.pb { padding: 6px 12px; border: 1.5px solid var(--bento-border); ' +
    'background: var(--bento-card); color: var(--bento-text); border-radius: var(--bento-radius-xs); ' +
    'cursor: pointer; font-size: 12px; font-weight: 500; }' +
    '.pb:hover:not(:disabled) { background: var(--bento-primary-hover); color: #fff; ' +
    'border-color: var(--bento-primary-hover); }' +
    '.pb:disabled { opacity: .4; cursor: not-allowed; }' +
    '.pi2 { font-size: 12px; color: var(--bento-text-secondary); }' +
    '.tree-view { margin: 0; }' +
    '.tree-group { margin-bottom: 8px; border: 1px solid var(--bento-border); ' +
    'border-radius: var(--bento-radius-sm); overflow: hidden; }' +
    '.tree-group-header { display: flex; align-items: center; gap: 8px; padding: 10px 12px; ' +
    'background: var(--bento-bg); cursor: pointer; user-select: none; }' +
    '.tree-group-header:hover { background: rgba(59,130,246,.04); }' +
    '.tree-toggle { display: inline-block; width: 16px; font-size: 12px; ' +
    'color: var(--bento-text-secondary); }' +
    '.tree-status-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }' +
    '.tree-status-label { font-weight: 500; color: var(--bento-text); flex: 1; font-size: 13px; }' +
    '.tree-group-items { display: flex; flex-direction: column; border-top: 1px solid var(--bento-border); }' +
    '.tree-item { display: flex; align-items: center; gap: 8px; padding: 8px 12px; ' +
    'border-bottom: 1px solid var(--bento-border); cursor: pointer; font-size: 12px; }' +
    '.tree-item:last-child { border-bottom: none; }' +
    '.tree-item:hover { background: rgba(59,130,246,.05); }' +
    '.tree-item-name { font-weight: 500; color: var(--bento-text); flex: 1; }' +
    '.es { text-align: center; padding: 40px 16px; color: var(--bento-text-secondary); }' +
    '.rb { padding: 6px 14px; border: 1.5px solid var(--bento-border); ' +
    'border-radius: var(--bento-radius-xs); background: var(--bento-card); ' +
    'color: var(--bento-text-secondary); font-size: 12px; font-weight: 500; cursor: pointer; }' +
    '.rb:hover:not(:disabled) { background: var(--bento-primary-hover); color: #fff; border-color: var(--bento-primary-hover); }' +
    '.rb:disabled { opacity: .5; cursor: not-allowed; }' +
    '::-webkit-scrollbar { width: 6px; }' +
    '::-webkit-scrollbar-thumb { background: var(--bento-border); border-radius: 3px; }' +
    '@media (max-width: 600px) {' + NARROW_RULES + '}' +
    // 5.4.3: a mid-width card (roughly 600–1100 px: a tablet, or a desktop panel
    // with the sidebar) fits the table without a side scroll: headers and
    // long values wrap, then MAC and manufacturer (also in the details) hide.
    '@container nm-card (max-width: 1100px) {' + MEDIUM_RULES + '}' +
    '@container nm-card (max-width: 900px) { th:nth-child(4), td:nth-child(4) { display: none; } }' +
    '@container nm-card (max-width: 760px) { th:nth-child(5), td:nth-child(5) { display: none; } }' +
    '@container nm-card (max-width: 600px) {' + NARROW_RULES + '}' +
    // 5.4.3: the search field keeps room for its whole hint; when the row has
    // less, it takes a full row of its own instead of shrinking.
    '.toolbar .si { flex: 1 1 240px; min-width: min(100%, 220px) !important; }' +
    _FAMILY_CONTROL_CSS + _FAMILY_RECORD_CSS + '</style>';
  }

  getCardSize() { return LAYOUT.cardSize(this._layout || { variant: null }, NM_LAYOUT); }

  getGridOptions() { return LAYOUT.cardGridOptions(this._layout || { variant: null }, NM_LAYOUT); }
  static getConfigElement() { return document.createElement('ha-network-map-editor'); }
  static getStubConfig() {
    return { type: 'custom:ha-network-map', title: 'Network Map' };
  }
}

LAYOUT.registerCardOnce(window, 'ha-network-map', HaNetworkMap, {
  type: 'ha-network-map',
  name: 'Network Map',
  description: 'Network device reachability map and topology'
});

// Visual editor: Home Assistant's own form with the shared layout schema.
const NM_EDITOR_LABELS = {
  en: { router_ip: 'Router IP', compact: 'Compact spacing (full card)' },
  pl: { router_ip: 'IP routera', compact: 'Kompaktowe odstępy (pełna karta)' },
};
class HaNetworkMapEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._config = {};
  }

  setConfig(config) {
    this._config = { ...(config || {}) };
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  connectedCallback() { this._render(); }

  _language() { return String(this._hass?.language || navigator.language || 'en').startsWith('pl') ? 'pl' : 'en'; }

  // The module schema plus this card's own legacy spacing toggle in the content group.
  _schema(language) {
    const schema = LAYOUT.editorSchema(NM_LAYOUT, { language, config: this._config });
    const content = schema.find(item => item.name === 'content_group');
    if (content) content.schema = [...content.schema, { name: 'compact', selector: { boolean: {} } }];
    return schema;
  }

  // Defaults are shown as values so toggles and lists start in their real state;
  // mergeEditorValue removes them again, so saved YAML stays minimal.
  _formData() {
    let normalized = {};
    try { normalized = LAYOUT.normalizeCardLayoutConfig(this._config, NM_LAYOUT); } catch (_) {}
    const data = { ...this._config };
    for (const key of ['show_header', 'show_help', 'show_support', 'show_icon', 'show_name', 'show_state', 'appearance', 'accent', 'tabs', 'default_tab', 'quick_actions']) if (data[key] === undefined && normalized[key] !== undefined) data[key] = normalized[key];
    for (const key of ['tap_target', 'hold_action', 'double_tap_action']) if (data[key] === undefined && typeof normalized[key] === 'string') data[key] = normalized[key];
    if (data.compact === undefined) data.compact = false;
    return data;
  }

  _render() {
    const language = this._language();
    let form = this.shadowRoot.querySelector('ha-form');
    if (!form) {
      this.shadowRoot.innerHTML = '<style>:host{display:block}</style>';
      form = document.createElement('ha-form');
      form.addEventListener('value-changed', event => {
        event.stopPropagation();
        const config = LAYOUT.mergeEditorValue(this._config, event.detail?.value || {}, NM_LAYOUT);
        if (config.compact !== true) delete config.compact;
        if (typeof config.router_ip === 'string' && !config.router_ip.trim()) delete config.router_ip;
        this._config = config;
        this._render();
        this.dispatchEvent(new CustomEvent('config-changed', { detail: { config: { ...config } }, bubbles: true, composed: true }));
      });
      this.shadowRoot.append(form);
    }
    const labels = { ...LAYOUT.editorLabels(language), ...NM_EDITOR_LABELS[language] };
    form.hass = this._hass;
    form.data = this._formData();
    form.schema = this._schema(language);
    form.computeLabel = item => labels[item.name] ?? item.name;
  }
}

LAYOUT.registerCardOnce(window, 'ha-network-map-editor', HaNetworkMapEditor, null);

})();
