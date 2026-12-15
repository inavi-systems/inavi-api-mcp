import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { Ajv } from 'ajv';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { normalizeObjectSchema } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import { toJsonSchemaCompat } from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js';
import type { Coord } from '@/tools/common/split-coords';
import {
  decodePolygons,
  decodeRouteSegments,
  type EncodedRoute,
} from '../../ui/src/shared/polyline';
import searchFixture from '../fixtures/search.response.json';
import nearbyFixture from '../fixtures/nearby-category-search.response.json';
import routeFixture from '../fixtures/route.response.json';
import pedestrianFixture from '../fixtures/route-pedestrian.response.json';
import boundaryFixture from '../fixtures/admin-to-polygon.response.json';

/**
 * Some hosts drop `_meta` from the result they hand to the view. The view then has only
 * `structuredContent`, so everything it reads from `_meta` must also be there, and it must
 * still validate against the published output schema (closed envelope).
 */

const mocks = vi.hoisted(() => ({
  searchPlaces: vi.fn(),
  searchPlacesGlobal: vi.fn(),
  searchNearbyCategory: vi.fn(),
  findRoute: vi.fn(),
  findPredictedRoute: vi.fn(),
  findPedestrianRoute: vi.fn(),
  getAdminBoundary: vi.fn(),
}));

vi.mock('@/clients/search.client', () => ({ searchClient: mocks }));
vi.mock('@/clients/route.client', () => ({ routeClient: mocks }));
vi.mock('@/clients/spatial.client', () => ({ spatialClient: mocks }));

const { registerSearchPlacesTool } = await import('@/tools/search/search.tool');
const { registerSearchNearbyCategoryTool } = await import('@/tools/search/nearby.tool');
const { registerFindRouteTool } = await import('@/tools/route/route.tool');
const { registerFindWalkingRouteTool } = await import('@/tools/route/walking.tool');
const { registerGetAdminBoundaryTool } = await import('@/tools/spatial/spatial.tool');

interface Result {
  content: { type: string; text: string }[];
  structuredContent: Record<string, unknown>;
  _meta: Record<string, unknown>;
}
type ToolConfig = {
  inputSchema: Record<string, z.ZodTypeAny>;
  outputSchema: Record<string, z.ZodTypeAny>;
};
type Handler = (args: Record<string, unknown>) => Promise<Result>;

function collectTool(register: (server: McpServer) => void) {
  let collected: { config: ToolConfig; handler: Handler } | undefined;
  const server = {
    registerTool: (_name: string, config: ToolConfig, handler: Handler) => {
      collected = { config, handler };
      return { update: () => undefined };
    },
  } as unknown as McpServer;
  register(server);
  if (!collected) throw new Error('tool was not registered');
  return collected;
}

/** Validates like a host would: the published JSON Schema, not the zod object. */
function validateOutput(config: ToolConfig, value: unknown): string[] {
  const obj = normalizeObjectSchema(config.outputSchema);
  if (!obj) throw new Error('could not convert the output schema');
  const schema = toJsonSchemaCompat(obj, { strictUnions: true, pipeStrategy: 'output' });
  const { $schema: _dialect, ...rest } = schema as Record<string, unknown>;
  const validate = new Ajv({ strict: false, allErrors: true }).compile(rest);
  return validate(value)
    ? []
    : (validate.errors ?? []).map((e) => `${e.instancePath} ${e.message ?? ''}`);
}

function expectClose(original: Coord[], decoded: Coord[] | undefined) {
  expect(decoded).toHaveLength(original.length);
  original.forEach((point, i) => {
    expect(Math.abs(point.x - decoded![i]!.x)).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(point.y - decoded![i]!.y)).toBeLessThanOrEqual(1e-6);
  });
}

const PLACES = {
  startPlace: { name: 'Start' },
  endPlace: { name: 'End', tel: '000' },
};

const DRIVING_ARGS = {
  showMap: true,
  includeCoords: false,
  option: 'default',
  compareNearby: false,
  startX: 127.111,
  startY: 37.395,
  endX: 127.222,
  endY: 37.495,
  ...PLACES,
};

const WALKING_ARGS = {
  showMap: true,
  includeCoords: false,
  mode: 'walk',
  option: 'recommended',
  startX: 127.111,
  startY: 37.395,
  endX: 127.222,
  endY: 37.495,
  ...PLACES,
};

const rawPaths = (fixture: typeof routeFixture | typeof pedestrianFixture) =>
  fixture.route.data.paths as { coords: Coord[]; [key: string]: unknown }[];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.searchPlaces.mockResolvedValue(structuredClone(searchFixture));
  mocks.searchNearbyCategory.mockResolvedValue(structuredClone(nearbyFixture));
  mocks.findRoute.mockResolvedValue(structuredClone(routeFixture));
  mocks.findPedestrianRoute.mockResolvedValue(structuredClone(pedestrianFixture));
  mocks.getAdminBoundary.mockResolvedValue(structuredClone(boundaryFixture));
});

