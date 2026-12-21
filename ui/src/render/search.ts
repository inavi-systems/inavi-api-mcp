import type { InaviMap, InaviNamespace } from '../map/inavi';
import type { AddressAdm, SearchPoi, ToolPayload } from '../shared/payload';
import { readAdmList, toNumber } from '../shared/payload';
import { routePositionOf } from '../route-pick/map-picks';
import { formatDistance } from '../shared/dom';
import { drawFeatures, featureList, featurePositions, type MapFeature } from './result';
import type { RenderResult } from './result';

/**
 * Unified search result rendering. (Based on example: infowindow-clustered-markers)
 *
 * **Places (`poi`) and addresses (`adm`) are not mixed on one map.** They are different kinds of
 * results, and spatial conditions do not apply to `adm`, so mixing lets addresses hundreds of km
 * away drag the view off. One kind at a time; a switch is built only when both arrived
 * (`controls.ts`). The hidden kind remains as a count in the summary.
 *
 * This file does not build markers, info windows or list markup: it only maps the response to
 * `MapFeature`, and render/result.ts handles the rest under the same rules for all results.
 */

/** The two kinds unified search returns. Only **one kind at a time** goes on the map. */
export type SearchView = 'place' | 'address';

/** Count per kind. The caller uses this to decide whether to build the switch. */
export interface SearchCounts {
  place: number;
  address: number;
}

export interface SearchRenderOptions {
  /** Kind to put on the map. Defaults to places. */
  view?: SearchView;
  /** Number of the first result. A later page continues from the earlier ones. Defaults to 1. */
  firstNumber?: number;
}

/**
 * Picks which kind to show. If the picked kind is empty, falls over to the one that has results.
 */
export function resolveSearchView(
  counts: SearchCounts,
  wanted: SearchView | undefined,
): SearchView {
  if (wanted === 'address' && counts.address > 0) return 'address';
  if (wanted === 'place' && counts.place > 0) return 'place';
  return counts.place > 0 ? 'place' : 'address';
}

export function countSearchResults(payload: ToolPayload | undefined): SearchCounts {
  return {
    place: (payload?.data?.poi ?? []).length,
    address: readAdmList(payload?.data).length,
  };
}

export function renderSearch(
  inavi: InaviNamespace,
  map: InaviMap,
  payload: ToolPayload,
  options: SearchRenderOptions = {},
): RenderResult {
  const pois = payload.data?.poi ?? [];
  const adms = readAdmList(payload.data);
  const counts = { place: pois.length, address: adms.length };
  const view = resolveSearchView(counts, options.view);

  const features = (view === 'place' ? pois.map(poiFeature) : adms.map(admFeature)).filter(
    (feature): feature is MapFeature => feature !== undefined,
  );

  // Dozens of results, so they are clustered. render/cluster.ts owns the clustering rules.
  const { firstNumber } = options;
  drawFeatures(inavi, map, features, { cluster: true, firstNumber });

  return {
    coordinates: featurePositions(features),
    listHtml: featureList(features, { firstNumber }),
    summary: buildSummary(counts, view, payload.data ?? {}),
  };
}

/**
 * The one-line summary.
 *
 * The hidden kind's count is dropped here, **since the view switch already shows both sides**
 * (it exists only when both are present).
 *
 * The total uses **only the kind being viewed**. `totalcount` combines places and addresses, so
 * it was unclear what "116 total" counted; split with `poitotalcount`/`admtotalcount`.
 */
function buildSummary(counts: SearchCounts, view: SearchView, data: SearchTotals): string {
  if (counts.place === 0 && counts.address === 0) return '검색 결과가 없습니다.';

  const place = view === 'place';
  const shown = place ? counts.place : counts.address;
  const total = (place ? data.poitotalcount : data.admtotalcount) ?? data.totalcount;
  const label = place ? '장소' : '주소';

  return total !== undefined && total > shown
    ? `${label} ${shown}건 · 전체 ${total}건`
    : `${label} ${shown}건`;
}

/** Takes only the count fields used in the summary. */
interface SearchTotals {
  totalcount?: number;
  poitotalcount?: number;
  admtotalcount?: number;
}

function poiFeature(poi: SearchPoi): MapFeature | undefined {
  const lng = toNumber(poi.dpx);
  const lat = toNumber(poi.dpy);
  if (lng === undefined || lat === undefined) return undefined;

  return {
    position: [lng, lat],
    // Routing uses the **vehicle entrance coordinates** (map-picks.ts).
    routePosition: routePositionOf(poi) ?? [lng, lat],
    role: 'place',
    title: poi.name1 ?? '(이름 없음)',
    chip: poi.catename,
    address: { road: roadAddressOf(poi), lot: lotAddressOf(poi), detail: poi.detailaddress },
    tel: poi.tel,
    meta: [distanceText(poi.distance)],
    send: true,
  };
}

function admFeature(adm: AddressAdm): MapFeature | undefined {
  const lng = toNumber(adm.posx);
  const lat = toNumber(adm.posy);
  if (lng === undefined || lat === undefined) return undefined;

  return {
    position: [lng, lat],
    role: 'address',
    title: adm.buildname ?? adm.address ?? '(주소)',
    chip: '주소',
    address: { road: roadAddressOf(adm), lot: lotAddressOf(adm) },
    meta: [adm.postcode && `우 ${adm.postcode}`, distanceText(adm.distance)],
    send: true,
  };
}

/** One road-name address line. Empty if absent; info windows do not build the row at all. */
function roadAddressOf(item: SearchPoi | AddressAdm): string | undefined {
  return item.roadname ? [item.roadname, item.roadjibun].filter(Boolean).join(' ') : undefined;
}

/**
 * One lot-number address line. `address` goes down to the neighborhood, `jibun` is the lot number.
 */
function lotAddressOf(item: SearchPoi | AddressAdm): string | undefined {
  return [item.address, item.jibun].filter(Boolean).join(' ') || undefined;
}

function distanceText(distance: number | undefined): string {
  return distance !== undefined && distance > 0 ? formatDistance(distance) : '';
}
