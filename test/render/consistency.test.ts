// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import type { InaviMap, InaviNamespace } from '../../ui/src/map/inavi';
import type { ToolPayload } from '../../ui/src/shared/payload';
import { renderSearch } from '../../ui/src/render/search';
import { renderGeocode } from '../../ui/src/render/geocode';
import { renderReverse } from '../../ui/src/render/reverse';
import { renderRoute } from '../../ui/src/render/route';
import { renderBoundary } from '../../ui/src/render/boundary';
import { renderEntryPoints } from '../../ui/src/render/entry-points';
import { renderOptimize } from '../../ui/src/render/optimize';
import { renderMatrix } from '../../ui/src/render/matrix';
import { areaSearchBlockReason, renderInto } from '../../ui/src/render-host';
import { searchToolOf } from '../../ui/src/shared/payload';
import { setLastToolArguments } from '../../ui/src/host/tool-context';
import { createFakeInavi } from './fake-inavi';
import { PIN_COLORS, pinSvgDataUri } from '../../ui/src/render/pin';

/**
 * **What must be the same across result kinds.**
 *
 * As the tools grew to eleven, each renderer built its own list, markers and info windows; fixing
 * one left the others in the old shape, and the same complaints kept coming back. The shared
 * rules now live in one place, render/result.ts, and **this file checks at once that every
 * renderer follows them**.
 *
 * When adding a renderer, add a row to the table below. Forget it and this file breaks first.
 */

type Render = (
  inavi: InaviNamespace,
  map: InaviMap,
  payload: ToolPayload,
) => {
  coordinates: unknown[];
  listHtml: string;
  summary: string;
};

/** Results that place points as pins. Each list row matches one pin, 1:1. */
const PIN_RESULTS: { name: string; render: Render; payload: ToolPayload }[] = [
  {
    name: 'search',
    render: renderSearch,
    payload: {
      data: {
        poi: [
          {
            name1: '판교역',
            dpx: '127.111',
            dpy: '37.395',
            roadname: '경기도 성남시 분당구 판교역로',
            roadjibun: '160',
            address: '경기도 성남시 분당구 백현동',
            jibun: '541',
            catename: '지하철역',
            tel: '031-000-0000',
            distance: 120,
          },
        ],
      },
    },
  },
  {
    name: 'geocode',
    render: renderGeocode,
    payload: {
      data: {
        adm: [
          {
            posx: '127.111',
            posy: '37.395',
            roadname: '경기도 성남시 분당구 판교역로',
            roadjibun: '160',
            postcode: '13494',
          },
        ],
      },
    },
  },
  {
    name: 'entry-points',
    render: renderEntryPoints,
    payload: { data: { entrypoints: [{ x: 127.111, y: 37.395, type: 1, angle: 90 }] } },
  },
  {
    name: 'optimize',
    render: renderOptimize,
    payload: {
      data: {
        optimize: [
          { index: 0, x: 127.111, y: 37.395 },
          { index: 1, x: 127.112, y: 37.396, distance: 400, spend_time: 90 },
        ],
      },
    },
  },
];

/** Results that list metrics rather than points. The list uses only `.stat-item`. */
const STAT_RESULTS: { name: string; render: Render; payload: ToolPayload }[] = [
  {
    name: 'route',
    render: renderRoute,
    payload: {
      data: {
        distance: 1000,
        spend_time: 600,
        paths: [
          {
            coords: [
              { x: 127.111, y: 37.395 },
              { x: 127.112, y: 37.396 },
            ],
            traffic_color: '#00ff60',
            distance: 1000,
            spend_time: 600,
          },
        ],
      },
    },
  },
  {
    name: 'reverse',
    render: renderReverse,
    payload: {
      data: {
        adm: {
          posx: '127.111',
          posy: '37.395',
          roadname: '경기도 성남시 분당구 판교역로',
          roadjibun: '160',
          bldname: '삼환하이펙스',
        },
      },
    },
  },
  {
    name: 'matrix',
    render: renderMatrix,
    payload: {
      data: {
        origins: ['127.111,37.395'],
        destinations: ['127.112,37.396'],
        rows: [{ elements: [{ distance: { value: 1000 }, duration: { value: 600 } }] }],
      },
    },
  },
];

function listOf(html: string): HTMLUListElement {
  const list = document.createElement('ul');
  list.innerHTML = html;
  return list;
}

