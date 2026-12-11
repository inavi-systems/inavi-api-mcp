// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import routeFixture from '../fixtures/route.response.json';
import boundaryFixture from '../fixtures/admin-to-polygon.response.json';
import { encodePolygons, encodeRouteSegments } from '../../src/tools/common/polyline';
import { resolveMapMeta } from '../../ui/src/host/map-meta';
import { restoreCoords } from '../../ui/src/host/restore-coords';
import { handleToolResult } from '../../ui/src/render-host';
import { renderBoundary } from '../../ui/src/render/boundary';
import { renderRoute, trafficTone } from '../../ui/src/render/route';
import type { RouteCoord, ToolPayload } from '../../ui/src/shared/payload';
import { enveloped } from './envelope';
import { createFakeInavi } from './fake-inavi';

/**
 * Some hosts drop the result `_meta` before it reaches the view. The server then also sends the
 * map data in `structuredContent` (coordinates encoded). The view takes each field from
 * `structuredContent` first, then `_meta`, and must draw the same thing either way.
 */

type Split = { body: ToolPayload; coords: RouteCoord[][] };

/** What the server sends by default: coordinates split out of the body. */
function splitRoute(): Split {
  const body = enveloped(routeFixture, 'unwrap');
  const paths = body.data?.paths ?? [];
  const coords = paths.map((path) => path.coords ?? []);
  paths.forEach((path) => delete path.coords);
  return { body, coords };
}

function splitBoundary(): Split {
  const body = enveloped(boundaryFixture, 'rename');
  const lists = (body.data?.polygondata ?? []).flatMap((group) => group.polygonlist ?? []);
  const coords = lists.map((entry) => entry.polygon ?? []);
  lists.forEach((entry) => delete entry.polygon);
  return { body, coords };
}

function expectClose(original: RouteCoord[][], restored: (RouteCoord[] | undefined)[]) {
  expect(restored).toHaveLength(original.length);
  original.forEach((list, i) => {
    expect(restored[i]).toHaveLength(list.length);
    list.forEach((point, j) => {
      expect(Math.abs(point.x - restored[i]![j]!.x)).toBeLessThanOrEqual(1e-6);
      expect(Math.abs(point.y - restored[i]![j]!.y)).toBeLessThanOrEqual(1e-6);
    });
  });
}

