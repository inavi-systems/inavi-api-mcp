import type { InaviMap } from './inavi';
import { isDarkTheme } from './theme';

/**
 * Style URL per map type.
 *
 * The values are random strings that cannot be guessed. Copied verbatim from the
 * `get_map_example({ id: "dynamic-map-type" })` example. Do not make them up.
 *
 * The example's "hybrid terrain" has the same URL as "hybrid", so pressing it changed nothing.
 * The button looked unresponsive, so it was removed.
 *
 * `darkUrl` is **the counterpart used under the dark theme**. The SDK type list has no dark style,
 * so only the template went dark while the map stayed light. Night style is not a separate entry
 * in the type list: users pick among normal/aerial/hybrid/terrain, and the theme sets brightness.
 * Aerial, hybrid and terrain have no counterpart and stay the same in any theme (satellite imagery
 * has no light/dark notion to begin with).
 */
export interface MapStyleOption {
  id: string;
  label: string;
  url: string;
  /** Counterpart for the dark theme. If absent, `url` is used regardless of theme. */
  darkUrl?: string;
}

export const MAP_STYLES: MapStyleOption[] = [
  {
    id: 'normal',
    label: '일반',
    url: 'https://timbase.inavi.com/resources/web/inavi_5595128678a34daabf6dc772dad1e7e4.json',
    darkUrl: 'https://timbase.inavi.com/resources/inaviMap2601/web/custom/pastel_night.json',
  },
  {
    id: 'satellite',
    label: '항공',
    url: 'https://timbase.inavi.com/resources/web/type/S9f2K8mQ1r6Z4xB3nH7jL5pW2vR9dT3u.json',
  },
  {
    id: 'hybrid',
    label: '하이브리드',
    url: 'https://timbase.inavi.com/resources/web/type/H32sateghkqwlxptzyrjdbvmcdfinavi.json',
  },
  {
    id: 'dem',
    label: '지형',
    url: 'https://timbase.inavi.com/resources/web/type/inavi_DNK9f7D8k34lQ8sNfB2jM6xT5rH0uQ3y1bZ4.json',
  },
];

export const DEFAULT_MAP_STYLE_ID = 'normal';

export function findMapStyle(id: string): MapStyleOption | undefined {
  return MAP_STYLES.find((style) => style.id === id);
}

/**
 * Map type the user picked. The map is recreated when results arrive again (createMap in
 * render-host), so the choice is kept in a module variable and reapplied to the new map.
 */
let currentStyleId = DEFAULT_MAP_STYLE_ID;
let styleChosen = false;

export function getMapStyleId(): string {
  return currentStyleId;
}

/** Remembers the picked type. Does nothing for an unknown type. */
export function setMapStyleId(id: string): boolean {
  if (!findMapStyle(id)) return false;

  currentStyleId = id;
  styleChosen = true;
  return true;
}

/**
 * Applies the style the newly created map should have. Must be called **before renderers draw**.
 *
 * `setStyle` swaps the whole style and discards the sources and layers on top of it.
 * Called on an already drawn map, the SDK re-attaches shapes but markers and clusterers vanish
 * (and not immediately, but when zoom/pan redraws).
 * So when type or theme changes, recreate the map first, apply the style, then draw.
 */
export function applyStoredMapStyle(map: InaviMap): void {
  const url = storedStyleUrl();
  if (url) map.setStyle(url);
}

/**
 * Style URL to apply now, or `undefined` if there is nothing to apply.
 *
 * Under the light theme with nothing picked yet, leave it: no reason to call `setStyle` on the
 * default style again and trigger a style reload. The dark theme needs a style different from the
 * default, so it is applied even if nothing was picked.
 */
function storedStyleUrl(): string | undefined {
  const style = findMapStyle(currentStyleId);
  if (!style) return undefined;

  if (isDarkTheme() && style.darkUrl) return style.darkUrl;
  return styleChosen ? style.url : undefined;
}
