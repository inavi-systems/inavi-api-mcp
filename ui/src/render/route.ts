import type { InaviMap, InaviNamespace, LngLatLike } from '../map/inavi';
import type { RoutePath, ToolPayload, WaypointPlace, WaypointPlaces } from '../shared/payload';
import { formatCurrency, formatDistance, formatDuration } from '../shared/dom';
import { findNearestSegment, segmentRows, snapToRoute } from './route-segments';
import { predictedTimeRows } from './route-times';
import { drawFeatures, statList, type MapFeature, type PinRole, type StatRow } from './result';
import type { RenderResult } from './result';
import { infoCardHtml } from './info-card';
import { foldList } from '../panel/marker-link';
import { bringCardIntoView } from '../map/card-view';
import { pinAt, tapOpensCard } from '../map/touch';
import { ROUTE_OUTLINE, TRAFFIC_FALLBACK, TRAFFIC_TONE, themed } from '../map/map-colors';

/*
 * Text inside the pin.
 *
 * The white inner circle is 14px across, so **two Hangul characters ("start") break even when
 * shrunk**. Use one Latin letter; the marker `title` and result list name the
 * spot.
 */
const START_LABEL = 'S';
const END_LABEL = 'E';

const OUTLINE_WIDTH = 7;
const SEGMENT_WIDTH = 5;

/**
 * Maps traffic colors to calmer tones **only when drawing**. Unknown values are used as-is:
 * the original beats a made-up one. The pairs live in map-colors.ts.
 */
export function trafficTone(color: string): string {
  return themed(TRAFFIC_TONE)[color.toLowerCase()] ?? color;
}

export interface RouteRenderOptions {
  /** Waypoints from the request. The response cannot tell (`point_type` loses `V`). */
  vias?: LngLatLike[];
  /**
   * **Which place** each point is. The route API returns only coordinates, so the response lacks
   * it. What the model wrote in the tool input comes as `places`. Without it, only
   * coordinates show.
   */
  places?: WaypointPlaces;
}

/**
 * Route search result rendering.
 *
 * Adjacent sections with the same traffic color are merged to reduce the polyline count,
 * and a dark outline is laid underneath to make the route stand out.
 * (Based on examples: shapes-polyline, marker-numbering)
 */
export function renderRoute(
  inavi: InaviNamespace,
  map: InaviMap,
  payload: ToolPayload,
  options: RouteRenderOptions = {},
): RenderResult {
  const data = payload.data;
  const paths = (data?.paths ?? []).filter((path) => (path.coords?.length ?? 0) > 0);

  const allCoordinates = paths.flatMap(toLngLatList);
  if (allCoordinates.length === 0) {
    return { coordinates: [], listHtml: '', summary: '경로 좌표가 없습니다.' };
  }

  // Lay the outline first (zIndex 0) and the colored sections on top (zIndex 1).
  new inavi.maps.Polyline({
    map,
    path: allCoordinates,
    style: {
      lineCap: 'round',
      lineColor: themed(ROUTE_OUTLINE),
      lineJoin: 'round',
      lineWidth: OUTLINE_WIDTH,
    },
    zIndex: 0,
  });

  mergeByTrafficColor(paths).forEach((segment) => {
    new inavi.maps.Polyline({
      map,
      path: segment.coordinates,
      style: {
        lineCap: 'round',
        lineColor: trafficTone(segment.color),
        lineJoin: 'round',
        lineWidth: SEGMENT_WIDTH,
      },
      zIndex: 1,
    });
  });

  drawEndpointMarkers(inavi, map, paths, allCoordinates, options.vias ?? [], options.places);
  attachSegmentInfoWindow(inavi, map, paths);

  return {
    coordinates: allCoordinates,
    listHtml: statList(buildSummaryRows(payload, options.places)),
    summary: `${formatDistance(data?.distance)} · ${formatDuration(data?.spend_time)}`,
  };
}

/**
 * Clicking on the route opens an info window with that section's traffic, distance and duration.
 *
 * It points at **a point on the line**, not a marker, so it is kept apart from the start/end pin
 * info windows. The card is the same; see `segmentInfoContent`.
 * (Based on examples: infowindow-basic, dynamic-distance-calculation)
 */
