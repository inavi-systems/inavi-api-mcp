import type { InaviMap, InaviNamespace, LngLatLike } from '../map/inavi';
import type { OptimizedPoint, ToolPayload, WaypointPlace, WaypointPlaces } from '../shared/payload';
import { formatDistance, formatDuration, formatShortDuration } from '../shared/dom';
import {
  actionItem,
  drawFeatures,
  featureList,
  featurePositions,
  type MapFeature,
  type PinRole,
} from './result';
import type { RenderResult } from './result';

export interface OptimizeRenderOptions {
  /**
   * **Which places** the stops are. The response gives only coordinates and order, so what the
   * model wrote in the tool input comes via `_meta.places.points`, lined up by the server **in
   * response order**.
   */
  places?: WaypointPlaces;
}

/**
 * Waypoint order optimization rendering. (Based on example: marker-numbering)
 *
 * **No lines are drawn.** The response has no driving path, so straight lines would be mistaken
 * for the real route. Real routes are `find_route`'s job, so there is only a button handing the
 * order to the conversation.
 *
 * The order in `optimize[]` is the visit order, and `index` is the request order. Do not mix them.
 * `distance`/`spend_time` are from the previous point, so the first element is 0.
 */
export function renderOptimize(
  inavi: InaviNamespace,
  map: InaviMap,
  payload: ToolPayload,
  options: OptimizeRenderOptions = {},
): RenderResult {
  const data = payload.data;
  const placed = (data?.optimize ?? []).filter(
    (point) => point.x !== undefined && point.y !== undefined,
  );

  if (placed.length === 0) {
    return { coordinates: [], listHtml: '', summary: '최적화된 방문 순서가 없습니다.' };
  }

  const features = placed.map((point, index) =>
    toFeature(point, index, placed.length, options.places?.points?.[index]),
  );
  drawFeatures(inavi, map, features);

  const coordinates = featurePositions(features);

  return {
    coordinates,
    listHtml: routePromptItem(coordinates) + featureList(features),
    summary:
      `방문 ${placed.length}곳 · ${formatDistance(data?.distance)} · ` +
      formatDuration(data?.spend_time),
  };
}

const ROLE_NAMES: Record<string, string> = {
  start: '출발',
  via: '경유',
  end: '마지막 방문지',
};

function roleOf(index: number, total: number): PinRole {
  if (index === 0) return 'start';
  return index === total - 1 ? 'end' : 'via';
}

/**
 * A single stop.
 *
 * With a known name, the business name is the title, the slot name a chip, and the request order a
 * small line: the same layout as other info windows. Otherwise the slot name is the title with
 * coordinates.
 */
function toFeature(
  point: OptimizedPoint,
  index: number,
  total: number,
  place: WaypointPlace | null | undefined,
): MapFeature {
  const role = roleOf(index, total);
  const noun = ROLE_NAMES[role] ?? '방문지';
  // Visit order is the whole result. Role colors (red, orange, navy) would make all middle stops
  // one color.
  const series = { seriesIndex: index };
  const order = point.index === undefined ? undefined : `요청 순서 ${point.index + 1}번째`;
  // The first point has no previous point and comes as 0. Showing "took 0m" would be a lie.
  const note =
    index === 0
      ? '출발 지점'
      : `이전 지점에서 ${formatDistance(point.distance)} · ` +
        formatShortDuration(point.spend_time);
  const position: LngLatLike = [point.x as number, point.y as number];
  const name = place?.name?.trim();

  if (!name) {
    return { position, ...series, role, title: noun, chip: order, note, showCoordinate: true };
  }

  return {
    position,
    ...series,
    role,
    title: name,
    chip: noun,
    address: { road: place?.roadAddress, lot: place?.lotAddress },
    tel: place?.tel,
    note,
    meta: [order, place?.category],
  };
}

/** The template does not call `find_route` itself; it only hands over a sentence. */
function routePromptItem(coordinates: LngLatLike[]): string {
  const sequence = coordinates.map(([lng, lat]) => `${lng},${lat}`).join(' → ');

  return actionItem({
    title: '실제 주행 경로가 필요하면',
    detail: '이 순서를 그대로 경로 탐색에 넘깁니다.',
    button: '경로 찾기',
    send: `최적화된 이 순서 그대로 경로를 찾아줘: ${sequence}`,
  });
}
