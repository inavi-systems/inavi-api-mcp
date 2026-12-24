import type {
  InaviInfoWindow,
  InaviMap,
  InaviMarker,
  InaviNamespace,
  LngLatLike,
} from '../map/inavi';
import { escapeHtml } from '../shared/dom';
import { formatPosition } from '../route-pick/map-picks';
import { foldList, focusFromMap, highlight } from '../panel/marker-link';
import { bringCardIntoView } from '../map/card-view';
import { isTouchInput, pinAt, tapOpensCard } from '../map/touch';
import { infoCardHtml } from './info-card';
import { clusterOptions, individualMarkerIndex } from './cluster';
import { arrowSvgDataUri, createPinElement, pinSvgDataUri, PIN_COLORS } from './pin';
import { seriesColor } from '../map/map-colors';

/**
 * The one place that outputs results to the map and list **under the same rules**.
 *
 * If each renderer built its own markers, list and info windows, the same meaning would look
 * different in each spot, and fixing one would leave the rest in the old look. So a renderer's job
 * **ends at "reading the response into `MapFeature`".**
 * How markers look, what goes in info windows and in what form, and what markup a list row uses
 * are all decided once, here. Colors are owned by map-colors.ts, pin shape by pin.ts, info cards
 * by info-card.ts, and this file ties the three together.
 *
 * ## Two kinds of rows
 *
 * - `MapFeature` -> **a point**. It gets a pin on the map and a `.result-item` row in the list.
 *   List and pins pair up by **creation order** (marker-link.ts).
 * - `StatRow` -> **a metric**. A value with no place on the map (total distance, a matrix cell),
 *   written only as a `.stat-item` row.
 *
 * One result can use both: the distance matrix puts pins on points and writes cells as metrics.
 */

/** Name of a pin color. map-colors.ts holds the actual colors. */
export type PinRole = keyof typeof PIN_COLORS;

/**
 * A set of addresses.
 *
 * **The list shows one representative line; info windows show road name and lot number
 * separately.** `primaryAddress` decides the representative once; per-renderer choices would
 * diverge again.
 */
export interface FeatureAddress {
  road?: string;
  lot?: string;
  /** Detail after the address, like building/unit. Attached only to the representative line. */
  detail?: string;
}

/** A single point on the map. Marker, info window and list row all come from here. */
export interface MapFeature {
  /** Where to place the pin. For a POI, the display coordinates. */
  position: LngLatLike;
  /**
   * Position passed to route search. For a POI, the **vehicle entrance coordinates**
   * (map-picks.ts).
   */
  routePosition?: LngLatLike;
  /** Pin color. Defaults to the place color. */
  role?: PinRole;
  /**
   * **Picks the color by index, not role.** For results with many points that all share one role.
   *
   * When all pins are one color with only numbers differing, as in the distance matrix, it is hard
   * to spot which is which on the map. If set, it takes precedence over `role`,
   * and the list's index badge gets the same color, linking list and map by color. Wraps after ten.
   */
  seriesIndex?: number;
  /** Text inside the pin. Defaults to the index; an empty string means a pin without text. */
  label?: string;
  title: string;
  /** Category or kind in a word. A dim line under the title in the list, a chip in info windows. */
  chip?: string;
  address?: FeatureAddress;
  tel?: string;
  /** Short values like distance or postal code. Empty values drop out automatically. */
  meta?: (string | undefined | false)[];
  /** One more line in the list body. A non-address description like heading or section. */
  note?: string;
  /** Appends coordinates in small print. Used for results without an address. */
  showCoordinate?: boolean;
  /**
   * Adds a "to conversation" button to the list row. If true, a sentence is built from title,
   * category and address; if a string, that sentence is sent as-is.
   */
  send?: boolean | string;
  /** Decorates around the pin (direction arrow for entry/exit points). */
  decorate?: (pin: HTMLElement) => HTMLElement;
  /**
   * The **art** that marks this point. Defaults to the drop pin.
   *
   * The list's index badge reuses the map marker art. So results that do not use pins on the map
   * must use the same art here too: entry/exit points are arrows in both.
   */
  art?: 'pin' | 'arrow';
}

