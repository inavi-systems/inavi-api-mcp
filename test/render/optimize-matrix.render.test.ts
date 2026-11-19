// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import optimizeFixture from '../fixtures/route-optimize-points-10.response.json';
import matrixFixture from '../fixtures/route-distance-matrix.response.json';
import { renderOptimize } from '../../ui/src/render/optimize';
import { renderMatrix } from '../../ui/src/render/matrix';
import { droppedMatrixText, enveloped } from './envelope';
import { createFakeInavi } from './fake-inavi';
import { PIN_SERIES, seriesColor } from '../../ui/src/map/map-colors';

const optimizePayload = enveloped(optimizeFixture, 'unwrap');
const matrixPayload = enveloped(matrixFixture, 'wrap', droppedMatrixText);

describe('envelope (same shape as the server src/tools/common/envelope.ts)', () => {
  it('wrap creates the missing shell — only RDM has no body wrapper key', () => {
    expect(matrixPayload.data?.mode).toBe('tms');
    expect(matrixPayload.data?.origins).toHaveLength(3);
    expect(matrixPayload.data?.rows).toHaveLength(3);
  });

  it('asIs and unwrap strip result (boolean) from the body', () => {
    expect(optimizePayload.data).not.toHaveProperty('result');
    expect(optimizePayload.data?.optimize).toHaveLength(5);
  });

  it('strips RDM distance.text and duration.text before passing it in', () => {
    const element = matrixPayload.data?.rows?.[0]?.elements?.[0];

    expect(element?.distance?.text).toBeUndefined();
    expect(element?.duration?.text).toBeUndefined();
    expect(element?.distance?.value).toBe(18494);
  });
});

describe('renderOptimize (based on a real TSP response)', () => {
  it('draws no line — the response has no actual driving route', () => {
    const { inavi, map, polylines, markers } = createFakeInavi();

    renderOptimize(inavi, map, optimizePayload);

    expect(polylines).toHaveLength(0);
    expect(markers).toHaveLength(5);
  });

  it('the stored order is the visiting order — does not reorder by index (request order)', () => {
    const { inavi, map } = createFakeInavi();
    const points = optimizePayload.data?.optimize ?? [];

    const result = renderOptimize(inavi, map, optimizePayload);

    expect(points[1]?.index).toBe(2);
    expect(result.coordinates[1]).toEqual([points[1]?.x, points[1]?.y]);
    expect(result.coordinates).toEqual(points.map((point) => [point.x, point.y]));
  });

  it('does not write distance 0 of the first point as "took 0m"', () => {
    const { inavi, map } = createFakeInavi();
    const result = renderOptimize(inavi, map, optimizePayload);

    const [first, second] = result.listHtml.split('<li').slice(2);
    expect(first).toContain('출발 지점');
    expect(second).toContain('이전 지점에서');
  });

  it('hands the actual route to the conversation — the template does not call find_route directly', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderOptimize(inavi, map, optimizePayload);

    const host = document.createElement('ul');
    host.innerHTML = result.listHtml;
    const message = host.querySelector<HTMLElement>('[data-send]')?.dataset.send ?? '';

    expect(message).toContain('경로를 찾아줘');
    expect(message).toContain('127.110762,37.402184');
    expect(message.split('→')).toHaveLength(5);
  });

  it('puts total distance and time in the summary', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderOptimize(inavi, map, optimizePayload);

    expect(result.summary).toBe('방문 5곳 · 28.0km · 36분');
  });

  it('returns a notice message when there are no results', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderOptimize(inavi, map, { data: { optimize: [] } });

    expect(result.coordinates).toHaveLength(0);
    expect(result.summary).toBe('최적화된 방문 순서가 없습니다.');
  });
});

