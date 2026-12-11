import type { InaviMap, InaviNamespace, InaviOverlay } from './inavi';
import type { SearchArea } from '../host/tool-context';
import { SEARCH_AREA_STYLE, themed } from './map-colors';

/**
 * Draws the search area/radius on the map (based on examples: shapes-circle, shapes-polygon).
 * Circle or rectangle, it is the same "search range", so there is one color (map-colors.ts).
 */
export function drawSearchArea(
  inavi: InaviNamespace,
  map: InaviMap,
  area: SearchArea,
): InaviOverlay {
  const style = themed(SEARCH_AREA_STYLE);

  if (area.kind === 'circle') {
    return new inavi.maps.Circle({
      map,
      position: area.center,
      radius: area.radiusKm,
      style,
    });
  }

  return new inavi.maps.Polygon({ map, path: area.path, style });
}
