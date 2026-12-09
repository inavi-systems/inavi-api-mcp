// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountResearchButton } from '../../ui/src/rail/research-button';
import { createFakeInavi, FAKE_BOUNDS } from './fake-inavi';
import type { InaviBounds } from '../../ui/src/map/inavi';

/**
 * `현재 지도에서 재검색` (search this area): the pill button at the bottom center of the map.
 *
 * It was moved out of the rail's collapsed list. Moving the map and searching again should flow
 * as one action. It appears **when the user moves the view so that any edge differs from the
 * initial view's four corners**. Moves the user did not make do not count.
 */

/** View shifted east by a quarter. Unsearched area comes in at the edge. */
const MOVED: InaviBounds = {
  south: FAKE_BOUNDS.south,
  north: FAKE_BOUNDS.north,
  west: FAKE_BOUNDS.west + 0.005,
  east: FAKE_BOUNDS.east + 0.005,
};

/** A hand-jitter shift (2.5% of the width). Treated as the same view. */
const NUDGED: InaviBounds = {
  south: FAKE_BOUNDS.south + 0.0005,
  north: FAKE_BOUNDS.north + 0.0005,
  west: FAKE_BOUNDS.west + 0.0005,
  east: FAKE_BOUNDS.east + 0.0005,
};

/** View zoomed out 3x. Most of the view is unsearched. */
const ZOOMED_OUT: InaviBounds = {
  south: FAKE_BOUNDS.south - 0.02,
  north: FAKE_BOUNDS.north + 0.02,
  west: FAKE_BOUNDS.west - 0.02,
  east: FAKE_BOUNDS.east + 0.02,
};

let host: HTMLElement;
/** Stands in for the SDK's map element (`#map`), which receives the user's input. */
let canvas: HTMLElement;

beforeEach(() => {
  document.body.innerHTML =
    '<div id="map-host"><div id="map"><div class="inavi-ctrl"><button class="zoom-in">+</button></div></div>' +
    '<div class="map-rail"><button>rail</button></div></div>';
  host = document.getElementById('map-host') as HTMLElement;
  canvas = document.getElementById('map') as HTMLElement;
  // Stale gesture marks expire on the clock (research-button.ts).
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

type Fake = ReturnType<typeof createFakeInavi>;

const button = () => document.querySelector<HTMLElement>('.research-button');
const visible = () => button()?.classList.contains('is-visible') ?? false;

const pointer = (target: EventTarget, type: string) =>
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1 }));

/**
 * A payload carrying the browser event behind it (`originalEvent`). The event is not dispatched,
 * so only the SDK path sees it, unless `at` gives an element to dispatch it on.
 */
const original = (type: string, at?: HTMLElement) => {
  const event = new MouseEvent(type, { bubbles: true });
  at?.dispatchEvent(event);
  return { originalEvent: event };
};

/** The user drags the map to `next`, as the SDK reports it: drag events, then `moveend`. */
const drag = (fake: Fake, next: InaviBounds) => {
  fake.emit('dragstart', original('mousedown'));
  fake.emit('movestart', original('mousedown'));
  fake.emit('drag', original('mousemove'));
  fake.emit('dragend', original('mouseup'));
  fake.moveMap(next);
};

/** The user zooms with the wheel; the map settles after easing. */
const wheel = (fake: Fake, next: InaviBounds) => {
  fake.emit('wheel', original('wheel'));
  fake.emit('zoomstart', original('wheel'));
  vi.advanceTimersByTime(300);
  fake.moveMap(next);
};

/** A move made by code (fit, resize, list focus): start events carry no browser event. */
const programmatic = (fake: Fake, next: InaviBounds) => {
  fake.emit('movestart', { target: fake.map });
  fake.emit('zoomstart', { target: fake.map });
  fake.moveMap(next);
};

/** Long enough that no gesture mark is still in effect. */
const idle = () => vi.advanceTimersByTime(5000);

