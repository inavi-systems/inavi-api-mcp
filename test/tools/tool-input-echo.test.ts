import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { toolResult } from '@/tools/common/tool-result';

/**
 * Map tools echo their validated arguments as `toolInput` in the result.
 *
 * The template re-calls tools with the original arguments (area re-search, language, paging,
 * route options) and draws the search radius or box from them. Some hosts do not deliver the
 * tool-input notification, so without the echo the re-call went out with no `query` and the
 * radius circle was never drawn. Some hosts also drop `_meta`, so `structuredContent` carries
 * the same arguments; the text content the model reads never does.
 */

const mocks = vi.hoisted(() => ({
  searchPlaces: vi.fn(),
  searchPlacesGlobal: vi.fn(),
  searchNearbyCategory: vi.fn(),
  findRoute: vi.fn(),
  findPredictedRoute: vi.fn(),
}));

vi.mock('@/clients/search.client', () => ({ searchClient: mocks }));
vi.mock('@/clients/route.client', () => ({ routeClient: mocks }));

const { registerSearchPlacesTool } = await import('@/tools/search/search.tool');
const { registerSearchNearbyCategoryTool } = await import('@/tools/search/nearby.tool');
const { registerFindRouteTool } = await import('@/tools/route/route.tool');

type ToolConfig = { inputSchema: Record<string, z.ZodTypeAny> };
type ToolResult = {
  content: { text: string }[];
  structuredContent: unknown;
  _meta?: Record<string, unknown>;
};
type Handler = (args: Record<string, unknown>) => Promise<ToolResult>;

/**
 * Collects the tool and returns a caller that validates arguments the way the SDK does (schema
 * defaults applied) before running the handler.
 */
function callerFor(register: (server: McpServer) => void): Handler {
  let collected: { config: ToolConfig; handler: Handler } | undefined;
  const server = {
    registerTool: (_name: string, config: ToolConfig, handler: Handler) => {
      collected = { config, handler };
      return { update: () => undefined };
    },
  } as unknown as McpServer;

  register(server);
  if (!collected) throw new Error('Tool was not registered.');
  const { config, handler } = collected;
  return (args) => handler(z.object(config.inputSchema).parse(args));
}

const EMPTY_SEARCH = { header: { isSuccessful: true }, search: { totalcount: 0, poi: [] } };
const EMPTY_ROUTE = { header: { isSuccessful: true }, route: { data: { paths: [] } } };

describe('tool input echo in toolInput', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.searchPlaces.mockResolvedValue(EMPTY_SEARCH);
    mocks.searchPlacesGlobal.mockResolvedValue(EMPTY_SEARCH);
    mocks.searchNearbyCategory.mockResolvedValue(EMPTY_SEARCH);
    mocks.findRoute.mockResolvedValue(EMPTY_ROUTE);
  });

  it('search_places echoes query, area and language for re-search and language change', async () => {
    const call = callerFor(registerSearchPlacesTool);

    const result = await call({
      query: '카페',
      area: 'radius',
      x1: 127.1,
      y1: 37.4,
      radius: 1000,
      language: 'en',
    });

    expect(result._meta?.toolInput).toMatchObject({
      query: '카페',
      area: 'radius',
      x1: 127.1,
      y1: 37.4,
      radius: 1000,
      language: 'en',
    });
  });

  it('search_nearby_category echoes the centre and radius used to draw the circle', async () => {
    const call = callerFor(registerSearchNearbyCategoryTool);

    const result = await call({
      catecode: '070101',
      area: 'radius',
      x1: 127.1,
      y1: 37.4,
      radius: 500,
    });

    // Schema defaults are included, so paging gets the same page size as the first page.
    expect(result._meta?.toolInput).toMatchObject({
      catecode: '070101',
      area: 'radius',
      x1: 127.1,
      y1: 37.4,
      radius: 500,
      reqcount: 20,
    });
  });

  it('find_route echoes the arguments that route option changes re-send', async () => {
    const call = callerFor(registerFindRouteTool);

    const result = await call({ startX: 127.111, startY: 37.395, endX: 127.222, endY: 37.495 });

    expect(result._meta?.toolInput).toMatchObject({
      startX: 127.111,
      startY: 37.395,
      endX: 127.222,
      endY: 37.495,
    });
  });

  it('keeps the echo out of the text content, and copies it into structured content', async () => {
    const call = callerFor(registerSearchPlacesTool);

    const result = await call({ query: '판교역' });

    expect(result.content[0]?.text).not.toContain('toolInput');
    expect((result.structuredContent as Record<string, unknown>).toolInput).toEqual(
      result._meta?.toolInput,
    );
  });
});

describe('toolResult', () => {
  it('omits toolInput when no input is given', () => {
    const result = toolResult({ header: { isSuccessful: true }, data: {} } as never, {
      kind: 'search',
      showMap: true,
    });

    expect(result._meta).not.toHaveProperty('toolInput');
    expect(result.structuredContent).not.toHaveProperty('toolInput');
  });
});
