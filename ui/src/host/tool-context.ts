import type { LngLatLike } from '../map/inavi';
import { toNumber } from '../shared/payload';

/**
 * Remembers tool call arguments.
 *
 * The response (raw iNavi) does not say "under what conditions it searched". Drawing the search
 * radius or area on the map, and every re-call (area re-search, language, paging, options), needs
 * the request side. Two sources, both kept in main.ts:
 *
 * - `ui/notifications/tool-input` (`app.ontoolinput`), sent before the tool result.
 * - `toolInput` of the tool result, which the server echoes in `structuredContent` and `_meta`
 *   (`resolveToolInput` reads the former first).
 *
 * Not every host delivers the notification, or delivers it before the result, so the echo in the
 * result is the one that always arrives. It replaces the notification's arguments; an empty or
 * missing echo never erases them.
 */
export interface SearchArguments {
  query?: string;
  /**
   * Kind of search area. **This is the tool input name** (`bbox`, `radius`).
   *
   * Do not confuse with the API parameter `spopt` (0/1/2): the host gives the template the
   * **tool arguments** the model called with, so `spopt` never arrives here. The server maps it.
   */
  area?: 'bbox' | 'radius';
  language?: 'ko' | 'en' | 'ja' | 'zh';
  catecode?: string;
  sort?: 'recommended' | 'name' | 'distance';
  radius?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  reqcount?: number;
  /** Result offset to start from (0-based). Panel paging re-calls with only this changed. */
  startposition?: number;
  admcode?: string;
  /** Geocoding distance reference point and lot-number widening. Inherited when paging. */
  posX?: number;
  posY?: number;
  addrext?: '0' | '1' | '2';
  /** Route waypoints. The car route response does not mark waypoints, so read the request. */
  vias?: { x?: number; y?: number }[];
}

/** Waypoint pins are not in the response, so pull them from the request, like `toSearchArea`. */
export function getRequestedVias(): LngLatLike[] {
  const vias = getSearchArguments().vias;
  if (!Array.isArray(vias)) return [];

  return vias.reduce<LngLatLike[]>((out, via) => {
    const x = toNumber(via?.x);
    const y = toNumber(via?.y);
    if (x !== undefined && y !== undefined) out.push([x, y]);
    return out;
  }, []);
}

/** Search area to draw on the map. */
export type SearchArea =
  | { kind: 'circle'; center: LngLatLike; radiusKm: number }
  | { kind: 'polygon'; path: LngLatLike[] };

/**
 * **The arguments that produced the results currently shown.**
 *
 * Model-called arguments come in through the host (`setLastToolArguments`), and when the template
 * re-calls on its own they are swapped in (`noteTemplateSearch`). One set is kept because
 * **re-calls must chain**: after re-searching a new area, the next page must come from that area,
 * and changing language must keep the area and change only the language.
 * Holding only model-called arguments would erase what the template did each time.
 */
let activeArguments: Record<string, unknown> | undefined;

export function setLastToolArguments(args: Record<string, unknown> | undefined): void {
  activeArguments = args;
}

/** Makes template-called arguments the baseline. Called only on success (queries.ts). */
export function noteTemplateSearch(args: SearchArguments): void {
  activeArguments = { ...args } as Record<string, unknown>;
}

/**
 * Arguments the server echoed as `toolInput` in a tool result (`_meta` or `structuredContent`;
 * see `resolveToolInput`). Undefined when absent or empty, so a missing value never erases
 * arguments that came from the notification.
 */
export function readToolInput(
  meta: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  return nonEmptyArguments(meta?.toolInput);
}

/** An argument object with at least one key, or undefined. */
export function nonEmptyArguments(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return Object.keys(value).length > 0 ? (value as Record<string, unknown>) : undefined;
}

export function getSearchArguments(): SearchArguments {
  return (activeArguments ?? {}) as SearchArguments;
}

/**
 * Extracts the area to draw from search arguments.
 *
 * For rectangle search x1/y1 is top-left and x2/y2 bottom-right. Radius comes in meters, but the
 * SDK's Circle takes km.
 */
export function toSearchArea(args: SearchArguments): SearchArea | undefined {
  const x1 = toNumber(args.x1);
  const y1 = toNumber(args.y1);

  if (args.area === 'radius') {
    const radius = toNumber(args.radius);
    if (x1 === undefined || y1 === undefined || radius === undefined || radius <= 0) {
      return undefined;
    }
    return { kind: 'circle', center: [x1, y1], radiusKm: radius / 1000 };
  }

  if (args.area === 'bbox') {
    const x2 = toNumber(args.x2);
    const y2 = toNumber(args.y2);
    if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) {
      return undefined;
    }
    return { kind: 'polygon', path: rectanglePath(x1, y1, x2, y2) };
  }

  return undefined;
}

/** Builds a closed rectangle path from top-left and bottom-right points. */
export function rectanglePath(x1: number, y1: number, x2: number, y2: number): LngLatLike[] {
  return [
    [x1, y1],
    [x2, y1],
    [x2, y2],
    [x1, y2],
    [x1, y1],
  ];
}