describe('mountResearchButton', () => {
  it('is hidden before the map is moved', () => {
    // Always showing it would suggest searching again right after getting results.
    const { map } = createFakeInavi();
    mountResearchButton(host, map, { onClick: vi.fn() });

    expect(button()).not.toBeNull();
    expect(visible()).toBe(false);
  });

  it('does not count movements that fit the view while drawing', () => {
    // A button appearing with the results says "search again for what you just found".
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });

    programmatic(fake, MOVED);

    expect(visible()).toBe(false);
  });

  it('does not count a move that ends late without user input', () => {
    // Some hosts resize the frame after the first render, and the canvas re-measures well after
    // drawing. A timer after mounting cannot tell that apart from the user.
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    programmatic(fake, ZOOMED_OUT);

    expect(visible()).toBe(false);
  });

  it('measures user moves from the view a resize left behind', () => {
    // The resized view is what the user sees; a small drag from there is still the same area.
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();
    fake.moveMap(MOVED);
    idle();

    drag(fake, {
      ...MOVED,
      west: MOVED.west + 0.0005,
      east: MOVED.east + 0.0005,
    });

    expect(visible()).toBe(false);
  });

  it('appears when the user drags the view from its initial position', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    drag(fake, MOVED);

    expect(visible()).toBe(true);
  });

  it('counts the glide after a fling, however long it takes to end', () => {
    // The `moveend` of a fling lands when the glide stops, which can be well after release.
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    fake.emit('dragstart', original('mousedown'));
    fake.emit('drag', original('mousemove'));
    fake.emit('dragend', original('mouseup'));
    vi.advanceTimersByTime(3000);
    fake.moveMap(MOVED);

    expect(visible()).toBe(true);
  });

  it('counts a drag even when the browser events never reach the window', () => {
    // The SDK may keep pointer, mouse and touch events to itself. Its own drag events still fire.
    const fake = createFakeInavi();
    const swallow = (event: Event) => {
      event.stopImmediatePropagation();
    };
    const types = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'wheel'];
    types.forEach((type) => {
      window.addEventListener(type, swallow, true);
    });
    try {
      mountResearchButton(host, fake.map, { onClick: vi.fn() });
      idle();

      pointer(canvas, 'pointerdown');
      fake.emit('dragstart', original('mousedown', canvas));
      fake.emit('drag', original('mousemove', canvas));
      fake.emit('dragend', original('mouseup', canvas));
      pointer(window, 'pointerup');
      fake.moveMap(MOVED);

      expect(visible()).toBe(true);
    } finally {
      types.forEach((type) => {
        window.removeEventListener(type, swallow, true);
      });
    }
  });

  it('counts a drag seen only through browser input on the map', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    pointer(canvas, 'pointerdown');
    fake.moveMap(MOVED);
    pointer(window, 'pointerup');

    expect(visible()).toBe(true);
  });

  it('does not count a move made by code right after a user move ended', () => {
    // The gesture's mark is used up by the `moveend` that ends it.
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();
    drag(fake, NUDGED);

    programmatic(fake, ZOOMED_OUT);

    expect(visible()).toBe(false);
  });

  it('does not count a move made by code long after a gesture that moved nothing', () => {
    // A click on the map leaves a mark with no `moveend` to use it up.
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();
    pointer(canvas, 'pointerdown');
    pointer(window, 'pointerup');
    idle();

    programmatic(fake, ZOOMED_OUT);

    expect(visible()).toBe(false);
  });

  it('appears when the user zooms with the wheel', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    wheel(fake, ZOOMED_OUT);

    expect(visible()).toBe(true);
  });

  it('appears when the user zooms with a double click', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    fake.emit('dblclick', original('dblclick'));
    fake.emit('zoomstart', original('dblclick'));
    fake.moveMap(ZOOMED_OUT);

    expect(visible()).toBe(true);
  });

  it('appears when the user pinches to zoom', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    fake.emit('touchmove', original('touchmove'));
    fake.emit('zoomstart', original('touchmove'));
    fake.moveMap(ZOOMED_OUT);

    expect(visible()).toBe(true);
  });

  it('appears when the user presses the zoom buttons on the map', () => {
    // Whether the SDK tags this zoom with a browser event is not documented; the press counts.
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    const zoomIn = host.querySelector('.zoom-in') as HTMLElement;
    pointer(zoomIn, 'pointerdown');
    pointer(window, 'pointerup');
    programmatic(fake, ZOOMED_OUT);

    expect(visible()).toBe(true);
  });

  it('counts a move end that carries a browser event', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    fake.moveMap(MOVED, original('mouseup'));

    expect(visible()).toBe(true);
  });

  it('counts a zoom start that carries a browser event', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    fake.emit('zoomstart', original('click'));
    fake.moveMap(ZOOMED_OUT);

    expect(visible()).toBe(true);
  });

  it('does not count a resize from the rail fullscreen button as a user move', () => {
    // Pressing fullscreen changes the bounds, but the user did not move the map.
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    const railButton = host.querySelector('.map-rail button') as HTMLElement;
    pointer(railButton, 'pointerdown');
    // Should the SDK also report input over its control area, it is not a map gesture.
    fake.emit('wheel', original('wheel', railButton));
    pointer(window, 'pointerup');
    programmatic(fake, ZOOMED_OUT);

    expect(visible()).toBe(false);
  });

  it('does not count focusing a list item outside the map', () => {
    // The result list sits beside the map; picking an item flies the map there.
    const fake = createFakeInavi();
    const item = document.createElement('li');
    document.body.append(item);
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    pointer(item, 'pointerdown');
    pointer(window, 'pointerup');
    programmatic(fake, MOVED);

    expect(visible()).toBe(false);
  });

  it('stays shown when the frame resizes after the user moved', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();
    drag(fake, MOVED);
    idle();

    programmatic(fake, ZOOMED_OUT);

    expect(visible()).toBe(true);
  });

  it('does not appear for a slight hand jitter', () => {
    // Showing it for a 1–2px shift would make it flicker.
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    drag(fake, NUDGED);

    expect(visible()).toBe(false);
  });

  it('appears when zoomed out much wider — most of the view is unsearched', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    drag(fake, ZOOMED_OUT);

    expect(visible()).toBe(true);
  });

  it('hides again when moved back', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    drag(fake, MOVED);
    drag(fake, FAKE_BOUNDS);

    expect(visible()).toBe(false);
  });

  it('pressing it searches again and hides itself', () => {
    // Do not suggest searching the same spot again.
    const fake = createFakeInavi();
    const onClick = vi.fn();
    mountResearchButton(host, fake.map, { onClick });
    idle();
    drag(fake, MOVED);

    button()?.click();

    expect(onClick).toHaveBeenCalledOnce();
    expect(visible()).toBe(false);
  });

  it('leaves neither the button nor the handlers after removal', () => {
    // Replaced whenever the map is recreated. A leftover would search the old map's area.
    const fake = createFakeInavi();
    const mounted = mountResearchButton(host, fake.map, { onClick: vi.fn() });

    mounted.destroy();

    expect(button()).toBeNull();
    expect(fake.moveHandlers.size).toBe(0);
    expect(fake.eventListenerCount()).toBe(0);
  });

  it('mounting twice still yields one button', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    mountResearchButton(host, fake.map, { onClick: vi.fn() });

    expect(document.querySelectorAll('.research-button')).toHaveLength(1);
  });
});