describe('renderMatrix (based on a real RDM response)', () => {
  it('pins only origins and destinations and draws no lines', () => {
    const { inavi, map, markers, polylines } = createFakeInavi();

    const result = renderMatrix(inavi, map, matrixPayload);

    expect(polylines).toHaveLength(0);
    expect(markers).toHaveLength(5); // 3 origins + 2 destinations
    expect(result.coordinates).toHaveLength(5);
  });

  it('splits the "longitude,latitude" string into coordinates — it is not an object', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderMatrix(inavi, map, matrixPayload);

    expect(result.coordinates[0]).toEqual([127.110762, 37.402184]);
    expect(result.coordinates[3]).toEqual([127.0276, 37.4979]);
  });

  it('rebuilds the stripped text from value', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderMatrix(inavi, map, matrixPayload);

    // Each origin is written once as a header, with its destinations listed below.
    expect(result.listHtml).toContain('출발1 →');
    expect(result.listHtml).toContain('도착1');
    expect(result.listHtml).toContain('18.5km · 34분');
    expect(result.summary).toBe('출발 3곳 → 도착 2곳 · 6개 구간');
  });

  it('without destinations it is a point-to-point matrix, so markers are not pinned twice', () => {
    const { inavi, map, markers } = createFakeInavi();

    const zero = { distance: { value: 0 }, duration: { value: 0 }, status: 'OK' };
    const leg = { distance: { value: 1000 }, duration: { value: 600 }, status: 'OK' };
    const result = renderMatrix(inavi, map, {
      data: {
        origins: ['127.1,37.4', '127.2,37.5'],
        rows: [{ elements: [zero, leg] }, { elements: [leg, zero] }],
      },
    });

    expect(markers).toHaveLength(2);
    // A cell to itself (`0m · 0분`) tells nothing and only takes up space.
    expect(result.listHtml).not.toContain('0m');
    expect(result.summary).toBe('방문지 2곳 · 2개 구간');
  });

  it('cells with no route found show the status instead of 0m', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderMatrix(inavi, map, {
      data: {
        origins: ['127.1,37.4'],
        destinations: ['127.2,37.5'],
        rows: [{ elements: [{ distance: { value: 0 }, status: 'ZERO_RESULTS' }] }],
      },
    });

    expect(result.listHtml).toContain('ZERO_RESULTS');
    expect(result.listHtml).not.toContain('0m');
  });

  it('returns a notice message when point coordinates are missing', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderMatrix(inavi, map, { data: { rows: [] } });

    expect(result.coordinates).toHaveLength(0);
    expect(result.summary).toBe('행렬의 지점 좌표가 없습니다.');
  });
});

/**
 * **Which place** each point is. Both responses give only coordinates, so what the model wrote in
 * the tool input arrives as `_meta.places`. Without it, slot numbers and coordinates are shown
 * as before.
 */
describe('place info for optimal order and distance matrix', () => {
  const OPTIMIZE = {
    data: {
      optimize: [
        { index: 0, x: 127.111, y: 37.395 },
        { index: 2, x: 127.222, y: 37.495, distance: 400, spend_time: 90 },
      ],
    },
  };

  const MATRIX = {
    data: {
      origins: ['127.111,37.395'],
      destinations: ['127.222,37.495'],
      rows: [{ elements: [{ distance: { value: 1000 }, duration: { value: 600 } }] }],
    },
  };

  function cardOf(fake: ReturnType<typeof createFakeInavi>, index: number): string {
    const icon = fake.markers[index]?.icon;
    if (icon instanceof HTMLElement) icon.dispatchEvent(new Event('mouseenter'));
    return fake.infoWindowContents[fake.infoWindowContents.length - 1] ?? '';
  }

  it('optimal order — the name is the title, the slot name a chip, and the request order moves to a small line', () => {
    const fake = createFakeInavi();

    renderOptimize(fake.inavi, fake.map, OPTIMIZE, {
      places: {
        points: [
          { name: '판교역', roadAddress: '경기도 성남시 분당구 분당내곡로 121' },
          { name: '서현역', tel: '031-703-7788' },
        ],
      },
    });

    expect(fake.markers.map((m) => m.title)).toEqual(['판교역', '서현역']);

    const first = cardOf(fake, 0);
    expect(first).toContain('iw-chip">출발<');
    expect(first).toContain('경기도 성남시 분당구 분당내곡로 121');
    expect(first).toContain('요청 순서 1번째');
    expect(first).not.toContain('127.111');
  });

  it('optimal order — without places, shows the slot name and coordinates as before', () => {
    const fake = createFakeInavi();

    renderOptimize(fake.inavi, fake.map, OPTIMIZE);

    expect(fake.markers.map((m) => m.title)).toEqual(['출발', '마지막 방문지']);
    expect(cardOf(fake, 0)).toContain('127.111');
  });

  it('distance matrix — uses names on pins and table headers', () => {
    const fake = createFakeInavi();

    const result = renderMatrix(fake.inavi, fake.map, MATRIX, {
      places: { origins: [{ name: '판교역' }], destinations: [{ name: '서현역' }] },
    });

    expect(fake.markers.map((m) => m.title)).toEqual(['판교역', '서현역']);
    // Use the names the user asked about, not `출발1 → 도착1` (origin 1 → destination 1).
    expect(result.listHtml).toContain('판교역 →');
    expect(result.listHtml).toContain('서현역');
  });

  it('distance matrix — without places, shows slot numbers and coordinates', () => {
    const fake = createFakeInavi();

    const result = renderMatrix(fake.inavi, fake.map, MATRIX);

    expect(fake.markers.map((m) => m.title)).toEqual(['S1', 'E1']);
    expect(result.listHtml).toContain('출발1 →');
    expect(result.listHtml).toContain('도착1');
    expect(cardOf(fake, 0)).toContain('127.111');
  });
});

