import { describe, expect, it } from 'vitest';
import { toDataEnvelope, type DataEnvelope } from '@/tools/common/envelope';
import { splitPathCoords, splitPolygonCoords } from '@/tools/common/split-coords';
import routeFixture from '../fixtures/route.response.json';
import pedestrianFixture from '../fixtures/route-pedestrian.response.json';
import polygonFixture from '../fixtures/admin-to-polygon.response.json';
import searchFixture from '../fixtures/search.response.json';

const size = (value: unknown): number => JSON.stringify(value).length;

function routeEnvelope(): DataEnvelope {
  return toDataEnvelope(structuredClone(routeFixture), 'unwrap');
}

function pathsOf(envelope: DataEnvelope): { coords?: unknown }[] {
  return envelope.data.paths as { coords?: unknown }[];
}

describe('splitPathCoords', () => {
  it('strips only coordinate arrays and keeps other fields', () => {
    const before = routeEnvelope();
    const { body, coords } = splitPathCoords(routeEnvelope());

    expect(pathsOf(body)).toHaveLength(pathsOf(before).length);
    pathsOf(body).forEach((path) => {
      expect(path).not.toHaveProperty('coords');
    });

    // Per-segment traffic and distance stay: the model builds its answer from them.
    expect(pathsOf(body)[0]).toMatchObject({
      traffic_color: (pathsOf(before)[0] as { traffic_color: string }).traffic_color,
      distance: (pathsOf(before)[0] as { distance: number }).distance,
    });

    // Summary values stay as is too.
    expect(body.data).toMatchObject({
      distance: routeFixture.route.data.distance,
      spend_time: routeFixture.route.data.spend_time,
      toll_fee: routeFixture.route.data.toll_fee,
    });

    expect(coords).toBeDefined();
  });

  it('returns stripped coordinates in the same order and length as paths', () => {
    const before = routeEnvelope();
    const { coords } = splitPathCoords(routeEnvelope());

    expect(coords).toHaveLength(pathsOf(before).length);
    pathsOf(before).forEach((path, index) => {
      expect(coords?.[index]).toEqual(path.coords ?? []);
    });
  });

  it('does not mutate the original', () => {
    const input = routeEnvelope();
    splitPathCoords(input);

    expect(pathsOf(input)[0]).toHaveProperty('coords');
    expect(input).toEqual(routeEnvelope());
  });

  it('can restore the response exactly', () => {
    const { body, coords } = splitPathCoords(routeEnvelope());

    const restored = structuredClone(body);
    pathsOf(restored).forEach((path, index) => {
      path.coords = coords?.[index];
    });

    expect(restored).toEqual(routeEnvelope());
  });

  it('handles walking routes the same since they share the structure', () => {
    const envelope = toDataEnvelope(structuredClone(pedestrianFixture), 'unwrap');
    const { body, coords } = splitPathCoords(envelope);

    expect(coords).toHaveLength(pedestrianFixture.route.data.paths.length);
    pathsOf(body).forEach((path) => {
      expect(path).not.toHaveProperty('coords');
    });

    // Not in the spec, but these values do arrive. The car renderer can use them as is.
    expect(pathsOf(body)[0]).toHaveProperty('traffic_color');
  });

  it('passes through the original when it is not a route response', () => {
    const input = toDataEnvelope(structuredClone(searchFixture), 'rename');
    const { body, coords } = splitPathCoords(input);

    expect(body).toBe(input);
    expect(coords).toBeUndefined();
  });

  it('passes through the original when there are no coordinates to strip', () => {
    const input = toDataEnvelope(
      { header: {}, route: { data: { paths: [{ traffic_color: '#06B010' }] } } },
      'unwrap',
    );
    const { body, coords } = splitPathCoords(input);

    expect(body).toBe(input);
    expect(coords).toBeUndefined();
  });

  it('does nothing for an unknown shape', () => {
    for (const raw of [undefined, null, {}, { route: {} }, { route: { data: { paths: 3 } } }]) {
      const input = toDataEnvelope(raw, 'unwrap');
      const { body, coords } = splitPathCoords(input);
      expect(body).toBe(input);
      expect(coords).toBeUndefined();
    }
  });

  it('actually reduces the size sent to the conversation', () => {
    const { body } = splitPathCoords(routeEnvelope());
    expect(size(body)).toBeLessThan(size(routeEnvelope()) / 2);
  });
});

function polygonEnvelope(): DataEnvelope {
  return toDataEnvelope(structuredClone(polygonFixture), 'rename');
}

function polygonListsOf(envelope: DataEnvelope): { polygon?: unknown }[] {
  return (envelope.data.polygondata as { polygonlist: { polygon?: unknown }[] }[]).flatMap(
    (group) => group.polygonlist,
  );
}

describe('splitPolygonCoords', () => {
  it('strips only boundary coordinates and keeps count info', () => {
    const { body, coords } = splitPolygonCoords(polygonEnvelope());

    polygonListsOf(body).forEach((list) => {
      expect(list).not.toHaveProperty('polygon');
      // count remains, so the model can tell the size.
      expect(list).toHaveProperty('count');
    });

    expect(coords).toHaveLength(polygonListsOf(polygonEnvelope()).length);
    const firstList = polygonFixture.polygon.polygondata[0]?.polygonlist[0];
    expect(coords?.[0]).toHaveLength(firstList?.count ?? 0);
  });

  it('returns coordinates in flattened polygon list order', () => {
    const before = polygonListsOf(polygonEnvelope());
    const { coords } = splitPolygonCoords(polygonEnvelope());

    before.forEach((list, index) => {
      expect(coords?.[index]).toEqual(list.polygon ?? []);
    });
  });

  it('can restore the response exactly', () => {
    const { body, coords } = splitPolygonCoords(polygonEnvelope());

    const restored = structuredClone(body);
    polygonListsOf(restored).forEach((list, index) => {
      list.polygon = coords?.[index];
    });

    expect(restored).toEqual(polygonEnvelope());
  });

  it('does not mutate the original', () => {
    const input = polygonEnvelope();
    splitPolygonCoords(input);

    expect(input).toEqual(polygonEnvelope());
  });

  it('actually reduces the size sent to the conversation', () => {
    const { body } = splitPolygonCoords(polygonEnvelope());
    expect(size(body)).toBeLessThan(size(polygonEnvelope()) / 10);
  });

  it('passes through the original when it is not a polygon response', () => {
    const input = toDataEnvelope(structuredClone(searchFixture), 'rename');
    const { body, coords } = splitPolygonCoords(input);

    expect(body).toBe(input);
    expect(coords).toBeUndefined();
  });

  it('does nothing when polygonlist is not an array', () => {
    // The spec declares an object. If that shape actually arrives, no value may be lost.
    const input = toDataEnvelope(
      { header: {}, polygon: { polygondata: [{ polygonlist: { count: 1, polygon: [] } }] } },
      'rename',
    );
    const { body, coords } = splitPolygonCoords(input);

    expect(body).toBe(input);
    expect(coords).toBeUndefined();
  });
});
