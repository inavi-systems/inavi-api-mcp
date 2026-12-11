/**
 * Resource URI of the single map view shared by tools that use the map.
 *
 * Envelope normalization makes every top-level body key `data`, so the template decides what to
 * draw from `kind` in the result (`structuredContent`, else `_meta`). No separate resource per tool
 * is needed.
 */
export const MAP_UI_URI = 'ui://inavi-maps/map.html';
