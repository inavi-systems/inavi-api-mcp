import { inaviHttpClient, type INaviHttpClient } from '@/clients/inavi-http.client';
import type { INaviGeocodeResponse, INaviReverseGeocodeResponse } from '@/types/inavi-api.types';

/** `GET /coordinates` request parameters. */
export interface GeocodeAddressParams {
  query: string;
  coordtype?: '0' | '1';
  startposition?: number;
  reqcount?: number;
  /** Reference point X (longitude). When set, results include the distance from this point. */
  posX?: number;
  /** Reference point Y (latitude). */
  posY?: number;
  addrext?: '0' | '1' | '2';
  admcode?: string;
}

/** `GET /addresses` request parameters. */
export interface ReverseGeocodeParams {
  posX: number;
  posY: number;
  coordtype?: '0' | '1';
}

/** Geocoding: converts an address string to coordinates. Several candidates may be returned. */
export class GeocodingClient {
  constructor(private readonly http: INaviHttpClient = inaviHttpClient) {}

  async geocodeAddress(params: GeocodeAddressParams): Promise<INaviGeocodeResponse> {
    return this.http.get<INaviGeocodeResponse>('/coordinates', { ...params });
  }

  /**
   * Reverse geocoding: converts coordinates to an address.
   *
   * Unlike geocoding (`address.adm[]`), **`location.adm` is a single object, not an array**.
   * The spec describes it as a "list (array)", but the actual response is an object (verified).
   */
  async reverseGeocode(params: ReverseGeocodeParams): Promise<INaviReverseGeocodeResponse> {
    return this.http.get<INaviReverseGeocodeResponse>('/addresses', { ...params });
  }
}

export const geocodingClient = new GeocodingClient();
