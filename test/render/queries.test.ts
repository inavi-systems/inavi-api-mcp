// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FAKE_BOUNDS } from './fake-inavi';

const host = vi.hoisted(() => ({
  callServerTool: vi.fn((_params: { arguments?: Record<string, unknown> }) =>
    Promise.resolve({
      structuredContent: { header: { isSuccessful: true }, data: { poi: [] } },
    }),
  ),
}));

vi.mock('../../ui/src/host/app-instance', () => ({ app: { callServerTool: host.callServerTool } }));

const { defaultReqcount, runOptionTool, runRoute, runSearch, searchInBounds } =
  await import('../../ui/src/host/queries');
const { getSearchArguments, setLastToolArguments } = await import('../../ui/src/host/tool-context');

beforeEach(() => {
  host.callServerTool.mockClear();
});

/** Returns only the arguments of the last call. */
function lastArguments(): Record<string, unknown> {
  const calls = host.callServerTool.mock.calls;
  const call = calls[calls.length - 1]?.[0] as { arguments?: Record<string, unknown> } | undefined;
  return call?.arguments ?? {};
}

describe('searchInBounds (re-search this area)', () => {
  it('passes the screen area as top-left (x1, y1) and bottom-right (x2, y2)', async () => {
    // Order confirmed against the spec and the real API: x1/y1 is the Extent's top-left,
    // x2/y2 its bottom-right.
    await searchInBounds({ query: '카페' }, FAKE_BOUNDS);

    expect(lastArguments()).toMatchObject({
      area: 'bbox',
      x1: FAKE_BOUNDS.west,
      y1: FAKE_BOUNDS.north,
      x2: FAKE_BOUNDS.east,
      y2: FAKE_BOUNDS.south,
    });
  });

  it('inherits the conditions of the original search', async () => {
    // Dropping category, language or sort would return different things for the same spot.
    await searchInBounds(
      { query: '카페', language: 'en', catecode: '110100', sort: 'distance', reqcount: 50 },
      FAKE_BOUNDS,
    );

    expect(lastArguments()).toMatchObject({
      query: '카페',
      language: 'en',
      catecode: '110100',
      sort: 'distance',
      reqcount: 50,
      // The template draws it itself. No extra map is added to the conversation.
      showMap: false,
    });
  });

  it('no results (100) is an answer, not a failure', async () => {
    // Just saying "오류" (error) makes the user think something broke.
    host.callServerTool.mockResolvedValueOnce({
      structuredContent: {
        header: { isSuccessful: false, resultCode: 100, resultMessage: 'result not found' },
      },
    } as never);

    await expect(searchInBounds({ query: '카페' }, FAKE_BOUNDS)).rejects.toThrow(
      /검색 결과가 존재하지 않습니다/,
    );
  });

  it('reports other failures with a user-facing message too', async () => {
    // Showing the raw code and message leaves the user nothing to do (error-text.ts).
    host.callServerTool.mockResolvedValueOnce({
      structuredContent: {
        header: { isSuccessful: false, resultCode: 300, resultMessage: 'auth failed' },
      },
    } as never);

    await expect(searchInBounds({ query: '카페' }, FAKE_BOUNDS)).rejects.toThrow(/서버 설정/);
  });

  it('does not leak the model hint of a tool failure (isError) to the screen', async () => {
    // The server appends English action hints to failures. Those are for the model.
    host.callServerTool.mockResolvedValueOnce({
      isError: true,
      content: [
        {
          type: 'text',
          text:
            'INAVI Maps API call failed: 100 - Result Not Found\n' +
            'Nothing matched. Broaden the search or try different wording, then call again.',
        },
      ],
    } as never);

    await expect(searchInBounds({ query: '카페' }, FAKE_BOUNDS)).rejects.toThrow(
      '검색 결과가 존재하지 않습니다.',
    );
  });
});

/**
 * For the three actions (area re-search, option change, paging) **to build on each other**, the
 * template must hold "the arguments that produced the current result". Looking only at the
 * model's arguments erases what the template did each time.
 */
describe('the re-called arguments become the next baseline', () => {
  it('changing the area makes it the baseline', async () => {
    setLastToolArguments({ query: '카페', area: 'radius', x1: 127.1, y1: 37.4, radius: 1000 });

    await searchInBounds(getSearchArguments(), FAKE_BOUNDS);

    expect(getSearchArguments()).toMatchObject({
      query: '카페',
      area: 'bbox',
      x1: FAKE_BOUNDS.west,
      y1: FAKE_BOUNDS.north,
    });
  });

  it('changing the area resets the page to the first', async () => {
    setLastToolArguments({ query: '카페', startposition: 40 });

    await searchInBounds(getSearchArguments(), FAKE_BOUNDS);

    expect(getSearchArguments().startposition).toBeUndefined();
  });

  it('paging keeps the previously changed area', async () => {
    setLastToolArguments({ query: '카페' });
    await searchInBounds(getSearchArguments(), FAKE_BOUNDS);

    await runSearch({ ...getSearchArguments(), startposition: 30 });

    expect(lastArguments()).toMatchObject({
      area: 'bbox',
      x1: FAKE_BOUNDS.west,
      startposition: 30,
    });
  });

  it('does not change the baseline on failure', async () => {
    setLastToolArguments({ query: '카페', area: 'radius', x1: 127.1, y1: 37.4, radius: 1000 });
    host.callServerTool.mockResolvedValueOnce({
      structuredContent: { header: { isSuccessful: false, resultCode: 100 } },
    } as never);

    await expect(searchInBounds(getSearchArguments(), FAKE_BOUNDS)).rejects.toThrow();

    expect(getSearchArguments()).toMatchObject({ area: 'radius', radius: 1000 });
  });

  it('includes only the coordinate fields matching the area', async () => {
    // Sending radius with `area="bbox"`, or x2/y2 with `area="radius"`, makes it unclear from
    // the arguments alone what the search used.
    await runSearch({ query: '카페', area: 'radius', x1: 127.1, y1: 37.4, radius: 500, x2: 1 });

    expect(lastArguments()).toMatchObject({ area: 'radius', radius: 500 });
    expect(lastArguments()).not.toHaveProperty('x2');
  });
});

