// @vitest-environment happy-dom
import { enveloped } from './envelope';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import routeFixture from '../fixtures/route.response.json';
import searchFixture from '../fixtures/search.response.json';

import { rectanglePath, toSearchArea } from '../../ui/src/host/tool-context';
import { drawSearchArea } from '../../ui/src/map/overlays';
import { findNearestSegment, segmentRows, trafficLabel } from '../../ui/src/render/route-segments';
import { renderRoute } from '../../ui/src/render/route';
import { attachDetailToggles } from '../../ui/src/panel/result-detail';
import { renderSearch } from '../../ui/src/render/search';
import { mountResultFilters, type ResultFilterOptions } from '../../ui/src/panel/controls';
import { markActiveMode, mountMapRail, type MapRailOptions } from '../../ui/src/rail/map-rail';
import { applyStoredMapStyle, MAP_STYLES } from '../../ui/src/map/map-style';
import { createFakeInavi } from './fake-inavi';

const routePayload = enveloped(routeFixture, 'unwrap');
const searchPayload = enveloped(searchFixture, 'rename');

describe('toSearchArea (tool arguments → area to draw on the map)', () => {
  it('radius search (area=radius) becomes a circle, converting the radius from m to km', () => {
    const area = toSearchArea({ area: 'radius', x1: 127.1, y1: 37.4, radius: 500 });

    expect(area).toEqual({ kind: 'circle', center: [127.1, 37.4], radiusKm: 0.5 });
  });

  it('box search (area=bbox) becomes a rectangle closed by its top-left and bottom-right corners', () => {
    const area = toSearchArea({ area: 'bbox', x1: 127.0, y1: 37.5, x2: 127.2, y2: 37.3 });

    expect(area?.kind).toBe('polygon');
    // The first and last points must match for the shape to close.
    const path = area?.kind === 'polygon' ? area.path : [];
    expect(path[0]).toEqual([127.0, 37.5]);
    expect(path[path.length - 1]).toEqual([127.0, 37.5]);
    expect(path).toHaveLength(5);
  });

  it('does not read the API name (spopt) — the host provides the tool argument (area)', () => {
    // Looking only at `spopt` meant the search area was never drawn here. Tool input lacks it.
    expect(toSearchArea({ spopt: '2', x1: 127.1, y1: 37.4, radius: 500 } as never)).toBeUndefined();
  });

  it('has no area to draw for a full search or missing coordinates', () => {
    expect(toSearchArea({ x1: 127.1, y1: 37.4 })).toBeUndefined();
    expect(toSearchArea({ area: 'radius', x1: 127.1, y1: 37.4 })).toBeUndefined();
    expect(toSearchArea({ area: 'bbox', x1: 127.1, y1: 37.4 })).toBeUndefined();
    expect(toSearchArea({})).toBeUndefined();
  });
});

describe('drawSearchArea', () => {
  it('draws circle areas as Circle and box areas as Polygon', () => {
    const { inavi, map, shapes } = createFakeInavi();

    drawSearchArea(inavi, map, { kind: 'circle', center: [127.1, 37.4], radiusKm: 0.5 });
    drawSearchArea(inavi, map, { kind: 'polygon', path: rectanglePath(127, 37.5, 127.2, 37.3) });

    expect(shapes.map((shape) => shape.kind)).toEqual(['circle', 'polygon']);
    expect(shapes[0]?.radius).toBe(0.5);
    // Requested or user-drawn, it is the same "search area". The color does not differ.
    expect(shapes[0]?.style.fillColor).toBe(shapes[1]?.style.fillColor);
  });
});

