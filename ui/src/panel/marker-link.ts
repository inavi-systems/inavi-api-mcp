import type { LngLatLike } from '../map/inavi';
import { isTouchInput, tapOpensCard } from '../map/touch';

/**
 * Links list <-> markers.
 *
 * Hovering one highlights the other, and **clicking goes there**: clicking the list flies the
 * map to that marker, and clicking a marker scrolls the list to that row.
 *
 * ## Pairs are matched by "creation order"
 *
 * Each renderer builds its list with different code, but **pins are created in the same order as
 * list items** (search, geocoding, waypoint optimization, entry/exit). So pins register in turn
 * as `createPinElement` creates them, and list rows are counted in `.result-item` order after
 * `fillPanel` inserts them.
 *
 * If the counts differ (results whose list is a run of metrics, like route or matrix), **nothing
 * is linked**: doing nothing beats pointing at the wrong pin.
 */

const LINKED = 'is-linked';

/**
 * Zoom level to zoom to when a list row is clicked.
 *
 * Only centering **cannot single out a pin when results are clustered together**
 * (it moved but did not zoom in). Zoom until single buildings are distinct.
 */
const FOCUS_ZOOM = 17;

/**
 * Zoom level to use when going there. **If already zoomed in further, keep it**:
 * zooming out on click would lose the picked spot.
 */
export function focusZoom(current: number): number {
  return Math.max(current, FOCUS_ZOOM);
}

export interface MarkerLinkOptions {
  /** Coordinates in pin order. Clicking the list moves the map here. */
  positions: LngLatLike[];
  /** Moves the map to that spot. */
  focusOnMap: (position: LngLatLike) => void;
  /** Expands a collapsed list. Clicking a marker needs somewhere to show the row. */
  revealList: () => void;
  /** Collapses the list when an info window needs its space. */
  foldList?: () => void;
}

let pins: HTMLElement[] = [];
let items: HTMLElement[] = [];
let linkOptions: MarkerLinkOptions | undefined;
/** Kept apart: results whose rows are not linked to pins have a list to fold too. */
let foldListOption: (() => void) | undefined;

/** Called before redrawing results. Clears so pins from the last view do not mix in. */
export function resetMarkerLinks(): void {
  pins = [];
  items = [];
}

/**
 * Collects pins in order as they are created (called by render/pin.ts).
 *
 * **The index is also written onto the element.** The clusterer **clones** icon nodes onto the map
 * (`icon.cloneNode(true)`, checked in the SDK), so marking our original leaves the on-screen
 * marker unchanged. Clones carry attributes along, so that index finds **the one on screen**.
 */
export function registerMarkerPin(pin: HTMLElement): void {
  pin.dataset.pinIndex = String(pins.length);
  pins.push(pin);
}

/**
 * Called after the list is fully inserted. Links both sides only if the counts match.
 *
 * @returns True if linked.
 */
export function linkMarkersToList(list: HTMLElement, options?: MarkerLinkOptions): boolean {
  items = [...list.querySelectorAll<HTMLElement>('.result-item')];
  linkOptions = options;
  foldListOption = options?.foldList;

  items.forEach((item, index) => {
    item.dataset.index = String(index);
  });

  if (pins.length === 0 || pins.length !== items.length) {
    items = [];
    linkOptions = undefined;
    return false;
  }

  attachListListeners(list);
  pins.forEach((pin, index) => {
    pin.addEventListener('mouseenter', () => {
      if (isTouchInput()) return;
      highlight(index, 'map');
    });
    pin.addEventListener('mouseleave', () => {
      if (isTouchInput()) return;
      highlight(undefined, 'map');
    });
    // In renderers that use clustering this listener never fires; see the `focusFromMap` comment.
    pin.addEventListener('click', () => {
      // A tap opens the info window instead (render/result.ts); the list would cover it.
      if (!tapOpensCard()) focusFromMap(index);
    });
  });
  return true;
}

/**
 * When a marker is clicked on the map. Expands a collapsed list and scrolls to that row.
 *
 * **The clusterer clones icon nodes onto the map** (`icon.cloneNode(true)`, checked in the
 * SDK). So click listeners on our original pins never fire on the on-screen markers.
 * Clustering renderers call this from **the clusterer's events** (render/result.ts).
 */
export function focusFromMap(index: number): void {
  linkOptions?.revealList();
  highlight(index, 'map');
}

/** Collapses the list to make room for an info window. */
export function foldList(): void {
  foldListOption?.();
}

/**
 * Highlights one pair. With no index, clears all.
 *
 * @param from Where it happened. Only when it came from the map does the list scroll there:
 *             a list that scrolls itself while the mouse moves over it is hard to follow.
 */
export function highlight(index: number | undefined, from: 'map' | 'list'): void {
  paintPins(index);
  items.forEach((item, at) => {
    item.classList.toggle(LINKED, at === index);
  });

  if (index === undefined || from !== 'map') return;
  items[index]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/**
 * Delegated on **the list, not its items**, because items are reinserted wholesale per result
 * (same as the "to conversation" button). Which item is read from `data-index`.
 *
 * Whether it was attached is marked **on the element itself**. A module variable would leave it
 * attached only to the old element when the list element changes.
 */
function attachListListeners(list: HTMLElement): void {
  if (list.dataset.linkAttached) return;

  list.addEventListener('mouseover', (event) => {
    highlight(indexOf(event.target), 'list');
  });
  list.addEventListener('mouseleave', () => {
    highlight(undefined, 'list');
  });
  list.addEventListener('click', (event) => {
    const target = event.target;
    // The "to conversation" and "details" buttons have their own jobs.
    if (target instanceof Element && target.closest('[data-send], [data-detail]')) return;

    const index = indexOf(target);
    if (index === undefined) return;

    highlight(index, 'list');

    // In route-building mode, list clicks pick start/end. Moving the map too would get in the way.
    if (document.body.classList.contains('route-mode')) return;

    const position = linkOptions?.positions[index];
    if (position) linkOptions?.focusOnMap(position);
  });

  list.dataset.linkAttached = 'true';
}

/**
 * Marks a pin. Paints **both the original and the clone**.
 *
 * In clustered results the on-screen marker is **a clone**, so painting only the original does
 * nothing.
 */
function paintPins(index: number | undefined): void {
  const mark = (pin: HTMLElement): void => {
    pin.classList.toggle(LINKED, Number(pin.dataset.pinIndex) === index);
  };

  pins.forEach(mark);
  // We do not hold the clones. Find them on screen by index.
  document.querySelectorAll<HTMLElement>('.map-pin[data-pin-index]').forEach(mark);
}

function indexOf(target: EventTarget | null): number | undefined {
  if (!(target instanceof Element)) return undefined;

  const item = target.closest<HTMLElement>('.result-item[data-index]');
  const index = Number(item?.dataset.index);
  return Number.isInteger(index) ? index : undefined;
}