describe('a list row has the same markup for every result', () => {
  it.each(PIN_RESULTS)('$name', ({ render, payload }) => {
    const { inavi, map } = createFakeInavi();

    const list = listOf(render(inavi, map, payload).listHtml);
    const items = [...list.querySelectorAll<HTMLElement>('.result-item[data-pick-lng]')];

    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      // Index badge, body, and the coordinate to pick for routing. render/result.ts builds all
      // three once.
      const badge = item.querySelector('.result-index');
      expect(badge).not.toBeNull();
      // The result places markers, so the badge gets the image too (not the round `is-plain`).
      expect(badge?.classList.contains('is-plain')).toBe(false);
      // **The number follows the map marker.** A numbered pin means a number on the badge; an
      // unnumbered arrow marker (entry/exit point) means none. If they differ, they no longer
      // read as the same image.
      const numbered = !badge?.classList.contains('is-arrow');
      expect(Boolean(badge?.querySelector('b')?.textContent)).toBe(numbered);
      // The badge shows **the same image as the map marker**, with text in the pin's color.
      const style = badge?.getAttribute('style') ?? '';
      // Quoting it would cut the attribute off in `style="...url("data:...")"`.
      expect(style).toContain('background-image:url(data:image/svg+xml');
      expect(style).toMatch(/color:#[0-9A-Fa-f]{6}/);
      expect(item.querySelector('.result-body strong')).not.toBeNull();
      // **Only name and address stay expanded; the rest collapses.** Same rule for every
      // result: the list is for scanning what to pick, and category, phone, distance and
      // coordinates are for after picking.
      const detail = item.querySelector<HTMLElement>('.result-detail');
      const more = item.querySelector<HTMLElement>('[data-detail]');
      expect(detail?.hidden ?? true).toBe(true);
      // The toggle exists only when there is something to collapse. The two always go together.
      expect(Boolean(more)).toBe(Boolean(detail));
      expect(more?.textContent ?? '상세').toBe('상세');
      expect(Number(item.dataset.pickLat)).toBeTypeOf('number');
      expect(item.dataset.pickName).toBeTruthy();
      // Where the pin stands. It may differ from the routing coordinate (`pick`), so it is
      // carried separately (map-picks.ts).
      expect(Number(item.dataset.pinLat)).toBeTypeOf('number');
    }
  });

  it('administrative boundaries set no pin, but their list row has the same shape', () => {
    const { inavi, map, markers } = createFakeInavi();

    const result = renderBoundary(inavi, map, {
      data: {
        polygondata: [
          {
            admincode: '41135109',
            polygonlist: [
              {
                polygon: [
                  { x: 127.1, y: 37.4 },
                  { x: 127.2, y: 37.5 },
                ],
              },
            ],
          },
        ],
      },
    });

    // The area is the result. Pins on top of it would hide the boundary.
    expect(markers).toHaveLength(0);
    const item = listOf(result.listHtml).querySelector('.result-item');
    const badge = item?.querySelector('.result-index');
    expect(badge).not.toBeNull();
    // No marker to point to, so the index badge stays a plain circle.
    expect(badge?.classList.contains('is-plain')).toBe(true);
    expect(badge?.querySelector('b')?.textContent).toBe('1');
    expect(badge?.getAttribute('style')).toBeNull();
    expect(item?.querySelector('.result-body strong')?.textContent).toBe('41135109');
  });

  it('metric listings fold by the same rules as lists', () => {
    // Only values used for scanning stay expanded: for routes, distance, time and fare. Search
    // options, taxi fare and predicted times are for after picking.
    const { inavi, map } = createFakeInavi();
    const route = STAT_RESULTS.find((result) => result.name === 'route');
    const list = listOf(route!.render(inavi, map, route!.payload).listHtml);

    const hidden = [...list.querySelectorAll<HTMLElement>('.stat-item.is-detail')];
    expect(hidden.length).toBeGreaterThan(0);
    expect(hidden.every((row) => row.hidden)).toBe(true);
    // The toggle exists only when there is something to collapse. The two always go together.
    expect(list.querySelector('[data-stat-detail]')?.textContent).toBe('상세');

    const open = [...list.querySelectorAll<HTMLElement>('.stat-item:not(.is-detail)')]
      .filter((row) => !row.classList.contains('stat-more'))
      .map((row) => row.querySelector('.stat-label')?.textContent);
    expect(open).toContain('총 거리');
    expect(open).toContain('예상 소요 시간');
    expect(open).not.toContain('탐색 옵션');
  });

  it.each(STAT_RESULTS)(
    '$name is a metric listing, so it uses only .stat-item',
    ({ render, payload }) => {
      const { inavi, map } = createFakeInavi();

      const list = listOf(render(inavi, map, payload).listHtml);

      expect(list.querySelectorAll('.stat-item').length).toBeGreaterThan(0);
      // Reverse geocoding used to add both `result-item stat-item`, so only its padding and hover
      // differed.
      expect(list.querySelectorAll('.result-item')).toHaveLength(0);
      // The collapse toggle is a control, not a value. Do not count it as a metric row.
      for (const row of list.querySelectorAll('.stat-item:not(.stat-more)')) {
        expect(row.querySelector('.stat-label')).not.toBeNull();
        // Group headers have no value; the distance matrix uses them to write an origin once.
        if (!row.classList.contains('is-heading')) {
          expect(row.querySelector('.stat-value')).not.toBeNull();
        }
      }
    },
  );
});