/** One row of a value with no place on the map. */
export interface StatRow {
  label: string;
  /** Without a value it is **a group heading**: the rows below belong to it. */
  value?: string;
  /** Round number before the row. **Same color as the map pin**, linking list and map by color. */
  badge?: { text: string; color: string };
  /** Row belonging to the heading just above. Indented to show the group. */
  child?: boolean;
  /**
   * **A collapsed row.** Same rule as "details" on a list row: values used for scanning stay open,
   * values looked at after picking expand on click. Route search options, taxi fare and predicted
   * times are such.
   */
  detail?: boolean;
}

/**
 * What a renderer returns. **All eight renderers answer in this shape.**
 *
 * `coordinates` is what the view fits to (fit-area.ts), `listHtml` the rows to insert into the
 * sidebar, and `summary` the one-line summary.
 */
export interface RenderResult {
  coordinates: LngLatLike[];
  listHtml: string;
  summary: string;
}

/** Height to open info windows at. Raised so they appear above the pin (36px). */
const INFO_OFFSET: [number, number] = [0, -40];

export interface DrawFeatureOptions {
  /** Cluster when there are many points (unified search). */
  cluster?: boolean;
  /**
   * Number on the first pin without a label. Defaults to 1. A later page continues from the
   * earlier ones (`startposition` + 1), and the list must get the same value (`featureList`).
   */
  firstNumber?: number;
}

/**
 * Puts points on the map. **Markers and info windows are built only here.**
 *
 * Clustered or not, one info window is reused: one per point would stack open windows.
 * When clustered, the clusterer clones icon nodes so listeners on pins never fire; they are
 * received from clusterer events instead (the `focusFromMap` comment in marker-link.ts).
 * Taps are the exception: see `attachTap`.
 */
export function drawFeatures(
  inavi: InaviNamespace,
  map: InaviMap,
  features: MapFeature[],
  options: DrawFeatureOptions = {},
): void {
  if (features.length === 0) return;

  const infoWindow = new inavi.maps.InfoWindow({
    content: '',
    offset: INFO_OFFSET,
    zIndexOffSet: 999,
    closeButton: false,
  });

  const firstNumber = options.firstNumber ?? 1;
  const byPin = new Map<string | undefined, MapFeature>();
  const markers = features.map((feature, index) => {
    const pin = buildPin(feature, firstNumber + index);
    byPin.set(pin.dataset.pinIndex, feature);
    if (!options.cluster) attachHover(pin, map, infoWindow, feature);

    return new inavi.maps.Marker({
      // When clustering, do not attach to the map directly. The clusterer adds them instead.
      ...(options.cluster ? {} : { map }),
      position: feature.position,
      icon: pin,
      title: feature.title,
    });
  });

  if (options.cluster) attachClusterer(inavi, map, markers, features, infoWindow);
  attachTap(map, infoWindow, byPin);
}

/**
 * Touch has no hover, so a tap on a marker opens its info window, and a tap anywhere else on the
 * map closes it. Clicks with a mouse are left to the other listeners.
 *
 * Listens on the map element, not on pins: that covers the clusterer's clones too, which carry the
 * pin's index along.
 */
function attachTap(
  map: InaviMap,
  infoWindow: InaviInfoWindow,
  byPin: Map<string | undefined, MapFeature>,
): void {
  const onTap = (event: Event): void => {
    if (!isTouchInput()) return;
    // Reading the info window itself must not close it.
    if (event.target instanceof Element && event.target.closest('.inavi-popup')) return;

    const index = pinAt(event.target)?.dataset.pinIndex;
    const feature = index === undefined ? undefined : byPin.get(index);
    if (!feature || !tapOpensCard()) {
      infoWindow.setMap();
      if (tapOpensCard()) highlight(undefined, 'map');
      return;
    }

    infoWindow.setPosition(feature.position);
    infoWindow.setContent(featureCardHtml(feature));
    infoWindow.setMap(map);
    highlight(Number(index), 'map');
    bringCardIntoView(map, foldList);
  };
  // In the capture phase: the SDK stops clicks on clustered markers from bubbling.
  document.getElementById('map')?.addEventListener('click', onTap, true);
}

