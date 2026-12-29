import type { FitPadding, InaviBounds, InaviMap, InaviNamespace, LngLatLike } from './map/inavi';
import { loadInaviSdk } from './map/inavi-loader';
import {
  detectKind,
  isCarRoute,
  readWaypointPlaces,
  searchToolOf,
  shouldShowMap,
  type PayloadKind,
  type SearchTool,
  type ToolPayload,
  type WaypointPlaces,
} from './shared/payload';
import { requireElement, escapeHtml } from './shared/dom';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { readToolBody } from './host/tool-result';
import { currentCoveredArea } from './host/covered-area';
import { resolveMapMeta } from './host/map-meta';
import { restoreCoords } from './host/restore-coords';
import {
  countSearchResults,
  renderSearch,
  resolveSearchView,
  type SearchView,
} from './render/search';
import { renderGeocode } from './render/geocode';
import { renderRoute } from './render/route';
import { renderReverse } from './render/reverse';
import { renderBoundary } from './render/boundary';
import { renderEntryPoints } from './render/entry-points';
import { renderOptimize } from './render/optimize';
import { renderMatrix } from './render/matrix';
import type { RenderResult } from './render/result';
import { mountResultFilters } from './panel/controls';
import { markActiveMode, mountMapRail, type RailSelect } from './rail/map-rail';
import {
  leftArea,
  mountResearchButton,
  type ResearchButton,
  type ResearchState,
} from './rail/research-button';
import {
  focusZoom,
  linkMarkersToList,
  resetMarkerLinks,
  type MarkerLinkOptions,
} from './panel/marker-link';
import { applyStoredMapStyle } from './map/map-style';
import { onEffectiveThemeChange } from './map/theme';
import { forwardTaps } from './map/touch';
import { icon } from './shared/icons';
import { drawSearchArea } from './map/overlays';
import {
  boundsBetween,
  centerAbove,
  fitPadding,
  fitPaddingBelow,
  fitTarget,
  nearestOutside,
} from './map/fit-area';
import {
  getRequestedVias,
  getSearchArguments,
  noteTemplateSearch,
  rectanglePath,
  toSearchArea,
  type SearchArea,
  type SearchArguments,
} from './host/tool-context';
import {
  defaultReqcount,
  reverseGeocodeAt,
  runOptionTool,
  runRoute,
  runSearch,
  searchInBounds,
  type OptionTool,
  type RouteTool,
} from './host/queries';
import { pageTotal, renderPager, type PagerSpec } from './panel/pager';
import { entryPointSelects, type EntryPointArguments } from './rail/entry-options';
import { matrixOptionSelects, type MatrixArguments } from './rail/matrix-options';
import {
  routeOptionSelects,
  walkingOptionSelects,
  type RouteArguments,
  type WalkingArguments,
} from './rail/route-options';
import { displayText, userErrorText } from './host/error-text';
import { attachSendButtons } from './host/conversation';
import { attachDetailToggles } from './panel/result-detail';
import { notifyResize } from './host/display-mode';
import { buildSearchReport, reportToModel } from './host/model-context';
import { ALL_CATEGORIES, filterPoiByCategory, listPoiCategories } from './panel/poi-filter';
import { startRoutePicker, type RoutePicker } from './route-pick/route-picker';
import type { MapPick } from './route-pick/map-picks';
import { sendToConversation } from './host/conversation';
import { PIN_COLORS, rgba } from './map/map-colors';

const DEFAULT_CENTER: LngLatLike = [127.110749, 37.402158]; // Pangyo
const DEFAULT_ZOOM = 13;
const FIT_DURATION = 300;

let inaviSdk: InaviNamespace | undefined;
let sendButtonsAttached = false;
let panelToggleAttached = false;

/** Whether the result list is expanded. Keeps the user's choice even when results change. */
let listOpen = true;

/**
 * Whether step 2 (narrow results) is expanded. Starts collapsed so the first view is one summary
 * line.
 */
let filtersOpen = false;

/** Kept so the same result can be redrawn as-is when the map type changes. */
let lastRender: { payload: ToolPayload; options: RenderOptions } | undefined;

/**
 * Category filter. Also holds **which result it was applied to**.
 *
 * Redrawing after a map type change passes the same result object, so the filter stays; a new
 * search result is a different object, so it clears by itself. No resets needed all over.
 */
let categoryFilter = ALL_CATEGORIES;
let filteredPayload: ToolPayload | undefined;

/** Kind of result on the map. Cleared together with the category filter. */
let searchView: SearchView = 'place';

/**
 * Modes that use map clicks. Currently only route building (reduced from three).
 *
 * All modes use `map.on('click')`, so they are mutually exclusive. If another mode appears, add it
 * next to the handle and call `syncMode()`.
 */
type MapMode = 'none' | 'route';

let activeRoutePicker: RoutePicker | undefined;
/**
 * "Search this area again" at the bottom center of the map. Replaced each time the map is
 * recreated.
 */
let researchButton: ResearchButton | undefined;
/** The map on screen, if it shows the places of a view re-search in its kept view. */
let keptMap: InaviMap | undefined;
/** The last row tap under a kept view: where the map was before it, and where it went. */
let rowTap: { from: KeptView; to: Camera; landed: boolean } | undefined;
let pickListenerAttached = false;

type Renderer = (inavi: InaviNamespace, map: InaviMap, payload: ToolPayload) => RenderResult;

/** Renderer per result kind. Being `Record<PayloadKind, …>`, the type catches a missing kind. */
const RENDERERS: Record<PayloadKind, Renderer> = {
  search: (inavi, map, payload) =>
    renderSearch(inavi, map, payload, { view: searchView, firstNumber: firstResultNumber() }),
  geocode: (inavi, map, payload) =>
    renderGeocode(inavi, map, payload, { firstNumber: firstResultNumber() }),
  reverse: renderReverse,
  route: (inavi, map, payload) =>
    renderRoute(inavi, map, payload, {
      vias: getRequestedVias(),
      // Which place each point is. Not in the response; comes from the tool input as `places`.
      places: lastRender?.options.places,
    }),
  boundary: (inavi, map, payload) =>
    renderBoundary(inavi, map, payload, { query: getSearchArguments().query }),
  'entry-points': renderEntryPoints,
  optimize: (inavi, map, payload) =>
    renderOptimize(inavi, map, payload, { places: lastRender?.options.places }),
  matrix: (inavi, map, payload) =>
    renderMatrix(inavi, map, payload, { places: lastRender?.options.places }),
};