function attachSegmentInfoWindow(inavi: InaviNamespace, map: InaviMap, paths: RoutePath[]): void {
  const infoWindow = new inavi.maps.InfoWindow({
    content: '',
    offset: [0, -12],
    zIndexOffSet: 999,
    closeButton: false,
  });

  map.on('click', (e) => {
    const hit = findNearestSegment(paths, e.lngLat);
    // Clicking far from the route closes it, and so does a tap that opens a marker's own window.
    if (!hit || (tapOpensCard() && pinAt(e.originalEvent?.target))) {
      infoWindow.setMap();
      return;
    }

    infoWindow.setPosition(hit.position);
    infoWindow.setContent(segmentInfoContent(hit.path));
    infoWindow.setMap(map);
    if (tapOpensCard()) bringCardIntoView(map, foldList);
  });
}

/** Section info also uses **the same card as marker info windows** (render/info-card.ts). */
function segmentInfoContent(path: RoutePath): string {
  return infoCardHtml({ title: '경로 구간', rows: segmentRows(path) });
}

function toLngLatList(path: RoutePath): LngLatLike[] {
  return (path.coords ?? []).map((coord) => [coord.x, coord.y] as LngLatLike);
}

interface ColoredSegment {
  color: string;
  coordinates: LngLatLike[];
}

/**
 * Joins adjacent sections with the same traffic color.
 * Where the color changes, the next section takes over the previous one's last coordinate so the
 * line does not break.
 */
function mergeByTrafficColor(paths: RoutePath[]): ColoredSegment[] {
  const segments: ColoredSegment[] = [];

  paths.forEach((path) => {
    const coordinates = toLngLatList(path);
    if (coordinates.length === 0) return;

    const color = path.traffic_color ?? themed(TRAFFIC_FALLBACK);
    const previous = segments[segments.length - 1];

    if (previous && previous.color === color) {
      previous.coordinates.push(...coordinates);
      return;
    }

    const bridge = previous?.coordinates[previous.coordinates.length - 1];
    segments.push({ color, coordinates: bridge ? [bridge, ...coordinates] : coordinates });
  });

  return segments;
}

/**
 * Start, waypoint and end points. Markers and info windows are built **in the same place** as other
 * results (result.ts).
 */
function drawEndpointMarkers(
  inavi: InaviNamespace,
  map: InaviMap,
  paths: RoutePath[],
  allCoordinates: LngLatLike[],
  requested: LngLatLike[],
  places: WaypointPlaces | undefined,
): void {
  const start = allCoordinates[0];
  const end = allCoordinates[allCoordinates.length - 1];
  if (!start || !end) return;

  const vias = requested.length > 0 ? snapRequested(paths, requested) : viasFromPathTypes(paths);

  drawFeatures(inavi, map, [
    waypoint(start, 'start', START_LABEL, START_NOUN, places?.start),
    ...vias.map((position, index) =>
      waypoint(
        position,
        'via',
        String(index + 1),
        viaNoun(index, vias.length),
        places?.vias?.[index],
      ),
    ),
    waypoint(end, 'end', END_LABEL, END_NOUN, places?.end),
  ]);
}

/**
 * The word naming the slot. A chip when the name is known, the title when it is not.
 *
 * By default the chip says "start" and the title is the business name; without a name, no chip is
 * built and the title reads "start point": a "start" chip under a "start point" title says the same
 * thing twice.
 */
interface WaypointNoun {
  chip: string;
  fallbackTitle: string;
}

const START_NOUN: WaypointNoun = { chip: '출발', fallbackTitle: '출발지' };
const END_NOUN: WaypointNoun = { chip: '도착', fallbackTitle: '도착지' };

/** A lone waypoint gets no number: "waypoint 1" is clutter when there is nothing to count. */
function viaNoun(index: number, total: number): WaypointNoun {
  const noun = total > 1 ? `경유지 ${index + 1}` : '경유지';
  return { chip: noun, fallbackTitle: noun };
}

/**
 * The pin for one slot.
 *
 * With a known place it becomes **the same card as search results**: business name as title, slot
 * name as chip, then road-name and lot-number addresses and phone. Coordinates are omitted then;
 * they are shown only when there is nothing else to show without a name, not because they are
 * always useful.
 *
 * **Names are never made up.** If the model did not send one, only the slot name and coordinates
 * are written.
 */
function waypoint(
  position: LngLatLike,
  role: PinRole,
  label: string,
  noun: WaypointNoun,
  place: WaypointPlace | null | undefined,
): MapFeature {
  const name = place?.name?.trim();
  if (!name) {
    return { position, role, label, title: noun.fallbackTitle, showCoordinate: true };
  }

  return {
    position,
    role,
    label,
    title: name,
    chip: noun.chip,
    address: { road: place?.roadAddress, lot: place?.lotAddress },
    tel: place?.tel,
    meta: [place?.category],
  };
}