describe('findNearestSegment (route click hit test)', () => {
  const paths = routePayload.data?.paths ?? [];

  it('finds the segment when clicking on the route', () => {
    const first = paths[0]?.coords?.[0];
    expect(first).toBeDefined();

    const hit = findNearestSegment(paths, { lng: first?.x ?? 0, lat: first?.y ?? 0 });

    expect(hit?.path).toBe(paths[0]);
    expect(hit?.meters).toBeLessThan(1);
  });

  it('catches nothing when clicking far from the route', () => {
    const first = paths[0]?.coords?.[0];

    // 0.05 degrees of latitude is over 5 km, outside the tolerance (80 m).
    const hit = findNearestSegment(paths, { lng: first?.x ?? 0, lat: (first?.y ?? 0) + 0.05 });

    expect(hit).toBeUndefined();
  });
});

describe('trafficLabel', () => {
  it('turns the traffic colors from real responses into plain words', () => {
    expect(trafficLabel('#00ff60')).toBe('원활');
    expect(trafficLabel('#fff000')).toBe('서행');
    expect(trafficLabel('#fb3a76')).toBe('정체');
    expect(trafficLabel('#989898')).toBe('정보 없음');
    expect(trafficLabel(undefined)).toBe('정보 없음');
  });
});

describe('segmentRows', () => {
  it('does not round a few-second segment to minutes and collapse it to 0 minutes', () => {
    const rows = Object.fromEntries(segmentRows({ spend_time: 15, distance: 233, speed: 56 }));

    expect(rows['구간 소요']).toBe('15초');
    expect(rows['평균 속도']).toBe('56km/h');
  });

  it('shows minutes when over 1 minute', () => {
    const rows = Object.fromEntries(segmentRows({ spend_time: 137 }));

    expect(rows['구간 소요']).toBe('2분');
  });

  it('omits the row entirely when speed is missing (-1) instead of showing a wrong value', () => {
    const labels = segmentRows({ spend_time: 4, speed: -1 }).map(([label]) => label);

    expect(labels).not.toContain('평균 속도');
  });
});

describe('route segment info window', () => {
  it('clicking on the route puts the traffic conditions of that segment in the info window', () => {
    const { inavi, map, mapHandlers, infoWindowContents, infoWindowPositions } = createFakeInavi();
    renderRoute(inavi, map, routePayload);

    const first = routePayload.data?.paths?.[0]?.coords?.[0];
    mapHandlers.get('click')?.({ lngLat: { lng: first?.x ?? 0, lat: first?.y ?? 0 } });

    expect(infoWindowContents[0]).toContain('경로 구간');
    expect(infoWindowContents[0]).toContain('정보 없음'); // first segment is #989898
    expect(infoWindowPositions).toHaveLength(1);
  });

  it('does not open the info window when clicking far from the route', () => {
    const { inavi, map, mapHandlers, infoWindowContents } = createFakeInavi();
    renderRoute(inavi, map, routePayload);

    mapHandlers.get('click')?.({ lngLat: { lng: 129, lat: 35 } });

    expect(infoWindowContents).toHaveLength(0);
  });
});

