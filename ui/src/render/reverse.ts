import type { InaviMap, InaviNamespace, LngLatLike } from '../map/inavi';
import type { LocationAdm, ToolPayload } from '../shared/payload';
import { describeLocation, readLocationAdm, toNumber } from '../shared/payload';
import { formatPosition } from '../route-pick/map-picks';
import { drawFeatures, statList, type MapFeature } from './result';
import type { RenderResult } from './result';

/**
 * Reverse geocoding result rendering. (Based on example: marker-basic)
 *
 * Places a marker on one point. Unlike geocoding, there are not several candidates but **one
 * spot** (`data.adm` is an object). The response coordinates (`posx`/`posy`) are **the matched
 * address point**, not the requested ones, so they differ slightly.
 *
 * The list is a metric run that breaks one point down **by field**. The tool answers "where is
 * this?", so there are no items to list.
 */
export function renderReverse(
  inavi: InaviNamespace,
  map: InaviMap,
  payload: ToolPayload,
): RenderResult {
  const adm = readLocationAdm(payload.data);
  const lng = toNumber(adm?.posx);
  const lat = toNumber(adm?.posy);

  if (!adm || lng === undefined || lat === undefined) {
    return { coordinates: [], listHtml: '', summary: '이 좌표의 주소를 찾지 못했습니다.' };
  }

  const position: LngLatLike = [lng, lat];
  drawFeatures(inavi, map, [toFeature(adm, position)]);

  return {
    coordinates: [position],
    listHtml: statList(statRows(adm, position)),
    summary: describeLocation(adm) || '주소를 찾았습니다.',
  };
}

function toFeature(adm: LocationAdm, position: LngLatLike): MapFeature {
  const building = adm.bldname?.trim();

  return {
    position,
    role: 'point',
    // A lone point, so an index means nothing. Use a pin without text.
    label: '',
    title: describeLocation(adm) || '(주소 없음)',
    // **It is the nearest building name, not a business name.** Flagged with a chip so it is not
    // asserted.
    chip: building ? '가까운 건물' : '좌표 조회',
    address: { road: roadOf(adm), lot: lotOf(adm) },
    meta: [adm.postcode && `우 ${adm.postcode}`],
    showCoordinate: true,
  };
}

function statRows(adm: LocationAdm, position: LngLatLike): [string, string][] {
  const rows: [string, string][] = [];
  const building = adm.bldname?.trim();
  const road = roadOf(adm);
  const lot = lotOf(adm);

  if (building) rows.push(['가까운 건물', building]);
  if (road) rows.push(['도로명', road]);
  if (lot) rows.push(['지번', lot]);
  if (adm.postcode) rows.push(['우편번호', adm.postcode]);
  rows.push(['좌표', formatPosition(position)]);

  return rows;
}

function roadOf(adm: LocationAdm): string | undefined {
  return [adm.roadname, adm.roadjibun].filter(Boolean).join(' ') || undefined;
}

function lotOf(adm: LocationAdm): string | undefined {
  return [adm.address, adm.jibun].filter(Boolean).join(' ') || undefined;
}
