/**
 * Encoded polyline (the widely used "encoded polyline algorithm format") for route and boundary
 * coordinates, so they can travel in a small string instead of an array of `{ x, y }` objects.
 *
 * - Precision 6 (1e-6 degrees, at most ~0.07 m of rounding error in Korea). Points are written
 *   in the standard `lat, lng` order (`y, x`), so any off-the-shelf decoder can read them.
 * - Deltas are taken between rounded integers, so the error does not accumulate along a line.
 * - Rings are encoded as given. Boundary polygons arrive open (first point != last point); the
 *   renderer closes them.
 *
 * The view decodes with `ui/src/shared/polyline.ts`. Keep the two in step.
 */

/**
 * Structurally the same as `Coord` in `split-coords.ts`. Declared here so the file has no
 * imports and view tests (which have no `@/` alias) can use the encoder too.
 */
interface Coord {
  x: number;
  y: number;
}

export const POLYLINE_PRECISION = 6;

/** Route segments as one polyline plus a per-segment layout. See `encodeRouteSegments`. */
export interface EncodedRoute {
  /** All segments concatenated, with each shared junction point stored once. */
  line: string;
  /**
   * One entry per segment, in `paths[]` order: `newPoints * 2 + sharesJunction`.
   *
   * `newPoints` is how many points the segment adds to `line`. `sharesJunction` (0 or 1) means
   * the segment also starts with the previous point in `line`, which was stored once. Counts are
   * used instead of absolute indices because they stay one or two characters long.
   */
  parts: number[];
}

/** Encodes one line of points. */
export function encodePolyline(coords: readonly Coord[], precision = POLYLINE_PRECISION): string {
  const factor = 10 ** precision;
  let out = '';
  let lastLat = 0;
  let lastLng = 0;

  for (const { x, y } of coords) {
    const lat = Math.round(y * factor);
    const lng = Math.round(x * factor);
    out += encodeSigned(lat - lastLat) + encodeSigned(lng - lastLng);
    lastLat = lat;
    lastLng = lng;
  }
  return out;
}

/**
 * Encodes route segments (one per `paths[]` entry, split by traffic colour) as a single line.
 *
 * Consecutive segments normally share their junction point. That point is stored once and the
 * decoder repeats it, so every segment comes back with exactly the points it had (after rounding).
 * A segment that does not share its junction, or is empty, is kept as is.
 */
export function encodeRouteSegments(
  segments: readonly (readonly Coord[])[],
  precision = POLYLINE_PRECISION,
): EncodedRoute {
  const factor = 10 ** precision;
  const key = ({ x, y }: Coord) => `${Math.round(y * factor)},${Math.round(x * factor)}`;

  const points: Coord[] = [];
  const parts: number[] = [];

  for (const segment of segments) {
    const last = points.at(-1);
    const first = segment[0];
    const shares = last !== undefined && first !== undefined && key(last) === key(first);
    const added = shares ? segment.slice(1) : segment;

    points.push(...added);
    parts.push(added.length * 2 + (shares ? 1 : 0));
  }

  return { line: encodePolyline(points, precision), parts };
}

/** Encodes polygons one string each, in the same flattened order as `splitPolygonCoords`. */
export function encodePolygons(
  polygons: readonly (readonly Coord[])[],
  precision = POLYLINE_PRECISION,
): string[] {
  return polygons.map((polygon) => encodePolyline(polygon, precision));
}

function encodeSigned(value: number): string {
  // Zig-zag: shift left, invert negatives, so the sign lands in the lowest bit.
  let rest = value < 0 ? ~(value * 2) : value * 2;
  let out = '';
  while (rest >= 0x20) {
    out += String.fromCharCode((0x20 | (rest & 0x1f)) + 63);
    rest = Math.floor(rest / 32);
  }
  return out + String.fromCharCode(rest + 63);
}
