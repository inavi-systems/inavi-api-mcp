// @vitest-environment happy-dom
import { enveloped } from './envelope';
import { describe, expect, it } from 'vitest';
import routeFixture from '../fixtures/route.response.json';
import { renderRoute, trafficTone } from '../../ui/src/render/route';
import { createFakeInavi } from './fake-inavi';

const payload = enveloped(routeFixture, 'unwrap');

describe('renderRoute (based on a real iNavi route response)', () => {
  it('lays an outline polyline of all segment coordinates first', () => {
    const { inavi, map, polylines } = createFakeInavi();

    const result = renderRoute(inavi, map, payload);

    const totalCoords = (payload.data?.paths ?? []).reduce(
      (n, p) => n + (p.coords?.length ?? 0),
      0,
    );
    expect(result.coordinates).toHaveLength(totalCoords);

    const outline = polylines[0];
    expect(outline?.zIndex).toBe(0);
    expect(outline?.style.lineColor).toBe('#1C2127');
    expect(outline?.style.lineWidth).toBe(7);
    expect(outline?.path).toHaveLength(totalCoords);
  });

  it('redraws traffic colors in muted tones', () => {
    // The API's colors are near-fluorescent primaries and looked cartoonish on the map. The
    // meaning (free-flowing, slow, congested) stays; the tone is muted **only when drawing**.
    // Response values are untouched.
    const { inavi, map, polylines } = createFakeInavi();

    renderRoute(inavi, map, payload);

    const segments = polylines.slice(1);
    const fixtureColors = (payload.data?.paths ?? []).map((p) => p.traffic_color ?? '');

    expect(segments.every((s) => s.zIndex === 1 && s.style.lineWidth === 5)).toBe(true);
    expect(segments.map((s) => s.style.lineColor)).toEqual(fixtureColors.map(trafficTone));
    // The mapped color must differ from the original for the tone to have been muted.
    expect(segments.map((s) => s.style.lineColor)).not.toEqual(fixtureColors);
  });

  it('traffic colors follow the theme', async () => {
    // Muted tones look dull on the light map; bright tones glare on the night map.
    const { setThemePreference } = await import('../../ui/src/map/theme');

    const light = trafficTone('#00ff60');
    setThemePreference('dark');
    const dark = trafficTone('#00ff60');
    setThemePreference('light');

    expect(dark).not.toBe(light);
    expect(trafficTone('#00ff60')).toBe(light);
  });

  it('uses unknown traffic colors as-is', () => {
    // The original beats a made-up value.
    expect(trafficTone('#123456')).toBe('#123456');
  });

  it('merges adjacent segments of the same color into one polyline', () => {
    const { inavi, map, polylines } = createFakeInavi();

    renderRoute(inavi, map, {
      data: {
        paths: [
          {
            traffic_color: '#00ff60',
            coords: [
              { x: 1, y: 1 },
              { x: 2, y: 2 },
            ],
          },
          { traffic_color: '#00ff60', coords: [{ x: 3, y: 3 }] },
          { traffic_color: '#fb3a76', coords: [{ x: 4, y: 4 }] },
        ],
      },
    });

    const segments = polylines.slice(1);
    expect(segments).toHaveLength(2);
    expect(segments[0]?.style.lineColor).toBe(trafficTone('#00ff60'));
    expect(segments[0]?.path).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
    ]);
    // Carries over the previous last coordinate so the line does not break where color changes.
    expect(segments[1]?.path).toEqual([
      [3, 3],
      [4, 4],
    ]);
  });

  it('pins markers at origin and destination', () => {
    const { inavi, map, markers } = createFakeInavi();

    const result = renderRoute(inavi, map, payload);

    expect(markers).toHaveLength(2);
    expect(markers[0]?.title).toBe('출발지');
    expect(markers[0]?.position).toEqual(result.coordinates[0]);
    expect(markers[1]?.title).toBe('도착지');
    expect(markers[1]?.position).toEqual(result.coordinates[result.coordinates.length - 1]);
  });

  it('adds a sequence marker for each waypoint (point_type=V)', () => {
    const { inavi, map, markers } = createFakeInavi();

    renderRoute(inavi, map, {
      data: {
        paths: [
          { point_type: 'S', coords: [{ x: 1, y: 1 }] },
          { point_type: 'V', coords: [{ x: 2, y: 2 }] },
          { point_type: 'E', coords: [{ x: 3, y: 3 }] },
        ],
      },
    });

    expect(markers.map((m) => m.title)).toEqual(['출발지', '경유지', '도착지']);
    expect(markers[1]?.position).toEqual([2, 2]);
  });

  it('puts distance and time in the summary and the toll in the list', () => {
    const { inavi, map } = createFakeInavi();
    const data = payload.data;

    const result = renderRoute(inavi, map, payload);

    expect(result.summary).toContain(`${((data?.distance ?? 0) / 1000).toFixed(1)}km`);
    expect(result.listHtml).toContain('통행 요금');
    expect(result.listHtml).toContain('총 거리');
  });

  it('draws nothing when coordinates are missing', () => {
    const { inavi, map, polylines, markers } = createFakeInavi();

    const result = renderRoute(inavi, map, { data: { paths: [] } });

    expect(polylines).toHaveLength(0);
    expect(markers).toHaveLength(0);
    expect(result.summary).toBe('경로 좌표가 없습니다.');
  });
});