/**
 * Number of the first row on this page. Page 3 at 10 per page reads 21-30, not 1-10 again; the
 * same offset the pager shows (`pagerSpec`).
 */
function firstResultNumber(): number {
  return (getSearchArguments().startposition ?? 0) + 1;
}

/**
 * Results that are metric runs rather than lists. `optimize` is excluded since its order must show.
 */
const STAT_LIST_KINDS = new Set<PayloadKind>(['route', 'reverse', 'matrix']);

interface RenderOptions {
  /**
   * Which renderer to draw with. With the unified envelope every body's top-level key is `data`,
   * so the response alone cannot tell. Host-provided results carry `kind` (`resolveMapMeta`);
   * results the template fetched itself are given directly by the caller.
   */
  kind?: PayloadKind;
  /**
   * Search area to draw on the map as well.
   *
   * **Not drawn when the view itself was searched again**: the area is the current view, so a blue
   * fill would just cover the whole map. It is still used **to fit the view**,
   * so the value is passed and only `drawArea` is turned off.
   */
  area?: SearchArea;
  /** Whether to paint the area on the map. Painted by default. */
  drawArea?: boolean;
  /**
   * **Which search tool** produced this place list. Paging re-calls that tool.
   *
   * Area re-search and language are offered only for `search_places` (`areaSearchBlockReason`).
   * Nearby category search requires an area so it cannot change, and has no language input: paging
   * only.
   *
   * Results the template ran itself carry no `kind` here, so the caller passes it directly.
   */
  searchTool?: SearchTool;
  /**
   * Whether the result came from a **car route**. Kept apart since options differ from walking
   * (car: search criteria and vehicle type; walking: `mode` and `option`).
   *
   * `kind` sends both to one renderer (`route`), so this reads the original `kind` the server
   * sent (`isCarRoute`).
   */
  carRoute?: boolean;
  /**
   * Which places the route's start, waypoints and end are. Present only for route results.
   *
   * The route API returns only coordinates, so the response cannot say. The model wrote these in
   * the tool input.
   */
  places?: WaypointPlaces;
  /**
   * View to keep instead of fitting to the places. Present only when the user searched the view
   * again, and inherited by its pages and redraws (`latestView`): the area is the view itself, so
   * fitting it with padding would zoom out.
   */
  view?: KeptView;
}

interface Camera {
  center: LngLatLike;
  zoom: number;
}

interface KeptView extends Camera {
  /** Where the re-search button stood. Omit to start from this view. */
  research?: ResearchState;
}

/**
 * A tool result with display turned off. Leaves only a trace without drawing a map.
 *
 * The key is never calling the SDK. Loading it for intermediate lookups only burns network, and on
 * hosts whose CSP blocks it a 15-second timeout error appears too.
 */
export function collapseView(): void {
  setMapHint();
  document.documentElement.classList.add('collapsed');
  document.body.classList.add('collapsed');
  requireElement('collapsed-note').hidden = false;
}

function expandView(): void {
  document.documentElement.classList.remove('collapsed');
  document.body.classList.remove('collapsed');
  requireElement('collapsed-note').hidden = true;
}

/** Draws a tool result sent by the host. */
export async function renderInto(
  payload: ToolPayload | undefined,
  meta: Record<string, unknown> | undefined,
): Promise<void> {
  expandView();
  // The response lacks "under what conditions it searched". Extract the area from the request
  // arguments and draw it too.
  await renderResult(payload, {
    kind: detectKind(meta),
    area: toSearchArea(getSearchArguments()),
    searchTool: searchToolOf(meta),
    carRoute: isCarRoute(meta),
    places: readWaypointPlaces(meta),
  });
}

/**
 * Handles a tool result the host pushed (initial render or remount).
 *
 * Map data is read from `structuredContent` first, then `_meta` (`resolveMapMeta`); the body
 * falls back to the text content (`readToolBody`). A `showMap: false` result collapses the view.
 */
export async function handleToolResult(result: CallToolResult): Promise<void> {
  const payload = readToolBody(result) as ToolPayload | undefined;
  const meta = resolveMapMeta(payload, result._meta);

  if (!shouldShowMap(meta)) {
    collapseView();
    return;
  }
  // Coordinates are split out of the body; put them back before drawing.
  await renderInto(restoreCoords(payload, meta), meta);
}

/**
 * @param reveal The pins changed under a kept view, so make sure at least one is in it.
 */
