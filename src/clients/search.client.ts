import { inaviHttpClient, type INaviHttpClient } from '@/clients/inavi-http.client';
import type {
  INaviNearbyCategoryResponse,
  INaviOptimalPositionResponse,
  INaviSearchResponse,
} from '@/types/inavi-api.types';

/** `GET /searches` request parameters. Coordinates are numbers, serialized to strings on send. */
export interface SearchPlacesParams {
  query: string;
  coordtype?: '0' | '1';
  startposition?: number;
  reqcount?: number;
  spopt?: '0' | '1' | '2';
  radius?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  sortopt?: '1' | '2' | '3' | '4' | '5';
  catecode?: string;
  admcode?: string;
}

/** `GET /g-searches` request parameters. Identical to unified search except for `lang`. */
export interface SearchPlacesGlobalParams extends SearchPlacesParams {
  lang: 'en' | 'ja' | 'zh';
}

/** `GET /nearby-category-searches` request parameters. A spatial bound is required. */
export interface SearchNearbyCategoryParams {
  catecode: string;
  spopt: '1' | '2';
  x1: number;
  y1: number;
  x2?: number;
  y2?: number;
  radius?: number;
  coordtype?: '0' | '1';
  startposition?: number;
  reqcount?: number;
  /** ⚠️ The opposite of unified search. Here 1=by distance, 2=by name. */
  sortopt?: '1' | '2';
}

/** `GET /optimal-position-searches` request parameters. */
export interface FindOptimalPositionsParams {
  posX: number;
  posY: number;
  type?: '0' | '1' | '2' | '3';
  count?: number;
}

/** Place/address search APIs. Keeps one method per API (1:1). */
export class SearchClient {
  constructor(private readonly http: INaviHttpClient = inaviHttpClient) {}

  /** Unified search: finds POIs and addresses by name, building, category, address, phone, etc. */
  async searchPlaces(params: SearchPlacesParams): Promise<INaviSearchResponse> {
    return this.http.get<INaviSearchResponse>('/searches', { ...params });
  }

  /**
   * Multilingual unified search: returns results in the given language.
   *
   * The response is not a superset of unified search. It gains 10 `_ko` pairs but loses `type`,
   * `haengcode`, `address_haeng`, `externallink`, and the administrative breakdown fields of
   * `adm[]`. So Korean searches are not replaced by this one; calls are split by language.
   */
  async searchPlacesGlobal(params: SearchPlacesGlobalParams): Promise<INaviSearchResponse> {
    const { lang, ...rest } = params;
    return this.http.get<INaviSearchResponse>('/g-searches', { ...rest, lang });
  }

  /**
   * Nearby category search: finds POIs of a category within a center+radius or a rectangle.
   *
   * Unified search matches business names; this matches categories. "Convenience stores nearby"
   * would miss results with keyword search, since GS25 and CU have different names.
   */
  async searchNearbyCategory(
    params: SearchNearbyCategoryParams,
  ): Promise<INaviNearbyCategoryResponse> {
    return this.http.get<INaviNearbyCategoryResponse>('/nearby-category-searches', { ...params });
  }

  /**
   * Optimal position search: snaps coordinates to an entry/exit point matched to the real road
   * network.
   *
   * When search results lack `rpx`/`rpy`, passing display coordinates straight to routing causes
   * needless detours and U-turns; this is the proper fix. Response coordinates are **numbers, not
   * strings**.
   */
  async findOptimalPositions(
    params: FindOptimalPositionsParams,
  ): Promise<INaviOptimalPositionResponse> {
    return this.http.get<INaviOptimalPositionResponse>('/optimal-position-searches', { ...params });
  }
}

export const searchClient = new SearchClient();
