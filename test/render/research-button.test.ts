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
    '<div id="map-host"><div id="map"></div><div class="map-rail"><button>rail</button></div></div>';
  host = document.getElementById('map-host') as HTMLElement;
  canvas = document.getElementById('map') as HTMLElement;
  // Only moves right after user input count (research-button.ts).
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const button = () => document.querySelector<HTMLElement>('.research-button');
const visible = () => button()?.classList.contains('is-visible') ?? false;

const pointer = (target: EventTarget, type: string) =>
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1 }));

/** The user drags the map to `next`: press, the map moves, release. */
const drag = (fake: ReturnType<typeof createFakeInavi>, next: InaviBounds) => {
  pointer(canvas, 'pointerdown');
  fake.moveMap(next);
  pointer(window, 'pointerup');
};

/** The user zooms with the wheel; the map settles after easing. */
const wheel = (fake: ReturnType<typeof createFakeInavi>, next: InaviBounds) => {
  canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
  vi.advanceTimersByTime(300);
  fake.moveMap(next);
};

/** Long enough that no user input is still in effect. */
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

    fake.moveMap(MOVED);

    expect(visible()).toBe(false);
  });

  it('does not count a move that ends late without user input', () => {
    // Some hosts resize the frame after the first render, and the canvas re-measures well after
    // drawing. A timer after mounting cannot tell that apart from the user.
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    fake.moveMap(ZOOMED_OUT);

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

  it('counts the glide that ends shortly after the drag is released', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    pointer(canvas, 'pointerdown');
    pointer(window, 'pointerup');
    vi.advanceTimersByTime(800);
    fake.moveMap(MOVED);

    expect(visible()).toBe(true);
  });

  it('appears when the user zooms with the wheel', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    wheel(fake, ZOOMED_OUT);

    expect(visible()).toBe(true);
  });

  it('does not count a resize from the rail fullscreen button as a user move', () => {
    // Pressing fullscreen changes the bounds, but the user did not move the map.
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();

    const railButton = host.querySelector('.map-rail button') as HTMLElement;
    pointer(railButton, 'pointerdown');
    pointer(window, 'pointerup');
    fake.moveMap(ZOOMED_OUT);

    expect(visible()).toBe(false);
  });

  it('stays shown when the frame resizes after the user moved', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    idle();
    drag(fake, MOVED);
    idle();

    fake.moveMap(ZOOMED_OUT);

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
  });

  it('mounting twice still yields one button', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    mountResearchButton(host, fake.map, { onClick: vi.fn() });

    expect(document.querySelectorAll('.research-button')).toHaveLength(1);
  });
});