async function renderResult(
  payload: ToolPayload | undefined,
  options: RenderOptions = {},
  reveal = false,
) {
  const kind = options.kind;

  if (!payload) {
    setStatus('표시할 결과가 없습니다.', 'empty');
    return;
  }
  if (!kind) {
    // `kind` is missing from the result, or unknown.
    setStatus('이 결과는 지도로 표시할 수 없습니다.', 'empty');
    return;
  }
  if (payload.header && payload.header.isSuccessful === false) {
    // The raw text carries English action hints for the model. Pick the on-screen text separately
    // (error-text.ts).
    reportProblem(userErrorText(payload.header.resultCode));
    return;
  }

  // New results clear any category filter. Redrawing the same result keeps it.
  if (filteredPayload !== payload) {
    filteredPayload = payload;
    categoryFilter = ALL_CATEGORIES;
    searchView = 'place';
  }
  stopMapMode();

  lastRender = { payload, options };

  try {
    // Do not cover a map already shown. Covering it would blank the whole view during the redraw.
    setBusy('지도를 불러오는 중...');
    inaviSdk ??= await loadInaviSdk();
    const inavi = inaviSdk;

    // Pins register as they are created. Clear first so the last view's pins do not mix in.
    resetMarkerLinks();

    const { view } = options;
    const map = createMap(inavi, view);
    // The style must be applied before drawing (see the applyStoredMapStyle comment in
    // map-style.ts).
    applyStoredMapStyle(map);

    // Narrowing categories must not change counts, so count from the original.
    const searchCounts = countSearchResults(payload);
    const shownView = resolveSearchView(searchCounts, searchView);

    /*
     * **The search area is not used in address view.**
     *
     * Spatial conditions (radius/rectangle) apply only to `poi`, not `adm`. Asking for
     * 500m around Pangyo still returns Gimhae addresses; drawing that area and fitting to it leaves
     * **the addresses being viewed off screen.** In address view, drop the area and fit to results.
     */
    const areaApplies = !(kind === 'search' && shownView === 'address');
    const area = areaApplies ? options.area : undefined;

    if (area && options.drawArea !== false) drawSearchArea(inavi, map, area);

    // The category filter applies only when drawing. The original stays in lastRender.
    const shown = filterPoiByCategory(payload, categoryFilter) ?? payload;

    const result = RENDERERS[kind](inavi, map, shown);

    // (1)(3) Controls that belong to the map go on the rail. Rebuilt each time to grab the new map.
    // **One panel holds only route building and one or two picker rows**: with more, the window
    // covered the map. Area re-search only makes sense for unified search
    // (`areaSearchBlockReason`).
    const canSearchArea = areaSearchBlockReason() === undefined;
    // Route building works **for any place list**: nearby category search is the same list.
    // Geocoding pages too, but its results are address candidates, so route building is not
    // offered.
    const isPlaceList =
      options.searchTool === 'search_places' || options.searchTool === 'search_nearby_category';

    mountMapRail(requireElement('map-host'), {
      // **Each tool has its own job.** The template's part is **re-calling that tool with options
      // changed**; calling another tool means building a sentence for the conversation, like route
      // building. There is no building a route from a route result, so it is not offered there.
      onRoutePick: isPlaceList ? () => startRouteMode(inavi, map) : undefined,
      onStyleChange: rerenderCurrent,
      activeMode: currentMode(),
      // **Picker rows depend on the result kind.** Unified search: language; car route: criteria
      // and vehicle.
      selects: railSelects(canSearchArea, kind, options),
    });

    // "Search this area again" sits **at the bottom center of the map, not on the rail**.
    // Moving the map and searching again should feel like one motion. Shown
    // only after moving (research-button.ts).
    researchButton?.destroy();
    researchButton = canSearchArea
      ? mountResearchButton(requireElement('map-host'), map, {
          onClick: () => void runAreaSearch(map),
          from: areaApplies ? view?.research : undefined,
        })
      : undefined;

    // Step 2, narrowing results, belongs to the results. Placed below the sidebar summary line.
    const hasFilters = mountResultFilters(requireElement('filter-host'), {
      resultViews:
        kind === 'search'
          ? { selected: shownView, counts: searchCounts, onChange: applySearchView }
          : undefined,
      // Categories filter on the POI's `catename`. **Address view has nothing to filter**, so none
      // is built.
      categories:
        kind === 'search' && shownView === 'place'
          ? {
              options: listPoiCategories(payload),
              selected: categoryFilter,
              onChange: applyCategoryFilter,
            }
          : undefined,
    });

    fillPanel(result.summary, result.listHtml, STAT_LIST_KINDS.has(kind), {
      // Pins and list pair up by **creation order**. Coordinates stack in the same order
      // (marker-link.ts).
      positions: result.coordinates,
      focusOnMap: (position) => {
        // Centering alone cannot single out a pin (focusZoom in marker-link.ts).
        const zoom = focusZoom(map.getZoom());
        const center = clearOfPanel(map, position, zoom);
        const from = latestView(true);
        map.flyTo(center, { zoom, duration: 450 });
        if (map === keptMap && from) noteRowTap(map, from, { center, zoom });
      },
      revealList: openList,
      foldList: closeList,
    });
    renderPager(requireElement('pager'), pagerSpec(payload, options, shownView));
    applyFilterState(hasFilters);

    // Fit **after** filling the panel. The expanded panel's width must be measured to avoid it.
    // A kept view holds the places found in it. Addresses can be anywhere, so go to those.
    const fit = view && areaApplies ? [] : fitTarget(result.coordinates, area);
    if (fit.length > 0) {
      map.fitCoordinates(fit, { duration: FIT_DURATION, padding: panelAwarePadding() });
    }
    keptMap = view && fit.length === 0 ? map : undefined;
    if (reveal || !keptMap) rowTap = undefined;
    if (keptMap && reveal) revealNearest(keptMap, result.coordinates);
    clearStatus();
    setMapHint();
  } catch (error) {
    reportProblem(displayText(error));
  }
}

/** When the host could not accept the sentence. The raw text is not included. */
const SEND_FAILED_TEXT = '대화로 보내지 못했습니다. 다시 시도해주세요.';

/**
 * Reports the failure **without removing the map being viewed.**
 *
 * `.status` is `inset: 0`, covering the map's place. Showing it when an area re-search got `100
 * result not found` made a perfectly fine map vanish, leaving only the error text. No results is
 * not an error but **an answer that the area has none**, so keep the
 * previous results and notify only in the bottom strip. Cover the view only when there is no map
 * yet.
 */
function reportProblem(message: string): void {
  if (document.getElementById('map')) {
    setMapHint(message, 'warn');
    return;
  }
  setStatus(message, 'error');
}

/**
 * When the map type changes, redraw the same result from scratch.
 *
 * Calling only `setStyle` on a drawn map makes markers vanish. Recreating the map, applying the
 * style first and then redrawing on top is the only safe order.
 */
function rerenderCurrent(): void {
  redraw(false);
}

function redraw(reveal: boolean): void {
  if (!lastRender) return;
  const view = latestView(reveal);
  // The same pins again: stay, and a later page can still go back from here.
  if (!reveal && rowTap && keptMap) {
    rowTap = isAtRowTap(keptMap) ? { ...rowTap, to: cameraOf(keptMap), landed: true } : undefined;
  }
  void renderResult(lastRender.payload, { ...lastRender.options, view }, reveal);
}

