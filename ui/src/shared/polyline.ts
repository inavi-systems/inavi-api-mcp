/**
 * Decodes the encoded polylines the server sends for route and boundary coordinates.
 *
 * Mirror of `src/tools/common/polyline.ts` (precision 6, `lat, lng` order). Kept separate because
 * the server and the view are built and type-checked apart; the view needs only the decoder.
 * Malformed input never throws: decoding stops at the last complete point.
 */

import type { RouteCoord } from './payload';

export const POLYLINE_PRECISION = 6;

/** Route segments as the server encodes them. See `EncodedRoute` on the server. */
export interface EncodedRoute {
  line: string;
  /** Per segment: `newPoints * 2 + sharesJunction`. */
  parts: number[];
}

export function decodePolyline(encoded: string, precision = POLYLINE_PRECISION): RouteCoord[] {
  const factor = 10 ** precision;
  const coords: RouteCoord[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    const dLat = readSigned(encoded, index);
    if (!dLat) break;
    const dLng = readSigned(encoded, dLat.next);
    if (!dLng) break;

    index = dLng.next;
    lat += dLat.value;
    lng += dLng.value;
    coords.push({ x: lng / factor, y: lat / factor });
  }
  return coords;
}

/**
 * Splits the concatenated route line back into one point list per segment (`paths[]` order),
 * repeating each shared junction point. Returns `undefined` if the layout does not fit the line.
 */
export function decodeRouteSegments(
  route: EncodedRoute,
  precision = POLYLINE_PRECISION,
): RouteCoord[][] | undefined {
  const points = decodePolyline(route.line, precision);
  const segments: RouteCoord[][] = [];
  let cursor = 0;

  for (const part of route.parts) {
    if (!Number.isInteger(part) || part < 0) return undefined;
    const added = Math.floor(part / 2);
    const shares = part % 2 === 1;
    if (shares && cursor === 0) return undefined;

    const start = shares ? cursor - 1 : cursor;
    cursor += added;
    if (cursor > points.length) return undefined;
    segments.push(points.slice(start, cursor));
  }
  return cursor === points.length ? segments : undefined;
}

/** Decodes polygons, one string each. */
export function decodePolygons(
  encoded: readonly string[],
  precision = POLYLINE_PRECISION,
): RouteCoord[][] {
  return encoded.map((polygon) => decodePolyline(polygon, precision));
}

function readSigned(encoded: string, start: number): { value: number; next: number } | undefined {
  let result = 0;
  let scale = 1;
  let index = start;

  while (index < encoded.length) {
    const chunk = encoded.charCodeAt(index) - 63;
    index += 1;
    if (chunk < 0 || chunk > 0x3f) return undefined;

    result += (chunk & 0x1f) * scale;
    scale *= 32;
    if (chunk < 0x20) {
      // Undo the zig-zag: the lowest bit carries the sign.
      const value = result % 2 === 1 ? -(result + 1) / 2 : result / 2;
      return { value, next: index };
    }
  }
  return undefined;
}
