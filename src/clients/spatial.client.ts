import { inaviHttpClient, type INaviHttpClient } from '@/clients/inavi-http.client';
import type { INaviPolygonResponse } from '@/types/inavi-api.types';

/** `POST /adminToPolygon` request body. */
export interface GetAdminBoundaryParams {
  /**
   * Administrative area code or name. Names must be written from the province down.
   * e.g. "4113510900" or "경기도 성남시 분당구".
   */
  query: string;
  /** 1=province/metropolitan city, 2=city/county/district, 3=town/township/dong, 4=village. */
  mode: 1 | 2 | 3 | 4;
  coordtype?: '0' | '1';
}

/** Spatial search APIs. */
export class SpatialClient {
  constructor(private readonly http: INaviHttpClient = inaviHttpClient) {}

  /**
   * Administrative boundary polygon: fetches boundary coordinates by code or name.
   *
   * ⚠️ The free plan allows only 60 calls per day. Calling it automatically on every click
   * together with reverse geocoding (1,500 calls) would exhaust it quickly. Call it only when the
   * user explicitly asks to show a boundary.
   *
   * The response `polygonlist` is an **array**, unlike the spec's declaration (`type: object`)
   * (verified). Even when a 10-digit code is sent, the response `admincode` has 8 digits.
   */
  async getAdminBoundary(params: GetAdminBoundaryParams): Promise<INaviPolygonResponse> {
    return this.http.post<INaviPolygonResponse>('/adminToPolygon', { ...params });
  }
}

export const spatialClient = new SpatialClient();