/**
 * The kept view as the user has it now. While addresses are shown the map is elsewhere, so it is
 * the view the places were last seen in.
 *
 * @param leaveRow Other pins are coming. The close-up a row tap made shows none of them, so go
 *   back to the view before it, unless the user has moved the map since.
 */
function latestView(leaveRow = false): KeptView | undefined {
  const view = lastRender?.options.view;
  if (!view || !keptMap) return view;
  if (leaveRow && rowTap && isAtRowTap(keptMap)) return rowTap.from;
  return { ...cameraOf(keptMap), research: researchButton?.state() };
}

function cameraOf(map: InaviMap): Camera {
  const { lng, lat } = map.getCenter();
  return { center: [lng, lat], zoom: map.getZoom() };
}

function noteRowTap(map: InaviMap, from: KeptView, to: Camera): void {
  const tap = { from, to, landed: false };
  rowTap = tap;
  const land = (): void => {
    tap.landed = true;
    map.off('moveend', land);
  };
  map.on('moveend', land);
}

/** Still on the way to the tapped row, or exactly where that ended. */
function isAtRowTap(map: InaviMap): boolean {
  if (!rowTap) return false;
  if (!rowTap.landed) return true;
  const { center, zoom } = cameraOf(map);
  const { to } = rowTap;
  return (
    Math.abs(zoom - to.zoom) < 1e-3 &&
    Math.abs(center[0] - to.center[0]) < 1e-6 &&
    Math.abs(center[1] - to.center[1]) < 1e-6
  );
}

/**
 * Other pins under a kept view can all lie outside it once the user has moved on, or beneath a
 * list that lies across the map. Then go to the nearest one, without zooming.
 */
function revealNearest(map: InaviMap, positions: LngLatLike[]): void {
  const nearest = nearestOutside(positions, clearBounds(map));
  if (!nearest) return;
  map.flyTo(clearOfPanel(map, nearest, map.getZoom()), { duration: FIT_DURATION });
}

/**
 * A theme change also changes the map style: the dark theme uses the night style (map-style.ts).
 * Calling only `setStyle` on a drawn map makes markers vanish, so **recreate the map first**,
 * apply the style and redraw on top. Same path as changing the map type.
 *
 * Host-reported theme changes (`auto`) take the same path.
 */
onEffectiveThemeChange(rerenderCurrent);

/**
 * Category filter without a round trip.
 *
 * Calls neither the server nor the model. It only redraws received results with the picked
 * category.
 */
function applyCategoryFilter(category: string): void {
  categoryFilter = category;
  redraw(true);

  const shown = filterPoiByCategory(lastRender?.payload, category);
  void tellModel(
    category === ALL_CATEGORIES ? '분류 필터를 풀었다' : `분류를 "${category}"로 좁혔다`,
    shown,
  );
}

/**
 * Like the category filter, redraws only received results. Calls neither the server nor the model.
 */
function applySearchView(view: SearchView): void {
  searchView = view;
  redraw(true);
}

/**
 * Tells only the model what the template did on its own (model-context.ts).
 *
 * On hosts that do not accept it, notify just once. Showing it every time would be nagging.
 */
let modelContextUnavailable = false;

async function tellModel(action: string, payload: ToolPayload | undefined): Promise<void> {
  if (modelContextUnavailable) return;

  const delivered = await reportToModel(buildSearchReport(action, payload));
  if (delivered) return;

  modelContextUnavailable = true;
  setMapHint('지도에서 한 조회를 대화에 반영하지 못했습니다. 필요하면 "대화로"를 쓰세요.', 'warn');
}

/**
 * Route building mode: pick start and end and hand them to the conversation.
 *
 * Two places to pick from: list items (using entrance coordinates) and any point on the map.
 * The model reads the finished sentence and calls `find_route` (route-picker.ts).
 */
function startRouteMode(inavi: InaviNamespace, map: InaviMap): void {
  if (currentMode() === 'route') {
    stopMapMode();
    return;
  }

  stopMapMode();
  // The list must be expanded to show that picking from it is possible too.
  openList();

  clearPickMarks();

  activeRoutePicker = startRoutePicker(inavi, map, {
    lookup: reverseGeocodeAt,
    // Show "cancel" throughout picking. A way out must be visible when entered by mistake.
    onStatus: (message, tone) => {
      setMapHint(message, tone, [{ label: '취소', onClick: stopMapMode }]);
    },
    onStep: (step) => {
      document.body.classList.toggle('route-step-end', step === 'end');
      // Tag colors match the map pins, previewing that "set as start" will become the red S pin.
      paintPick(document.body, step);
    },
    // **Not sent yet.** Both pins stay on the map, and it is handed over after asking here.
    onReady: (prompt, start, end) => {
      // **Written on separate lines.** On one line, two long names pushed "ask for this route?"
      // to wrap at an awkward spot. The picks go above, the question below.
      setMapHint(`${start.name} → ${end.name}\n이대로 경로를 물어볼까요?`, 'info', [
        { label: '경로 묻기', onClick: () => sendRoutePrompt(prompt), primary: true },
        {
          label: '다시 고르기',
          onClick: () => {
            // Also clear the start/end marks left in the list. Left there, the picks look
            // like they still stand.
            clearPickMarks();
            activeRoutePicker?.reset();
          },
        },
        { label: '취소', onClick: stopMapMode },
      ]);
    },
  });
  syncMode();
}

/** Confirmed. Clears the pick marks and hands the sentence to the conversation. */
function sendRoutePrompt(prompt: string): void {
  activeRoutePicker?.cancel();
  activeRoutePicker = undefined;
  // Leaving the marks makes it look as if the mode is still running.
  clearPickMarks();
  syncMode();
  setMapHint('경로 요청을 대화로 넘겼습니다.');
  // Appending the raw text gives the user nothing to act on.
  sendToConversation(prompt).catch(() => {
    reportProblem(SEND_FAILED_TEXT);
  });
}

