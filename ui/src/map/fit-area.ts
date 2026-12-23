import type { FitPadding, LngLatLike } from './inavi';
import type { SearchArea } from '../host/tool-context';

/**
 * If a search area was requested, fit to that area rather than to the results.
 *
 * Radius/area apply only to `poi`, so asking for 500m can still bring addresses
 * hundreds of km away. Fitting to results would zoom out to the whole country for that one point.
 * Results outside the area are not removed.
 */
export function fitTarget(coordinates: LngLatLike[], area: SearchArea | undefined): LngLatLike[] {
  if (!area) return coordinates;

  const corners = area.kind === 'circle' ? circleCorners(area.center, area.radiusKm) : area.path;
  return corners.length > 0 ? corners : coordinates;
}

/** One degree of latitude is about 111km everywhere. Longitude narrows as latitude rises. */
const KM_PER_DEGREE_LAT = 111;

/** Rectangle circumscribing the circle. `fitCoordinates` takes only points, not a circle. */
function circleCorners(center: LngLatLike, radiusKm: number): LngLatLike[] {
  const [lng, lat] = center;
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || !(radiusKm > 0)) return [];

  const dLat = radiusKm / KM_PER_DEGREE_LAT;
  // Higher latitude means a shorter degree of longitude. Uncorrected, east-west is too narrow.
  const shrink = Math.cos((lat * Math.PI) / 180);
  const dLng = shrink > 0.01 ? dLat / shrink : dLat;

  return [
    [lng - dLng, lat - dLat],
    [lng + dLng, lat - dLat],
    [lng + dLng, lat + dLat],
    [lng - dLng, lat + dLat],
  ];
}

/** Padding around results so pins do not touch the screen edge. */
export const FIT_PADDING = 70;

/** Gap from the panel's right edge to the results, so pins do not overlap the panel border. */
const PANEL_GAP = 24;

/** Width that must remain for results after avoiding the panel. If narrower, do not avoid it. */
const MIN_FIT_WIDTH = 160;

/**
 * Fits while avoiding the expanded result panel.
 *
 * The panel covers the left of the map top to bottom, so fitting to the whole map **leaves results
 * on the left hidden under the panel from the start**. Treat the panel's right
 * edge as the map's left edge and center the results in the remaining space. If that space is too
 * narrow the SDK cannot fit, so leave it: partly hidden results beat jumping somewhere odd.
 *
 * @param panelRight Panel's right edge measured from the map's left edge. Omit if collapsed.
 * @param covered What the host's own bars cover above and below (covered-area.ts).
 */
export function fitPadding(
  mapWidth: number,
  panelRight: number | undefined,
  covered: { top: number; bottom: number } = { top: 0, bottom: 0 },
): FitPadding {
  const plain =
    covered.top === 0 && covered.bottom === 0
      ? FIT_PADDING
      : {
          top: FIT_PADDING + covered.top,
          bottom: FIT_PADDING + covered.bottom,
          left: FIT_PADDING,
          right: FIT_PADDING,
        };
  if (panelRight === undefined || panelRight <= 0) return plain;

  const left = Math.max(FIT_PADDING, panelRight + PANEL_GAP);
  if (mapWidth - left - FIT_PADDING < MIN_FIT_WIDTH) return plain;

  return {
    top: FIT_PADDING + covered.top,
    bottom: FIT_PADDING + covered.bottom,
    left,
    right: FIT_PADDING,
  };
}
