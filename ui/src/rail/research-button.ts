import { icon } from '../shared/icons';
import type { InaviBounds, InaviMap } from '../map/inavi';

/**
 * "Search this area again": a pill button floating at the bottom center of the map.
 *
 * Inside the rail's collapsed list it **took two clicks, and people who moved the map did not
 * know their next step was there**. Moving the map and searching again should
 * feel like one motion; other map services put the same shape in the same spot.
 *
 * **It appears once the view differs from the original area.** Always showing it would urge a new
 * search while leaving the results just received untouched.
 *
 * The criterion is **whether any edge moved more than 10% of its span relative to the original
 * view's corners (top-left/bottom-right)**. "When the view center leaves the original area"
 * required **dragging half a screen**. By then unsearched ground is already
 * at the edge. Moving back hides it again.
 */

/** Up to this much counts as the same view. A 1-2px jitter does not show the button. */
const EDGE_TOLERANCE = 0.1;

/**
 * The `moveend` right after showing is used to **reset the baseline**.
 *
 * Drawing results makes `fitCoordinates` move the view for 300ms
 * (`FIT_DURATION` in render-host.ts). Counting that motion as "the user moved" would show the
 * button as soon as results appear.
 */
const SETTLE_MS = 700;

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

  const mountedAt = Date.now();
  let base = map.getBounds();

  // **Only `moveend`.** Also reacting during `move` would make the button flicker throughout a
  // drag.
  const settle = (): void => {
    // Motion while fitting the view during drawing is used to reset the baseline.
    if (Date.now() - mountedAt < SETTLE_MS) {
      base = map.getBounds();
      return;
    }
    button.classList.toggle(MOVED_CLASS, leftArea(base, map));
  };

  map.on('moveend', settle);

  return {
    destroy(): void {
      map.off('moveend', settle);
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