describe('map data in structured content', () => {
  it('search_places — kind and showMap only, and the schema accepts it', async () => {
    const { config, handler } = collectTool(registerSearchPlacesTool);
    const result = await handler({ showMap: true, language: 'ko', query: 'x' });

    expect(result.structuredContent).toMatchObject({ kind: 'search', showMap: true });
    expect(result.structuredContent).not.toHaveProperty('encodedRoute');
    expect(validateOutput(config, result.structuredContent)).toEqual([]);
  });

  it.each([
    ['find_route', registerFindRouteTool, DRIVING_ARGS, routeFixture, 'route'],
    [
      'find_walking_route',
      registerFindWalkingRouteTool,
      WALKING_ARGS,
      pedestrianFixture,
      'walking-route',
    ],
  ] as const)('%s — encoded route, places, valid schema', async (_n, reg, args, fixture, kind) => {
    const { config, handler } = collectTool(reg);
    const result = await handler(args);
    const sc = result.structuredContent;

    expect(validateOutput(config, sc)).toEqual([]);
    expect(sc).toMatchObject({ kind, showMap: true });
    expect(sc.places).toEqual(result._meta.places);
    // _meta keeps the raw arrays as before.
    expect(result._meta.routeCoords).toBeDefined();

    const original = rawPaths(fixture);
    const decoded = decodeRouteSegments(sc.encodedRoute as EncodedRoute);
    expect(decoded).toHaveLength(original.length);
    original.forEach((path, i) => expectClose(path.coords, decoded?.[i]));
  });

  it('find_route — segment order and per-segment traffic values survive', async () => {
    const { handler } = collectTool(registerFindRouteTool);
    const sc = (await handler(DRIVING_ARGS)).structuredContent;

    const paths = (sc.data as { paths: Record<string, unknown>[] }).paths;
    const original = rawPaths(routeFixture);
    const pick = (p: Record<string, unknown>) => ({
      traffic_color: p.traffic_color,
      speed: p.speed,
    });

    // The body keeps every non-coordinate attribute in order; decoded segments line up 1:1.
    expect(paths.map(pick)).toEqual(original.map(pick));
    expect(new Set(paths.map((p) => p.traffic_color)).size).toBeGreaterThan(1);
    expect(decodeRouteSegments(sc.encodedRoute as EncodedRoute)).toHaveLength(paths.length);
    expect(paths.every((p) => !('coords' in p))).toBe(true);
  });

  it('get_admin_boundary — encoded polygons, valid schema', async () => {
    const { config, handler } = collectTool(registerGetAdminBoundaryTool);
    const result = await handler({
      showMap: true,
      includeCoords: false,
      query: 'x',
      level: 'eupmyeondong',
    });
    const sc = result.structuredContent;

    expect(validateOutput(config, sc)).toEqual([]);
    expect(sc).toMatchObject({ kind: 'boundary', showMap: true });

    const original = boundaryFixture.polygon.polygondata.flatMap((g) =>
      g.polygonlist.map((e) => e.polygon),
    );
    const decoded = decodePolygons(sc.encodedPolygons as string[]);
    expect(decoded).toHaveLength(original.length);
    original.forEach((polygon, i) => expectClose(polygon, decoded[i]));
  });

  it('never puts coordinates or map data in the text content', async () => {
    const route = await collectTool(registerFindRouteTool).handler(DRIVING_ARGS);
    const boundary = await collectTool(registerGetAdminBoundaryTool).handler({
      showMap: true,
      includeCoords: false,
      query: 'x',
      level: 'eupmyeondong',
    });

    for (const result of [route, boundary]) {
      const text = result.content[0]!.text;
      for (const key of ['coords', 'polygon"', 'encoded', 'places', 'kind', 'showMap']) {
        expect(text).not.toContain(key);
      }
    }
  });

  it('includeCoords keeps coordinates in the body and adds no encoded copy', async () => {
    const { config, handler } = collectTool(registerFindRouteTool);
    const sc = (await handler({ ...DRIVING_ARGS, includeCoords: true })).structuredContent;

    expect(sc).not.toHaveProperty('encodedRoute');
    expect(validateOutput(config, sc)).toEqual([]);
  });

  it('rejects an undeclared field, so the check above is meaningful', () => {
    const { config } = collectTool(registerFindRouteTool);
    const errors = validateOutput(config, {
      header: { isSuccessful: true, resultCode: 0, resultMessage: '' },
      data: {},
      undeclared: 1,
    });
    expect(errors.length).toBeGreaterThan(0);
  });
});

describe('tool arguments in structured content', () => {
  /** Runs the tool the way the SDK does: arguments validated first, schema defaults applied. */
  async function callValidated(register: (server: McpServer) => void, args: object) {
    const { config, handler } = collectTool(register);
    const result = await handler(z.object(config.inputSchema).parse(args));
    return { config, result };
  }

  it.each([
    [
      'search_nearby_category, radius',
      registerSearchNearbyCategoryTool,
      { showMap: true, catecode: '070101', area: 'radius', x1: 127.1, y1: 37.4, radius: 500 },
    ],
    [
      'search_nearby_category, bbox',
      registerSearchNearbyCategoryTool,
      { catecode: '070101', area: 'bbox', x1: 127.1, y1: 37.41, x2: 127.12, y2: 37.39 },
    ],
    [
      'find_route',
      registerFindRouteTool,
      {
        startX: 127.111,
        startY: 37.395,
        endX: 127.222,
        endY: 37.495,
        startPlace: { name: 'Start' },
      },
    ],
    [
      'get_admin_boundary',
      registerGetAdminBoundaryTool,
      { query: '4113510900', level: 'eupmyeondong' },
    ],
  ] as const)('%s — carries toolInput and passes the schema', async (_n, register, args) => {
    const { config, result } = await callValidated(register, args);
    const sc = result.structuredContent;

    expect(validateOutput(config, sc)).toEqual([]);
    expect(sc.toolInput).toMatchObject(args);
    // Same arguments in both places; _meta keeps its copy.
    expect(sc.toolInput).toEqual(result._meta.toolInput);
    expect(result.content[0]!.text).not.toContain('toolInput');
  });
});