/**
 * The currently active mode.
 *
 * **Derived from the handle, with no separate variable.** A separate one would linger after the
 * mode ended on its own and the screen would lie: the button stayed pressed after route building
 * finished.
 */
function currentMode(): MapMode {
  return activeRoutePicker ? 'route' : 'none';
}

function stopMapMode(): void {
  clearPickMarks();
  activeRoutePicker?.cancel();
  activeRoutePicker = undefined;
  syncMode();
  setMapHint();
}

/**
 * Reflects the active mode on screen. **Always call after releasing or taking the handle.**
 *
 * Controls are rebuilt only when results are redrawn, but modes change in between.
 * Without this call the previous button stays pressed.
 */
function syncMode(): void {
  const mode = currentMode();
  markActiveMode(mode);
  // Hide the pill button while a mode runs, so it does not overlap the hint strip (styles.css).
  document.body.classList.toggle('map-mode-on', mode !== 'none');
  document.body.classList.toggle('route-mode', mode === 'route');
  if (mode !== 'route') document.body.classList.remove('route-step-end');
}

/** Expands the result list if collapsed. */
function openList(): void {
  if (listOpen) return;
  listOpen = true;
  applyListState();
}

/** Collapses the result list if expanded. */
function closeList(): void {
  if (!listOpen) return;
  listOpen = false;
  applyListState();
}

/**
 * Why area re-search is unavailable, or `undefined` if it is available.
 *
 * Area re-search **re-calls `search_places` with the same conditions and only the area changed**
 * (`searchInBounds` in queries.ts). So the only criterion is **whether the current results came
 * from that tool**, judged by the `kind` the server sent (`searchToolOf`).
 *
 * Deciding by renderer kind would open it for nearby category search; deciding by whether the
 * tool arguments have `query` would open `get_admin_boundary` (both actually misfired). Field names
 * mean different things per tool.
 *
 * **The decision is made here only.** Whether to build the button and the check right before
 * calling (`requireAreaSearch`) use the same answer.
 */
export function areaSearchBlockReason(): string | undefined {
  return lastRender?.options.searchTool === 'search_places'
    ? undefined
    : '장소를 검색한 결과에서만 쓸 수 있습니다';
}

/** When entered while blocked. Notifies only in the bottom strip without covering the map. */
function requireAreaSearch(what: string): boolean {
  const blocked = areaSearchBlockReason();
  if (!blocked) return true;

  setMapHint(`${what} — ${blocked}`, 'warn');
  return false;
}

/**
 * Clicking a list item picks it as start/end. **Reacts only in route building mode.**
 *
 * The list is redrawn each time, so instead of attaching per item one listener on the list
 * delegates (same as the "to conversation" button). Item coordinates are in `data-pick-*`.
 */
function attachPickListener(): void {
  if (pickListenerAttached) return;

  requireElement('result-list').addEventListener('click', (event) => {
    if (!activeRoutePicker) return;

    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    // The "to conversation" and "details" buttons do their own jobs regardless of mode.
    if (target.closest('[data-send], [data-detail]')) return;

    const item = target.closest<HTMLElement>('[data-pick-lng]');
    // Clicking an already picked row again would make a route to the same spot.
    if (!item || item.classList.contains('is-picked')) return;

    const pick = readPick(item);
    if (!pick) return;

    const slot = activeRoutePicker.add(pick);
    if (slot) markPicked(item, slot);
  });
  pickListenerAttached = true;
}

/**
 * Leaves a mark on the picked row. With only the tag text changing, it was hard to notice what was
 * picked or that the step advanced.
 */
function markPicked(item: HTMLElement, slot: 'start' | 'end'): void {
  paintPick(item, slot);
  item.dataset.pickedAs = slot === 'start' ? '출발지' : '도착지';
  item.classList.add('is-picked');
}

/**
 * Passes the slot color as a CSS variable. **Colors are written only in map-colors.ts**.
 */
function paintPick(element: HTMLElement, slot: 'start' | 'end'): void {
  const color = slot === 'start' ? PIN_COLORS.start : PIN_COLORS.end;
  element.style.setProperty('--pick-color', color);
  element.style.setProperty('--pick-tint', rgba(color, 0.16));
}

/** Clears previous marks when a mode is turned on or off, since the list itself stays. */
function clearPickMarks(): void {
  for (const item of document.querySelectorAll<HTMLElement>('.result-item.is-picked')) {
    item.classList.remove('is-picked');
    delete item.dataset.pickedAs;
    item.style.removeProperty('--pick-color');
    item.style.removeProperty('--pick-tint');
  }
}

function readPick(item: HTMLElement | null): MapPick | undefined {
  const lng = Number(item?.dataset.pickLng);
  const lat = Number(item?.dataset.pickLat);
  if (!item || !Number.isFinite(lng) || !Number.isFinite(lat)) return undefined;

  // The pin position and the routing position can differ (a POI has separate display/entrance
  // coordinates).
  const pinLng = Number(item.dataset.pinLng);
  const pinLat = Number(item.dataset.pinLat);
  const pinPosition: LngLatLike | undefined =
    Number.isFinite(pinLng) && Number.isFinite(pinLat) ? [pinLng, pinLat] : undefined;

  return { name: item.dataset.pickName ?? '선택한 지점', position: [lng, lat], pinPosition };
}

/**
 * Shows that something is pending.
 *
 * Covers the view only when there is no map yet. If one is shown, notify in the bottom strip and
 * **keep the map visible.** An area re-query makes one server round trip; covering the map
 * meanwhile makes the whole view seem to vanish and return as soon as drawing ends.
 */
function setBusy(message: string): void {
  if (document.getElementById('map')) {
    setMapHint(message);
    return;
  }
  setStatus(message, 'loading');
}

/** Tone of the hint strip. `warn` reports something that cannot be done or is empty. */
type MapHintTone = 'info' | 'warn';

/**
 * Buttons on the hint strip.
 *
 * The strip is meant for reading only. But **picking on the map should finish beside the map**:
 * after a wrong pick in route building, reopening the rail to turn the mode off is a long way
 * round.
 */
