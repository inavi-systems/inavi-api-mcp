import type { InaviLngLat, LngLatLike } from '../map/inavi';
import type { RoutePath } from '../shared/payload';
import { formatDistance, formatShortDuration } from '../shared/dom';

/**
 * Finds which section was clicked on the route.
 *
 * Attaching click events to the polyline itself is not in the verified examples. Instead, take map
 * clicks (`map.on("click")`, dynamic-distance-calculation example) and pick the nearest section
 * ourselves. Same result without touching SDK call patterns.
 */

/** Clicks farther than this are not considered aimed at the route. */
export const CLICK_TOLERANCE_METERS = 80;

const METERS_PER_DEGREE = 111_320;

export interface RouteSegmentHit {
  path: RoutePath;
  /** Point on the line nearest the click. The info window opens here. */
  position: LngLatLike;
  meters: number;
}

export function findNearestSegment(
  paths: RoutePath[],
  point: InaviLngLat,
): RouteSegmentHit | undefined {
  const best = closestOnRoute(paths, point);
  return best && best.meters <= CLICK_TOLERANCE_METERS ? best : undefined;
}

/** Nearest point on the line. Used to snap waypoint pins, so no tolerance applies. */
export function snapToRoute(paths: RoutePath[], point: InaviLngLat): LngLatLike | undefined {
  return closestOnRoute(paths, point)?.position;
}

function closestOnRoute(paths: RoutePath[], point: InaviLngLat): RouteSegmentHit | undefined {
  let best: RouteSegmentHit | undefined;

  paths.forEach((path) => {
    const coords = path.coords ?? [];
    for (let i = 0; i < coords.length - 1; i += 1) {
      const from = coords[i];
      const to = coords[i + 1];
      if (!from || !to) continue;

      const hit = projectOntoSegment(point, [from.x, from.y], [to.x, to.y]);
      if (!best || hit.meters < best.meters) {
        best = { path, position: hit.position, meters: hit.meters };
      }
    }
  });

  return best;
}

/**
 * Drops a perpendicular from a point onto a segment.
 *
 * Subtracting raw degrees distorts, since a degree of longitude is shorter than one of latitude.
 * Multiply by the latitude cosine and compute on a plane close to meters (enough for short spans).
 */
function projectOntoSegment(
  point: InaviLngLat,
  from: LngLatLike,
  to: LngLatLike,
): { position: LngLatLike; meters: number } {
  const scale = Math.cos((point.lat * Math.PI) / 180);

  const ax = (from[0] - point.lng) * scale;
  const ay = from[1] - point.lat;
  const bx = (to[0] - point.lng) * scale;
  const by = to[1] - point.lat;

  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;

  // If both endpoints coincide it is a point, not a segment.
  const t = lengthSquared === 0 ? 0 : clamp01(-(ax * dx + ay * dy) / lengthSquared);

  const nearestX = ax + dx * t;
  const nearestY = ay + dy * t;
  const meters = Math.hypot(nearestX, nearestY) * METERS_PER_DEGREE;

  return {
    position: [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t],
    meters,
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Traffic colors in route responses. The four confirmed in real responses. */
const TRAFFIC_LABELS: Record<string, string> = {
  '#00ff60': '원활',
  '#fff000': '서행',
  '#fb3a76': '정체',
  '#989898': '정보 없음',
};

export function trafficLabel(color: string | undefined): string {
  if (!color) return '정보 없음';
  return TRAFFIC_LABELS[color.toLowerCase()] ?? '정보 없음';
}

export function segmentRows(path: RoutePath): [string, string][] {
  const rows: [string, string][] = [
    ['교통 상황', trafficLabel(path.traffic_color)],
    ['구간 거리', formatDistance(path.distance)],
    ['구간 소요', formatShortDuration(path.spend_time)],
  ];

  // Speed comes as -1 when there is no value.
  if (path.speed !== undefined && path.speed >= 0) {
    rows.push(['평균 속도', `${path.speed}km/h`]);
  }
  return rows;
}
