import { icon } from '../shared/icons';
import type { InaviBounds, InaviGestureEventType, InaviMap, InaviMapEvent } from '../map/inavi';

/**
 * "Search this area again": a pill button floating at the bottom center of the map.
 *
 * Inside the rail's collapsed list it **took two clicks, and people who moved the map did not
 * know their next step was there**. Moving the map and searching again should
 * feel like one motion; other map services put the same shape in the same spot.
 *
 * **It appears once the user has moved the view away from the original area.** Always showing it
 * would urge a new search while leaving the results just received untouched.
 *
 * The criterion is **whether any edge moved more than 10% of its span relative to the original
 * view's corners (top-left/bottom-right)**. "When the view center leaves the original area"
 * required **dragging half a screen**. By then unsearched ground is already
 * at the edge. Moving back hides it again.
 */

/** Up to this much counts as the same view. A 1-2px jitter does not show the button. */
const EDGE_TOLERANCE = 0.1;

/**
 * **Only moves that follow user input on the map count.**
 *
 * The map also moves without the user: fitting the view while drawing, and the canvas
 * re-measuring when the host resizes the frame. Some hosts resize it after the first render,
 * and the fit animation can end late when the frame is not painted yet. A timer after mounting
 * cannot cover those, and the button then showed right after the results appeared.
 *
 * The map's own gesture events are the main signal: the SDK fires them only for input it handled,
 * so they arrive even when it keeps the browser events to itself. Browser input on the map is a
 * second signal for anything the SDK does not report as a gesture (its zoom buttons, keys).
 *
 * A gesture marks **the next `moveend` that ends it**, however long the glide after a fling
 * takes. The mark is used up by that `moveend`, not by a clock.
 */

/**
 * A mark this old no longer belongs to any move. Only guards against a click that moved nothing
 * leaving a mark behind for a later move made by code.
 */
const STALE_GESTURE_MS = 5000;

/** SDK events that only the user's hands fire. */
const GESTURE_EVENTS: readonly InaviGestureEventType[] = [
  'dragstart',
  'drag',
  'dragend',
  'wheel',
  'dblclick',
  'touchmove',
];

/**
 * SDK events that fire for moves made by code too. Only those carrying the browser event behind
 * them (`originalEvent`) came from the user.
 */
const START_EVENTS: readonly InaviGestureEventType[] = [
  'movestart',
  'zoomstart',
  'rotatestart',
  'tiltstart',
];

/** Browser input that starts a gesture on the map. */
const PRESS_EVENTS = ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'keydown'] as const;

/** Browser input that ends one. Listened on the whole window: a drag can end outside the map. */
const RELEASE_EVENTS = [
  'pointerup',
  'pointercancel',
  'mouseup',
  'touchend',
  'touchcancel',
] as const;

/**
 * Input on these does not move the map by hand. The rail's fullscreen button resizes the map,
 * and that resize must not count as the user moving it.
 */
const NON_MAP_INPUT = '.map-rail, .research-button';

export interface ResearchButtonOptions {
  /** On click. Searches again in the view area at the time of the click. */
  onClick: () => void;
  /** Continues from there, when the map is recreated without losing the user's place. */
  from?: ResearchState;
}

export interface ResearchState {
  /** The view the results belong to. Moves are measured from it. */
  base: InaviBounds;
  shown: boolean;
}

export interface ResearchButton {
  state(): ResearchState;
  /** Called before redrawing the map. Detaches handlers and removes the button. */
  destroy(): void;
}

const MOVED_CLASS = 'is-visible';

/**
 * Puts the button on the map and watches map movement.
 *
 * @param host Map container (`#map-host`). It is `position: relative`, so the button floats inside.
 */
