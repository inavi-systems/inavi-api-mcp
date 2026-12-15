// @vitest-environment happy-dom
import { enveloped } from './envelope';
import { describe, expect, it } from 'vitest';
import routeFixture from '../fixtures/route.response.json';
import polygonFixture from '../fixtures/admin-to-polygon.response.json';
import { restoreCoords } from '../../ui/src/host/restore-coords';
import { renderRoute } from '../../ui/src/render/route';
import type { RouteCoord, ToolPayload } from '../../ui/src/shared/payload';
import { createFakeInavi } from './fake-inavi';

function fixture(): ToolPayload {
  return enveloped(routeFixture, 'unwrap');
}

/**
 * Mimics what the server does: removes coordinates from the body and keeps them aside.
 * The server code uses a different tsconfig and cannot be imported here, so the same rule is
 * written by hand.
 */
function stripCoords(payload: ToolPayload): { body: ToolPayload; coords: RouteCoord[][] } {
  const body = structuredClone(payload);
  const paths = body.data?.paths ?? [];
  const coords = paths.map((path) => path.coords ?? []);
  paths.forEach((path) => {
    delete path.coords;
  });
  return { body, coords };
}

describe('restoreCoords', () => {
  it('restores coordinates from the map data into the body', () => {
    const { body, coords } = stripCoords(fixture());

    const restored = restoreCoords(body, { showMap: true, routeCoords: coords });

    expect(restored?.data?.paths).toEqual(fixture().data?.paths);
  });

  it('the restored response renders identically to the original', () => {
    const { body, coords } = stripCoords(fixture());
    const restored = restoreCoords(body, { routeCoords: coords });

    const before = createFakeInavi();
    const expected = renderRoute(before.inavi, before.map, fixture());

    const after = createFakeInavi();
    const actual = renderRoute(after.inavi, after.map, restored as ToolPayload);

    expect(actual.coordinates).toEqual(expected.coordinates);
    expect(actual.summary).toEqual(expected.summary);
    expect(actual.listHtml).toEqual(expected.listHtml);
    expect(after.polylines).toEqual(before.polylines);
  });

  it('does not overwrite coordinates already in the body', () => {
    const payload = fixture();

    const restored = restoreCoords(payload, { routeCoords: [[{ x: 0, y: 0 }]] });

    expect(restored?.data?.paths).toEqual(fixture().data?.paths);
  });

  it('leaves the body as-is when the map data has no coordinates', () => {
    const { body } = stripCoords(fixture());

    expect(restoreCoords(body, { showMap: true })).toBe(body);
    expect(restoreCoords(body, undefined)).toBe(body);
  });

  it('leaves non-route responses untouched', () => {
    const payload: ToolPayload = { data: { adm: [] } };

    expect(restoreCoords(payload, { routeCoords: [[{ x: 1, y: 2 }]] })).toBe(payload);
  });
});

/**
 * Spatial search polygon coordinates come through the same path as routes.
 *
 * One administrative area can arrive as several polygons (islands included), so the server
 * flattens them and the template puts them back in the same order.
 */
function polygonFixturePayload(): ToolPayload {
  return enveloped(polygonFixture, 'rename');
}

function polygonLists(payload: ToolPayload): { polygon?: RouteCoord[] }[] {
  return (payload.data?.polygondata ?? []).flatMap((group) => group.polygonlist ?? []);
}

function stripPolygons(payload: ToolPayload): { body: ToolPayload; coords: RouteCoord[][] } {
  const body = structuredClone(payload);
  const lists = polygonLists(body);
  const coords = lists.map((list) => list.polygon ?? []);
  lists.forEach((list) => {
    delete list.polygon;
  });
  return { body, coords };
}

describe('restoreCoords — spatial search polygons', () => {
  it('restores polygon coordinates from the map data into the body', () => {
    const { body, coords } = stripPolygons(polygonFixturePayload());

    expect(polygonLists(body)[0]?.polygon).toBeUndefined();

    const restored = restoreCoords(body, { showMap: true, polygonCoords: coords });

    expect(restored).toEqual(polygonFixturePayload());
  });

  it('inserts them in the flattened order', () => {
    const { body, coords } = stripPolygons(polygonFixturePayload());
    const restored = restoreCoords(body, { polygonCoords: coords });

    polygonLists(restored!).forEach((list, index) => {
      expect(list.polygon).toEqual(coords[index]);
      // Count info must stay in the body.
      expect(list.polygon).toHaveLength(coords[index]?.length ?? -1);
    });
  });

  it('does not overwrite coordinates already included via includeCoords', () => {
    const payload = polygonFixturePayload();
    const before = polygonLists(payload)[0]?.polygon;

    restoreCoords(payload, { polygonCoords: [[{ x: 0, y: 0 }]] });

    expect(polygonLists(payload)[0]?.polygon).toBe(before);
  });

  it('routes and polygons do not affect each other', () => {
    const { body, coords } = stripCoords(fixture());
    const restored = restoreCoords(body, {
      routeCoords: coords,
      polygonCoords: [[{ x: 0, y: 0 }]],
    });

    expect(restored).toEqual(fixture());
    expect(restored?.data?.polygondata).toBeUndefined();
  });

  it('does nothing for non-polygon responses', () => {
    const payload = fixture();
    expect(restoreCoords(payload, { polygonCoords: [[{ x: 0, y: 0 }]] })).toBe(payload);
  });
});
