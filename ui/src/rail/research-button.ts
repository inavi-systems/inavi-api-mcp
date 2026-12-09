import { icon } from '../shared/icons';
import type { InaviBounds, InaviMap } from '../map/inavi';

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
 * A `moveend` within this long after the last pointer, wheel or key input on the map belongs to
 * that input. It covers the glide after a drag and the easing after a wheel zoom.
 */
const USER_INPUT_GRACE_MS = 1500;

/**
 * Input on these does not move the map by hand. The rail's fullscreen button resizes the map,
 * and that resize must not count as the user moving it.
 */
const NON_MAP_INPUT = '.map-rail, .research-button';

export interface ResearchButtonOptions {
  /** On click. Searches again in the view area at the time of the click. */
  onClick: () => void;
}

export interface ResearchButton {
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

  let base = map.getBounds();

  // Pointer events cover mouse, pen and touch. Listened in the capture phase on the container, so
  // they arrive before the SDK's own handlers on the canvas and its zoom buttons.
  const pressedPointers = new Set<number>();
  let lastInputAt = Number.NEGATIVE_INFINITY;

  const onMap = (event: Event): boolean =>
    !(event.target instanceof Element && event.target.closest(NON_MAP_INPUT));

  const onPress = (event: PointerEvent): void => {
    if (!onMap(event)) return;
    pressedPointers.add(event.pointerId);
    lastInputAt = Date.now();
  };
  // Listened on the window: a drag can end outside the map.
  const onRelease = (event: PointerEvent): void => {
    if (!pressedPointers.delete(event.pointerId)) return;
    lastInputAt = Date.now();
  };
  const onInput = (event: Event): void => {
    if (onMap(event)) lastInputAt = Date.now();
  };

  const userMoving = (): boolean =>
    pressedPointers.size > 0 || Date.now() - lastInputAt < USER_INPUT_GRACE_MS;

  // **Only `moveend`.** Also reacting during `move` would make the button flicker throughout a
  // drag.
  const settle = (): void => {
    if (!userMoving()) {
      // Not the user's move: the new view becomes the baseline. Once shown, the button stays until
      // the user moves back or presses it; a resize alone does not hide it.
      if (!button.classList.contains(MOVED_CLASS)) base = map.getBounds();
      return;
    }
    button.classList.toggle(MOVED_CLASS, leftArea(base, map));
  };

  host.addEventListener('pointerdown', onPress, true);
  host.addEventListener('wheel', onInput, { capture: true, passive: true });
  host.addEventListener('keydown', onInput, true);
  window.addEventListener('pointerup', onRelease, true);
  window.addEventListener('pointercancel', onRelease, true);
  map.on('moveend', settle);

  return {
    destroy(): void {
      map.off('moveend', settle);
      host.removeEventListener('pointerdown', onPress, true);
      host.removeEventListener('wheel', onInput, true);
      host.removeEventListener('keydown', onInput, true);
      window.removeEventListener('pointerup', onRelease, true);
      window.removeEventListener('pointercancel', onRelease, true);
      button.remove();
    },
  };
}

/** Whether the view differs from the original. Each of the four edges is compared to its span. */
function leftArea(base: InaviBounds, map: InaviMap): boolean {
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
