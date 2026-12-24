import type { FitPadding, InaviBounds, LngLatLike } from './inavi';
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

/** The position nearest to the middle of the view, or `undefined` if any is already inside it. */
export function nearestOutside(
  positions: LngLatLike[],
  { west, south, east, north }: InaviBounds,
): LngLatLike | undefined {
  if (positions.some(([x, y]) => x >= west && x <= east && y >= south && y <= north)) {
    return undefined;
  }

  const lat = (south + north) / 2;
  const shrink = Math.cos((lat * Math.PI) / 180);
  const distance = ([x, y]: LngLatLike): number =>
    Math.hypot((x - (west + east) / 2) * shrink, y - lat);
  return [...positions].sort((a, b) => distance(a) - distance(b))[0];
}

/** The part of the view left between what covers the map above and below, in pixels. */
export function boundsBetween(
  bounds: InaviBounds,
  mapHeight: number,
  covered: { top: number; bottom: number },
): InaviBounds {
  const degreesPerPixel = (bounds.north - bounds.south) / mapHeight;
  return {
    ...bounds,
    north: bounds.north - covered.top * degreesPerPixel,
    south: bounds.south + covered.bottom * degreesPerPixel,
  };
}

/** Padding around results so pins do not touch the screen edge. */
export const FIT_PADDING = 70;

/** Gap from the panel's right edge to the results, so pins do not overlap the panel border. */
const PANEL_GAP = 24;

/** Width that must remain for results after avoiding the panel. If narrower, do not avoid it. */
const MIN_FIT_WIDTH = 160;

/** Room for a pin (36px) between the panel above and the point it marks. */
const PIN_CLEARANCE = 40;

/** Room for the logo and scale at the bottom. */
const LOGO_CLEARANCE = 28;

/** Height that must remain for results below a panel lying across the map. */
const MIN_FIT_HEIGHT = 100;

/**
 * Fits below a panel that lies across the top of the map, as on narrow frames.
 *
 * @param panelBottom Panel's bottom edge measured from the map's top edge.
 * @param coveredBottom What the host's own bar covers below (covered-area.ts).
 * @returns `undefined` if too little height is left there.
 */
export function fitPaddingBelow(
  mapHeight: number,
  panelBottom: number,
  coveredBottom: number,
): FitPadding | undefined {
  const top = panelBottom + PIN_CLEARANCE;
  const bottom = coveredBottom + LOGO_CLEARANCE;
  if (mapHeight - top - bottom < MIN_FIT_HEIGHT) return undefined;
  return { top, bottom, left: FIT_PADDING, right: FIT_PADDING };
}

/**
 * Center that puts `position` `offset` pixels below the middle of the map once zoomed by
 * `zoomChange`. `latSpan` is the latitude the map shows now over `mapHeight` pixels.
 */
export function centerAbove(
  [lng, lat]: LngLatLike,
  offset: number,
  view: { latSpan: number; mapHeight: number; zoomChange: number },
): LngLatLike {
  const degreesPerPixel = view.latSpan / view.mapHeight / 2 ** view.zoomChange;
  return [lng, lat + offset * degreesPerPixel];
}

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
