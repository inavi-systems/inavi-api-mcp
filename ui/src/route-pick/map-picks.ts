import type { LngLatLike } from '../map/inavi';
import {
  describeLocation,
  readLocationAdm,
  toNumber,
  type SearchPoi,
  type ToolPayload,
} from '../shared/payload';

/**
 * A single point to pass to route search.
 *
 * Picks from the map and picks from the list are handled in the same shape.
 */
export interface MapPick {
  name: string;
  /** Coordinates passed to route search. For a POI, the **vehicle entrance coordinates**. */
  position: LngLatLike;
  /**
   * Where to place the pin. Defaults to `position`.
   *
   * They differ because a POI has separate coordinates per purpose (CLAUDE.md). Picking from the
   * list must put the S/E pin **at the same spot as that row's numbered pin**, but the entrance
   * coordinates for routing lie on a road ~100m from the building; using them puts S somewhere odd.
   */
  pinPosition?: LngLatLike;
}

/**
 * Whether two points are **the same spot.**
 *
 * A station often has many exits but **one vehicle entrance**: Pangyo Stn (KTX) and
 * Pangyo Stn (Gyeonggang Line) have `rpx/rpy` identical to the last digit (measured). Requesting a
 * route as-is gives identical start and end, so the search fails.
 */
export function samePickPosition(a: LngLatLike, b: LngLatLike): boolean {
  // 1e-7 degrees ≈ 1cm. Only checks for effectively equal values; not meant to block nearby points.
  return Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
}

/**
 * Picks the coordinates to use for routing from a POI.
 *
 * `CLAUDE.md` rule: display coordinates (`dpx`/`dpy`) are the building center, not a point on a
 * road. Passing them to route search causes needless detours and U-turns. Vehicle entrance
 * coordinates come first, then `routepoints[0]` if `rpx`/`rpy` are absent, and display coordinates
 * only as a last resort.
 */
export function routePositionOf(poi: SearchPoi): LngLatLike | undefined {
  const first = poi.routepoints?.[0];
  const candidates: [unknown, unknown][] = [
    [poi.rpx, poi.rpy],
    [first?.rpx, first?.rpy],
    [poi.dpx, poi.dpy],
  ];

  for (const [x, y] of candidates) {
    const lng = toNumber(x as string | undefined);
    const lat = toNumber(y as string | undefined);
    if (lng !== undefined && lat !== undefined) return [lng, lat];
  }
  return undefined;
}

/** Turns a reverse geocoding result into a single point. */
export function pickFromLocation(payload: ToolPayload | undefined, fallback: LngLatLike): MapPick {
  const adm = readLocationAdm(payload?.data);
  const lng = toNumber(adm?.posx);
  const lat = toNumber(adm?.posy);
  const name = describeLocation(adm);

  return {
    // Without a name, the coordinates themselves serve as the name. The model can put them straight
    // into a route.
    name: name || formatPosition(fallback),
    // If there is a matched address point, it is closer to the road.
    position: lng !== undefined && lat !== undefined ? [lng, lat] : fallback,
  };
}

/**
 * Builds the sentence handing start and end to the model.
 *
 * Passing only names makes the model re-run `search_places` for coordinates. We already hold the
 * entrance coordinates, so we pass them along to save a round trip. Human-readable names go too,
 * so the user can confirm what was picked before sending (Claude Desktop fills the input box rather
 * than sending right away).
 */
export function buildRoutePrompt(start: MapPick, end: MapPick): string {
  return (
    `${start.name}(${formatPosition(start.position)})에서 ` +
    `${end.name}(${formatPosition(end.position)})까지 자동차 경로를 알려줘.`
  );
}

export function formatPosition(position: LngLatLike): string {
  return `${position[0].toFixed(6)}, ${position[1].toFixed(6)}`;
}
