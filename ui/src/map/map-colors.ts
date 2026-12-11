import { isDarkTheme } from './theme';

/**
 * **Collects all map colors in one place.**
 *
 * When each file held its own colors, the same meaning got different colors in different spots.
 * They live here to keep "same meaning, same color". **New map colors go here first.**
 *
 * ## Theme
 *
 * The map comes in light and night variants. Theme-dependent colors are `light`/`dark` pairs
 * picked by `themed()`. Things like pins, whose white rim shows on any background, have one value.
 */

/** A theme-dependent value. Light and night maps use different colors. */
export interface Themed<T> {
  light: T;
  dark: T;
}

export function themed<T>(pair: Themed<T>): T {
  return isDarkTheme() ? pair.dark : pair.light;
}

/**
 * Marker colors. They differ per role, but **there is one shape** (render/pin.ts).
 *
 * All are mid saturation and mid lightness, so they stand out on both light and night maps.
 * Start/waypoint/end follow the iNavi map scheme (red, orange, navy).
 */
export const PIN_COLORS = {
  /** Places from unified and nearby search */
  place: '#3F62E0',
  /** Addresses among search results, geocoding candidates */
  address: '#0E9488',
  start: '#E0402E',
  via: '#EE9A1F',
  end: '#2A4BB0',
  /** Entry/exit points */
  entry: '#8046D8',
  /** Reverse geocoding result */
  point: '#C13A7A',
} as const;

/**
 * **Colors for points referred to by number.** Each index cycles through a different color.
 *
 * For results with many points sharing one role, like the distance matrix, all pins were one color
 * with only numbers differing, so the map alone did not show which was which.
 * With distinct colors, a list row like "Pangyo Stn -> Seohyeon Stn" can be spotted on the map.
 *
 * There are ten, and **the eleventh wraps back to the first.** More would add colors that cannot be
 * told apart, and by then there are already more points than color can identify.
 *
 * All are mid lightness: the text inside a pin is **the pin's color** (render/pin.ts), so a pale
 * color would vanish on the white inner circle. Ordered so neighboring numbers differ widely.
 */
export const PIN_SERIES = [
  '#3F62E0', // blue
  '#E0402E', // red
  '#0E9488', // teal
  '#EE9A1F', // orange
  '#8046D8', // purple
  '#2F8F4E', // green
  '#C13A7A', // magenta
  '#0B6FA8', // dark blue
  '#8A6A3C', // brown
  '#5A6275', // slate gray
] as const;

/** Color for an index. Wraps back to the start past ten. */
export function seriesColor(index: number): string {
  return PIN_SERIES[index % PIN_SERIES.length] as string;
}

/**
 * Cluster bubbles by cluster size.
 *
 * `from` is **the count at which this tier starts**, `size` the full diameter including the halo.
 * Bigger clusters are larger and deep navy, smaller ones smaller and pale blue: the same family as
 * place pins, so they read as one group.
 */
export const CLUSTER_STEPS = [
  { from: 20, size: 104, color: '#1B3A96' },
  { from: 10, size: 92, color: '#2A4FC8' },
  { from: 5, size: 82, color: '#3F62E0' },
  { from: 2, size: 72, color: '#5C7DF0' },
  { from: 0, size: 64, color: '#7D99F4' },
] as const;

/**
 * Search area.
 *
 * **The requested area (radius circle/rectangle) and the view re-search area share a color.**
 * Coloring them apart, one red and one blue for the same "search range", felt off.
 *
 * `InaviShapeStyle` has no line width, so **the outline is fixed at 1px**. Fill color and opacity
 * are all there is, and too pale is nearly invisible, especially on the night map.
 */
export const SEARCH_AREA_STYLE: Themed<{
  fillOpacity: number;
  fillColor: string;
  fillOutlineColor: string;
}> = {
  light: { fillOpacity: 0.18, fillColor: '#3F62E0', fillOutlineColor: '#1E327F' },
  dark: { fillOpacity: 0.32, fillColor: '#6B8AF0', fillOutlineColor: '#C3D0FF' },
};

/**
 * Administrative district boundaries.
 *
 * **No greens**: they merge with the base map's parks and forests and vanish in cities (measured).
 * **Boundaries and search areas never appear together** (district lookups have no search area),
 * so they share the blue family, using one step deeper navy.
 */
export const BOUNDARY_STYLE = {
  fillOpacity: 0.32,
  fillColor: '#2A4FC8',
  fillOutlineColor: '#16296B',
} as const;

/**
 * Maps traffic colors **only when drawing**.
 *
 * The API's `traffic_color` values are near-fluorescent primaries (free flow `#00ff60`, slow
 * `#fff000`, congested `#fb3a76`) and look cartoonish on the map. Keep the meaning, lower the tone.
 * **Response values are untouched**: segment merging and info window `trafficLabel` read originals.
 */
export const TRAFFIC_TONE: Themed<Record<string, string>> = {
  light: {
    '#00ff60': '#15B35C', // free flow
    '#fff000': '#E8A800', // slow
    '#fb3a76': '#E8415C', // congested
    '#989898': '#8B929B', // no data
    '#d73a76': '#C25694', // single value for the whole walking route
  },
  dark: {
    '#00ff60': '#36A86B',
    '#fff000': '#D6A33C',
    '#fb3a76': '#D1544F',
    '#989898': '#8B929B',
    '#d73a76': '#B06A93',
  },
};

/** Used when the traffic color is unknown (equals free flow). */
export const TRAFFIC_FALLBACK: Themed<string> = { light: '#15B35C', dark: '#36A86B' };

/**
 * Outline laid under the route.
 *
 * On the light map a dark rim sharpens the line, but on the night map an ink-colored rim blends
 * into the background and the route looks thin. At night, flip to a light rim to lift the line.
 */
export const ROUTE_OUTLINE: Themed<string> = { light: '#1C2127', dark: '#EEF1F5' };

/** `#rrggbb` + opacity -> `rgba()`. Used when drawing on canvas. */
export function rgba(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 0xff}, ${(value >> 8) & 0xff}, ${value & 0xff}, ${alpha})`;
}
