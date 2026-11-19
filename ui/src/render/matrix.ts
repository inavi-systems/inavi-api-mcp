import type { InaviMap, InaviNamespace, LngLatLike } from '../map/inavi';
import type { MatrixElement, ToolPayload, WaypointPlace, WaypointPlaces } from '../shared/payload';
import { formatDistance, formatDuration } from '../shared/dom';
import { drawFeatures, statList, type MapFeature, type StatRow } from './result';
import { seriesColor } from '../map/map-colors';
import type { RenderResult } from './result';

export interface MatrixRenderOptions {
  /**
   * **Which places** the points are. The response gives only coordinate strings, so what the model
   * wrote in the tool input comes via `_meta.places`. Request order is `origins`/`destinations`
   * order.
   */
  places?: WaypointPlaces;
}

/**
 * Distance matrix (RDM) rendering. Table in the sidebar, only points on the map. (Based on:
 * marker-numbering)
 *
 * **No lines are drawn**: straight lines are not driving routes but look like them.
 *
 * `origins`/`destinations` are arrays of `"lng,lat"` **strings**. `rows` follow `points` order,
 * `elements` follow `dests` order (or `points` if absent). The tool drops `text`, so build it from
 * `value`.
 *
 * The list is a run of cell metrics, so points and rows do not match 1:1. So list and markers
 * are not linked (marker-link.ts checks the counts and steps aside on its own).
 */
export function renderMatrix(
  inavi: InaviNamespace,
  map: InaviMap,
  payload: ToolPayload,
  options: MatrixRenderOptions = {},
): RenderResult {
  const data = payload.data;
  const origins = parsePoints(data?.origins);
  // Without `destinations` it is an origins-to-origins matrix. Do not place two markers on one
  // point.
  const destinations = data?.destinations ? parsePoints(data.destinations) : undefined;

  if (origins.length === 0) {
    return { coordinates: [], listHtml: '', summary: '행렬의 지점 좌표가 없습니다.' };
  }

  const originPlaces = options.places?.origins;
  // Without `destinations` the columns are also origins, so use the same names.
  const columnPlaces = destinations ? options.places?.destinations : originPlaces;

  // Two Hangul characters break the pin label (`START_LABEL` in route.ts). Use `S1`/`E1`.
  const features = [
    ...pointFeatures(origins, destinations ? 'S' : '', '출발', originPlaces, 0),
    ...(destinations ? pointFeatures(destinations, 'E', '도착', columnPlaces, origins.length) : []),
  ];
  drawFeatures(inavi, map, features);

  const columnPoints = destinations ?? origins;
  const columnOffset = destinations ? origins.length : 0;
  const rows: StatRow[] = [];
  let legs = 0;

  /*
   * **Grouped by origin.** Writing "Pangyo Stn (Sinbundang Line) -> Seohyeon Stn (Suin-Bundang
   * Line)" per cell repeats the same name n times, and two station names overflow and wrap. The
   * origin is written once as a heading, with only destinations listed below.
   */
  (data?.rows ?? []).forEach((row, rowIndex) => {
    const cells = (row.elements ?? [])
      .map((element, columnIndex) => ({ element, columnIndex }))
      // A cell to itself is always `0m · 0 min`. It takes space and tells nothing.
      .filter(({ columnIndex }) => !samePoint(origins[rowIndex], columnPoints[columnIndex]));

    if (cells.length === 0) return;

    rows.push({
      label: `${pointName(rowIndex, originPlaces, destinations ? '출발' : '지점')} →`,
      badge: badge(rowIndex, destinations ? 'S' : '', rowIndex),
    });

    cells.forEach(({ element, columnIndex }) => {
      legs += 1;
      rows.push({
        label: pointName(columnIndex, columnPlaces, destinations ? '도착' : '지점'),
        value: measure(element),
        badge: badge(columnIndex, destinations ? 'E' : '', columnOffset + columnIndex),
        child: true,
      });
    });
  });

  return {
    coordinates: [...origins, ...(destinations ?? [])],
    listHtml: statList(rows),
    // `mode` is not shown. The actual value is `tms`, meaningless to readers.
    summary: destinations
      ? `출발 ${origins.length}곳 → 도착 ${destinations.length}곳 · ${legs}개 구간`
      : `방문지 ${origins.length}곳 · ${legs}개 구간`,
  };
}

/** `"127.110762,37.402184"` -> `[127.110762, 37.402184]`. Unreadable ones are dropped. */
function parsePoints(values: string[] | undefined): LngLatLike[] {
  return (values ?? []).reduce<LngLatLike[]>((points, value) => {
    const [lng, lat] = value.split(',').map(Number);
    if (lng !== undefined && lat !== undefined && Number.isFinite(lng) && Number.isFinite(lat)) {
      points.push([lng, lat]);
    }
    return points;
  }, []);
}

/**
 * Point pins.
 *
 * With a known name, the business name is the title and coordinates are omitted. Otherwise the
 * slot number like `S1` is the title with coordinates shown: used only when there is nothing else
 * to show.
 */
function pointFeatures(
  points: LngLatLike[],
  prefix: string,
  noun: string,
  places: (WaypointPlace | null)[] | undefined,
  offset: number,
): MapFeature[] {
  return points.map((position, index) => {
    const place = places?.[index];
    const name = place?.name?.trim();
    // Points share one role, so **color by index**. Counted so destinations follow origins.
    const base = {
      position,
      seriesIndex: offset + index,
      label: `${prefix}${index + 1}`,
      chip: `${noun} 지점`,
    };

    if (!name) {
      return { ...base, title: `${prefix || '지점'}${index + 1}`, showCoordinate: true };
    }

    return {
      ...base,
      title: name,
      address: { road: place?.roadAddress, lot: place?.lotAddress },
      tel: place?.tel,
      meta: [place?.category],
    };
  });
}

/**
 * Name for the row. With a known name, use the business name instead of "start 1": that is what was
 * asked.
 */
function pointName(
  index: number,
  places: (WaypointPlace | null)[] | undefined,
  noun: string,
): string {
  return places?.[index]?.name?.trim() || `${noun}${index + 1}`;
}

/** Index badge before the row. Uses **the pin's text and color as-is**. */
function badge(index: number, prefix: string, colorIndex: number) {
  return { text: `${prefix}${index + 1}`, color: seriesColor(colorIndex) };
}

/**
 * Whether it is itself. Same coordinates mean the same spot, even across separate
 * origin/destination lists.
 */
function samePoint(a: LngLatLike | undefined, b: LngLatLike | undefined): boolean {
  if (!a || !b) return false;
  return Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
}

/**
 * A cell's value. If `status` is not `OK`, show that instead of the numbers.
 *
 * Writing `0m` for a cell with no route would read as "right next door".
 */
function measure(element: MatrixElement): string {
  const ok = element.status === undefined || element.status === 'OK';
  return ok
    ? `${formatDistance(element.distance?.value)} · ${formatDuration(element.duration?.value)}`
    : (element.status ?? '-');
}