/**
 * **Which places the origin, waypoints and destination are.**
 *
 * The route APIs return only coordinates, so info windows had nothing else to show: for a route
 * between two named places, clicking a pin showed `127.11, 37.39`. The model writes the names into
 * the tool input and they arrive in
 * `_meta.places`.
 */
describe('place info for route slots', () => {
  const WAYPOINTS = {
    data: {
      paths: [
        { point_type: 'S', coords: [{ x: 127.111, y: 37.395 }] },
        { point_type: 'V1', coords: [{ x: 127.155, y: 37.455 }] },
        { point_type: 'E', coords: [{ x: 127.222, y: 37.495 }] },
      ],
    },
  };

  let fake: ReturnType<typeof createFakeInavi>;

  /** The card shown on pin hover. No clustering here, so it comes straight from the pin. */
  function cardOf(index: number): string {
    const icon = fake.markers[index]?.icon;
    if (icon instanceof HTMLElement) icon.dispatchEvent(new Event('mouseenter'));
    return fake.infoWindowContents[fake.infoWindowContents.length - 1] ?? '';
  }

  it('with places, becomes the same card as search results and omits coordinates', () => {
    fake = createFakeInavi();

    renderRoute(fake.inavi, fake.map, WAYPOINTS, {
      places: {
        start: {
          name: '티스테이션 걸포점',
          roadAddress: '김포시 김포한강4로 123',
          tel: '031-000-0000',
          category: '자동차정비',
        },
        end: { name: '부천소사경찰서' },
        vias: [{ name: '야탑역' }],
      },
    });

    expect(fake.markers.map((m) => m.title)).toEqual([
      '티스테이션 걸포점',
      '야탑역',
      '부천소사경찰서',
    ]);

    const start = cardOf(0);
    expect(start).toContain('티스테이션 걸포점');
    expect(start).toContain('iw-chip">출발<');
    expect(start).toContain('김포시 김포한강4로 123');
    expect(start).toContain('031-000-0000');
    expect(start).toContain('자동차정비');
    // With a name, coordinates are clutter. Show them only when there is nothing else.
    expect(start).not.toContain('127.111');

    expect(cardOf(1)).toContain('iw-chip">경유지<');
    expect(cardOf(2)).toContain('iw-chip">도착<');
  });

  it('without places, writes the slot name and coordinates — nothing is invented', () => {
    fake = createFakeInavi();

    renderRoute(fake.inavi, fake.map, WAYPOINTS);

    expect(fake.markers.map((m) => m.title)).toEqual(['출발지', '경유지', '도착지']);

    const start = cardOf(0);
    expect(start).toContain('출발지');
    expect(start).toContain('127.111');
    // The title is already `출발지` (origin); a `출발` chip would say the same thing twice.
    expect(start).not.toContain('iw-chip');
  });

  it('numbers waypoints only when there are two or more', () => {
    fake = createFakeInavi();

    renderRoute(
      fake.inavi,
      fake.map,
      {
        data: {
          paths: [
            { point_type: 'S', coords: [{ x: 127.111, y: 37.395 }] },
            { point_type: 'V1', coords: [{ x: 127.14, y: 37.42 }] },
            { point_type: 'V2', coords: [{ x: 127.18, y: 37.46 }] },
            { point_type: 'E', coords: [{ x: 127.222, y: 37.495 }] },
          ],
        },
      },
      { places: { vias: [{ name: '야탑역' }, { name: '이매역' }] } },
    );

    expect(cardOf(1)).toContain('iw-chip">경유지 1<');
    expect(cardOf(2)).toContain('iw-chip">경유지 2<');
  });

  it('puts origin and destination names at the top of the summary', () => {
    fake = createFakeInavi();

    const result = renderRoute(fake.inavi, fake.map, WAYPOINTS, {
      places: { start: { name: '판교역' }, end: { name: '서현역' } },
    });

    expect(result.listHtml.indexOf('출발지')).toBeLessThan(result.listHtml.indexOf('총 거리'));
    expect(result.listHtml).toContain('판교역');
    expect(result.listHtml).toContain('서현역');
  });
});