describe('search result interaction', () => {
  // The nearby lookup that called iNavi directly from the browser was removed (queries.ts).
  it('clicking an individual marker does not change the map', () => {
    const { inavi, map, clusterHandlers } = createFakeInavi();

    renderSearch(inavi, map, searchPayload);
    clusterHandlers.get('click')?.({
      target: { id: 'cluster_3_2s' },
      lngLat: { lng: 127.1, lat: 37.4 },
    });

    expect(map.flyTo).not.toHaveBeenCalled();
  });

  it('clicking a cluster zooms in one level', () => {
    const { inavi, map, clusterHandlers } = createFakeInavi();

    renderSearch(inavi, map, searchPayload);
    clusterHandlers.get('click')?.({ target: { cluster: true }, lngLat: { lng: 127, lat: 37 } });

    expect(map.flyTo).toHaveBeenCalled();
  });

  it('category, phone and distance expand only after pressing `상세`', () => {
    // Each item took five lines, so only two and a half fit on a screen.
    const { inavi, map } = createFakeInavi();
    const result = renderSearch(inavi, map, searchPayload);

    document.body.innerHTML = `
      <div id="map-host"></div>
      <div class="panel"><div id="summary"></div><ul id="result-list"></ul></div>`;
    const list = document.getElementById('result-list') as HTMLElement;
    list.innerHTML = result.listHtml;
    attachDetailToggles(list);

    const detail = list.querySelector<HTMLElement>('.result-detail');
    const more = list.querySelector<HTMLButtonElement>('[data-detail]');
    expect(detail?.hidden).toBe(true);

    more?.click();
    expect(detail?.hidden).toBe(false);
    expect(more?.textContent).toBe('접기');
    // Narrow frames cut name and address to one line until the row is expanded (styles.css).
    expect(more?.closest('.is-foldable')?.classList.contains('is-expanded')).toBe(true);

    more?.click();
    expect(detail?.hidden).toBe(true);
    expect(more?.textContent).toBe('상세');
    expect(list.querySelector('.is-expanded')).toBeNull();
  });

  it('attaches a message to send to the conversation for each result item', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderSearch(inavi, map, searchPayload);
    document.body.innerHTML = `<ul>${result.listHtml}</ul>`;

    const buttons = document.querySelectorAll<HTMLElement>('[data-send]');
    expect(buttons).toHaveLength(result.coordinates.length);
    expect(buttons[0]?.dataset.send).toContain(searchPayload.data?.poi?.[0]?.name1 ?? '');
  });
});

