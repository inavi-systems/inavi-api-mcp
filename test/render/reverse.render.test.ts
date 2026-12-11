// @vitest-environment happy-dom
import { enveloped, meta } from './envelope';
import { describe, expect, it } from 'vitest';
import reverseFixture from '../fixtures/reverse-geocode.response.json';
import { renderReverse } from '../../ui/src/render/reverse';
import { describeLocation, detectKind, readLocationAdm } from '../../ui/src/shared/payload';
import { createFakeInavi } from './fake-inavi';

const payload = enveloped(reverseFixture, 'rename');

describe('detectKind', () => {
  it('identifies a reverse geocoding response by location', () => {
    expect(detectKind(meta('reverse'))).toBe('reverse');
  });

  it('cannot identify it when there are no results', () => {
    // For coordinates off land in South Korea, the location key is absent. Verified by real
    // calls.
    expect(detectKind({})).toBeUndefined();
  });
});

describe('describeLocation', () => {
  it('uses the building name when present', () => {
    expect(describeLocation(readLocationAdm(payload.data))).toBe('삼환하이펙스A동');
  });

  it('falls back to the road-name address when the building name is empty', () => {
    // Some points, like underground at 판교역, come with an empty building name.
    const name = describeLocation({
      bldname: '',
      roadname: '경기도 성남시 분당구 판교역로',
      roadjibun: '지하160',
      address: '경기도 성남시 분당구 백현동',
      jibun: '534-1',
    });

    expect(name).toBe('경기도 성남시 분당구 판교역로 지하160');
  });

  it('falls back to the lot-number address when there is no road name either', () => {
    expect(describeLocation({ address: '경기도 성남시', jibun: '1' })).toBe('경기도 성남시 1');
  });

  it('empty string when nothing is available', () => {
    expect(describeLocation(undefined)).toBe('');
    expect(describeLocation({})).toBe('');
  });
});

describe('renderReverse (based on a real iNavi reverse geocoding response)', () => {
  it('pins one marker at the matched address point', () => {
    const { inavi, map, markers } = createFakeInavi();

    const result = renderReverse(inavi, map, payload);

    expect(markers).toHaveLength(1);
    // Use the response's coordinates, not the requested ones. They are the matched address
    // point and differ slightly.
    expect(markers[0]?.position).toEqual([127.11046759, 37.40210215]);
    expect(markers[0]?.title).toBe('삼환하이펙스A동');
    expect(result.coordinates).toHaveLength(1);
  });

  it('puts the point name in the summary', () => {
    const { inavi, map } = createFakeInavi();

    expect(renderReverse(inavi, map, payload).summary).toBe('삼환하이펙스A동');
  });

  it('lists building name, road-name and lot-number addresses, postal code and coordinates', () => {
    const { inavi, map } = createFakeInavi();

    const { listHtml } = renderReverse(inavi, map, payload);

    expect(listHtml).toContain('가까운 건물');
    expect(listHtml).toContain('삼환하이펙스A동');
    expect(listHtml).toContain('경기도 성남시 분당구 판교역로 240');
    expect(listHtml).toContain('경기도 성남시 분당구 삼평동 678');
    expect(listHtml).toContain('13493');
    expect(listHtml).toContain('127.110468, 37.402102');
  });

  it('reports as-is without a marker when there are no results', () => {
    const { inavi, map, markers } = createFakeInavi();

    const result = renderReverse(inavi, map, { data: {} });

    expect(markers).toHaveLength(0);
    expect(result.coordinates).toEqual([]);
    expect(result.summary).toContain('찾지 못했습니다');
  });
});
