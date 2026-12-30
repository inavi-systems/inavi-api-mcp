// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../ui/src/host/app-instance', () => ({ app: { getHostContext: () => undefined } }));

const { forwardTaps } = await import('../../ui/src/map/touch');
const { shiftIntoView } = await import('../../ui/src/map/card-view');
const { drawFeatures } = await import('../../ui/src/render/result');
const { linkMarkersToList, resetMarkerLinks } = await import('../../ui/src/panel/marker-link');
const { createFakeInavi } = await import('./fake-inavi');

type MapFeature = import('../../ui/src/render/result').MapFeature;

function pointer(type: 'touch' | 'mouse'): void {
  const event = new Event('pointerdown');
  Object.assign(event, { pointerType: type });
  window.dispatchEvent(event);
}

function touchEvent(type: string, x: number, y: number, count = 1): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const touch = { clientX: x, clientY: y };
  Object.assign(event, { touches: Array(count).fill(touch), changedTouches: [touch] });
  return event;
}

/** Same as the SDK: it prevents the default on every `touchstart`. */
const preventDefault = (event: Event): void => {
  event.preventDefault();
};

let mapElement: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = '<div id="map"><div class="canvas"></div></div>';
  document.body.className = '';
  mapElement = document.getElementById('map') as HTMLElement;
  resetMarkerLinks();
});

afterEach(() => {
  pointer('mouse');
});

describe('forwardTaps', () => {
  const clicked = vi.fn();
  let canvas: HTMLElement;

  beforeEach(() => {
    clicked.mockClear();
    canvas = mapElement.querySelector('.canvas') as HTMLElement;
    canvas.addEventListener('click', clicked);
    canvas.addEventListener('touchstart', preventDefault);
    forwardTaps(mapElement);
  });

  it('turns a tap the SDK swallowed into a click at the same spot', () => {
    canvas.dispatchEvent(touchEvent('touchstart', 100, 50));
    canvas.dispatchEvent(touchEvent('touchend', 102, 51));

    expect(clicked).toHaveBeenCalledOnce();
    expect(clicked.mock.calls[0]?.[0]).toMatchObject({ clientX: 102, clientY: 51 });
  });

  it('ignores drags and pinches', () => {
    canvas.dispatchEvent(touchEvent('touchstart', 100, 50));
    canvas.dispatchEvent(touchEvent('touchend', 160, 50));
    canvas.dispatchEvent(touchEvent('touchstart', 100, 50, 2));
    canvas.dispatchEvent(touchEvent('touchend', 100, 50));

    expect(clicked).not.toHaveBeenCalled();
  });

  it('adds no second click when the browser sends its own', () => {
    canvas.removeEventListener('touchstart', preventDefault);
    canvas.dispatchEvent(touchEvent('touchstart', 100, 50));
    canvas.dispatchEvent(touchEvent('touchend', 100, 50));

    expect(clicked).not.toHaveBeenCalled();
  });
});

describe.each([{ cluster: false }, { cluster: true }])(
  'tapping markers (cluster: $cluster)',
  ({ cluster }) => {
    const features: MapFeature[] = [
      { position: [127.1, 37.4], title: 'First' },
      { position: [127.2, 37.5], title: 'Second' },
    ];

    function setup() {
      const fake = createFakeInavi();
      const shown: boolean[] = [];
      fake.inavi.maps.InfoWindow.prototype.setMap = (map?: unknown) => {
        shown.push(Boolean(map));
      };
      drawFeatures(fake.inavi, fake.map, features, { cluster });

      // The clusterer puts clones on the map.
      const pins = fake.markers.map((marker) => {
        const icon = marker.icon as HTMLElement;
        return cluster ? (icon.cloneNode(true) as HTMLElement) : icon;
      });
      mapElement.append(...pins);

      const list = document.createElement('ul');
      list.innerHTML = '<li class="result-item"></li><li class="result-item"></li>';
      document.body.append(list);
      const revealList = vi.fn();
      linkMarkersToList(list, { positions: [], focusOnMap: () => undefined, revealList });
      return { ...fake, shown, pins, list, revealList };
    }

    it('opens the info window without opening the list, moves it, and closes it', () => {
      const { pins, shown, infoWindowContents, revealList, list } = setup();
      pointer('touch');

      pins[0]?.click();
      expect(infoWindowContents.at(-1)).toContain('First');
      expect(shown.at(-1)).toBe(true);
      expect(revealList).not.toHaveBeenCalled();
      expect(list.children[0]?.classList.contains('is-linked')).toBe(true);

      pins[1]?.click();
      expect(infoWindowContents.at(-1)).toContain('Second');
      expect(shown.at(-1)).toBe(true);

      (mapElement.querySelector('.canvas') as HTMLElement).click();
      expect(shown.at(-1)).toBe(false);
      expect(list.querySelector('.is-linked')).toBeNull();
    });

    it('ignores mouse events emulated after a tap', () => {
      const { pins, shown } = setup();
      pointer('touch');
      pins[0]?.click();
      const before = shown.length;

      pins[0]?.dispatchEvent(new MouseEvent('mouseenter'));
      pins[0]?.dispatchEvent(new MouseEvent('mouseleave'));

      expect(shown).toHaveLength(before);
    });

    it('opens nothing while a route is being built', () => {
      const { pins, infoWindowContents } = setup();
      document.body.classList.add('route-mode');
      pointer('touch');

      pins[0]?.click();
      expect(infoWindowContents).toHaveLength(0);
    });

    it('leaves mouse clicks alone', () => {
      const { pins, infoWindowContents } = setup();
      pointer('mouse');

      pins[0]?.click();
      expect(infoWindowContents).toHaveLength(0);
    });
  },
);

describe('shiftIntoView', () => {
  const free = { left: 10, top: 50, right: 310, bottom: 400 };

  it('moves only as far as needed', () => {
    const inside = { left: 20, top: 60, right: 240, bottom: 200 };
    expect(shiftIntoView(inside, free)).toEqual({ x: 0, y: 0 });
    expect(shiftIntoView({ left: 150, top: 20, right: 370, bottom: 160 }, free)).toEqual({
      x: -60,
      y: 30,
    });
  });

  it('shows the top of a card too tall to fit', () => {
    expect(shiftIntoView({ left: 20, top: 0, right: 240, bottom: 420 }, free).y).toBe(50);
  });
});