/**
 * Re-calling a route with only options changed (the rail's `탐색` and `차종`: search option and
 * vehicle type).
 */
describe('runRoute (re-run the route with changed options)', () => {
  it('restores the stripped coordinates', async () => {
    // To lighten the conversation, route coordinates leave the body. handleToolResult puts them
    // back for host-pushed results, but the template's own calls skipped that path and showed
    // **`경로 좌표가 없습니다`** (no route coordinates). Template calls read `_meta.routeCoords`.
    host.callServerTool.mockResolvedValueOnce({
      structuredContent: { header: { isSuccessful: true }, data: { paths: [{}] } },
      _meta: {
        routeCoords: [
          [
            [127.1, 37.4],
            [127.2, 37.5],
          ],
        ],
      },
    } as never);

    const payload = await runRoute({ startX: 127.1, startY: 37.4, endX: 127.2, endY: 37.5 });

    expect(payload.data?.paths?.[0]?.coords).toEqual([
      [127.1, 37.4],
      [127.2, 37.5],
    ]);
  });

  it('the template draws the map — no extra map is shown in the conversation', async () => {
    await runRoute({ startX: 127.1, startY: 37.4, endX: 127.2, endY: 37.5, option: 'highway' });

    expect(lastArguments()).toMatchObject({ option: 'highway', showMap: false });
  });

  it('walking routes call the walking tool again — the driving tool rejects walking options', async () => {
    await runRoute({ startX: 127.1, startY: 37.4, mode: 'pm' }, 'find_walking_route');

    expect(host.callServerTool.mock.calls.at(-1)?.[0]).toMatchObject({
      name: 'find_walking_route',
    });
  });
});

/**
 * Paging for nearby category search. Re-calls **the same tool that made the result**.
 */
describe('runSearch — nearby category search', () => {
  const NEARBY = {
    catecode: '060402',
    area: 'radius' as const,
    x1: 127.11,
    y1: 37.4,
    radius: 500,
    sort: 'distance' as const,
  };

  it('calls the same tool with the same area, category and sort, moving only the page', async () => {
    await runSearch({ ...NEARBY, startposition: 20 }, 'search_nearby_category');

    expect(host.callServerTool.mock.calls.at(-1)?.[0]).toMatchObject({
      name: 'search_nearby_category',
    });
    expect(lastArguments()).toMatchObject({ ...NEARBY, startposition: 20, showMap: false });
  });

  it('does not include fields this tool lacks', async () => {
    await runSearch({ ...NEARBY, query: '주유소', language: 'en' }, 'search_nearby_category');

    expect(lastArguments()).not.toHaveProperty('query');
    expect(lastArguments()).not.toHaveProperty('language');
  });

  it('does not fill in the count — the first page came with the tool default (20)', async () => {
    // Filling to 30 as unified search does would make the page after the first 20 be `21–50`,
    // breaking the page size.
    await runSearch(NEARBY, 'search_nearby_category');

    expect(lastArguments().reqcount).toBeUndefined();
    expect(defaultReqcount('search_nearby_category')).toBe(20);
    expect(defaultReqcount('search_places')).toBe(30);
  });
});

/**
 * Paging for geocoding. Same approach as nearby category search: keep the conditions, move
 * only the page.
 */
describe('runSearch — geocoding', () => {
  const GEOCODE = {
    query: '경기도 성남시 분당구 삼평동',
    posX: 127.11,
    posY: 37.4,
    addrext: '1' as const,
  };

  it('calls the same tool with the same conditions, moving only the page', async () => {
    await runSearch({ ...GEOCODE, startposition: 20 }, 'geocode_address');

    expect(host.callServerTool.mock.calls.at(-1)?.[0]).toMatchObject({ name: 'geocode_address' });
    expect(lastArguments()).toMatchObject({ ...GEOCODE, startposition: 20, showMap: false });
  });

  it('does not fill in the count — the first page came with the tool default (5)', async () => {
    await runSearch(GEOCODE, 'geocode_address');

    expect(lastArguments().reqcount).toBeUndefined();
    expect(defaultReqcount('geocode_address')).toBe(5);
  });
});

describe('runOptionTool (re-run with changed entry point type or distance matrix traffic)', () => {
  it('calls the same tool with the same arguments and the template draws the map', async () => {
    await runOptionTool('find_entry_points', { posX: 127.11, posY: 37.4, kind: 'car' });

    expect(host.callServerTool.mock.calls.at(-1)?.[0]).toMatchObject({
      name: 'find_entry_points',
      arguments: { posX: 127.11, posY: 37.4, kind: 'car', showMap: false },
    });
  });

  it('the distance matrix changes only traffic and keeps points and slot names', async () => {
    const points = [
      { x: 127.11, y: 37.4, place: { name: '판교역' } },
      { x: 127.12, y: 37.38, place: { name: '서현역' } },
    ];
    await runOptionTool('get_distance_matrix', { points, traffic: true });

    expect(host.callServerTool.mock.calls.at(-1)?.[0]).toMatchObject({
      name: 'get_distance_matrix',
      arguments: { points, traffic: true, showMap: false },
    });
  });
});
