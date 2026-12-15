/**
 * Shared types for the iNavi Maps Open API.
 *
 * The client layer passes iNavi responses through as is (normalizing envelopes and truncation
 * belong to the tool layer). So only the **top-level envelope keys** of the body are fixed and
 * the rest is left as `unknown`. The tools' `outputSchema` declares the shape of responses sent
 * to the model.
 *
 * Envelope keys differ per API, which is why `EnvelopeShape` exists (`tools/common/envelope.ts`).
 */

/** Header on every iNavi response. Failures also arrive as HTTP 200, so always check this. */
export interface INaviResponseHeader {
  isSuccessful: boolean;
  resultCode: number;
  resultMessage: string;
}

export interface INaviBaseResponse {
  header?: INaviResponseHeader;
  [key: string]: unknown;
}

/** Unified search (`GET /searches`) and multilingual unified search (`GET /g-searches`) */
export interface INaviSearchResponse extends INaviBaseResponse {
  search?: Record<string, unknown>;
}

/** Nearby category search (`GET /nearby-category-searches`) */
export interface INaviNearbyCategoryResponse extends INaviBaseResponse {
  cate?: Record<string, unknown>;
}

/**
 * Optimal position search (`GET /optimal-position-searches`). The only one whose body key is
 * already `data`.
 */
export interface INaviOptimalPositionResponse extends INaviBaseResponse {
  data?: Record<string, unknown>;
}

/** Geocoding (`GET /coordinates`) */
export interface INaviGeocodeResponse extends INaviBaseResponse {
  address?: Record<string, unknown>;
}

/** Reverse geocoding (`GET /addresses`) */
export interface INaviReverseGeocodeResponse extends INaviBaseResponse {
  /** Omitted entirely when there is no result (e.g. coordinates over the sea). */
  location?: Record<string, unknown>;
}

/** Spatial search (`POST /adminToPolygon`) */
export interface INaviPolygonResponse extends INaviBaseResponse {
  polygon?: Record<string, unknown>;
}

/**
 * Route responses. The body is nested **two levels deep** as `route.data`.
 *
 * Car (`route-normal`), predicted (`route-time`), walking/PM (`route-pedestrian`) and
 * TSP (`route-optimize-points-10`) all share this shape.
 */
export interface INaviRouteResponse extends INaviBaseResponse {
  route?: { data?: Record<string, unknown> };
}

/**
 * RDM (`POST /route-distance-matrix`). **No body wrapper key.**
 *
 * Arrives flat as `{ header, mode, origins, destinations, rows }`. RDM is the only such envelope.
 */
export interface INaviDistanceMatrixResponse extends INaviBaseResponse {
  mode?: string;
  origins?: string[];
  destinations?: string[];
  rows?: unknown[];
}

/** Values that can go into a query string. `undefined` is left out of the request. */
export type QueryValue = string | number | boolean | undefined;
