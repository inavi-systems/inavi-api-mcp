import { inaviHttpClient, type INaviHttpClient } from '@/clients/inavi-http.client';
import type { INaviRouteResponse } from '@/types/inavi-api.types';

/** Car real-time routing options (`route-normal`). */
export const REALTIME_ROUTE_OPTIONS = [
  'real_traffic',
  'real_traffic_freeroad',
  'highway_priority',
] as const;

/** Car statistical (predicted) routing options (`route-time`). Maps 1:1 to the three above. */
export const PREDICTED_ROUTE_OPTIONS = ['stats', 'stats_freeroad', 'stats_highway'] as const;

/** Walking/PM routing options. Sent as numeric strings, but returned as name strings. */
export const PEDESTRIAN_ROUTE_OPTIONS = ['0', '1', '2', '3', '4'] as const;

export type RealtimeRouteOption = (typeof REALTIME_ROUTE_OPTIONS)[number];
export type PredictedRouteOption = (typeof PREDICTED_ROUTE_OPTIONS)[number];
export type PedestrianRouteOption = (typeof PEDESTRIAN_ROUTE_OPTIONS)[number];

/** A single waypoint. */
export interface Via {
  x: number;
  y: number;
}

const MAX_VIA_COUNT = 5;

/** `POST /route-normal` request body. */
export interface FindRouteParams {
  option: RealtimeRouteOption;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  vias?: Via[];
  carType?: 1 | 2 | 3 | 4 | 5 | 6;
  carHeight?: number;
  carWeight?: number;
  groupByTrafficColor?: boolean;
  useTaxifare?: '0' | '1' | '2' | '3';
}

/** `POST /route-time` request body. Real-time routing plus time arguments and comparison counts. */
export interface FindPredictedRouteParams extends Omit<FindRouteParams, 'option'> {
  option: PredictedRouteOption;
  /** Meaning of the reference time. `start`=departure time, `end`=arrival time. */
  type: 'start' | 'end';
  year: number;
  month: number;
  day: number;
  hour: number;
  minutes: number;
  /** Number of extra searches before the reference time. */
  beforeCount?: number;
  /** Number of extra searches after the reference time. */
  afterCount?: number;
  /** Interval between extra searches (minutes). */
  interval?: number;
}

/** `POST /route-pedestrian` request body. */
export interface FindPedestrianRouteParams {
  option: PedestrianRouteOption;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  vias?: Via[];
  /** 0=PM (kick scooter, bicycle), 1=pedestrian. */
  type?: 0 | 1;
}

/** Routing APIs. Keeps one method per API (1:1). */
export class RouteClient {
  constructor(private readonly http: INaviHttpClient = inaviHttpClient) {}

  /** Car real-time routing. */
  async findRoute(params: FindRouteParams): Promise<INaviRouteResponse> {
    const { vias, ...rest } = params;
    return this.http.post<INaviRouteResponse>('/route-normal', {
      ...rest,
      coordType: 'wgs84',
      ...flattenVias(vias),
    });
  }

  /**
   * Car statistical (predicted) routing.
   *
   * ⚠️ The free plan allows only 30 calls per day (real-time routing: 500). Call it only when a
   * time is needed.
   *
   * The time fields in response `route.data.times[]` are **`start_time` and `end_time`**.
   * The spec declares `startTime`/`endTime`, but the actual response differs (verified).
   */
  async findPredictedRoute(params: FindPredictedRouteParams): Promise<INaviRouteResponse> {
    const { vias, ...rest } = params;
    return this.http.post<INaviRouteResponse>('/route-time', {
      ...rest,
      coordType: 'wgs84',
      ...flattenVias(vias),
    });
  }

  /**
   * Walking/PM routing.
   *
   * Waypoints are sent as a `viaList` array, not flat keys like `via1X`.
   * Response `paths[]` also includes `speed`, `road_code`, and `traffic_color`, which are not in
   * the spec (verified).
   */
  async findPedestrianRoute(params: FindPedestrianRouteParams): Promise<INaviRouteResponse> {
    const { vias = [], ...rest } = params;
    assertViaCount(vias);
    return this.http.post<INaviRouteResponse>('/route-pedestrian', {
      ...rest,
      startX: String(rest.startX),
      startY: String(rest.startY),
      endX: String(rest.endX),
      endY: String(rest.endY),
      viaList: vias.map((via) => ({ viaX: String(via.x), viaY: String(via.y) })),
    });
  }
}

/** Car APIs take waypoints as flat keys: `via1X`/`via1Y` ... `via5X`/`via5Y`. */
function flattenVias(vias: Via[] = []): Record<string, number> {
  assertViaCount(vias);
  return Object.fromEntries(
    vias.flatMap((via, index) => [
      [`via${index + 1}X`, via.x],
      [`via${index + 1}Y`, via.y],
    ]),
  );
}

/**
 * The waypoint limit is 5 for both car and walking.
 *
 * The walking spec sets `maxItems` of `viaList` to 100, but the API description says "up to 5",
 * which contradicts it. Without testing, we follow the smaller value: walking queries with 6+
 * waypoints are rare in practice, and using 5 for both keeps the tool description simple.
 */
function assertViaCount(vias: Via[]): void {
  if (vias.length > MAX_VIA_COUNT) {
    throw new Error(
      `At most ${MAX_VIA_COUNT} waypoints are allowed, but ${vias.length} were given. ` +
        'Drop the extras, or split the trip into several routes.',
    );
  }
}

export const routeClient = new RouteClient();
