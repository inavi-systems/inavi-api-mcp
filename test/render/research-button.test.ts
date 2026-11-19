// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountResearchButton } from '../../ui/src/rail/research-button';
import { createFakeInavi, FAKE_BOUNDS } from './fake-inavi';
import type { InaviBounds } from '../../ui/src/map/inavi';

/**
 * `현재 지도에서 재검색` (search this area): the pill button at the bottom center of the map.
 *
 * It was moved out of the rail's collapsed list. Moving the map and searching again should flow
 * as one action. It appears **when any edge differs from the initial view's four corners**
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

beforeEach(() => {
  document.body.innerHTML = '<div id="map-host"></div>';
  host = document.getElementById('map-host') as HTMLElement;
  // Counting starts after `fitCoordinates` finishes fitting the view (research-button.ts).
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const button = () => document.querySelector<HTMLElement>('.research-button');
const visible = () => button()?.classList.contains('is-visible') ?? false;

/** Advances the clock past the end of view fitting. */
const settled = () => vi.advanceTimersByTime(1000);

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

  it('appears when the view shifts from its initial position', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    settled();

    fake.moveMap(MOVED);

    expect(visible()).toBe(true);
  });

  it('does not appear for a slight hand jitter', () => {
    // Showing it for a 1–2px shift would make it flicker.
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    settled();

    fake.moveMap(NUDGED);

    expect(visible()).toBe(false);
  });

  it('appears when zoomed out much wider — most of the view is unsearched', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    settled();

    fake.moveMap(ZOOMED_OUT);

    expect(visible()).toBe(true);
  });

  it('hides again when moved back', () => {
    const fake = createFakeInavi();
    mountResearchButton(host, fake.map, { onClick: vi.fn() });
    settled();

    fake.moveMap(MOVED);
    fake.moveMap(FAKE_BOUNDS);

    expect(visible()).toBe(false);
  });

  it('pressing it searches again and hides itself', () => {
    // Do not suggest searching the same spot again.
    const fake = createFakeInavi();
    const onClick = vi.fn();
    mountResearchButton(host, fake.map, { onClick });
    settled();
    fake.moveMap(MOVED);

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
