import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { normalizeObjectSchema } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import { toJsonSchemaCompat } from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js';
import {
  alignPlacesByCoordinate,
  collectWaypointPlaces,
} from '@/tools/common/schema/waypoint-place.input.schema';

/**
 * Takes **which places** a route's origin, waypoints and destination are as input and carries
 * them to the template.
 *
 * The route APIs take and return coordinates only, so the map's origin and destination pin info
 * windows showed nothing but coordinates. The model already knows the names
 * (it called unified search first to get the coordinates), so it copies them over and they are
 * sent via `_meta`.
 *
 * Three things are guarded here.
 * 1. Place info **does not leak to the iNavi API** (only coordinates are sent)
 * 2. The schemas of the three slots are **each inlined** (a `$ref` makes the slot vanish)
 * 3. With nothing received, `_meta.places` is **not created**
 */

const mocks = vi.hoisted(() => ({
  findRoute: vi.fn(),
  findPredictedRoute: vi.fn(),
  findPedestrianRoute: vi.fn(),
  optimizeWaypointOrder: vi.fn(),
  getDistanceMatrix: vi.fn(),
}));

vi.mock('@/clients/route.client', () => ({ routeClient: mocks }));
vi.mock('@/clients/optimize.client', () => ({ optimizeClient: mocks }));
vi.mock('@/clients/matrix.client', () => ({ matrixClient: mocks }));

const { registerFindRouteTool } = await import('@/tools/route/route.tool');
const { registerFindWalkingRouteTool } = await import('@/tools/route/walking.tool');
const { registerOptimizeWaypointOrderTool } = await import('@/tools/optimize/optimize.tool');
const { registerGetDistanceMatrixTool } = await import('@/tools/matrix/matrix.tool');

type ToolConfig = { inputSchema: Record<string, z.ZodTypeAny> };
type Handler = (args: Record<string, unknown>) => Promise<{ _meta?: Record<string, unknown> }>;

/** Intercepts registerTool to collect declarations and handlers. */
function collectTool(register: (server: McpServer) => void): {
  config: ToolConfig;
  handler: Handler;
} {
  let collected: { config: ToolConfig; handler: Handler } | undefined;
  const server = {
    registerTool: (_name: string, config: ToolConfig, handler: Handler) => {
      collected = { config, handler };
      return { update: () => undefined };
    },
  } as unknown as McpServer;

  register(server);
  if (!collected) throw new Error('도구 선언을 거두지 못했습니다.');
  return collected;
}

/** Converts with the same settings the SDK uses for `tools/list`. */
function toJsonSchema(shape: Record<string, z.ZodTypeAny>): Record<string, unknown> {
  const obj = normalizeObjectSchema(shape);
  if (!obj) throw new Error('스키마를 변환하지 못했습니다.');
  return toJsonSchemaCompat(obj, { strictUnions: true, pipeStrategy: 'output' }) as Record<
    string,
    unknown
  >;
}

const ROUTE_TOOLS: [string, (server: McpServer) => void][] = [
  ['find_route', registerFindRouteTool],
  ['find_walking_route', registerFindWalkingRouteTool],
];

/**
 * Every tool that used to take only coordinates. Their slots differ, but places must be taken
 * in one way.
 */
const PLACE_TOOLS: [string, (server: McpServer) => void][] = [
  ...ROUTE_TOOLS,
  ['optimize_waypoint_order', registerOptimizeWaypointOrderTool],
  ['get_distance_matrix', registerGetDistanceMatrixTool],
];

const DRIVING_ARGS = {
  showMap: true,
  includeCoords: false,
  option: 'default',
  compareNearby: false,
  startX: 127.111,
  startY: 37.395,
  endX: 127.222,
  endY: 37.495,
};

const EMPTY_ROUTE = { header: { isSuccessful: true }, route: { data: { paths: [] } } };