interface MapHintAction {
  label: string;
  onClick: () => void;
  /** The recommended one. Give only one. */
  primary?: boolean;
}

/**
 * Shows a hint over the map in the bottom strip. Call with no arguments to clear it.
 *
 * **Use this instead of `setStatus` when a map is already shown.** `.status` is `inset: 0` and
 * opaque, shown instead of the map: it covers the map and eats clicks too.
 *
 * **There are two tones**: `info` is "in progress / do this", `warn` is "cannot / empty".
 * CSS tokens set the colors (`--hint-*`). Over the map it must read by text and color alone, so
 * always pass `warn` when reporting something that cannot be done.
 */
function setMapHint(
  message?: string,
  tone: MapHintTone = 'info',
  actions: MapHintAction[] = [],
): void {
  const hint = ensureMapHintElement();
  if (message === undefined) {
    hint.hidden = true;
    return;
  }

  hint.textContent = message;
  hint.dataset.tone = tone;
  hint.hidden = false;

  if (actions.length === 0) return;

  // **Only the buttons get `pointer-events: auto`** (styles.css). If the whole strip took clicks,
  // the map below would go dead.
  const bar = document.createElement('div');
  bar.className = 'map-hint-actions';
  for (const action of actions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'map-hint-button';
    if (action.primary) button.classList.add('is-primary');
    button.textContent = action.label;
    button.addEventListener('click', action.onClick);
    bar.append(button);
  }
  hint.append(bar);
}

/** Redrawing the map empties map-host (createMap), so recreate it if missing. */
function ensureMapHintElement(): HTMLElement {
  const existing = document.getElementById('map-hint');
  if (existing) return existing;

  const hint = document.createElement('div');
  hint.id = 'map-hint';
  hint.className = 'map-hint';
  hint.hidden = true;
  requireElement('map-host').appendChild(hint);
  return hint;
}

/**
 * On the host's **teardown request** (`ui/resource-teardown`).
 *
 * The spec makes it a Host MUST, but handling it is optional for us. The map SDK holds a WebGL
 * context and workers, so on close we empty the container to release them. Stop any drawing in
 * progress.
 *
 * Even if new results arrive after emptying, `createMap` rebuilds the container and it comes back.
 */
export function teardownView(): void {
  stopMapMode();
  researchButton?.destroy();
  researchButton = undefined;

  const host = document.getElementById('map-host');
  if (host) host.innerHTML = '';

  document.body.classList.remove('has-result');
  lastRender = undefined;
  keptMap = undefined;
  filteredPayload = undefined;
  categoryFilter = ALL_CATEGORIES;
}

/**
 * When a tool is called. The result has not arrived yet.
 *
 * This indicator is what **makes visible what a cancel clears.** Without it, old results stay up
 * while the tool runs, and a cancel has nothing to remove.
 */
export function handleToolInput(): void {
  if (document.getElementById('map')) setMapHint('새 결과를 기다리는 중...');
}

/**
 * When a tool run is cancelled.
 *
 * Without handling this, "...in progress" **stays forever.** The user stopped midway, so no
 * result comes and nobody else will clear the progress indicator we showed.
 */
export function handleToolCancelled(): void {
  stopMapMode();

  if (document.getElementById('map')) {
    setMapHint('도구 실행이 취소되었습니다.');
    return;
  }
  setStatus('도구 실행이 취소되었습니다.', 'empty');
}

/**
 * Step 2: template -> server tool.
 *
 * Re-runs the search in the current view area. It bypasses the model, so nothing stays in the
 * conversation. What was done is told only to the model via `tellModel`; otherwise the model
 * answers from old results.
 */
async function runAreaSearch(
  map: InaviMap,
  label = '현재 지도에서 재검색',
  override?: SearchArguments,
): Promise<void> {
  if (!requireAreaSearch(label)) return;

  const args = override ?? getSearchArguments();
  const query = args.query;
  const bounds = map.getBounds();
  const kept = map === keptMap;

  setBusy(`${label} 중...`);

  try {
    // **Inherit the original search's conditions and change only the area.** Dropping category,
    // language or sort would return different results for the same place.
    const payload = await searchInBounds(args, bounds);
    // **The view stays as it is.** Fitting the area with padding around it zooms out on every
    // press. Read only now, as the user can go on moving the map while waiting, or redraw it.
    const now = kept && keptMap ? keptMap : map;
    const view: KeptView = {
      ...cameraOf(now),
      research: leftArea(bounds, now) ? { base: bounds, shown: true } : undefined,
    };
    const options: RenderOptions = {
      area: {
        kind: 'polygon',
        path: rectanglePath(bounds.west, bounds.north, bounds.east, bounds.south),
      },
      // **Not painted.** The area is the current view, so a blue fill would just cover the whole
      // map.
      drawArea: false,
      view,
      kind: 'search',
      // This is also a `search_places` result. It must allow changing the area again afterwards.
      searchTool: 'search_places',
    };
    // While waiting, a page or category of the old result can have moved the map back to it.
    await renderResult(payload, options, true);
    void tellModel(`"${query}"로 ${label}을(를) 했다`, payload);
  } catch (error) {
    // No results (100) also lands here. Keep the previous results and notify only in the strip.
    reportProblem(displayText(error));
  }
}

/**
 * Values for paging. Built **only for unified search results**: other tools have no pages.
 *
 * The total uses the kind being viewed (`poitotalcount`, `admtotalcount`). Counting the combined
 * `totalcount` would show more pages than exist on a places-only view.
 */
function pagerSpec(
  payload: ToolPayload,
  options: RenderOptions,
  view: SearchView,
): PagerSpec | undefined {
  const tool = options.searchTool;
  if (!tool) return undefined;

  const total = pageTotal(payload.data, view, tool);
  if (total === undefined) return undefined;

  const args = getSearchArguments();
  const count = args.reqcount ?? defaultReqcount(tool);

  return {
    start: args.startposition ?? 0,
    count,
    total,
    onMove: (start) => {
      // The summary line states which page was reached. Labeling a step back as "next page"
      // would misstate what is being viewed.
      const label = start > (args.startposition ?? 0) ? '다음 쪽' : '이전 쪽';
      void rerunSearch({ ...args, startposition: start || undefined }, label, tool);
    },
  };
}

