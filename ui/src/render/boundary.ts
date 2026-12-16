import { BOUNDARY_STYLE } from '../map/map-colors';
import type { InaviMap, InaviNamespace, LngLatLike } from '../map/inavi';
import type { RouteCoord, ToolPayload } from '../shared/payload';
import { featureList, type MapFeature } from './result';
import type { RenderResult } from './result';

/**
 * Administrative boundary rendering. (Based on example: shapes-polygon)
 *
 * One district comes as several polygons because of islands. Joining them would invent land, so
 * each is drawn separately.
 * `restore-coords.ts` restores coordinates before drawing, so only the body matters.
 */

export interface BoundaryRenderOptions {
  /** The tool's `query`: a district code or a full district name. */
  query?: string;
}

export function renderBoundary(
  inavi: InaviNamespace,
  map: InaviMap,
  payload: ToolPayload,
  options: BoundaryRenderOptions = {},
): RenderResult {
  const groups = payload.data?.polygondata ?? [];
  const coordinates: LngLatLike[] = [];
  const features: MapFeature[] = [];
  let polygonCount = 0;

  groups.forEach((group) => {
    const rings = (group.polygonlist ?? [])
      .map((entry) => toLngLatList(entry.polygon))
      .filter((ring) => ring.length > 0);
    if (rings.length === 0) return;

    rings.forEach((path) => {
      new inavi.maps.Polygon({ map, path, style: BOUNDARY_STYLE });
      coordinates.push(...path);
    });

    polygonCount += rings.length;
    features.push(toFeature(boundaryTitle(group.admincode, options.query), rings));
  });

  return {
    coordinates,
    // **No pins.** The fill is the result, and pins on top would hide the boundary.
    // So the index badge is not drawn as a pin shape either.
    listHtml: featureList(features, { marker: false }),
    summary: buildSummary(groups.length, features.length, polygonCount),
  };
}

function buildSummary(groupCount: number, drawnCount: number, polygonCount: number): string {
  if (drawnCount > 0) {
    return `행정구역 ${drawnCount}곳 · 폴리곤 ${polygonCount}개`;
  }
  // Distinguish boundaries that arrived with empty coordinates: neither the encoded copy in
  // `structuredContent` nor `_meta` reached the template.
  return groupCount > 0 ? '경계를 그릴 좌표가 없습니다.' : '표시할 행정구역 경계가 없습니다.';
}

function toLngLatList(polygon: RouteCoord[] | undefined): LngLatLike[] {
  return (polygon ?? []).map((coord) => [coord.x, coord.y] as LngLatLike);
}

/**
 * Row title. The response carries only `admincode`, no name, so a district asked for by name is
 * titled with that name. Asked for by code, the code stays.
 */
function boundaryTitle(admincode: string | undefined, query: string | undefined): string {
  const name = query?.trim();
  if (name && !/^\d+$/.test(name)) return name;
  return admincode ?? '(코드 없음)';
}

function toFeature(title: string, rings: LngLatLike[][]): MapFeature {
  const points = rings.reduce((total, ring) => total + ring.length, 0);

  return {
    position: boundsCenter(rings),
    title,
    chip: '행정구역',
    note: `폴리곤 ${rings.length}개 · 좌표 ${points}개`,
    showCoordinate: true,
  };
}

/** Center of the bounding box, not the vertex mean. The mean drifts toward detailed coastlines. */
function boundsCenter(rings: LngLatLike[][]): LngLatLike {
  const points = rings.flat();
  const lngs = points.map(([lng]) => lng);
  const lats = points.map(([, lat]) => lat);

  return [(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
}
