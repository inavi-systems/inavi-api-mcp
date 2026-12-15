import { inaviHttpClient, type INaviHttpClient } from '@/clients/inavi-http.client';
import type { INaviDistanceMatrixResponse } from '@/types/inavi-api.types';

/** `POST /route-distance-matrix` request body. */
export interface GetDistanceMatrixParams {
  /** Origin points. **At least 2** are required (API constraint). */
  points: { x: number; y: number }[];
  /** Destination points. If empty, the matrix is between the `points` themselves. */
  dests?: { x: number; y: number }[];
  /** 0=no traffic data (default), 1=real-time traffic. */
  traffic?: 0 | 1;
  /**
   * Total vehicle weight (kg). Avoids weight-restricted bridges and roads.
   *
   * Same meaning as `carWeight` in `find_route`, but the original name is `weight`. RDM has no
   * `carType`, so vehicle classes like "large truck" cannot be given; only the number is accepted.
   */
  weight?: number;
  /** Vehicle height (cm). Avoids height-restricted underpasses. Same as find_route `carHeight`. */
  height?: number;
}

const MIN_POINTS = 2;
const MAX_POINTS = 100;

/** Matrix APIs. */
export class MatrixClient {
  constructor(private readonly http: INaviHttpClient = inaviHttpClient) {}

  /**
   * RDM: fetches distances and times between multiple points as a matrix.
   *
   * ⚠️ The free plan allows only 10 calls per day. This is kept out of the tool description (the
   * model chooses tools based on it).
   *
   * Only this response comes flat **without a body wrapper key**
   * (`{ header, mode, origins, destinations, rows }`). `origins` and `destinations` are arrays of
   * `"lon,lat"` strings, not coordinate objects.
   *
   * There is no sorting or top-N truncation, so the full matrix is returned. The number of points
   * directly determines the response size.
   */
  async getDistanceMatrix(params: GetDistanceMatrixParams): Promise<INaviDistanceMatrixResponse> {
    const { points, dests = [], ...rest } = params;

    if (points.length < MIN_POINTS || points.length > MAX_POINTS) {
      throw new Error(
        `points must hold between ${MIN_POINTS} and ${MAX_POINTS} origins, but ` +
          `${points.length} were given. For one origin to many destinations, call find_route ` +
          'once per destination instead.',
      );
    }
    if (dests.length > MAX_POINTS) {
      throw new Error(
        `dests takes at most ${MAX_POINTS} destinations, but ${dests.length} were given.`,
      );
    }

    return this.http.post<INaviDistanceMatrixResponse>('/route-distance-matrix', {
      ...rest,
      points: points.map(toPos),
      ...(dests.length > 0 ? { dests: dests.map(toPos) } : {}),
    });
  }
}

function toPos(point: { x: number; y: number }): { posX: string; posY: string } {
  return { posX: String(point.x), posY: String(point.y) };
}

export const matrixClient = new MatrixClient();