/** A single pin. Without text, its number goes in. */
function buildPin(feature: MapFeature, number: number): HTMLElement {
  const label = feature.label ?? String(number);
  const pin = createPinElement(label, featureColor(feature));
  return feature.decorate ? feature.decorate(pin) : pin;
}

/**
 * Pin and list badge must be **the same color** to read as linked. This is the one place that picks
 * it.
 */
function featureColor(feature: MapFeature): string {
  return feature.seriesIndex === undefined
    ? PIN_COLORS[feature.role ?? 'place']
    : seriesColor(feature.seriesIndex);
}

function attachHover(
  pin: HTMLElement,
  map: InaviMap,
  infoWindow: InaviInfoWindow,
  feature: MapFeature,
): void {
  pin.addEventListener('mouseenter', () => {
    if (isTouchInput()) return;
    infoWindow.setPosition(feature.position);
    infoWindow.setContent(featureCardHtml(feature));
    infoWindow.setMap(map);
  });
  pin.addEventListener('mouseleave', () => {
    if (isTouchInput()) return;
    infoWindow.setMap();
  });
}

function attachClusterer(
  inavi: InaviNamespace,
  map: InaviMap,
  markers: InaviMarker[],
  features: MapFeature[],
  infoWindow: InaviInfoWindow,
): void {
  const clusterer = new inavi.maps.MarkerClusterer(map, markers, clusterOptions(markers.length));

  // Clicking a cluster zooms in one level to open it; clicking a single marker goes to its list
  // row.
  clusterer.on('click', (e) => {
    if (e.target.cluster) {
      map.flyTo(e.lngLat, { zoom: map.getZoom() + 1, duration: 600 });
      return;
    }

    const index = individualMarkerIndex(e.target.id);
    if (index !== undefined && !tapOpensCard()) focusFromMap(index);
  });

  clusterer.on('mouseenter', (e) => {
    if (isTouchInput()) return;
    const index = individualMarkerIndex(e.target.id);
    const feature = index === undefined ? undefined : features[index];
    if (!feature) return;

    infoWindow.setPosition(e.lngLat);
    infoWindow.setContent(featureCardHtml(feature));
    infoWindow.setMap(map);

    // **Highlight the list row and scroll to it.** Highlighting alone is invisible for rows outside
    // the visible list, reading as "hovering a marker does nothing to the list".
    highlight(index, 'map');
  });

  clusterer.on('mouseleave', (e) => {
    if (isTouchInput()) return;
    if (individualMarkerIndex(e.target.id) !== undefined) {
      infoWindow.setMap();
      highlight(undefined, 'list');
    }
  });
}

/** One info window. **Every info window on the map uses this card** (info-card.ts). */
export function featureCardHtml(feature: MapFeature): string {
  return infoCardHtml({
    title: feature.title,
    chip: feature.chip,
    rows: addressRows(feature.address),
    tel: feature.tel,
    meta: [...smallValues(feature), coordinateLine(feature)].filter((line): line is string =>
      Boolean(line),
    ),
  });
}

export interface FeatureListOptions {
  /**
   * Whether this list's rows **match map pins 1:1.** Defaults to true.
   *
   * If true, index badges are drawn **in pin shape** to visually link list and map. Results that
   * draw only fills without pins, like district boundaries, must pass false: else they point at
   * markers that do not exist.
   */
  marker?: boolean;
  /** Number on the first row. Defaults to 1. Must match the pins (`DrawFeatureOptions`). */
  firstNumber?: number;
}

export function featureList(features: MapFeature[], options: FeatureListOptions = {}): string {
  const marker = options.marker !== false;
  const firstNumber = options.firstNumber ?? 1;
  return features
    .map((feature, index) => featureItem(feature, firstNumber + index, marker))
    .join('');
}

