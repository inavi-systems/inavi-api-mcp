/**
 * Minimal shape of tool responses.
 *
 * The server puts the whole body in a single `data` field. With all top-level keys now the same,
 * **the kind is determined by `kind` in the result** (`structuredContent`, else `_meta`).
 *
 * Coordinate arrays leave the body and arrive separately, so they are restored before drawing
 * (`map-meta.ts`, `restore-coords.ts`).
 */

export interface SearchPoi {
  poiid?: number;
  name1?: string;
  name2?: string;
  /** Display coordinates (building center). Used to place markers. */
  dpx?: string;
  dpy?: string;
  /**
   * Vehicle entrance coordinates. **Always pass these to route search.**
   * Display coordinates are the building center, not on a road, and cause needless detours and
   * U-turns.
   */
  rpx?: string;
  rpy?: string;
  routepoints?: { rpx?: string; rpy?: string }[];
  address?: string;
  roadname?: string;
  roadjibun?: string;
  jibun?: string;
  detailaddress?: string;
  catename?: string;
  tel?: string;
  distance?: number;
}

export interface AddressAdm {
  posx?: string;
  posy?: string;
  address?: string;
  roadname?: string;
  roadjibun?: string;
  jibun?: string;
  buildname?: string;
  postcode?: string;
  distance?: number;
}

export interface RouteCoord {
  x: number;
  y: number;
}

export interface RoutePath {
  coords?: RouteCoord[];
  /**
   * Present for walking routes too, but one value spans the whole route, so effectively one color
   * (measured).
   */
  traffic_color?: string;
  /** The spec enum is S/V/E/N, but walking numbers waypoints like `V1` (measured). */
  point_type?: string;
  road_code?: number;
  distance?: number;
  spend_time?: number;
  speed?: number;
}

/**
 * One candidate time slot from predicted route search.
 *
 * The source splits `start_time`/`end_time` into five numbers (year, month, day, hour, minute);
 * the server joins them into one ISO string like the input (`src/tools/route/kst-time.ts`).
 * **Times are always Korea time**, with a `+09:00` offset attached.
 */
export interface RouteTimeSlot {
  /** The requested slot is 0. With `compareNearby` on, -1 and 1 are added around it. */
  index?: number;
  spend_time?: number;
  departAt?: string;
  arriveAt?: string;
}

/**
 * Point info from reverse geocoding.
 *
 * Unlike geocoding (`data.adm[]`), it is **a single object, not an array**.
 * `bldname` is not the business at that point but **the nearest building's** name:
 * even road coordinates get a nearby building name. Confirmed by measurement.
 */
export interface LocationAdm {
  posx?: string;
  posy?: string;
  address?: string;
  jibun?: string;
  roadname?: string;
  roadjibun?: string;
  postcode?: string;
  bldname?: string;
  bldnum?: string;
}

/**
 * Entry/exit points (optimal position search).
 *
 * Coordinates are **numbers**; only search and geocoding use strings.
 * They are yet another spot from `rpx`/`rpy` (vehicle entrance), so do not mix them.
 */
export interface EntryPoint {
  x?: number;
  y?: number;
  /** Entrance type. */
  type?: number;
  /** Entry angle, clockwise from true north at 0 degrees. */
  angle?: number;
}

/**
 * One point of waypoint order optimization.
 *
 * **Array order is the visit order**, and `index` is the order given in the request. Do not mix
 * them. `distance`/`spend_time` are **from the previous point**, so the first element (start) is 0.
 */
export interface OptimizedPoint {
  index?: number;
  x?: number;
  y?: number;
  distance?: number;
  spend_time?: number;
}

/**
 * Metrics of one distance matrix cell.
 *
 * The tool strips `text` from output: it duplicates the same cell's `value`
 * (`src/tools/common/drop-duplicates.ts`). It remains in fixtures, so it is only declared.
 */
export interface MatrixMeasure {
  value?: number;
  text?: string;
}

export interface MatrixElement {
  distance?: MatrixMeasure;
  duration?: MatrixMeasure;
  status?: string;
}

