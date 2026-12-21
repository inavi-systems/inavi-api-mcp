import type { InaviMap, InaviNamespace } from '../map/inavi';
import type { AddressAdm, ToolPayload } from '../shared/payload';
import { readAdmList, toNumber } from '../shared/payload';
import { formatDistance } from '../shared/dom';
import { drawFeatures, featureList, featurePositions, type MapFeature } from './result';
import type { RenderResult } from './result';

export interface GeocodeRenderOptions {
  /** Number of the first candidate. A later page continues from the earlier ones. Defaults to 1. */
  firstNumber?: number;
}

/**
 * Geocoding result rendering. (Based on example: marker-basic)
 *
 * There may be several candidates, so each gets a marker. The same slots are filled so it **looks
 * the same** as search's address view: both point to one address (render/result.ts).
 */
export function renderGeocode(
  inavi: InaviNamespace,
  map: InaviMap,
  payload: ToolPayload,
  options: GeocodeRenderOptions = {},
): RenderResult {
  const features = readAdmList(payload.data)
    .map(toFeature)
    .filter((feature): feature is MapFeature => feature !== undefined);

  const { firstNumber } = options;
  drawFeatures(inavi, map, features, { firstNumber });

  const total = payload.data?.totalcount;
  const summary =
    features.length === 0
      ? '변환된 좌표가 없습니다.'
      : `좌표 후보 ${features.length}건` +
        (total !== undefined && total > features.length ? ` (전체 ${total}건 중)` : '');

  return {
    coordinates: featurePositions(features),
    listHtml: featureList(features, { firstNumber }),
    summary,
  };
}

function toFeature(adm: AddressAdm): MapFeature | undefined {
  const lng = toNumber(adm.posx);
  const lat = toNumber(adm.posy);
  if (lng === undefined || lat === undefined) return undefined;

  const road = adm.roadname ? [adm.roadname, adm.roadjibun].filter(Boolean).join(' ') : undefined;
  const lot = [adm.address, adm.jibun].filter(Boolean).join(' ') || undefined;

  return {
    position: [lng, lat],
    role: 'address',
    title: adm.buildname || road || lot || '(주소 없음)',
    chip: '주소',
    address: { road, lot },
    meta: [
      adm.postcode && `우 ${adm.postcode}`,
      adm.distance !== undefined && adm.distance > 0 ? formatDistance(adm.distance) : undefined,
    ],
    // Converting to coordinates is this tool's answer. Keep it visible in the list.
    showCoordinate: true,
  };
}