/**
 * Lays **the map pin art as-is** into the badge.
 *
 * Only the same art, white rim and white inner circle included, lets list rows and map markers
 * match at a glance (cutting out just the outline and filling it looked different
 * from the marker). Text sits inside the white circle, so it is written in **the pin's color**,
 * same rule as map
 * markers.
 */
function pinBadgeStyle(color: string, art: 'pin' | 'arrow'): string {
  const uri = art === 'arrow' ? arrowSvgDataUri(color) : pinSvgDataUri(color);
  // **No quotes around it.** In `style="...url("data:...")"` the inner double quote ends the
  // attribute. The data URI is percent-encoded with no spaces or quotes, so it can go bare.
  return `background-image:url(${uri});color:${color}`;
}

export function featurePositions(features: MapFeature[]): LngLatLike[] {
  return features.map((feature) => feature.position);
}

/**
 * One list row. **Every result uses this markup.**
 *
 * **Only name and address stay open; the rest collapses** ("details"). A row was five lines (two
 * for the name, category, two for address, phone/distance), so only two and a half fit on screen.
 * The list is **for scanning which one to pick**, so only the two values used to
 * pick remain. The rest are looked at after picking and expand on click. With nothing to collapse,
 * no button is built.
 *
 * `data-pick-*` holds the coordinates for routing (for a POI, the vehicle entrance), and
 * `data-pin-*` **where this row's numbered pin stands**. They can be ~100m apart, so route building
 * puts S/E pins at the latter.
 * `data-pick-*` is used when picking start/end in route building mode (render-host.ts), and
 * `data-send` when handing over to the conversation (conversation.ts). Both are handled by
 * delegation, so here only the values are attached.
 */
function featureItem(feature: MapFeature, number: number, marker = true): string {
  const route = feature.routePosition ?? feature.position;
  // Do not write the same line twice for results whose title is the address itself (geocoding).
  const primary = primaryAddress(feature.address);
  const address = primary === feature.title ? '' : primary;
  // A phone number is too short to deserve its own line. Join it with the small values.
  const meta = [feature.tel, ...smallValues(feature)].filter(Boolean).join(' · ');
  const coordinate = coordinateLine(feature);

  const detail = [
    feature.chip ? `<em>${escapeHtml(feature.chip)}</em>` : '',
    feature.note ? `<span>${escapeHtml(feature.note)}</span>` : '',
    meta ? `<span class="result-meta">${escapeHtml(meta)}</span>` : '',
    coordinate ? `<span class="result-coord">${escapeHtml(coordinate)}</span>` : '',
  ]
    .filter(Boolean)
    .join('');

  return `
    <li class="result-item${detail ? ' is-foldable' : ''}" data-pick-name="${escapeHtml(feature.title)}"
        data-pick-lng="${route[0]}" data-pick-lat="${route[1]}"
        data-pin-lng="${feature.position[0]}" data-pin-lat="${feature.position[1]}">
      ${badgeHtml(
        'result-index',
        // Arrows on the map have no number. The badge must match so both read as one image.
        feature.art === 'arrow' ? '' : String(number),
        marker ? featureColor(feature) : undefined,
        feature.art,
      )}
      <span class="result-body">
        <strong>${escapeHtml(feature.title)}</strong>
        ${address ? `<span class="result-address">${escapeHtml(address)}</span>` : ''}
        ${detail ? `<span class="result-detail" hidden>${detail}</span>` : ''}
        ${detail ? '<button type="button" class="result-more" data-detail>상세</button>' : ''}
      </span>
      ${sendButton(feature)}
    </li>
  `;
}

/**
 * A set of index badges. Shared by the list and the distance matrix.
 *
 * With `color`, **the map pin art** is laid in. Without it (district boundaries, with no marker to
 * point at) it stays a circle, so it does not point at a missing marker.
 * Two or more characters are shrunk to fit the white circle (same rule as map markers'
 * `small-text`).
 */