/**
 * Body inside the envelope. Which keys are filled differs per tool.
 *
 * `kind` decides which keys to read. Only `adm` changes shape by kind:
 * an array for search and geocoding, a single object for reverse geocoding.
 */
export interface ToolPayloadData {
  /** Search and nearby category search */
  poi?: SearchPoi[];
  totalcount?: number;
  /**
   * Total count of places (POI) only. `totalcount` includes addresses, so this is read separately.
   */
  poitotalcount?: number;
  /**
   * In unified search, the total count of addresses (adm) only. **In geocoding it is the count
   * received this time**, so read `totalcount` for the total (pager.ts).
   */
  admtotalcount?: number;
  /** An array for search and geocoding, a single object for reverse geocoding. */
  adm?: AddressAdm[] | LocationAdm;
  /** Shared by district boundaries and entry/exit points. Number of items contained. */
  count?: number;
  /** District boundaries (spatial search) */
  polygondata?: {
    /** Requested with 10 digits, but the response has 8 (measured). */
    admincode?: string;
    count?: number;
    /** The spec declares an object, but real responses are arrays (measured). */
    polygonlist?: { count?: number; polygon?: RouteCoord[] }[];
  }[];
  /** Entry/exit points (optimal position search) */
  entrypoints?: EntryPoint[];
  /** Waypoint order optimization (TSP). Contained order is the visit order. */
  optimize?: OptimizedPoint[];
  /** Distance matrix (RDM) */
  mode?: string;
  /** **A `"lng,lat"` string joining one coordinate pair.** Not an object. */
  origins?: string[];
  destinations?: string[];
  /** `rows` follow `points` order, `elements` follow `dests` order (or `points` if absent). */
  rows?: { elements?: MatrixElement[] }[];
  /** Routes (car, predicted, walking) */
  option?: string;
  distance?: number;
  spend_time?: number;
  toll_fee?: number;
  totalTaxiFare?: string;
  paths?: RoutePath[];
  /** Only for predicted route search. Filled only when a time (`departAt`/`arriveAt`) is given. */
  times?: RouteTimeSlot[];
}

export interface ToolPayload {
  header?: { isSuccessful?: boolean; resultCode?: number; resultMessage?: string };
  data?: ToolPayloadData;
}

/** Result kinds the template can draw. */
export type PayloadKind =
  'search' | 'geocode' | 'reverse' | 'route' | 'boundary' | 'entry-points' | 'optimize' | 'matrix';

/**
 * Maps the `kind` the server sent to a renderer.
 *
 * Tools emit 10 `kind`s and there are eight renderers. Same-shaped kinds share one renderer:
 * nearby category search's 38 `poi[]` fields are identical to unified search, and
 * walking routes have the same `paths[].coords` structure as car routes.
 *
 * Unknown values return `undefined`. Saying it cannot be drawn beats drawing something wrong.
 */
const KIND_BY_META: Record<string, PayloadKind> = {
  search: 'search',
  nearby: 'search',
  geocode: 'geocode',
  reverse: 'reverse',
  route: 'route',
  'walking-route': 'route',
  boundary: 'boundary',
  'entry-points': 'entry-points',
  optimize: 'optimize',
  matrix: 'matrix',
};

export function detectKind(meta: Record<string, unknown> | undefined): PayloadKind | undefined {
  const kind = meta?.kind;
  return typeof kind === 'string' ? KIND_BY_META[kind] : undefined;
}

/**
 * **Which search tool** this list came from. `undefined` if it is not a pageable list.
 *
 * `detectKind` sends two same-shaped kinds to one renderer (`nearby` -> `search`), so this reads
 * **the original value the server wrote**. Re-searching a new area re-calls `search_places`
 * as-is, so it only makes sense for results from that tool.
 * Paging works for both, but must re-call **the tool it came from**.
 *
 * **Do not decide by tool argument field names.** `query` is the search text in `search_places` but
 * a district code or name in `get_admin_boundary`. Same name, different meaning: boundary lookup
 * results left area re-search open and it returned `100 Result Not Found`.
 */
