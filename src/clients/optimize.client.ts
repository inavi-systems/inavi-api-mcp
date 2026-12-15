import { inaviHttpClient, type INaviHttpClient } from '@/clients/inavi-http.client';
import type { INaviRouteResponse } from '@/types/inavi-api.types';

/** `POST /route-optimize-points-10` request body. */
export interface OptimizeWaypointOrderParams {
  /** 0=fixed origin, 1=fixed destination, 2=fixed origin and destination. */
  routeType: 0 | 1 | 2;
  /** Waypoints to order. Up to 10. */
  vias: { x: number; y: number }[];
  startX?: number;
  startY?: number;
  endX?: number;
  endY?: number;
}

const MAX_VIA_COUNT = 10;

/** Optimization APIs. */
export class OptimizeClient {
  constructor(private readonly http: INaviHttpClient = inaviHttpClient) {}

  /**
   * TSP: optimizes the waypoint visiting order to minimize total travel distance.
   *
   * ⚠️ The free plan allows only 10 calls per day.
   *
   * There are four endpoints (10/30/50/100) but **only 10 is used.** Quotas are at the same level,
   * so keeping the larger ones gains nothing. The response holds only the order and per-leg
   * distance/time with no coordinates, so it is very light (about 0.5 KB).
   */
  async optimizeWaypointOrder(params: OptimizeWaypointOrderParams): Promise<INaviRouteResponse> {
    const { vias, ...rest } = params;

    if (vias.length < 1 || vias.length > MAX_VIA_COUNT) {
      throw new Error(
        `Between 1 and ${MAX_VIA_COUNT} stops are allowed, but ${vias.length} were given. ` +
          'Origin, destination and stops together must come to at least three points.',
      );
    }

    return this.http.post<INaviRouteResponse>('/route-optimize-points-10', {
      ...rest,
      startX: optionalString(rest.startX),
      startY: optionalString(rest.startY),
      endX: optionalString(rest.endX),
      endY: optionalString(rest.endY),
      viaList: vias.map((via) => ({ viaX: String(via.x), viaY: String(via.y) })),
    });
  }
}

function optionalString(value: number | undefined): string | undefined {
  return value === undefined ? undefined : String(value);
}

export const optimizeClient = new OptimizeClient();