/**
 * Picker rows for the rail. **The tool that produced the result decides.**
 *
 * Unified search: language; car route: criteria and vehicle type; walking route: travel mode and
 * criteria; entry points: type; distance matrix: traffic. Results with nothing to change get no
 * row: a cell with nothing to pick is only discovered by clicking it.
 */
function railSelects(
  canSearchArea: boolean,
  kind: PayloadKind,
  options: RenderOptions,
): RailSelect[] | undefined {
  if (canSearchArea) return [languageSelect()];

  if (kind === 'entry-points') {
    return entryPointSelects(getSearchArguments() as EntryPointArguments, (next) => {
      void runOptionToolWith('find_entry_points', next, options, '진입 지점 종류');
    });
  }

  if (kind === 'matrix') {
    return matrixOptionSelects(getSearchArguments() as MatrixArguments, (next) => {
      void runOptionToolWith('get_distance_matrix', next, options, '교통 반영');
    });
  }

  if (kind !== 'route') return undefined;

  // Car and walking share a renderer but differ in options; split by the original value the server
  // wrote.
  const args = getSearchArguments() as Record<string, unknown>;
  if (options.carRoute) {
    return routeOptionSelects(args as RouteArguments, (next) => {
      void runRouteWith(next, options, 'find_route');
    });
  }
  return walkingOptionSelects(args as WalkingArguments, (next) => {
    void runRouteWith(next, options, 'find_walking_route');
  });
}

/** Swaps options and **re-calls the same route.** Place names (`places`) are inherited as-is. */
async function runRouteWith(
  next: Record<string, unknown>,
  options: RenderOptions,
  tool: RouteTool,
): Promise<void> {
  setBusy('경로를 다시 찾는 중...');

  try {
    const payload = await runRoute(next, tool);
    noteTemplateSearch(next as SearchArguments);
    await renderResult(payload, { ...options, kind: 'route' });
    void tellModel('지도에서 경로 옵션을 바꿔 다시 찾았다', payload);
  } catch (error) {
    reportProblem(displayText(error));
  }
}

/**
 * Swaps one option and **re-calls the same tool** (entry point type, distance matrix traffic).
 * The renderer and place names (`places`) are reused from the previous result.
 */
async function runOptionToolWith(
  tool: OptionTool,
  next: Record<string, unknown>,
  options: RenderOptions,
  what: string,
): Promise<void> {
  setBusy(`${what} 적용 중...`);

  try {
    const payload = await runOptionTool(tool, next);
    noteTemplateSearch(next as SearchArguments);
    await renderResult(payload, options);
    void tellModel(`지도에서 ${what}을(를) 바꿔 다시 찾았다`, payload);
  } catch (error) {
    reportProblem(displayText(error));
  }
}

/**
 * Picker row for the result language.
 *
 * For anything but `ko` the server calls the multilingual API instead (search.tool.ts). Korean and
 * multilingual results come from different sources, so the same query may return a different set
 * of places, not just translated names. The page position is kept as is.
 */
function languageSelect(): RailSelect {
  const args = getSearchArguments();

  return {
    label: '언어',
    value: args.language ?? 'ko',
    choices: [
      { value: 'ko', label: '한국어' },
      { value: 'en', label: 'English' },
      { value: 'ja', label: '日本語' },
      { value: 'zh', label: '中文' },
    ],
    onChange: (language) => {
      void rerunSearch({ ...args, language: language as SearchArguments['language'] }, '언어 변경');
    },
  };
}

/**
 * Swaps page or language and **re-calls the same search.**
 *
 * Shares one path with area re-search (`runAreaSearch`); only what gets swapped differs.
 * The search area is re-extracted from the arguments, so paging after an area change still draws
 * that area.
 */
async function rerunSearch(
  next: SearchArguments,
  label: string,
  tool: SearchTool = 'search_places',
): Promise<void> {
  setBusy(`${label} 적용 중...`);
  const inView = lastRender?.options.view !== undefined;

  try {
    const payload = await runSearch(next, tool);
    const options: RenderOptions = {
      // Geocoding has its own renderer. Pick the renderer from the tool.
      kind: tool === 'geocode_address' ? 'geocode' : 'search',
      area: toSearchArea(getSearchArguments()),
      // **Whether to paint follows the previous result.** After searching the view, the area was
      // the view and unpainted, yet paging revived the blue fill. Only conditions
      // carry over.
      drawArea: lastRender?.options.drawArea,
      // The same goes for the view, unless a result from elsewhere came in while waiting.
      view: inView ? latestView(true) : undefined,
      // A result from the same tool. It must allow paging again afterwards.
      searchTool: tool,
    };
    await renderResult(payload, options, true);
    void tellModel(`${label}으로 검색을 다시 했다`, payload);
  } catch (error) {
    reportProblem(displayText(error));
  }
}

/**
 * Inserts the summary line and list into the panel.
 *
 * **The summary states only what the result says**: "30 places / 460 total". Adding how the
 * result was obtained wraps to two lines in the narrow panel and pushes the counts out.
 */
function fillPanel(
  summary: string,
  listHtml: string,
  statList: boolean,
  link?: MarkerLinkOptions,
): void {
  requireElement('summary').textContent = summary;

  const list = requireElement<HTMLUListElement>('result-list');
  list.innerHTML = listHtml;
  list.classList.toggle('stat-list', statList);

  attachDetailToggles(list);

  // The list is redrawn each time but the element itself stays. The delegated listener is attached
  // once.
  if (!sendButtonsAttached) {
    attachSendButtons(list, () => {
      reportProblem(SEND_FAILED_TEXT);
    });
    sendButtonsAttached = true;
  }

  document.body.classList.add('has-result');
  // Items can be counted only after the list is inserted. Linked only when it matches the pin
  // count.
  linkMarkersToList(list, link);
  attachPanelToggle();
  attachPickListener();
  applyListState();
}

