/**
 * Icons used on the map.
 *
 * **No emoji.** Their shape, size and color vary per OS (especially jarring on Windows), so next
 * to SDK controls they do not look like family. They are fixed as inline SVG with matched stroke
 * width, taking color via `currentColor` so CSS decides.
 *
 * Only paths are held as constants, so nothing is interpolated: safe to use in `innerHTML` as-is.
 */

export type IconName =
  | 'map-normal'
  | 'map-satellite'
  | 'map-hybrid'
  | 'map-terrain'
  | 'chevron-up'
  | 'chevron-down'
  | 'more'
  | 'moon'
  | 'sun'
  | 'expand'
  | 'compress'
  | 'refresh'
  | 'route'
  | 'filter'
  | 'chevron-left'
  | 'chevron-right';

const PATHS: Record<IconName, string> = {
  /*
   * The four map types.
   *
   * **Each type gets a drawing that fits it.** Stacked diamonds (layers) and filling chosen cells
   * of a 2x2 grid were both unreadable without memorizing the cell combinations.
   *
   * The rail button uses **the icon of the currently picked type**, so what is shown is clear
   * without opening the list. Drawn at 16px, so keep strokes to three or four.
   */
  // Normal: a folded paper map. Three alternately folded panels read as "map".
  'map-normal':
    '<path d="M3 6.6 9 4.1l6 2.5 6-2.5v13L15 19.6l-6-2.5-6 2.5Z"/>' +
    '<path d="M9 4.1v13M15 6.6v13"/>',
  // Aerial: a globe. Meridians and parallels say "photo seen from above".
  'map-satellite':
    '<circle cx="12" cy="12" r="8.4"/><path d="M3.6 12h16.8"/>' +
    '<ellipse cx="12" cy="12" rx="4.1" ry="8.4"/>',
  // Hybrid: roads over a globe. That is what this type does (photo + roads and place names).
  'map-hybrid':
    '<circle cx="12" cy="12" r="8.4"/>' +
    '<path d="M4.6 8.4c3 0 3 3.6 6 3.6s4-3.6 7-3.6"/>' +
    '<path d="M6.2 17.2c2.4 0 2.4-2.4 5-2.4s2.6 2.4 5 2.4"/>',
  // Terrain: a mountain ridge. A map that shows elevation.
  'map-terrain': '<path d="M2.4 18.6 8 9.2l3.3 5.3 2.9-3.9 7.4 8Z"/>' + '<path d="M6.4 12.9h3.2"/>',
  // Map actions: a cursor arrow read as "show location". Just make clear it is a menu.
  more:
    '<circle cx="12" cy="5" r="1.6" fill="currentColor" stroke="none"/>' +
    '<circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>' +
    '<circle cx="12" cy="19" r="1.6" fill="currentColor" stroke="none"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>',
  sun:
    '<circle cx="12" cy="12" r="4"/>' +
    '<path d="M12 2v2M12 20v2M4.2 4.2l1.5 1.5M18.3 18.3l1.5 1.5' +
    'M2 12h2M20 12h2M4.2 19.8l1.5-1.5M18.3 5.7l1.5-1.5"/>',
  expand:
    '<path d="M9 3H5a2 2 0 0 0-2 2v4M15 3h4a2 2 0 0 1 2 2v4M9 21H5a2 2 0 0 1-2-2v-4M15 21h4a2 2 0 0 0 2-2v-4"/>',
  compress:
    '<path d="M3 9h4a2 2 0 0 0 2-2V3M21 9h-4a2 2 0 0 1-2-2V3M3 15h4a2 2 0 0 1 2 2v4M21 15h-4a2 2 0 0 0-2 2v4"/>',
  refresh: '<path d="M20.5 12a8.5 8.5 0 1 1-2.5-6"/><path d="M20.5 3.5v5h-5"/>',
  route:
    '<circle cx="6" cy="18.5" r="2.5"/><circle cx="18" cy="5.5" r="2.5"/>' +
    '<path d="M8.5 18.5h5a3.5 3.5 0 0 0 0-7h-3a3.5 3.5 0 0 1 0-7h5"/>',
  filter: '<path d="M3.5 5h17l-6.5 7.5V20l-4 1.5v-9Z"/>',
  'chevron-left': '<path d="m14.5 5-7 7 7 7"/>',
  'chevron-right': '<path d="m9.5 5 7 7-7 7"/>',
  // List handle. Expanded = up to collapse, collapsed = down to expand.
  'chevron-up': '<path d="m5 14.5 7-7 7 7"/>',
  'chevron-down': '<path d="m5 9.5 7 7 7-7"/>',
};

export function icon(name: IconName): string {
  return (
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`
  );
}
