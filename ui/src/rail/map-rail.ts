import { icon, type IconName } from '../shared/icons';
import {
  canToggleFullscreen,
  currentDisplayMode,
  fullscreenButtonLabel,
  toggleFullscreen,
} from '../host/display-mode';
import { getMapStyleId, MAP_STYLES, setMapStyleId } from '../map/map-style';
import { isDarkTheme, toggleTheme } from '../map/theme';

/**
 * Map control rail: an icon group on the right of the map, right below the SDK controls.
 *
 * **Only things that belong to the map** become icons: the three view settings (1) and map
 * actions (3). Narrowing results (2) belongs to the results, so it stays in the sidebar
 * (controls.ts).
 *
 * ## Choosing what goes in
 *
 * Option pickers (range, radius, language) and four actions once shared one panel. **The window
 * covered the map, and users had to learn what each press did first**.
 *
 * The criterion is **the three things users do on the map**: (1) view results, (2) reset the range
 * and search again, (3) pick one and continue in the conversation. Anything not directly serving
 * these stays out.
 *
 * "Search this area again" is not on the rail: inside the collapsed list it took two clicks.
 * It is a pill button at the bottom center of the map (research-button.ts).
 *
 * ## Inserted into the SDK control container
 *
 * The SDK builds `.inavi-control-container > .inavi-ctrl-top-right` in the map and puts zoom and
 * compass in it (checked in the real DOM). Inserting our rail **as a sibling in the same
 * container** lets the SDK handle position, spacing and `pointer-events`:
 *
 * - `.inavi-ctrl-top-right` is `pointer-events: none`, and `.inavi-ctrl` inside it is `auto`.
 *   Modes that use map clicks (route building) are not blocked in the vertical strip the rail uses
 * - `.inavi-ctrl-top-right .inavi-ctrl` is `float: right; clear: both; margin: 10px 10px 0 0`, so
 *   they stack vertically in DOM order. Same spacing as zoom and compass for free
 * - `.inavi-ctrl-group` gives white background, rounded corners and shadow, and
 *   `.inavi-ctrl-group button` gives 29x29 and dividers. **Exactly the zoom buttons' size**
 *
 * If the container is not found (SDK changed, or tests), it falls back to floating on its own.
 */

export type MapClickMode = 'none' | 'route';

/**
 * **One picker row** at the top of the expanded list.
 *
 * Each result kind exposes **only one or two options of its tool**: unified search gets language
 * (the same query returns literally the same results with only names translated, measured
 * 2026-10-19), car route gets search criteria, vehicle type, etc.
 * (route-options.ts, entry-options.ts, matrix-options.ts).
 *
 * **Picking re-calls immediately.** There is no "apply" button: with only a couple of rows,
 * batching saves a call at most, and each extra button makes the window bigger.
 */
export interface RailSelect {
  label: string;
  value: string;
  choices: { value: string; label: string }[];
  onChange: (value: string) => void;
}

export interface MapRailOptions {
  /** When map type or theme changed and everything must be redrawn from scratch. */
  onStyleChange: () => void;
  /** If omitted, that action is not built. */
  onRoutePick?: () => void;
  /** Active map click mode. Its action is shown as pressed. */
  activeMode?: MapClickMode;
  /** If omitted, no picker row is built. Some results have nothing to change. */
  selects?: RailSelect[];
}

interface RailAction {
  key: string;
  label: string;
  name: IconName;
  mode?: Exclude<MapClickMode, 'none'>;
  onClick: () => void;
}

/**
 * Icon per map type. The filled cell differs per type (icons.ts).
 * Unknown types fall back to the default, so adding types does not break the rail.
 */
const STYLE_ICONS: Record<string, IconName> = {
  normal: 'map-normal',
  satellite: 'map-satellite',
  hybrid: 'map-hybrid',
  dem: 'map-terrain',
};

function styleIcon(id: string): IconName {
  return STYLE_ICONS[id] ?? 'map-normal';
}

type PopoverName = 'style' | 'panel';

/**
 * The open list. **Closed every time new results are drawn** (`mountMapRail`).
 *
 * Kept while modes toggle, because then the rail is not rebuilt; only the pressed state is
 * updated (`markActiveMode`).
 */
let openPopover: PopoverName | undefined;

/** Holds the last place and arguments so the rail can redraw itself. */
let mounted: { host: HTMLElement; options: MapRailOptions } | undefined;
let dismissAttached = false;

/**
 * Puts the rail on the map. Swapped onto the new map each time results change.
 *
 * @param host Map container (`#map-host`). The SDK control container is looked up inside.
 */
export function mountMapRail(host: HTMLElement, options: MapRailOptions): void {
  mounted = { host, options };
  // New results. Collapse any list left open from the previous view.
  openPopover = undefined;
  renderRail();
}