/**
 * **A different color per index.** With many points all in the same role, every pin was one
 * color with only the number differing, so it was hard to tell which was which on the map.
 */
describe('numbered pins get a different color per sequence number', () => {
  /** The text inside a pin has the pin's color (render/pin.ts). Read the color from there. */
  function pinColors(fake: ReturnType<typeof createFakeInavi>): string[] {
    return fake.markers.map((marker) => {
      const icon = marker.icon;
      return icon instanceof HTMLElement ? (icon.querySelector('span')?.style.color ?? '') : '';
    });
  }

  it('cycles through ten colors and restarts from the first at the eleventh', () => {
    expect(PIN_SERIES).toHaveLength(10);
    expect(seriesColor(0)).not.toBe(seriesColor(1));
    expect(seriesColor(10)).toBe(seriesColor(0));
    expect(seriesColor(21)).toBe(seriesColor(1));
  });

  it('distance matrix — counts so destinations continue after origins', () => {
    const fake = createFakeInavi();

    renderMatrix(fake.inavi, fake.map, {
      data: {
        origins: ['127.111,37.395', '127.112,37.396'],
        destinations: ['127.222,37.495'],
        rows: [],
      },
    });

    // All three pins must differ in color. Two of one color can only be told apart by number.
    expect(new Set(pinColors(fake)).size).toBe(3);
  });

  it('optimal order — list sequence badges share the pin color', () => {
    const fake = createFakeInavi();

    const result = renderOptimize(fake.inavi, fake.map, {
      data: {
        optimize: [
          { index: 0, x: 127.111, y: 37.395 },
          { index: 1, x: 127.112, y: 37.396 },
        ],
      },
    });

    expect(new Set(pinColors(fake)).size).toBe(2);
    // The list badge shows **that pin's image** as is, tying the list to the map.
    expect(result.listHtml).toContain(`color:${seriesColor(0)}`);
    expect(result.listHtml).toContain(`color:${seriesColor(1)}`);
  });
});

describe('groups the distance matrix list by origin', () => {
  it('one header row + destination rows, with number badges on both sides', () => {
    const { inavi, map } = createFakeInavi();
    const leg = { distance: { value: 1000 }, duration: { value: 600 }, status: 'OK' };
    const zero = { distance: { value: 0 }, duration: { value: 0 }, status: 'OK' };

    const result = renderMatrix(inavi, map, {
      data: {
        origins: ['127.1,37.4', '127.2,37.5'],
        rows: [{ elements: [zero, leg] }, { elements: [leg, zero] }],
      },
    });

    const list = document.createElement('ul');
    list.innerHTML = result.listHtml;

    // Two origins → two headers. With self cells removed, each has two rows under it.
    expect(list.querySelectorAll('.stat-item.is-heading')).toHaveLength(2);
    expect(list.querySelectorAll('.stat-item.is-child')).toHaveLength(2);
    // Headers have no value. They only say where the trip starts.
    expect(list.querySelector('.stat-item.is-heading .stat-value')).toBeNull();
    expect(list.querySelector('.stat-item.is-heading .stat-label')?.textContent).toBe('지점1 →');
    // Number badges must match the map pin colors to tie the list to the map.
    expect(list.querySelectorAll('.stat-badge')).toHaveLength(4);
    expect(list.querySelector('.stat-badge > b')?.textContent).toBe('1');
    expect(list.querySelector('.stat-badge')?.getAttribute('style')).toContain(
      `color:${seriesColor(0)}`,
    );
  });
});