/** Maps only known codes and **shows unknown values as-is**: masking them hides what arrived. */
const OPTION_NAMES: Record<string, string> = {
  real_traffic: '실시간 교통',
  stats: '통계 예측',
  free_road: '무료 도로',
  highway: '고속도로 우선',
  short_distance_priority: '최단 거리',
  recommendation: '추천 경로',
  easy_way: '편한 경로',
  time_priority: '최소 시간',
  main_road: '큰길 위주',
};

function describeOption(option: string | undefined): string {
  if (!option) return '-';
  return OPTION_NAMES[option] ?? option;
}

/** Request coordinates may not be on a road, so placing them as-is makes pins look off the line. */
function snapRequested(paths: RoutePath[], requested: LngLatLike[]): LngLatLike[] {
  return requested.map(
    ([lng, lat]) => snapToRoute(paths, { lng, lat }) ?? ([lng, lat] as LngLatLike),
  );
}

/** Fallback found from the response. Do not hardcode `V`: numbers get attached, like `V1`, `V2`. */
function viasFromPathTypes(paths: RoutePath[]): LngLatLike[] {
  return paths
    .filter((path) => path.point_type?.startsWith('V'))
    .map((path) => toLngLatList(path)[0])
    .filter((position): position is LngLatLike => position !== undefined);
}

/** Start/end names at the top of the summary. Present only when the model sent them. */
function namedEndpointRows(places: WaypointPlaces | undefined): StatRow[] {
  const rows: StatRow[] = [];
  if (places?.start?.name) rows.push({ label: '출발지', value: places.start.name });
  if (places?.end?.name) rows.push({ label: '도착지', value: places.end.name });
  return rows;
}

/** Turns it into a collapsed row. */
function detailRow([label, value]: [string, string]): StatRow {
  return { label, value, detail: true };
}

/**
 * Estimated taxi fare.
 *
 * `totalTaxiFare` is **a string of two values joined by a comma** (with `useTaxifare: "3"`,
 * `"21100,28600"` = regular,deluxe). Printing it raw with a won suffix showed
 * `21100,28600 won`, **read as a single amount with a thousands separator**.
 *
 * Without the request it comes as `"0"`. A string is truthy, so check the value.
 */
function taxiFareRows(fare: string | undefined): [string, string][] {
  const amounts = (fare ?? '')
    .split(',')
    .map((part) => Number(part.trim()))
    .filter((value) => Number.isFinite(value) && value > 0);

  if (amounts.length === 0) return [];

  // With only one value it is unclear which one it is. No tag is attached.
  const labels = amounts.length > 1 ? ['일반 택시', '모범 택시'] : ['예상 택시 요금'];
  return amounts.map((amount, index) => [
    labels[index] ?? `예상 택시 요금 ${index + 1}`,
    `${amount.toLocaleString('ko-KR')}원`,
  ]);
}

/**
 * Metric rows in the left panel.
 *
 * **Only values used for scanning stay open**: from where to where, plus distance, time and fare.
 * Search options, taxi fare and predicted times collapse under "details". Car routes grew to ten
 * rows, and the panel covered that much of the map.
 */
function buildSummaryRows(payload: ToolPayload, places: WaypointPlaces | undefined): StatRow[] {
  const data = payload.data;
  const rows: StatRow[] = [
    // From where to where comes first. If unknown, no row: coordinates would not read.
    ...namedEndpointRows(places),
    { label: '총 거리', value: formatDistance(data?.distance) },
    { label: '예상 소요 시간', value: formatDuration(data?.spend_time) },
  ];

  // **Walking/PM responses have no toll at all.** Writing the missing value as `-` would add a fare
  // row to a walk. Cars come as `0` even without toll roads, so "0 won" prints correctly.
  if (data?.toll_fee !== undefined) {
    rows.push({ label: '통행 요금', value: formatCurrency(data.toll_fee) });
  }

  // From here on, rows are collapsed: values looked at after picking.
  rows.push({ label: '탐색 옵션', value: describeOption(data?.option), detail: true });

  // There is no "includes highway" row. The server strips its source, `isHighWay`, from the
  // response (src/tools/route/drop-ishighway.ts): it came as false even after 14km on a highway.

  rows.push(...taxiFareRows(data?.totalTaxiFare).map(detailRow));

  // Only for predicted search. Real-time search returns an empty array, adding no rows.
  rows.push(...predictedTimeRows(data).map(detailRow));

  return rows;
}