describe('list badges use the same image as map markers', () => {
  it('the search result badge image matches the place pin image character for character', () => {
    const { inavi, map } = createFakeInavi();

    const list = listOf(renderSearch(inavi, map, PIN_RESULTS[0]!.payload).listHtml);
    const style = list.querySelector('.result-index')?.getAttribute('style') ?? '';

    // It must be **the very image** render/pin.ts makes, not a look-alike.
    expect(style).toContain(pinSvgDataUri(PIN_COLORS.place));
    expect(style).toContain(`color:${PIN_COLORS.place}`);
  });

  it('the image viewBox stays 32×44 and only the display size shrinks', () => {
    // The teardrop path is drawn in 32×44 coordinates. Shrinking `viewBox` too **crops it to the
    // top-left instead of scaling it down**; map pins and list badges broke together.
    const svg = decodeURIComponent(pinSvgDataUri(PIN_COLORS.place).split(',')[1] ?? '');

    expect(svg).toContain('viewBox="0 0 32 44"');
    expect(svg).toMatch(/width="\d+" height="\d+"/);
    expect(svg).not.toContain('width="32" height="44"');
  });

  it('the image URL has no raw quotes — with them, CSS discards the whole value', () => {
    // `encodeURIComponent` does not encode single quotes. Single-quoted SVG attributes are
    // ignored inside an unquoted `url(...)`, and the badge image vanishes.
    const uri = pinSvgDataUri(PIN_COLORS.place);

    expect(uri).not.toMatch(/['"()]/);
  });
});

describe('every result that sets pins opens the same info window', () => {
  it.each([...PIN_RESULTS, ...STAT_RESULTS])('$name', ({ name, render, payload }) => {
    const { inavi, map, markers, infoWindowContents, clusterHandlers } = createFakeInavi();

    render(inavi, map, payload);
    expect(markers.length).toBeGreaterThan(0);

    if (name === 'search') {
      // In clustered results the pin nodes are cloned, so events come via the clusterer
      // (marker-link.ts).
      clusterHandlers.get('mouseenter')?.({
        target: { id: 'cluster_1_0s' },
        lngLat: { lng: 127.111, lat: 37.395 },
      });
    } else {
      const icon = markers[0]?.icon;
      expect(icon).toBeInstanceOf(HTMLElement);
      (icon as HTMLElement).dispatchEvent(new Event('mouseenter'));
    }

    // info-card.ts is the only info window card. Any drift in its look is caught here first.
    expect(infoWindowContents[0]).toContain('class="iw"');
    expect(infoWindowContents[0]).toContain('iw-title');
  });
});

describe('the area search lock is decided by "which tool the result came from"', () => {
  beforeEach(() => {
    document.documentElement.className = '';
    document.body.className = '';
    document.body.innerHTML = `
      <div class="layout">
        <div id="map-host"></div>
        <div class="panel" id="panel"><div id="summary"></div><ul id="result-list"></ul></div>
        <p id="collapsed-note" hidden></p>
      </div>`;
  });

  /**
   * The SDK does not load in tests. Getting as far as holding the result is enough to check the
   * decision.
   */
  const show = async (kind: string, data: ToolPayload['data']) => {
    await renderInto({ data }, { kind });
  };

  it('is enabled for integrated search results', async () => {
    await show('search', { poi: [{ name1: '판교역', dpx: '127.111', dpy: '37.395' }] });

    expect(areaSearchBlockReason()).toBeUndefined();
  });

  it('is blocked for nearby category search, which has no query to inherit', async () => {
    // Same result shape as unified search, so it shares the renderer. Still, it is a different
    // tool that searches by category code.
    await show('nearby', { poi: [{ name1: '주유소', dpx: '127.111', dpy: '37.395' }] });

    expect(areaSearchBlockReason()).toBeTruthy();
  });

  it('is also blocked for administrative boundary lookup — the input `query` is a district name, not a search term', async () => {
    // Deciding by tool argument field names broke here. A boundary lookup's `query` is
    // "성남시 분당구", and passing it to place search as is returns `100 Result Not Found`.
    setLastToolArguments({ query: '성남시 분당구', level: 'sigungu' });
    await show('boundary', { polygondata: [] });

    expect(areaSearchBlockReason()).toBeTruthy();
  });

  it('paging calls the search tool that produced the result again — absent unless the result is a place list', () => {
    expect(searchToolOf({ kind: 'search' })).toBe('search_places');
    expect(searchToolOf({ kind: 'nearby' })).toBe('search_nearby_category');
    expect(searchToolOf({ kind: 'geocode' })).toBe('geocode_address');
    expect(searchToolOf({ kind: 'reverse' })).toBeUndefined();
    expect(searchToolOf({ kind: 'boundary' })).toBeUndefined();
    expect(searchToolOf({ kind: 'route' })).toBeUndefined();
  });

  it('is also blocked for route results', async () => {
    await show('route', { paths: [] });

    expect(areaSearchBlockReason()).toBeTruthy();
  });
});
