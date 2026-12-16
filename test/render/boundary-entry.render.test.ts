// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import boundaryFixture from '../fixtures/admin-to-polygon.response.json';
import entryFixture from '../fixtures/optimal-position-search.response.json';
import { renderBoundary } from '../../ui/src/render/boundary';
import { renderEntryPoints } from '../../ui/src/render/entry-points';
import { enveloped } from './envelope';
import { createFakeInavi } from './fake-inavi';

const boundaryPayload = enveloped(boundaryFixture, 'rename');
const entryPayload = enveloped(entryFixture, 'asIs');

describe('renderBoundary (based on a real spatial search response)', () => {
  it('draws each polygon separately — islands cannot be joined into one', () => {
    const { inavi, map, shapes } = createFakeInavi();

    renderBoundary(inavi, map, {
      data: {
        polygondata: [
          {
            admincode: '41135109',
            polygonlist: [
              { polygon: [{ x: 127.1, y: 37.4 }] },
              { polygon: [{ x: 127.2, y: 37.5 }] },
            ],
          },
        ],
      },
    });

    expect(shapes).toHaveLength(2);
    expect(shapes.every((shape) => shape.kind === 'polygon')).toBe(true);
  });

  it('passes the 392 restored coordinates unchanged as the polygon path', () => {
    const { inavi, map, shapes } = createFakeInavi();
    const ring = boundaryPayload.data?.polygondata?.[0]?.polygonlist?.[0]?.polygon ?? [];

    const result = renderBoundary(inavi, map, boundaryPayload);

    expect(ring).toHaveLength(392);
    expect(shapes[0]?.path).toHaveLength(ring.length);
    expect(shapes[0]?.path?.[0]).toEqual([ring[0]?.x, ring[0]?.y]);
    expect(result.coordinates).toHaveLength(ring.length);
  });

  it('lists the administrative district code and the polygon and coordinate counts', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderBoundary(inavi, map, boundaryPayload);

    expect(result.summary).toBe('행정구역 1곳 · 폴리곤 1개');
    expect(result.listHtml).toContain('41135109');
    expect(result.listHtml).toContain('좌표 392개');
  });

  it('titles the district with the requested name, since the response carries only the code', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderBoundary(inavi, map, boundaryPayload, { query: '경기도 성남시 분당구' });

    expect(result.listHtml).toContain('<strong>경기도 성남시 분당구</strong>');
  });

  it('keeps the code as the title when the district was requested by code', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderBoundary(inavi, map, boundaryPayload, { query: '41135109' });

    expect(result.listHtml).toContain('<strong>41135109</strong>');
  });

  it('picks the center of the bounding box, not the vertex average, as the coordinate', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderBoundary(inavi, map, {
      data: {
        polygondata: [
          {
            polygonlist: [
              {
                polygon: [
                  { x: 127.0, y: 37.0 },
                  { x: 127.0, y: 37.1 },
                  { x: 127.0, y: 37.2 },
                  { x: 128.0, y: 37.0 },
                ],
              },
            ],
          },
        ],
      },
    });

    expect(result.listHtml).toContain('data-pick-lng="127.5"');
  });

  it('reports empty coordinates instead of drawing — without showing parameter names on screen', () => {
    const { inavi, map, shapes } = createFakeInavi();

    const result = renderBoundary(inavi, map, {
      data: { polygondata: [{ admincode: '41135109', polygonlist: [{ count: 392 }] }] },
    });

    expect(shapes).toHaveLength(0);
    expect(result.coordinates).toHaveLength(0);
    expect(result.summary).toBe('경계를 그릴 좌표가 없습니다.');
    expect(result.summary).not.toContain('includeCoords');
  });
});

describe('renderEntryPoints (based on a real optimal-point search response)', () => {
  it('uses numeric coordinates as-is — only search and geocoding return strings', () => {
    const { inavi, map, markers } = createFakeInavi();
    const entries = entryPayload.data?.entrypoints ?? [];

    const result = renderEntryPoints(inavi, map, entryPayload);

    expect(entries).toHaveLength(2);
    expect(markers).toHaveLength(2);
    expect(result.coordinates[0]).toEqual([entries[0]?.x, entries[0]?.y]);
    expect(markers.every((marker) => marker.attachedToMap)).toBe(true);
  });

  it('maps the entry angle to arrow rotation (clockwise, true north at 0 degrees)', () => {
    const { inavi, map, markers } = createFakeInavi();

    renderEntryPoints(inavi, map, entryPayload);

    const icon = markers[0]?.icon;
    expect(icon).toBeInstanceOf(HTMLElement);

    const arrow = (icon as HTMLElement).querySelector<HTMLImageElement>('.entry-arrow');
    expect(arrow?.style.transform).toBe('rotate(180deg)');

    // **Replaces** the numbered pin. A leftover teardrop would overlap the arrow.
    expect((icon as HTMLElement).querySelectorAll('img')).toHaveLength(1);
    expect((icon as HTMLElement).textContent).toBe('');
    // The image comes from the same place as the pin: filled with color, with a white outline.
    expect(arrow?.src).toContain('stroke%3D%22%23FFFFFF%22');
  });

  it('creates no arrow when the angle is missing — it cannot be told apart from 0 degrees (north)', () => {
    const { inavi, map, markers } = createFakeInavi();

    renderEntryPoints(inavi, map, { data: { entrypoints: [{ x: 127.1, y: 37.4, type: 1 }] } });

    const icon = markers[0]?.icon as HTMLElement;
    expect(icon.querySelector('.entry-arrow')).toBeNull();
  });

  it('writes type as a meaningful name', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderEntryPoints(inavi, map, entryPayload);

    expect(result.listHtml).toContain('차량 진입로');
    expect(result.listHtml).toContain('택시 정차(건물)');
    expect(result.listHtml).toContain('진입 각도 180°');
    expect(result.summary).toBe('진출입 지점 2곳');
  });

  it('skips items without coordinates', () => {
    const { inavi, map, markers } = createFakeInavi();

    const result = renderEntryPoints(inavi, map, {
      data: { entrypoints: [{ type: 1 }, { x: 127.1, y: 37.4, type: 1 }] },
    });

    expect(markers).toHaveLength(1);
    expect(result.coordinates).toEqual([[127.1, 37.4]]);
  });
});