export function searchToolOf(meta: Record<string, unknown> | undefined): SearchTool | undefined {
  if (meta?.kind === 'search') return 'search_places';
  if (meta?.kind === 'nearby') return 'search_nearby_category';
  if (meta?.kind === 'geocode') return 'geocode_address';
  return undefined;
}

/**
 * The three tools returning pageable lists. Paging re-calls **the tool that produced the result**
 * as-is: their argument schemes differ (`query` <-> `catecode`, sort values), so they are not
 * interchangeable.
 *
 * The first two are **place** lists, so route building works too. Geocoding returns address
 * candidates, so only paging.
 */
export type SearchTool = 'search_places' | 'search_nearby_category' | 'geocode_address';

/**
 * Whether this result is from **a car route (`find_route`).**
 *
 * `detectKind` sends car and walking to one renderer (both `route`), so when picking **things that
 * differ per tool**, like options, read the original value the server wrote. Walking has its own
 * search options.
 */
export function isCarRoute(meta: Record<string, unknown> | undefined): boolean {
  return meta?.kind === 'route';
}

/**
 * **Which place** a route point is.
 *
 * The route API returns only coordinates, so the response cannot tell. The server passes what
 * the model wrote in the tool input as `places`.
 * Without it, only the slot name and coordinates show: nothing is made up.
 */
export interface WaypointPlace {
  name?: string;
  roadAddress?: string;
  lotAddress?: string;
  tel?: string;
  category?: string;
}

/**
 * Each tool structures its points differently, so different fields are used.
 * Routes use `start`/`end`/`vias`, order optimization `points` (response order), and the distance
 * matrix `origins`/`destinations` (request order). Arrays keep their length, with `null` for gaps.
 */
export interface WaypointPlaces {
  start?: WaypointPlace;
  end?: WaypointPlace;
  /** Waypoints **match pin order.** Unknown points are `null`. */
  vias?: (WaypointPlace | null)[];
  points?: (WaypointPlace | null)[];
  origins?: (WaypointPlace | null)[];
  destinations?: (WaypointPlace | null)[];
}

export function readWaypointPlaces(
  meta: Record<string, unknown> | undefined,
): WaypointPlaces | undefined {
  const places = meta?.places;
  return places && typeof places === 'object' ? (places as WaypointPlaces) : undefined;
}

/** Address list from search/geocoding. Kept apart from reverse geocoding's single object. */
export function readAdmList(data: ToolPayloadData | undefined): AddressAdm[] {
  return Array.isArray(data?.adm) ? data.adm : [];
}

/**
 * Point info from reverse geocoding. If it arrives as an array it is not that point, so ignore it.
 */
export function readLocationAdm(data: ToolPayloadData | undefined): LocationAdm | undefined {
  const adm = data?.adm;
  return adm && !Array.isArray(adm) ? adm : undefined;
}

/**
 * Picks what to use as the point's name.
 *
 * Building name if present, else road-name address, else lot-number address.
 * **The building name is the nearest building's**, so do not assert "this is the place".
 */
export function describeLocation(adm: LocationAdm | undefined): string {
  if (!adm) return '';

  const road = [adm.roadname, adm.roadjibun].filter(Boolean).join(' ');
  const jibun = [adm.address, adm.jibun].filter(Boolean).join(' ');
  return adm.bldname?.trim() || road || jibun || '';
}

/**
 * Search/geocoding coordinates come as strings, route coordinates as numbers. Normalize to numbers.
 */
export function toNumber(value: string | number | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * The server puts the display flag in the tool result as `showMap` (the tool input `showMap`
 * as-is).
 *
 * Collapse only when explicitly `false`. If the key is missing (neither `structuredContent` nor
 * `_meta` carried it), show it: better than leaving a blank screen.
 */
export function shouldShowMap(meta: Record<string, unknown> | undefined): boolean {
  return meta?.showMap !== false;
}