/**
 * Redraws only the rail. Used when the host context changes: a display mode change must also
 * flip the fullscreen icon.
 */
export function refreshMapRail(): void {
  renderRail();
}

function renderRail(): void {
  if (!mounted) return;
  const { host, options } = mounted;

  // Also reached via paths that keep the map (theme switch, list toggle). Clear leftovers.
  host.querySelectorAll('.map-rail').forEach((old) => {
    old.remove();
  });

  const rail = document.createElement('div');
  rail.className = 'map-rail';

  rail.append(buildViewGroup(options));
  const panel = buildPanelGroup(options);
  if (panel) rail.append(panel);

  // Insert as a sibling of the SDK controls. Otherwise float on its own.
  const slot = host.querySelector('.inavi-ctrl-top-right');
  if (slot) {
    // Add `inavi-ctrl` only inside the container. This class carries `pointer-events: auto`, so
    // adding it when floating makes the rail's vertical strip swallow all map clicks.
    rail.classList.add('inavi-ctrl');
    slot.append(rail);
  } else {
    rail.classList.add('map-rail--floating');
    host.append(rail);
  }

  attachDismiss();
  markActiveMode(options.activeMode ?? 'none');
}

/** (1) View settings: map type, theme, fullscreen. **Always** present regardless of result kind. */
function buildViewGroup(options: MapRailOptions): HTMLElement {
  const group = buildGroup();

  group.append(
    buildRailButton({
      rail: 'style',
      // Reuse the picked type's icon, so the current type shows without opening the list.
      name: styleIcon(getMapStyleId()),
      title: '지도 유형',
      expanded: openPopover === 'style',
      onClick: () => {
        togglePopover('style');
      },
    }),
    buildRailButton({
      rail: 'theme',
      // Show **what a press will do**, not the current state. Moon when light, sun when dark.
      name: isDarkTheme() ? 'sun' : 'moon',
      title: isDarkTheme() ? '밝게' : '어둡게',
      pressed: isDarkTheme(),
      onClick: () => {
        // A theme change changes the map style, so a redraw is needed. The subscriber (render-host)
        // handles that, but nothing may be drawn yet, so fix the icon right here.
        toggleTheme();
        renderRail();
      },
    }),
  );

  // Built only when the host allows it. Optional in the spec; some hosts lack it (display-mode.ts).
  if (canToggleFullscreen()) {
    group.append(
      buildRailButton({
        rail: 'fullscreen',
        name: currentDisplayMode() === 'fullscreen' ? 'compress' : 'expand',
        title: fullscreenButtonLabel(),
        onClick: () => {
          void toggleFullscreen().then(renderRail);
        },
      }),
    );
  }

  if (openPopover === 'style') group.append(buildStylePopover(options));
  return group;
}

/**
 * (3) Map options: folded into one button that expands into a condition row and action list.
 *
 * Several standalone icons are unrecognizable. We chose to **take one slot** when folded and
 * explain in text when expanded. If a mode is on, this button stays pressed even when folded,
 * showing that a mode is running (`markActiveMode`).
 */
function buildPanelGroup(options: MapRailOptions): HTMLElement | undefined {
  const actions = listActions(options);
  const selects = options.selects ?? [];
  if (actions.length === 0 && selects.length === 0) return undefined;

  const group = buildGroup();
  group.append(
    buildRailButton({
      rail: 'panel',
      name: 'more',
      title: '지도에서 하기',
      expanded: openPopover === 'panel',
      onClick: () => {
        togglePopover('panel');
      },
    }),
  );

  if (openPopover === 'panel') group.append(buildPanelPopover(actions, options));
  return group;
}

function buildPanelPopover(actions: RailAction[], options: MapRailOptions): HTMLElement {
  const popover = buildPopover('지도에서 하기');

  const selects = options.selects ?? [];
  if (selects.length > 0) {
    // No divider between the row and actions. The panel holds only three or four items.
    selects.forEach((select, index) => {
      popover.append(buildSelectRow(select, index));
    });
  }

  for (const action of actions) {
    const item = buildPopoverItem(action.name, action.label);
    item.dataset.action = action.key;

    if (action.mode) {
      item.dataset.mode = action.mode;
      item.setAttribute('aria-pressed', String(options.activeMode === action.mode));
      item.classList.toggle('is-active', options.activeMode === action.mode);
    }
    item.addEventListener('click', action.onClick);
    popover.append(item);
  }
  return popover;
}

