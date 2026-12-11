import { app } from './app-instance';
import type { InaviBounds } from '../map/inavi';
import { noteTemplateSearch, type SearchArguments } from './tool-context';
import type { SearchTool, ToolPayload } from '../shared/payload';
import { readToolBody } from './tool-result';
import { restoreCoords } from './restore-coords';
import {
  CLICKED_POINT,
  SEARCH_AREA,
  toolErrorText,
  userErrorText,
  type ErrorPlace,
} from './error-text';

/**
 * Lookups the template makes on its own. All call server tools via `app.callServerTool`: search
 * re-calls (`runSearch`), route/option re-calls (`runRoute`, `runOptionTool`), and the clicked
 * point's address (`reverseGeocodeAt`). They bypass the model, so they stay out of the
 * conversation, and the app key stays on the server.
 *
 * **The path that called iNavi REST directly from the browser was removed**.
 * Do not reopen it.
 */

/** Route tools re-callable with options changed. Car and walking options differ: two tools. */
export type RouteTool = 'find_route' | 'find_walking_route';
const REVERSE_TOOL = 'reverse_geocode';

/** How many to fetch per call. Kept small since it is for map pins. Also page size (pager.ts). */
export const DEFAULT_REQCOUNT = 30;

/**
 * The count actually returned when the arguments lack `reqcount`. This is the page size.
 *
 * Nearby category search and geocoding do not fill in a count in the template: the first page the
 * model called came with the **tool default**, so later pages must match for `21–40` to follow.
 * If the server schema default changes, change this too.
 */
export function defaultReqcount(tool: SearchTool): number {
  return TOOL_DEFAULT_REQCOUNT[tool];
}

const TOOL_DEFAULT_REQCOUNT: Record<SearchTool, number> = {
  search_places: DEFAULT_REQCOUNT,
  search_nearby_category: 20,
  // A list for choosing candidates; 20 items was too long.
  geocode_address: 5,
};

/**
 * Template -> server tool. **The one and only path for re-running a search.**
 *
 * Area re-search, language change and paging all go through here, because all three do the same
 * thing: **inherit the original search's conditions and swap one or two fields.** Dropping
 * conditions would return different results for the same place.
 *
 * Only successful arguments become the baseline via `noteTemplateSearch`. On failure the previous
 * results stay, so the baseline must stay too.
 */
export async function runSearch(
  args: SearchArguments,
  tool: SearchTool = 'search_places',
): Promise<ToolPayload> {
  const sent = TO_ARGUMENTS[tool](args);
  const result = await app.callServerTool({ name: tool, arguments: sent });

  if (result.isError) {
    throw new Error(toolErrorText(result, SEARCH_AREA));
  }
  const payload = assertSuccessful(readToolBody(result) as ToolPayload | undefined, SEARCH_AREA);
  noteTemplateSearch(args);
  return payload;
}

/**
 * Passes the current map view as the search area. The tool's `area: "bbox"` takes x1/y1 as
 * **top-left** and x2/y2 as **bottom-right** (northwest -> southeast, measured).
 *
 * When the area changes, **paging resets to the start**: result 21 elsewhere is no continuation.
 */
export async function searchInBounds(
  args: SearchArguments,
  bounds: InaviBounds,
): Promise<ToolPayload> {
  return runSearch({
    ...args,
    area: 'bbox',
    x1: bounds.west,
    y1: bounds.north,
    x2: bounds.east,
    y2: bounds.south,
    startposition: undefined,
  });
}

/** Each tool has its own argument scheme, so each has its own mapper. */
const TO_ARGUMENTS: Record<SearchTool, (args: SearchArguments) => Record<string, unknown>> = {
  search_places: (args) => toToolArguments(args),
  search_nearby_category: (args) => toNearbyArguments(args),
  geocode_address: (args) => toGeocodeArguments(args),
};

/**
 * Geocoding arguments. Like nearby category search, **inherits what the model sent as-is** and
 * only moves the page. No count is filled in either: the first page came with the tool default (5).
 */
function toGeocodeArguments(args: SearchArguments): Record<string, unknown> {
  return {
    query: args.query,
    reqcount: args.reqcount,
    startposition: args.startposition,
    posX: args.posX,
    posY: args.posY,
    addrext: args.addrext,
    admcode: args.admcode,
    showMap: false,
  };
}

/**
 * Nearby category search arguments. **Inherits what the model sent as-is**: only the page moves,
 * so area, category and sort stay. The unified search mapper (`toToolArguments`) would add fields
 * this tool lacks, like `query`/`language`, and set count 30, misaligning with page one (20).
 */
