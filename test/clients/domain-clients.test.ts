import { describe, expect, it, vi } from 'vitest';
import type { INaviHttpClient } from '@/clients/inavi-http.client';
import { SearchClient } from '@/clients/search.client';
import { GeocodingClient } from '@/clients/geocoding.client';
import { SpatialClient } from '@/clients/spatial.client';
import { RouteClient } from '@/clients/route.client';
import { OptimizeClient } from '@/clients/optimize.client';
import { MatrixClient } from '@/clients/matrix.client';

const OK = { header: { isSuccessful: true, resultCode: 0, resultMessage: 'Success' } };

function stubHttp() {
  const get = vi.fn().mockResolvedValue(OK);
  const post = vi.fn().mockResolvedValue(OK);
  return { http: { get, post } as unknown as INaviHttpClient, get, post };
}

describe('SearchClient', () => {
  it('passes parameters through unchanged to GET /searches', async () => {
    const { http, get } = stubHttp();

    await new SearchClient(http).searchPlaces({
      query: '판교역',
      reqcount: 20,
      spopt: '2',
      radius: 500,
    });

    expect(get).toHaveBeenCalledWith('/searches', {
      query: '판교역',
      reqcount: 20,
      spopt: '2',
      radius: 500,
    });
  });

  it('calls g-searches with lang for multilingual search', async () => {
    const { http, get } = stubHttp();

    await new SearchClient(http).searchPlacesGlobal({ query: '판교역', lang: 'en', reqcount: 5 });

    expect(get).toHaveBeenCalledWith('/g-searches', { query: '판교역', lang: 'en', reqcount: 5 });
  });

  it('passes nearby category search values through unchanged', async () => {
    const { http, get } = stubHttp();
    const params = { catecode: '100600', spopt: '2', x1: 127.1, y1: 37.4, radius: 500 } as const;

    await new SearchClient(http).searchNearbyCategory(params);

    expect(get).toHaveBeenCalledWith('/nearby-category-searches', { ...params });
  });

  it('passes coordinates through unchanged for entry point search', async () => {
    const { http, get } = stubHttp();

    await new SearchClient(http).findOptimalPositions({ posX: 127.1, posY: 37.4, type: '0' });

    expect(get).toHaveBeenCalledWith('/optimal-position-searches', {
      posX: 127.1,
      posY: 37.4,
      type: '0',
    });
  });
});

describe('GeocodingClient', () => {
  it('passes parameters through unchanged to GET /coordinates', async () => {
    const { http, get } = stubHttp();

    await new GeocodingClient(http).geocodeAddress({
      query: '판교역로 240',
      posX: 127.1,
      posY: 37.4,
    });

    expect(get).toHaveBeenCalledWith('/coordinates', {
      query: '판교역로 240',
      posX: 127.1,
      posY: 37.4,
    });
  });

  it('passes coordinates through unchanged to GET /addresses', async () => {
    const { http, get } = stubHttp();

    await new GeocodingClient(http).reverseGeocode({ posX: 127.110762, posY: 37.402184 });

    expect(get).toHaveBeenCalledWith('/addresses', { posX: 127.110762, posY: 37.402184 });
  });
});

describe('SpatialClient', () => {
  it('sends the body via POST /adminToPolygon', async () => {
    const { http, post } = stubHttp();

    await new SpatialClient(http).getAdminBoundary({ query: '4113510900', mode: 3 });

    expect(post).toHaveBeenCalledWith('/adminToPolygon', { query: '4113510900', mode: 3 });
  });
});

