import { describe, expect, it } from 'vitest';
import { toDataEnvelope, type EnvelopeShape } from '@/tools/common/envelope';
import searchFixture from '../fixtures/search.response.json';
import globalSearchFixture from '../fixtures/global-search.response.json';
import nearbyFixture from '../fixtures/nearby-category-search.response.json';
import geocodeFixture from '../fixtures/geocode.response.json';
import reverseFixture from '../fixtures/reverse-geocode.response.json';
import entryPointsFixture from '../fixtures/optimal-position-search.response.json';
import polygonFixture from '../fixtures/admin-to-polygon.response.json';
import routeFixture from '../fixtures/route.response.json';
import routeTimeFixture from '../fixtures/route-time.response.json';
import pedestrianFixture from '../fixtures/route-pedestrian.response.json';
import optimizeFixture from '../fixtures/route-optimize-points-10.response.json';
import matrixFixture from '../fixtures/route-distance-matrix.response.json';

/**
 * Envelope shape used by all 12 tools. There are four source shapes, so this checks that one
 * definition covers them all.
 */
const CASES: { label: string; raw: unknown; shape: EnvelopeShape; keys: string[] }[] = [
  { label: '통합 검색', raw: searchFixture, shape: 'rename', keys: ['totalcount', 'poi'] },
  { label: '다국어 검색', raw: globalSearchFixture, shape: 'rename', keys: ['lang', 'poi'] },
  { label: '주변 카테고리', raw: nearbyFixture, shape: 'rename', keys: ['totalcount', 'poi'] },
  { label: '지오코딩', raw: geocodeFixture, shape: 'rename', keys: ['adm'] },
  {
    label: '리버스 지오코딩',
    raw: reverseFixture,
    shape: 'rename',
    keys: ['adm', 'legal_address'],
  },
  { label: '최적 지점', raw: entryPointsFixture, shape: 'asIs', keys: ['entrypoints'] },
  { label: '공간 검색', raw: polygonFixture, shape: 'rename', keys: ['polygondata'] },
  { label: '경로 탐색', raw: routeFixture, shape: 'unwrap', keys: ['distance', 'paths'] },
  { label: '경로 예측', raw: routeTimeFixture, shape: 'unwrap', keys: ['times', 'paths'] },
  { label: '도보 경로', raw: pedestrianFixture, shape: 'unwrap', keys: ['distance', 'paths'] },
  { label: 'TSP', raw: optimizeFixture, shape: 'unwrap', keys: ['optimize'] },
  { label: 'RDM', raw: matrixFixture, shape: 'wrap', keys: ['mode', 'origins', 'rows'] },
];

describe('toDataEnvelope', () => {
  it.each(CASES)('$label — puts the body in a single data field', ({ raw, shape, keys }) => {
    const envelope = toDataEnvelope(raw, shape);

    expect(Object.keys(envelope).sort()).toEqual(['data', 'header']);
    expect(envelope.header).toEqual((raw as { header: unknown }).header);
    keys.forEach((key) => {
      expect(envelope.data).toHaveProperty(key);
    });
  });

  it.each(CASES)('$label — removes result from the body', ({ raw, shape }) => {
    expect(toDataEnvelope(raw, shape).data).not.toHaveProperty('result');
  });

  it('unwraps routes so no data.data is created', () => {
    const envelope = toDataEnvelope(routeFixture, 'unwrap');

    expect(envelope.data).not.toHaveProperty('data');
    expect(envelope.data).toEqual(routeFixture.route.data);
  });

  it('wraps RDM in a new wrapper holding all four keys', () => {
    const envelope = toDataEnvelope(matrixFixture, 'wrap');
    const { header: _header, ...body } = matrixFixture;

    expect(envelope.data).toEqual(body);
  });

  it('does not mutate the original', () => {
    const input = structuredClone(searchFixture);
    toDataEnvelope(input, 'rename');

    expect(input).toEqual(searchFixture);
    expect(input.search).toHaveProperty('result');
  });

  it('leaves data empty when the body key is missing', () => {
    // With no result, reverse geocoding omits the location key entirely.
    const envelope = toDataEnvelope({ header: { isSuccessful: true } }, 'rename');

    expect(envelope.data).toEqual({});
  });

  it('fills in a failure header when the header is missing', () => {
    expect(toDataEnvelope({}, 'rename').header.isSuccessful).toBe(false);
    expect(toDataEnvelope(null, 'rename').header.isSuccessful).toBe(false);
  });

  it('does not filter body fields', () => {
    // Only coordinate arrays are trimmed. Popularity metrics, aliases, subpoi
    // and the like stay as they are.
    const poi = (toDataEnvelope(searchFixture, 'rename').data.poi as Record<string, unknown>[])[0];

    expect(Object.keys(poi ?? {})).toEqual(Object.keys(searchFixture.search.poi[0] ?? {}));
  });
});
