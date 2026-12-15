import { describe, expect, it } from 'vitest';
import { encodePolygons, encodePolyline, encodeRouteSegments } from '@/tools/common/polyline';
import type { Coord } from '@/tools/common/split-coords';
import { decodePolygons, decodePolyline, decodeRouteSegments } from '../../ui/src/shared/polyline';
import routeFixture from '../fixtures/route.response.json';
import boundaryFixture from '../fixtures/admin-to-polygon.response.json';

/** Largest gap between two point lists of the same length, in degrees. */
function maxError(a: Coord[], b: Coord[]): number {
  expect(b).toHaveLength(a.length);
  return Math.max(
    0,
    ...a.map((p, i) => Math.max(Math.abs(p.x - b[i]!.x), Math.abs(p.y - b[i]!.y))),
  );
}

const routeSegments: Coord[][] = routeFixture.route.data.paths.map((path) => path.coords);
const polygons: Coord[][] = boundaryFixture.polygon.polygondata.flatMap((group) =>
  group.polygonlist.map((entry) => entry.polygon),
);

describe('encodePolyline / decodePolyline', () => {
  it('matches the reference vectors of the format', () => {
    const points = [
      { x: -120.2, y: 38.5 },
      { x: -120.95, y: 40.7 },
      { x: -126.453, y: 43.252 },
    ];
    expect(encodePolyline(points, 5)).toBe('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(encodePolyline(points)).toBe('_izlhA~rlgdF_{geC~ywl@_kwzCn`{nI');
  });

  it('round-trips within half a unit of precision 6', () => {
    for (const line of [...routeSegments, ...polygons]) {
      const decoded = decodePolyline(encodePolyline(line));
      expect(maxError(line, decoded)).toBeLessThanOrEqual(0.5e-6 + 1e-12);
    }
  });

  it('does not accumulate rounding error along a long line', () => {
    const line = Array.from({ length: 10_000 }, (_, i) => ({
      x: 127 + i * 0.0000123456,
      y: 37 + i * 0.0000098765,
    }));
    expect(maxError(line, decodePolyline(encodePolyline(line)))).toBeLessThanOrEqual(
      0.5e-6 + 1e-12,
    );
  });

  it('handles empty and one-point lines', () => {
    expect(encodePolyline([])).toBe('');
    expect(decodePolyline('')).toEqual([]);
    expect(decodePolyline(encodePolyline([{ x: 127.1, y: 37.4 }]))).toEqual([
      { x: 127.1, y: 37.4 },
    ]);
  });

  it('stops at the last complete point on malformed input', () => {
    const encoded = encodePolyline([
      { x: 127.1, y: 37.4 },
      { x: 127.2, y: 37.5 },
    ]);
    expect(decodePolyline(encoded.slice(0, -1))).toEqual([{ x: 127.1, y: 37.4 }]);
    expect(decodePolyline(' ')).toEqual([]);
  });

  it('shrinks a real boundary well below its JSON size', () => {
    const json = JSON.stringify(polygons).length;
    const encoded = JSON.stringify(encodePolygons(polygons)).length;
    expect(encoded).toBeLessThan(json / 5);
  });
});

describe('encodeRouteSegments / decodeRouteSegments', () => {
  it('stores each shared junction once and repeats it on decode', () => {
    const encoded = encodeRouteSegments(routeSegments);
    const totalPoints = routeSegments.reduce((sum, s) => sum + s.length, 0);

    expect(encoded.parts).toHaveLength(routeSegments.length);
    // The fixture's 12 segments share 11 junctions.
    expect(decodePolyline(encoded.line)).toHaveLength(totalPoints - (routeSegments.length - 1));

    const decoded = decodeRouteSegments(encoded);
    expect(decoded).toHaveLength(routeSegments.length);
    routeSegments.forEach((segment, i) => {
      expect(maxError(segment, decoded![i]!)).toBeLessThanOrEqual(0.5e-6 + 1e-12);
    });
  });

  it('keeps segments that do not share a junction, and empty segments', () => {
    const segments: Coord[][] = [
      [
        { x: 127.1, y: 37.1 },
        { x: 127.2, y: 37.2 },
      ],
      [],
      [
        { x: 127.3, y: 37.3 },
        { x: 127.4, y: 37.4 },
      ],
      [
        { x: 127.4, y: 37.4 },
        { x: 127.5, y: 37.5 },
      ],
      [{ x: 127.5, y: 37.5 }],
    ];
    const encoded = encodeRouteSegments(segments);

    expect(encoded.parts).toEqual([4, 0, 4, 3, 1]);
    expect(decodeRouteSegments(encoded)).toEqual(segments);
  });

  it('handles no segments', () => {
    expect(encodeRouteSegments([])).toEqual({ line: '', parts: [] });
    expect(decodeRouteSegments({ line: '', parts: [] })).toEqual([]);
  });

  it('rejects a layout that does not fit the line', () => {
    const { line } = encodeRouteSegments(routeSegments);
    expect(decodeRouteSegments({ line, parts: [1] })).toBeUndefined();
    expect(decodeRouteSegments({ line, parts: [2] })).toBeUndefined();
    expect(decodeRouteSegments({ line, parts: [-2] })).toBeUndefined();
    expect(decodeRouteSegments({ line, parts: [1_000_000] })).toBeUndefined();
  });
});

describe('encodePolygons / decodePolygons', () => {
  it('keeps the order and leaves rings open as given', () => {
    const decoded = decodePolygons(encodePolygons(polygons));

    expect(decoded).toHaveLength(polygons.length);
    polygons.forEach((polygon, i) => {
      expect(maxError(polygon, decoded[i]!)).toBeLessThanOrEqual(0.5e-6 + 1e-12);
    });
  });
});