/** One picker row. Picking hands it straight to the caller (render-host). */
function buildSelectRow(select: RailSelect, index: number): HTMLElement {
  const row = document.createElement('div');
  row.className = 'option-row';

  // There may be several rows. Number the ids linking labels to fields so they do not collide.
  const id = `rail-select-${index}`;
  const label = document.createElement('label');
  label.className = 'option-label';
  label.textContent = select.label;
  label.htmlFor = id;
  row.append(label);

  const field = document.createElement('select');
  field.className = 'option-select';
  field.id = id;
  for (const choice of select.choices) {
    const item = document.createElement('option');
    item.value = choice.value;
    item.textContent = choice.label;
    item.selected = choice.value === select.value;
    field.append(item);
  }
  field.addEventListener('change', () => {
    openPopover = undefined;
    renderRail();
    select.onChange(field.value);
  });
  row.append(field);

  return row;
}

/**
 * Actions shown when expanded. Currently only route building, built only if the caller passes it.
 */
function listActions(options: MapRailOptions): RailAction[] {
  const actions: RailAction[] = [];

  if (options.onRoutePick) {
    actions.push({
      key: 'route',
      label: '경로 만들기',
      name: 'route',
      mode: 'route',
      onClick: options.onRoutePick,
    });
  }
  return actions;
}

function buildStylePopover(options: MapRailOptions): HTMLElement {
  const popover = buildPopover('지도 유형');
  const selected = getMapStyleId();

  for (const style of MAP_STYLES) {
    const item = buildPopoverItem(styleIcon(style.id), style.label);
    item.dataset.style = style.id;
    item.setAttribute('aria-pressed', String(style.id === selected));
    item.classList.toggle('is-active', style.id === selected);
    item.addEventListener('click', () => {
      if (!setMapStyleId(style.id)) return;
      // Close on pick. The map is recreated, the style applied first, then redrawn.
      openPopover = undefined;
      options.onStyleChange();
    });
    popover.append(item);
  }
  return popover;
}

/** Shows only the active mode as pressed. */
export function markActiveMode(mode: MapClickMode): void {
  document.querySelectorAll<HTMLElement>('[data-mode]').forEach((item) => {
    const active = item.dataset.mode === mode;
    item.classList.toggle('is-active', active);
    item.setAttribute('aria-pressed', String(active));
  });

  // Even with the list collapsed, it must show that a mode is running.
  const toggle = document.querySelector<HTMLElement>('[data-rail="panel"]');
  toggle?.classList.toggle('is-active', mode !== 'none');
}

function togglePopover(name: PopoverName): void {
  openPopover = openPopover === name ? undefined : name;
  renderRail();
}

/**
 * Clicking outside the rail or pressing ESC collapses the expanded list.
 *
 * The rail is rebuilt per result, so the listener goes **once on the document**, not on elements.
 */
function attachDismiss(): void {
  if (dismissAttached) return;

  document.addEventListener('click', (event) => {
    if (!openPopover) return;
    const target = event.target;
    // **Must take `Element`.** Clicking the icon inside a button makes `target` an `SVGElement`, so
    // narrowing to `HTMLElement` misreads it as a click outside the rail: the same click closed the
    // list the button opened, so clicking the padding opened it but clicking the icon did not.
    // Clicks inside the rail are left alone. Elements detached by a redraw keep their parent chain.
    if (target instanceof Element && target.closest('.map-rail')) return;

    openPopover = undefined;
    renderRail();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !openPopover) return;
    openPopover = undefined;
    renderRail();
  });

  dismissAttached = true;
}

function buildGroup(): HTMLElement {
  const group = document.createElement('div');
  // `inavi-ctrl-group` is there to inherit SDK styling (white background, corners, 29px buttons).
  group.className = 'map-rail-group inavi-ctrl-group';
  return group;
}

function buildRailButton(spec: {
  rail: string;
  name: IconName;
  title: string;
  pressed?: boolean;
  expanded?: boolean;
  onClick: () => void;
}): HTMLElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'map-rail-button';
  button.dataset.rail = spec.rail;
  button.title = spec.title;
  button.setAttribute('aria-label', spec.title);
  button.innerHTML = icon(spec.name);

  if (spec.pressed !== undefined) button.setAttribute('aria-pressed', String(spec.pressed));
  if (spec.expanded !== undefined) {
    button.setAttribute('aria-expanded', String(spec.expanded));
    button.classList.toggle('is-open', spec.expanded);
  }
  button.addEventListener('click', spec.onClick);
  return button;
}

function buildPopover(label: string): HTMLElement {
  const popover = document.createElement('div');
  popover.className = 'rail-popover';
  popover.setAttribute('role', 'group');
  popover.setAttribute('aria-label', label);
  return popover;
}

function buildPopoverItem(name: IconName, label: string): HTMLButtonElement {
  const item = document.createElement('button');
  item.type = 'button';
  item.className = 'rail-item';
  item.innerHTML = `${icon(name)}<span>${label}</span>`;
  return item;
}
