// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Where the template gets the arguments of the call it shows.
 *
 * Some hosts deliver only the tool result, without the tool-input notification. The server
 * echoes the arguments as `toolInput` in the result (`structuredContent` and `_meta`), and the
 * template must take them from there, or re-search and language change re-call with no `query`
 * and no search circle is drawn.
 */

type Handlers = {
  ontoolinput?: (params: { arguments?: Record<string, unknown> }) => void;
  ontoolresult?: (params: { structuredContent?: unknown; _meta?: Record<string, unknown> }) => void;
};

const fake = vi.hoisted(() => {
  const app: Record<string, unknown> & Handlers = {
    connect: () => Promise.resolve(),
    getHostContext: () => undefined,
  };
  return { app };
});

vi.mock('../../ui/src/host/app-instance', () => ({ app: fake.app }));
vi.mock('../../ui/src/render-host', () => ({
  collapseView: vi.fn(),
  handleToolCancelled: vi.fn(),
  handleToolInput: vi.fn(),
  handleToolResult: vi.fn(() => Promise.resolve()),
  renderInto: vi.fn(() => Promise.resolve()),
  setStatus: vi.fn(),
  teardownView: vi.fn(),
}));
vi.mock('../../ui/src/rail/map-rail', () => ({ refreshMapRail: vi.fn() }));

await import('../../ui/src/main');
const { getSearchArguments, nonEmptyArguments, readToolInput, setLastToolArguments, toSearchArea } =
  await import('../../ui/src/host/tool-context');

const NEARBY_INPUT = {
  catecode: '070101',
  area: 'radius',
  x1: 127.1,
  y1: 37.4,
  radius: 500,
  reqcount: 20,
};

function deliverResult(meta: Record<string, unknown>): void {
  fake.app.ontoolresult?.({
    structuredContent: { header: { isSuccessful: true }, data: {} },
    _meta: { kind: 'nearby', showMap: true, ...meta },
  });
}

describe('tool arguments without the tool-input notification', () => {
  beforeEach(() => {
    setLastToolArguments(undefined);
  });

  it('takes the arguments echoed in the result, so the search circle can be drawn', () => {
    deliverResult({ toolInput: NEARBY_INPUT });

    expect(getSearchArguments()).toMatchObject(NEARBY_INPUT);
    expect(toSearchArea(getSearchArguments())).toEqual({
      kind: 'circle',
      center: [127.1, 37.4],
      radiusKm: 0.5,
    });
  });

  it('keeps the query for re-search when only the result arrives', () => {
    deliverResult({ toolInput: { query: '카페', language: 'ko' } });

    expect(getSearchArguments().query).toBe('카페');
  });

  it('does not let an empty tool-input notification erase arguments already taken', () => {
    deliverResult({ toolInput: NEARBY_INPUT });
    fake.app.ontoolinput?.({ arguments: {} });
    fake.app.ontoolinput?.({});

    expect(getSearchArguments()).toMatchObject(NEARBY_INPUT);
  });

  it('still uses the notification when the result carries no echo', () => {
    fake.app.ontoolinput?.({ arguments: { query: '판교역' } });
    deliverResult({});

    expect(getSearchArguments().query).toBe('판교역');
  });
  it('takes the arguments from structuredContent when the host drops _meta', () => {
    fake.app.ontoolresult?.({
      structuredContent: {
        header: { isSuccessful: true },
        data: {},
        kind: 'nearby',
        showMap: true,
        toolInput: NEARBY_INPUT,
      },
    });

    // Re-search and paging read these; the circle is drawn from them.
    expect(getSearchArguments()).toMatchObject(NEARBY_INPUT);
    expect(toSearchArea(getSearchArguments())).toEqual({
      kind: 'circle',
      center: [127.1, 37.4],
      radiusKm: 0.5,
    });
  });

  it('prefers structuredContent over _meta when both carry arguments', () => {
    fake.app.ontoolresult?.({
      structuredContent: { header: { isSuccessful: true }, data: {}, toolInput: { query: 'new' } },
      _meta: { kind: 'search', showMap: true, toolInput: { query: 'old' } },
    });

    expect(getSearchArguments().query).toBe('new');
  });

  it('falls back to _meta when structuredContent carries empty arguments', () => {
    fake.app.ontoolresult?.({
      structuredContent: { header: { isSuccessful: true }, data: {}, toolInput: {} },
      _meta: { kind: 'search', showMap: true, toolInput: { query: 'meta' } },
    });

    expect(getSearchArguments().query).toBe('meta');
  });

  it('lets the result arguments replace the earlier notification', () => {
    fake.app.ontoolinput?.({ arguments: { query: 'notified' } });
    fake.app.ontoolresult?.({
      structuredContent: {
        header: { isSuccessful: true },
        data: {},
        toolInput: { query: 'echoed' },
      },
    });

    expect(getSearchArguments().query).toBe('echoed');
  });
});

describe('readToolInput / nonEmptyArguments', () => {
  it('ignores missing, empty and non-object values', () => {
    expect(readToolInput(undefined)).toBeUndefined();
    expect(readToolInput({})).toBeUndefined();
    expect(readToolInput({ toolInput: {} })).toBeUndefined();
    expect(readToolInput({ toolInput: 'query' })).toBeUndefined();
    expect(nonEmptyArguments([1])).toBeUndefined();
    expect(nonEmptyArguments(null)).toBeUndefined();
  });

  it('returns a non-empty argument object as is', () => {
    expect(readToolInput({ toolInput: { query: '카페' } })).toEqual({ query: '카페' });
  });
});