describe('resolveMapMeta', () => {
  it('route — structuredContent only: decodes coords and feeds the renderer per segment', () => {
    const { body, coords } = splitRoute();
    const structured = {
      ...body,
      kind: 'route',
      showMap: true,
      encodedRoute: encodeRouteSegments(coords),
      places: { start: { name: 'Start' } },
    };

    const meta = resolveMapMeta(structured, undefined);
    expect(meta).toMatchObject({
      kind: 'route',
      showMap: true,
      places: { start: { name: 'Start' } },
    });

    const payload = restoreCoords(structured, meta)!;
    expectClose(
      coords,
      (payload.data?.paths ?? []).map((path) => path.coords),
    );

    // Same drawing as with raw coords: one coloured line per segment, in order.
    const { inavi, map, polylines } = createFakeInavi();
    renderRoute(inavi, map, payload);
    const colours = (payload.data?.paths ?? []).map((path) =>
      trafficTone(path.traffic_color ?? ''),
    );
    expect(polylines.slice(1).map((line) => line.style.lineColor)).toEqual(colours);
  });

  it('boundary — structuredContent only: decodes open rings and draws every polygon', () => {
    const { body, coords } = splitBoundary();
    const structured = {
      ...body,
      kind: 'boundary',
      showMap: true,
      encodedPolygons: encodePolygons(coords),
    };

    const meta = resolveMapMeta(structured, undefined);
    const payload = restoreCoords(structured, meta)!;
    const restored = (payload.data?.polygondata ?? []).flatMap((group) =>
      (group.polygonlist ?? []).map((entry) => entry.polygon),
    );
    expectClose(coords, restored);

    // Rings stay open as received, as they do through _meta; the map polygon closes them.
    const { inavi, map, shapes } = createFakeInavi();
    renderBoundary(inavi, map, payload);
    expect(shapes).toHaveLength(coords.length);
    expect(shapes[0]?.path).toHaveLength(coords[0]!.length);
  });

  it('place — structuredContent only: kind and showMap', () => {
    const structured = { data: { poi: [] }, kind: 'search', showMap: false };
    expect(resolveMapMeta(structured, undefined)).toEqual({ kind: 'search', showMap: false });
  });

  it('toolInput: structuredContent first, then _meta, empty counts as absent', () => {
    const body = { header: { isSuccessful: true }, data: {} };

    expect(resolveMapMeta({ ...body, toolInput: { query: 'sc' } }, undefined).toolInput).toEqual({
      query: 'sc',
    });
    expect(resolveMapMeta(body, { toolInput: { query: 'meta' } }).toolInput).toEqual({
      query: 'meta',
    });
    expect(
      resolveMapMeta({ ...body, toolInput: { query: 'sc' } }, { toolInput: { query: 'meta' } })
        .toolInput,
    ).toEqual({ query: 'sc' });
    expect(
      resolveMapMeta({ ...body, toolInput: {} }, { toolInput: { query: 'meta' } }).toolInput,
    ).toEqual({ query: 'meta' });
    expect(resolveMapMeta(body, undefined)).not.toHaveProperty('toolInput');
  });

  it('_meta only: unchanged behaviour', () => {
    const { body, coords } = splitRoute();
    const meta = { kind: 'route', showMap: true, routeCoords: coords };

    const resolved = resolveMapMeta(body, meta);
    expect(resolved).toEqual(meta);
    expect(restoreCoords(body, resolved)?.data?.paths?.[0]?.coords).toEqual(coords[0]);
  });

  it('both present: structuredContent wins', () => {
    const { body, coords } = splitRoute();
    const stale = coords.map((list) => list.map(() => ({ x: 0, y: 0 })));
    const structured = {
      ...body,
      kind: 'route',
      showMap: true,
      encodedRoute: encodeRouteSegments(coords),
      places: { start: { name: 'New' } },
    };
    const meta = {
      kind: 'walking-route',
      showMap: false,
      routeCoords: stale,
      places: { start: { name: 'Old' } },
    };

    const resolved = resolveMapMeta(structured, meta);
    expect(resolved).toMatchObject({
      kind: 'route',
      showMap: true,
      places: { start: { name: 'New' } },
    });
    expectClose(coords, resolved.routeCoords as RouteCoord[][]);
  });

  it('broken or mismatched encodedRoute falls back to _meta', () => {
    const { body, coords } = splitRoute();
    const meta = { kind: 'route', showMap: true, routeCoords: coords };
    const good = encodeRouteSegments(coords);

    for (const encodedRoute of [
      { line: good.line.slice(0, -3), parts: good.parts },
      { line: good.line, parts: good.parts.slice(1) },
      { line: 42, parts: good.parts },
      'not an object',
    ]) {
      const resolved = resolveMapMeta({ ...body, encodedRoute }, meta);
      expect(resolved.routeCoords).toBe(coords);
    }
  });

  it('broken encodedPolygons falls back to _meta', () => {
    const { body, coords } = splitBoundary();
    const meta = { kind: 'boundary', polygonCoords: coords };

    for (const encodedPolygons of [[], ['a', 'b', 'c'], [1], 'x']) {
      expect(resolveMapMeta({ ...body, encodedPolygons }, meta).polygonCoords).toBe(coords);
    }
  });
});

describe('handleToolResult', () => {
  beforeEach(() => {
    document.documentElement.className = '';
    document.body.className = '';
    document.body.innerHTML = `
      <div class="layout">
        <div id="map-host"><div id="map"></div><div id="status"></div></div>
        <div class="panel" id="panel"><div id="summary"></div><ul id="result-list"></ul></div>
        <p id="collapsed-note" hidden></p>
      </div>`;
  });

  const status = () => document.getElementById('status')?.textContent ?? '';
  const collapsed = () => document.body.classList.contains('collapsed');

  it('collapses a showMap:false result that carries no _meta', async () => {
    const result: CallToolResult = {
      content: [],
      structuredContent: {
        header: { isSuccessful: true },
        data: {},
        kind: 'search',
        showMap: false,
      },
    };
    await handleToolResult(result);

    expect(collapsed()).toBe(true);
  });

  it('still collapses a showMap:false result from _meta alone', async () => {
    await handleToolResult({
      content: [],
      structuredContent: { header: { isSuccessful: true }, data: {} },
      _meta: { kind: 'search', showMap: false },
    });

    expect(collapsed()).toBe(true);
  });

  const CANNOT_SHOW = '이 결과는 지도로 표시할 수 없습니다.';

  it('without any kind, says the result cannot be shown (control)', async () => {
    await handleToolResult({
      content: [],
      structuredContent: { header: { isSuccessful: true }, data: {} },
    });

    expect(status()).toBe(CANNOT_SHOW);
  });

  it('recognises the result kind from structuredContent alone', async () => {
    await handleToolResult({
      content: [],
      structuredContent: {
        header: { isSuccessful: true },
        data: {},
        kind: 'boundary',
        showMap: true,
      },
    });

    expect(collapsed()).toBe(false);
    expect(status()).not.toBe(CANNOT_SHOW);
  });
});
