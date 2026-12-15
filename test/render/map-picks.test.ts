// @vitest-environment happy-dom
import { enveloped } from './envelope';
import { describe, expect, it } from 'vitest';
import {
  buildRoutePrompt,
  formatPosition,
  pickFromLocation,
  routePositionOf,
} from '../../ui/src/route-pick/map-picks';
import type { SearchPoi } from '../../ui/src/shared/payload';
import searchFixture from '../fixtures/search.response.json';
import reverseFixture from '../fixtures/reverse-geocode.response.json';

describe('routePositionOf', () => {
  it('prefers vehicle entrance coordinates over display coordinates', () => {
    // Display coordinates are the building center, not a point on the road.
    const poi: SearchPoi = { dpx: '127.1', dpy: '37.4', rpx: '127.2', rpy: '37.5' };

    expect(routePositionOf(poi)).toEqual([127.2, 37.5]);
  });

  it('falls back to routepoints[0] when rpx is missing', () => {
    const poi: SearchPoi = {
      dpx: '127.1',
      dpy: '37.4',
      routepoints: [{ rpx: '127.3', rpy: '37.6' }],
    };

    expect(routePositionOf(poi)).toEqual([127.3, 37.6]);
  });

  it('uses display coordinates only when there are no entrance coordinates at all', () => {
    expect(routePositionOf({ dpx: '127.1', dpy: '37.4' })).toEqual([127.1, 37.4]);
  });

  it('undefined when there are no coordinates at all', () => {
    expect(routePositionOf({})).toBeUndefined();
  });

  it('extracts entrance coordinates from a POI in a real search response', () => {
    const poi = enveloped(searchFixture, 'rename').data?.poi?.[0];
    const position = routePositionOf(poi ?? {});

    expect(position).toBeDefined();
    // Differing from the fixture's display coordinates proves entrance coordinates were used.
    expect(position).not.toEqual([Number(poi?.dpx), Number(poi?.dpy)]);
  });
});

describe('pickFromLocation', () => {
  it('uses the address point matched with the building name', () => {
    const pick = pickFromLocation(enveloped(reverseFixture, 'rename'), [127.9, 37.9]);

    expect(pick.name).toBe('삼환하이펙스A동');
    expect(pick.position).toEqual([127.11046759, 37.40210215]);
  });

  it('uses the clicked coordinates as-is when no address is found', () => {
    // No name, but there are coordinates. That is enough for routing.
    const pick = pickFromLocation(undefined, [127.9, 37.9]);

    expect(pick.position).toEqual([127.9, 37.9]);
    expect(pick.name).toBe('127.900000, 37.900000');
  });
});

describe('buildRoutePrompt', () => {
  it('passes the name with the coordinates so the model can call the route right away', () => {
    const prompt = buildRoutePrompt(
      { name: '판교역(KTX)', position: [127.110862, 37.394834] },
      { name: '강남역', position: [127.027621, 37.497942] },
    );

    expect(prompt).toBe(
      '판교역(KTX)(127.110862, 37.394834)에서 ' +
        '강남역(127.027621, 37.497942)까지 자동차 경로를 알려줘.',
    );
  });
});

describe('formatPosition', () => {
  it('fixes to 6 decimal places', () => {
    expect(formatPosition([127.1, 37.4])).toBe('127.100000, 37.400000');
  });
});