describe('place info for route positions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findRoute.mockResolvedValue(EMPTY_ROUTE);
    mocks.findPedestrianRoute.mockResolvedValue(EMPTY_ROUTE);
  });

  it.each(PLACE_TOOLS)('%s — is inlined at each position (no $ref)', (_name, register) => {
    // Reusing a zod instance in several slots inlines only one and points the rest at a $ref.
    // For clients that do not resolve internal pointers, those slots' schemas vanish entirely.
    const schema = toJsonSchema(collectTool(register).config.inputSchema);

    expect(JSON.stringify(schema)).not.toContain('$ref');
    // Whatever the slot is called, the place object always has `name`.
    expect(JSON.stringify(schema)).toContain('"place"');
  });

  it.each(ROUTE_TOOLS)('%s — accepts all three slots: start, end, via', (_name, register) => {
    const schema = toJsonSchema(collectTool(register).config.inputSchema);
    const properties = schema.properties as Record<string, Record<string, unknown>>;
    for (const slot of ['startPlace', 'endPlace']) {
      expect(properties[slot]?.properties).toHaveProperty('name');
    }
    const vias = properties.vias?.items as Record<string, Record<string, unknown>>;
    expect((vias.properties?.place as Record<string, unknown>).properties).toHaveProperty('name');
  });

  it('driving route — places go to _meta and only coordinates go to the API', async () => {
    const { handler } = collectTool(registerFindRouteTool);

    const result = await handler({
      ...DRIVING_ARGS,
      startPlace: { name: '티스테이션 걸포점', roadAddress: '김포시 김포한강4로 123' },
      endPlace: { name: '부천소사경찰서', tel: '032-000-0000' },
      vias: [{ x: 127.15, y: 37.45, place: { name: '야탑역' } }],
    });

    expect(result._meta?.places).toEqual({
      start: { name: '티스테이션 걸포점', roadAddress: '김포시 김포한강4로 123' },
      end: { name: '부천소사경찰서', tel: '032-000-0000' },
      vias: [{ name: '야탑역' }],
    });

    // Place info is for the map only. Unknown fields may make the route API reject the request.
    const sent = mocks.findRoute.mock.calls[0]?.[0] as { vias?: unknown[] };
    expect(sent.vias).toEqual([{ x: 127.15, y: 37.45 }]);
    expect(JSON.stringify(sent)).not.toContain('야탑역');
  });

  it('walking route carries places the same way', async () => {
    const { handler } = collectTool(registerFindWalkingRouteTool);

    const result = await handler({
      showMap: true,
      includeCoords: false,
      mode: 'walk',
      option: 'recommended',
      startX: 127.111,
      startY: 37.395,
      endX: 127.222,
      endY: 37.495,
      startPlace: { name: '판교역' },
    });

    expect(result._meta?.places).toEqual({ start: { name: '판교역' } });
  });

  it('creates no places entry in _meta when no place is sent', async () => {
    const { handler } = collectTool(registerFindRouteTool);

    const result = await handler({ ...DRIVING_ARGS, vias: [{ x: 127.15, y: 37.45 }] });

    // An empty object would read as "has a name" to the template, which then hides coordinates.
    expect(result._meta).not.toHaveProperty('places');
  });

  describe('collectWaypointPlaces', () => {
    it('is undefined when nothing was received', () => {
      expect(collectWaypointPlaces({})).toBeUndefined();
      expect(collectWaypointPlaces({ vias: [{}, {}] })).toBeUndefined();
    });

    it('keeps waypoint order and fills unknown positions with null', () => {
      expect(collectWaypointPlaces({ vias: [{}, { place: { name: '야탑역' } }] })).toEqual({
        vias: [null, { name: '야탑역' }],
      });
    });
  });
});

describe('remaining tools that used to take only coordinates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('optimal order — aligns places to the response order by coordinate, not index', async () => {
    mocks.optimizeWaypointOrder.mockResolvedValue({
      header: { isSuccessful: true },
      // Results come in visit order, reversed from the request. Trusting the index mixes up
      // names.
      route: {
        data: {
          optimize: [
            { index: 1, x: 127.222, y: 37.495 },
            { index: 0, x: 127.111, y: 37.395 },
          ],
        },
      },
    });
    const { handler } = collectTool(registerOptimizeWaypointOrderTool);

    const result = await handler({
      showMap: true,
      fix: 'start',
      startX: 127.111,
      startY: 37.395,
      startPlace: { name: '판교역' },
      vias: [{ x: 127.222, y: 37.495, place: { name: '서현역' } }],
    });

    expect(result._meta?.places).toEqual({ points: [{ name: '서현역' }, { name: '판교역' }] });

    const sent = mocks.optimizeWaypointOrder.mock.calls[0]?.[0] as { vias?: unknown[] };
    expect(sent.vias).toEqual([{ x: 127.222, y: 37.495 }]);
  });

  it('distance matrix — keeps request order and leaves empty positions as null', async () => {
    mocks.getDistanceMatrix.mockResolvedValue({
      header: { isSuccessful: true },
      mode: 'tms',
      rows: [],
    });
    const { handler } = collectTool(registerGetDistanceMatrixTool);

    const result = await handler({
      showMap: true,
      traffic: false,
      points: [
        { x: 127.111, y: 37.395, place: { name: '판교역' } },
        { x: 127.2, y: 37.4 },
      ],
      dests: [{ x: 127.222, y: 37.495, place: { name: '서현역' } }],
    });

    // Even with empty slots, the length must hold, or names land on the wrong pins.
    expect(result._meta?.places).toEqual({
      origins: [{ name: '판교역' }, null],
      destinations: [{ name: '서현역' }],
    });

    const sent = mocks.getDistanceMatrix.mock.calls[0]?.[0] as { points?: unknown[] };
    expect(sent.points).toEqual([
      { x: 127.111, y: 37.395 },
      { x: 127.2, y: 37.4 },
    ]);
  });

  describe('alignPlacesByCoordinate', () => {
    it('treats coordinates returned with fewer digits as the same position', () => {
      expect(
        alignPlacesByCoordinate(
          [{ x: 127.110762, y: 37.402184, place: { name: '판교역' } }],
          [{ x: 127.11076, y: 37.40218 }],
        ),
      ).toEqual([{ name: '판교역' }]);
    });

    it('is undefined when no position matches', () => {
      expect(
        alignPlacesByCoordinate(
          [{ x: 127.111, y: 37.395, place: { name: '판교역' } }],
          [{ x: 128, y: 38 }],
        ),
      ).toBeUndefined();
    });
  });
});