function toNearbyArguments(args: SearchArguments): Record<string, unknown> {
  return {
    catecode: args.catecode,
    area: args.area,
    x1: args.x1,
    y1: args.y1,
    ...(args.area === 'bbox' ? { x2: args.x2, y2: args.y2 } : { radius: args.radius }),
    sort: args.sort,
    reqcount: args.reqcount,
    startposition: args.startposition,
    showMap: false,
  };
}

/**
 * Maps search arguments to tool arguments.
 *
 * **Only coordinate fields matching the area are sent.** Sending `radius` with `area="bbox"`, or
 * x2/y2 with `area="radius"`, makes it unclear from the arguments what was searched. x1/y1 stays
 * even when no area is set: there it is the distance reference point.
 */
function toToolArguments(args: SearchArguments): Record<string, unknown> {
  const base = {
    query: args.query,
    language: args.language,
    catecode: args.catecode,
    admcode: args.admcode,
    sort: args.sort,
    reqcount: args.reqcount ?? DEFAULT_REQCOUNT,
    startposition: args.startposition,
    x1: args.x1,
    y1: args.y1,
    // The template draws it itself. Do not open another map in the conversation.
    showMap: false,
  };

  if (args.area === 'bbox') {
    return { ...base, area: 'bbox', x2: args.x2, y2: args.y2 };
  }
  if (args.area === 'radius') {
    return { ...base, area: 'radius', radius: args.radius };
  }
  return base;
}

/**
 * Template -> server tool. **Re-calls a route (car/walking) with only options changed.**
 *
 * Same idea as search's `runSearch`: inherit the original call's arguments and swap **just one
 * option**. Start, end and waypoints stay; changing those is a new question for "to conversation".
 *
 * **`places` (which place each point is) comes back, because it rides in the arguments**:
 * the `startPlace`/`endPlace` the model originally sent are inside the arguments.
 */
export async function runRoute(
  args: Record<string, unknown>,
  tool: RouteTool = 'find_route',
): Promise<ToolPayload> {
  const result = await app.callServerTool({
    name: tool,
    // The template draws it itself. Do not open another map in the conversation.
    arguments: { ...args, showMap: false },
  });

  if (result.isError) {
    throw new Error(toolErrorText(result));
  }
  const payload = assertSuccessful(readToolBody(result) as ToolPayload | undefined, SEARCH_AREA);

  /*
   * **Restore the coordinates.** Route coordinates leave the body to lighten the conversation
   * (`split-coords.ts`). Host-pushed results are restored in `handleToolResult`, but
   * template-called results skip that path, so without this **"no route coordinates" shows.**
   * Template calls read `_meta.routeCoords`, which hosts keep for them.
   */
  return restoreCoords(payload, result._meta) ?? payload;
}

/** Tools re-called with one option changed that do not split coordinates out of the body. */
export type OptionTool = 'find_entry_points' | 'get_distance_matrix';

/**
 * Template -> server tool. **Re-calls entry points with a new `type`, or the distance matrix
 * with new `traffic`.**
 *
 * Same idea as route (`runRoute`): inherit the original arguments and swap one option. These tools
 * do not split coordinate arrays out of the body, so nothing to restore. Place names
 * (`startPlace`...) are inside the arguments and carry over as-is.
 */
export async function runOptionTool(
  tool: OptionTool,
  args: Record<string, unknown>,
): Promise<ToolPayload> {
  const result = await app.callServerTool({
    name: tool,
    arguments: { ...args, showMap: false },
  });

  if (result.isError) {
    throw new Error(toolErrorText(result));
  }
  return assertSuccessful(readToolBody(result) as ToolPayload | undefined, SEARCH_AREA);
}

/**
 * Template -> server tool. Gets the address of a clicked map point (a spot picked for a route).
 */
export async function reverseGeocodeAt(lng: number, lat: number): Promise<ToolPayload> {
  const result = await app.callServerTool({
    name: REVERSE_TOOL,
    arguments: { posX: lng, posY: lat, showMap: false },
  });

  if (result.isError) {
    throw new Error(toolErrorText(result, CLICKED_POINT));
  }
  return assertSuccessful(readToolBody(result) as ToolPayload | undefined, CLICKED_POINT);
}

/**
 * iNavi returns auth failures and bad requests with **HTTP 200** too.
 * Always check `header.isSuccessful` in the body.
 *
 * `error-text.ts` picks the wording: `100 result not found` is **an answer that nothing exists**,
 * not a breakage, so labeling it "error" would make users think something broke.
 */
function assertSuccessful(payload: ToolPayload | undefined, place: ErrorPlace): ToolPayload {
  if (!payload) {
    throw new Error('응답 본문을 읽지 못했습니다.');
  }
  const header = payload.header;
  if (header && header.isSuccessful === false) {
    throw new Error(userErrorText(header.resultCode, place));
  }
  return payload;
}