export function mountResearchButton(
  host: HTMLElement,
  map: InaviMap,
  options: ResearchButtonOptions,
): ResearchButton {
  host.querySelectorAll('.research-button').forEach((old) => {
    old.remove();
  });

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'research-button';
  button.innerHTML = `${icon('refresh')}<span>현재 지도에서 재검색</span>`;
  button.addEventListener('click', () => {
    hide();
    options.onClick();
  });
  host.append(button);

  const hide = (): void => {
    button.classList.remove(MOVED_CLASS);
  };

  let base = options.from?.base ?? map.getBounds();
  button.classList.toggle(MOVED_CLASS, options.from?.shown ?? false);

  /** A gesture happened that no `moveend` has used up yet. */
  let pending = false;
  let lastGestureAt = Number.NEGATIVE_INFINITY;
  /** The SDK reports a drag in progress. */
  let dragging = false;
  /** A press on the map has not been released yet. */
  let pressed = false;

  const onMap = (target: EventTarget | null | undefined): boolean =>
    target instanceof Node &&
    host.contains(target) &&
    !(target instanceof Element && target.closest(NON_MAP_INPUT));

  const mark = (): void => {
    pending = true;
    lastGestureAt = Date.now();
  };

  // SDK events. A payload without a browser event is trusted, as the SDK fired it for a gesture.
  const onGesture = (event?: InaviMapEvent): void => {
    const target = event?.originalEvent?.target;
    if (target && !onMap(target)) return;
    mark();
  };
  const onStart = (event?: InaviMapEvent): void => {
    if (event?.originalEvent) onGesture(event);
  };
  const onDragStart = (): void => {
    dragging = true;
  };
  const onDragEnd = (): void => {
    dragging = false;
  };

  // Browser events, in the capture phase on the window, so handlers on the map's elements cannot
  // stop them first. Listeners the SDK itself puts on the window still can; the SDK events cover that.
  const onPress = (event: Event): void => {
    if (!onMap(event.target)) return;
    if (event.type !== 'wheel' && event.type !== 'keydown') pressed = true;
    mark();
  };
  const onRelease = (): void => {
    if (!pressed) return;
    pressed = false;
    mark();
  };

  const userMoved = (): boolean => pending && Date.now() - lastGestureAt < STALE_GESTURE_MS;

  // **Only `moveend`.** Also reacting during `move` would make the button flicker throughout a
  // drag.
  const settle = (event?: InaviMapEvent): void => {
    // A `moveend` carrying a browser event was ended by the user's hand.
    const byUser = userMoved() || event?.originalEvent !== undefined;
    // While the hand is still on the map, more of the same gesture follows.
    if (!dragging && !pressed) pending = false;
    if (!byUser) {
      // Not the user's move: the new view becomes the baseline. Once shown, the button stays until
      // the user moves back or presses it; a resize alone does not hide it.
      if (!button.classList.contains(MOVED_CLASS)) base = map.getBounds();
      return;
    }
    button.classList.toggle(MOVED_CLASS, leftArea(base, map));
  };

  const capture = { capture: true, passive: true };
  GESTURE_EVENTS.forEach((type) => {
    map.on(type, onGesture);
  });
  START_EVENTS.forEach((type) => {
    map.on(type, onStart);
  });
  map.on('dragstart', onDragStart);
  map.on('dragend', onDragEnd);
  PRESS_EVENTS.forEach((type) => {
    window.addEventListener(type, onPress, capture);
  });
  RELEASE_EVENTS.forEach((type) => {
    window.addEventListener(type, onRelease, capture);
  });
  map.on('moveend', settle);

  return {
    state: () => ({ base, shown: button.classList.contains(MOVED_CLASS) }),
    destroy(): void {
      map.off('moveend', settle);
      GESTURE_EVENTS.forEach((type) => {
        map.off(type, onGesture);
      });
      START_EVENTS.forEach((type) => {
        map.off(type, onStart);
      });
      map.off('dragstart', onDragStart);
      map.off('dragend', onDragEnd);
      PRESS_EVENTS.forEach((type) => {
        window.removeEventListener(type, onPress, capture);
      });
      RELEASE_EVENTS.forEach((type) => {
        window.removeEventListener(type, onRelease, capture);
      });
      button.remove();
    },
  };
}

/** Whether the view differs from the original. Each of the four edges is compared to its span. */
export function leftArea(base: InaviBounds, map: InaviMap): boolean {
  const now = map.getBounds();
  const width = Math.abs(base.east - base.west) || Number.EPSILON;
  const height = Math.abs(base.north - base.south) || Number.EPSILON;

  return (
    Math.abs(now.west - base.west) / width > EDGE_TOLERANCE ||
    Math.abs(now.east - base.east) / width > EDGE_TOLERANCE ||
    Math.abs(now.south - base.south) / height > EDGE_TOLERANCE ||
    Math.abs(now.north - base.north) / height > EDGE_TOLERANCE
  );
}