describe('map control UI', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="map-host"></div><div id="filter-host"></div>';
  });

  /**
   * ①③ Rail on the map. Takes the map container (the SDK control container is found inside).
   */
  const mountRail = (extra: Partial<MapRailOptions> = {}) =>
    mountMapRail(document.getElementById('map-host') as HTMLElement, {
      onStyleChange: () => undefined,
      ...extra,
    });

  /** ② Result filter. Attached separately inside the sidebar. */
  const mountFilters = (extra: ResultFilterOptions = {}) =>
    mountResultFilters(document.getElementById('filter-host') as HTMLElement, extra);

  const click = (selector: string) => document.querySelector<HTMLElement>(selector)?.click();

  it('view settings are always in the rail regardless of result type', () => {
    mountRail();

    expect(document.querySelector('[data-rail="style"]')).not.toBeNull();
    expect(document.querySelector('[data-rail="theme"]')).not.toBeNull();
    // Map options appear only when there is something to put in them.
    expect(document.querySelector('[data-rail="panel"]')).toBeNull();
  });

  it('map actions stay collapsed until pressed', () => {
    // The point of this rail is not to scatter icons on the first screen.
    mountRail({ onRoutePick: () => undefined });

    expect(document.querySelectorAll('.rail-item')).toHaveLength(0);

    click('[data-rail="panel"]');

    const labels = [...document.querySelectorAll('.rail-item')].map((item) => item.textContent);
    expect(labels).toEqual(['경로 만들기']);
  });

  it('pressing the icon also opens the list', () => {
    // Clicking the SVG inside a button makes event.target an SVGElement. The outside-click check
    // was narrowed to HTMLElement, so it was misread as outside the rail and the same click
    // closed the list the button had just opened. Clicking padding opened it but clicking the
    // icon did not, so it looked like "it opens only the first time".
    mountRail({ onRoutePick: () => undefined });

    const svg = document.querySelector('[data-rail="panel"] svg');
    svg?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(document.querySelectorAll('.rail-item')).toHaveLength(1);
  });

  it('clicking outside the rail closes the list', () => {
    mountRail({ onRoutePick: () => undefined });
    click('[data-rail="panel"]');
    expect(document.querySelectorAll('.rail-item')).toHaveLength(1);

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(document.querySelectorAll('.rail-item')).toHaveLength(0);
  });

  it('creates the toggle switch only when both places and addresses arrived', () => {
    mountFilters({
      resultViews: {
        selected: 'place',
        counts: { place: 20, address: 1 },
        onChange: () => undefined,
      },
    });

    // The summary line gives the count. Tabs show only the kind.
    const labels = [...document.querySelectorAll('.view-switch-button')].map((b) => b.textContent);
    expect(labels).toEqual(['장소', '주소']);
    expect(document.querySelector('.view-switch-button.is-active')?.textContent).toBe('장소');

    const made = mountFilters({
      resultViews: {
        selected: 'place',
        counts: { place: 20, address: 0 },
        onChange: () => undefined,
      },
    });
    expect(document.querySelector('.view-switch')).toBeNull();
    // Reports when nothing was built, so the open/close toggle can be hidden too.
    expect(made).toBe(false);
  });

  it('creates the category filter only when there are two or more choices', () => {
    const categories = {
      options: ['카페', '편의점'],
      selected: '전체',
      onChange: () => undefined,
    };

    expect(mountFilters({ categories })).toBe(true);
    expect(document.querySelectorAll('select')).toHaveLength(1);

    expect(mountFilters({ categories: { ...categories, options: ['카페'] } })).toBe(false);
    expect(document.querySelectorAll('select')).toHaveLength(0);
  });

  it('marks map click mode buttons with which mode they are', () => {
    mountRail({ onRoutePick: () => undefined, activeMode: 'route' });
    click('[data-rail="panel"]');

    // The indicator only goes on modes that take over map clicks. For now that is route building.
    const modes = [...document.querySelectorAll<HTMLElement>('[data-mode]')].map(
      (item) => item.dataset.mode,
    );
    expect(modes).toEqual(['route']);
    expect(document.querySelector('[data-mode].is-active')?.getAttribute('data-mode')).toBe(
      'route',
    );
  });

  it('turning off the mode also clears the pressed state', () => {
    // The rail is rebuilt only when results are redrawn. The mode can change in between, so
    // without this path the previous button stays pressed.
    mountRail({ onRoutePick: () => undefined, activeMode: 'route' });
    click('[data-rail="panel"]');

    markActiveMode('none');

    expect(document.querySelectorAll('[data-mode].is-active')).toHaveLength(0);
  });

  it('the rail button shows an active mode even when the list is collapsed', () => {
    // If you cannot tell a mode is on while collapsed, you cannot tell why map clicks act odd.
    mountRail({ onRoutePick: () => undefined, activeMode: 'route' });

    expect(document.querySelector('[data-rail="panel"]')?.classList.contains('is-active')).toBe(
      true,
    );

    markActiveMode('none');

    expect(document.querySelectorAll('.is-active')).toHaveLength(0);
  });

  it('area re-search is not in the rail — a pill button below the map handles it', () => {
    // Inside the collapsed list it took two clicks to reach, and people who moved the map did
    // not know their next step was there (research-button.ts).
    mountRail({ onRoutePick: () => undefined });
    click('[data-rail="panel"]');

    const actions = [...document.querySelectorAll<HTMLElement>('.rail-item')].map(
      (item) => item.dataset.action,
    );
    expect(actions).toEqual(['route']);
  });

  it('runs when pressed in the list', () => {
    const onRoutePick = vi.fn();

    mountRail({ onRoutePick });
    click('[data-rail="panel"]');
    click('[data-action="route"]');

    expect(onRoutePick).toHaveBeenCalledOnce();
  });

  it('choosing a map type triggers a redraw instead of calling setStyle directly', () => {
    // Calling setStyle on an already drawn map makes markers vanish. The map must be recreated,
    // styled first, then redrawn.
    const { styleUrls } = createFakeInavi();
    const onStyleChange = vi.fn();
    mountRail({ onStyleChange });

    click('[data-rail="style"]');
    click('[data-style="satellite"]');

    expect(onStyleChange).toHaveBeenCalledOnce();
    expect(styleUrls).toEqual([]);
  });

  it('applies the chosen type before drawing on redraw', () => {
    const fresh = createFakeInavi();

    // The satellite choice from the previous test is still in a module variable.
    applyStoredMapStyle(fresh.map);

    expect(fresh.styleUrls).toEqual([MAP_STYLES[1]?.url]);
  });
});