describe('RouteClient', () => {
  const base = {
    option: 'real_traffic',
    startX: 127.1,
    startY: 37.4,
    endX: 127.02,
    endY: 37.49,
  } as const;

  it('sends the body via POST /route-normal with a fixed coordinate system', async () => {
    const { http, post } = stubHttp();

    await new RouteClient(http).findRoute({ ...base });

    expect(post).toHaveBeenCalledWith('/route-normal', { ...base, coordType: 'wgs84' });
  });

  it('flattens the waypoint array into via1X/via1Y … keys', async () => {
    const { http, post } = stubHttp();

    await new RouteClient(http).findRoute({
      ...base,
      vias: [
        { x: 127.05, y: 37.45 },
        { x: 127.03, y: 37.47 },
      ],
    });

    expect(post).toHaveBeenCalledWith('/route-normal', {
      ...base,
      coordType: 'wgs84',
      via1X: 127.05,
      via1Y: 37.45,
      via2X: 127.03,
      via2Y: 37.47,
    });
  });

  it('rejects more than 5 waypoints before calling', async () => {
    const { http, post } = stubHttp();
    const vias = Array.from({ length: 6 }, (_, i) => ({ x: 127 + i, y: 37 + i }));

    await expect(new RouteClient(http).findRoute({ ...base, vias })).rejects.toThrow(
      /At most 5 waypoints/,
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('sends time arguments to route-time for predicted routing', async () => {
    const { http, post } = stubHttp();

    await new RouteClient(http).findPredictedRoute({
      ...base,
      option: 'stats',
      type: 'start',
      year: 2026,
      month: 9,
      day: 30,
      hour: 8,
      minutes: 0,
      beforeCount: 1,
      afterCount: 1,
      interval: 30,
    });

    expect(post).toHaveBeenCalledWith(
      '/route-time',
      expect.objectContaining({
        option: 'stats',
        type: 'start',
        year: 2026,
        interval: 30,
        coordType: 'wgs84',
      }),
    );
  });

  it('converts coordinates to strings and sends waypoints as viaList for walking routes', async () => {
    const { http, post } = stubHttp();

    await new RouteClient(http).findPedestrianRoute({
      option: '1',
      type: 1,
      startX: 127.111,
      startY: 37.3947,
      endX: 127.110762,
      endY: 37.402184,
      vias: [{ x: 127.1107, y: 37.3974 }],
    });

    expect(post).toHaveBeenCalledWith('/route-pedestrian', {
      option: '1',
      type: 1,
      startX: '127.111',
      startY: '37.3947',
      endX: '127.110762',
      endY: '37.402184',
      viaList: [{ viaX: '127.1107', viaY: '37.3974' }],
    });
  });

  it('rejects more than 5 walking waypoints too', async () => {
    const { http, post } = stubHttp();
    const vias = Array.from({ length: 6 }, (_, i) => ({ x: 127 + i, y: 37 + i }));

    await expect(
      new RouteClient(http).findPedestrianRoute({
        option: '1',
        startX: 127.1,
        startY: 37.4,
        endX: 127.2,
        endY: 37.5,
        vias,
      }),
    ).rejects.toThrow(/At most 5 waypoints/);
    expect(post).not.toHaveBeenCalled();
  });
});

describe('OptimizeClient', () => {
  const vias = [
    { x: 127.12, y: 37.38 },
    { x: 127.1, y: 37.36 },
  ];

  it('sends coordinates as strings via POST /route-optimize-points-10', async () => {
    const { http, post } = stubHttp();

    await new OptimizeClient(http).optimizeWaypointOrder({
      routeType: 2,
      startX: 127.11,
      startY: 37.4,
      endX: 127.02,
      endY: 37.49,
      vias,
    });

    expect(post).toHaveBeenCalledWith('/route-optimize-points-10', {
      routeType: 2,
      startX: '127.11',
      startY: '37.4',
      endX: '127.02',
      endY: '37.49',
      viaList: [
        { viaX: '127.12', viaY: '37.38' },
        { viaX: '127.1', viaY: '37.36' },
      ],
    });
  });

  it('rejects more than 10 waypoints before calling', async () => {
    const { http, post } = stubHttp();
    const many = Array.from({ length: 11 }, (_, i) => ({ x: 127 + i, y: 37 + i }));

    await expect(
      new OptimizeClient(http).optimizeWaypointOrder({ routeType: 0, vias: many }),
    ).rejects.toThrow(/Between 1 and 10 stops/);
    expect(post).not.toHaveBeenCalled();
  });
});

describe('MatrixClient', () => {
  const points = [
    { x: 127.11, y: 37.4 },
    { x: 127.12, y: 37.39 },
  ];

  it('sends coordinates as posX/posY strings via POST /route-distance-matrix', async () => {
    const { http, post } = stubHttp();

    await new MatrixClient(http).getDistanceMatrix({
      points,
      dests: [{ x: 127.02, y: 37.49 }],
      traffic: 1,
    });

    expect(post).toHaveBeenCalledWith('/route-distance-matrix', {
      traffic: 1,
      points: [
        { posX: '127.11', posY: '37.4' },
        { posX: '127.12', posY: '37.39' },
      ],
      dests: [{ posX: '127.02', posY: '37.49' }],
    });
  });

  it('omits dests when there are no destinations', async () => {
    const { http, post } = stubHttp();

    await new MatrixClient(http).getDistanceMatrix({ points });

    expect(post).toHaveBeenCalledWith(
      '/route-distance-matrix',
      expect.not.objectContaining({ dests: expect.anything() }),
    );
  });

  it('rejects fewer than 2 origins and suggests an alternative', async () => {
    const { http, post } = stubHttp();

    await expect(
      new MatrixClient(http).getDistanceMatrix({ points: [{ x: 127.1, y: 37.4 }] }),
    ).rejects.toThrow('find_route');
    expect(post).not.toHaveBeenCalled();
  });
});