/**
 * Attaches listeners once to the two handles in the panel header (expand/collapse list, narrow
 * results).
 *
 * The host gives every server the same area, so collapsing the list leaves one
 * summary line and gives the width back to the map.
 */
function attachPanelToggle(): void {
  if (panelToggleAttached) return;

  requireElement('panel-toggle').addEventListener('click', () => {
    listOpen = !listOpen;
    applyListState();
  });

  const filterToggle = requireElement('filter-toggle');
  // Insert the icon once. A funnel alone means "narrow results" (icons.ts).
  filterToggle.innerHTML = icon('filter');
  filterToggle.setAttribute('aria-label', '결과 좁히기');
  filterToggle.addEventListener('click', () => {
    filtersOpen = !filtersOpen;
    applyFilterState(true);
  });

  panelToggleAttached = true;
}

/**
 * Opens/closes the step 2 "narrow results" cell.
 *
 * With nothing to pick, even the handle is hidden: opening an empty cell on every click would be a
 * lie. The expanded state (`filtersOpen`) persists across results, same rule as the list.
 */
function applyFilterState(hasFilters: boolean): void {
  const toggle = requireElement('filter-toggle');
  toggle.hidden = !hasFilters;

  const open = hasFilters && filtersOpen;
  document.body.classList.toggle('filters-collapsed', !open);
  toggle.classList.toggle('is-active', open);
  toggle.setAttribute('aria-expanded', String(open));

  // The map's usable width changed. The canvas does not re-measure itself.
  notifyResize();
}

/**
 * Measures how far the expanded panel covers the map's left side and avoids it (`fitPadding` in
 * fit-area.ts).
 */
function panelAwarePadding(): FitPadding {
  const mapRect = requireElement('map').getBoundingClientRect();
  const covered = currentCoveredArea();
  if (!listOpen) return fitPadding(mapRect.width, undefined, covered);

  const panelRect = requireElement('panel').getBoundingClientRect();
  if (liesAcross(panelRect, mapRect)) {
    const below = fitPaddingBelow(mapRect.height, panelRect.bottom - mapRect.top, covered.bottom);
    if (below) return below;
  }
  return fitPadding(mapRect.width, panelRect.right - mapRect.left, covered);
}

/** On narrow frames the panel lies across the map instead of beside it (styles.css). */
function liesAcross(panel: DOMRect, map: DOMRect): boolean {
  return panel.width > map.width / 2;
}

/** The view, less what a panel lying across the map and the host's bars cover. */
function clearBounds(map: InaviMap): InaviBounds {
  const mapRect = requireElement('map').getBoundingClientRect();
  const panelRect = requireElement('panel').getBoundingClientRect();
  if (!liesAcross(panelRect, mapRect)) return map.getBounds();

  return boundsBetween(map.getBounds(), mapRect.height, {
    top: panelRect.bottom - mapRect.top,
    bottom: currentCoveredArea().bottom,
  });
}

/** Center for a picked row: its pin must not end up under a panel lying across the map. */
function clearOfPanel(map: InaviMap, position: LngLatLike, zoom: number): LngLatLike {
  const mapRect = requireElement('map').getBoundingClientRect();
  const panelRect = requireElement('panel').getBoundingClientRect();
  if (!listOpen || !liesAcross(panelRect, mapRect)) return position;

  const freeBottom = mapRect.height - currentCoveredArea().bottom;
  const offset = (panelRect.bottom - mapRect.top + freeBottom) / 2 - mapRect.height / 2;
  const { north, south } = map.getBounds();
  return centerAbove(position, offset, {
    latSpan: north - south,
    mapHeight: mapRect.height,
    zoomChange: zoom - map.getZoom(),
  });
}

/**
 * Opens/closes the result list vertically.
 *
 * Collapsed, only one summary line remains, covering the map the least. A side drawer meant two
 * handles toggling the same panel, which confused people, so it is not revived.
 */
function applyListState(): void {
  document.body.classList.toggle('list-collapsed', !listOpen);

  const listToggle = requireElement('panel-toggle');
  listToggle.innerHTML = icon(listOpen ? 'chevron-up' : 'chevron-down');
  listToggle.title = listOpen ? '목록 접기' : '목록 열기';
  listToggle.setAttribute('aria-label', listOpen ? '목록 접기' : '목록 열기');
  listToggle.classList.toggle('is-active', listOpen);
  listToggle.setAttribute('aria-expanded', String(listOpen));
  // A row marked while the list was collapsed could not be scrolled to then.
  if (listOpen) {
    document.querySelector('.result-item.is-linked')?.scrollIntoView({ block: 'nearest' });
  }

  // The map's usable width changed. The canvas does not re-measure itself.
  notifyResize();
}

/** Recreates the map container so overlays from the previous result do not linger. */
function createMap(inavi: InaviNamespace, view?: KeptView): InaviMap {
  const host = requireElement('map-host');
  host.innerHTML = '<div id="map"></div>';

  forwardTaps(requireElement('map'));

  return new inavi.maps.Map({
    center: view?.center ?? DEFAULT_CENTER,
    container: 'map',
    zoom: view?.zoom ?? DEFAULT_ZOOM,
  });
}

export function setStatus(message: string, kind: 'loading' | 'error' | 'empty'): void {
  const status = ensureStatusElement();
  status.className = `status status--${kind}`;
  // Wrap the text in one layer; on failure that layer becomes the card (`.status-text` in
  // styles.css).
  status.innerHTML = `<span class="status-text">${escapeHtml(message)}</span>`;
  status.hidden = false;
}

function clearStatus(): void {
  const status = ensureStatusElement();
  status.hidden = true;
  status.textContent = '';
}

/** createMap empties map-host, removing the status element too, so recreate it when needed. */
function ensureStatusElement(): HTMLElement {
  const existing = document.getElementById('status');
  if (existing) return existing;

  const status = document.createElement('div');
  status.id = 'status';
  requireElement('map-host').appendChild(status);
  return status;
}