function badgeHtml(
  className: string,
  label: string,
  color: string | undefined,
  art: 'pin' | 'arrow' = 'pin',
): string {
  const classes = [
    className,
    color ? '' : 'is-plain',
    art === 'arrow' ? 'is-arrow' : '',
    label.length > 1 ? 'is-small' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const style = color ? ` style="${pinBadgeStyle(color, art)}"` : '';

  return `<span class="${classes}"${style}><b>${escapeHtml(label)}</b></span>`;
}

/**
 * A run of metrics. Values with no place on the map are written here.
 *
 * **`detail` rows are collapsed.** Same rule as "details" on a list row; the handle is built only
 * when there is something to collapse (result-detail.ts handles both).
 */
export function statList(rows: ([string, string] | StatRow)[]): string {
  const normalized = rows.map((row) =>
    Array.isArray(row) ? { label: row[0], value: row[1] } : row,
  );
  const toggle = normalized.some((row) => row.detail)
    ? '<li class="stat-item stat-more">' +
      '<button type="button" class="result-more" data-stat-detail>상세</button></li>'
    : '';

  return (
    normalized
      .map((row) => {
        const classes = [
          'stat-item',
          row.value === undefined && 'is-heading',
          row.child && 'is-child',
          row.detail && 'is-detail',
        ]
          .filter(Boolean)
          .join(' ');
        // Colors come only from the palette in map-colors.ts (seriesColor).
        const badge = row.badge ? badgeHtml('stat-badge', row.badge.text, row.badge.color) : '';
        const value =
          row.value === undefined ? '' : `<span class="stat-value">${escapeHtml(row.value)}</span>`;

        return (
          `<li class="${classes}"${row.detail ? ' hidden' : ''}>${badge}` +
          `<span class="stat-label">${escapeHtml(row.label)}</span>${value}</li>`
        );
      })
      .join('') + toggle
  );
}

/**
 * One action row attached to the top of the list.
 *
 * The template does not call the next tool itself; it **only hands a sentence to the conversation**
 * (waypoint optimization -> route search).
 */
export function actionItem(row: {
  title: string;
  detail: string;
  button: string;
  send: string;
}): string {
  return `
    <li class="result-item">
      <span class="result-body">
        <strong>${escapeHtml(row.title)}</strong>
        <span>${escapeHtml(row.detail)}</span>
      </span>
      <button type="button" class="send-button" data-send="${escapeHtml(row.send)}"
              title="${escapeHtml(row.title)}">${escapeHtml(row.button)}</button>
    </li>
  `;
}

/**
 * The one representative address line for the list.
 *
 * Road-name address if present, else lot number. Detail (building/unit) is attached **only to the
 * representative line**; info windows attach it to the same line, so the two views agree
 * (`addressRows`).
 */
export function primaryAddress(address: FeatureAddress | undefined): string {
  if (!address) return '';
  return [address.road || address.lot, address.detail].filter(Boolean).join(' ');
}

/** Tagged rows for the info window. info-card does not build rows with empty values. */
function addressRows(address: FeatureAddress | undefined): [string, string | undefined][] {
  if (!address) return [];

  const { road, lot, detail } = address;
  const withDetail = (value: string | undefined): string | undefined =>
    value && detail ? `${value} ${detail}` : value;

  return road
    ? [
        ['도로명', withDetail(road)],
        ['지번', lot],
      ]
    : [['지번', withDetail(lot)]];
}

function smallValues(feature: MapFeature): string[] {
  return (feature.meta ?? []).filter((value): value is string => Boolean(value));
}

function coordinateLine(feature: MapFeature): string | undefined {
  return feature.showCoordinate ? formatPosition(feature.position) : undefined;
}

function sendButton(feature: MapFeature): string {
  if (!feature.send) return '';

  const message = typeof feature.send === 'string' ? feature.send : defaultMessage(feature);
  return (
    `<button type="button" class="send-button" data-send="${escapeHtml(message)}"` +
    ` title="이 결과를 대화로 보내기">대화로</button>`
  );
}

/** Default sentence handed to the conversation. Joins what the list shows as-is. */
function defaultMessage(feature: MapFeature): string {
  return [feature.title, feature.chip, primaryAddress(feature.address), ...smallValues(feature)]
    .filter(Boolean)
    .join(' · ');
}
