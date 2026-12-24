// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import searchFixture from '../fixtures/search.response.json';
import type { InaviBounds, LngLatLike } from '../../ui/src/map/inavi';
import type { ToolPayload } from '../../ui/src/shared/payload';
import { enveloped, meta } from './envelope';
import { createFakeInavi } from './fake-inavi';

/**
 * `현재 지도에서 재검색` (search this area) must leave the view where the user put it. Fitting the
 * searched area with padding around it zoomed the map out a step further on every press.
 */

const host = vi.hoisted(() => ({
  callServerTool: vi.fn(),
  context: undefined as Record<string, unknown> | undefined,
}));
const sdk = vi.hoisted(() => ({ inavi: undefined as unknown }));

vi.mock('../../ui/src/host/app-instance', () => ({
  app: {
    callServerTool: host.callServerTool,
    getHostContext: () => host.context,
    getHostCapabilities: () => undefined,
    updateModelContext: () => Promise.resolve({}),
  },
}));
vi.mock('../../ui/src/map/inavi-loader', () => ({
  loadInaviSdk: () => Promise.resolve(sdk.inavi),
}));

interface Camera {
  lng: number;
  lat: number;
  zoom: number;
}

/** What a map shows from there: 0.02 degrees each way at zoom 13. */
function boundsOf({ lng, lat, zoom }: Camera): InaviBounds {
  const half = 0.01 * 2 ** (13 - zoom);
  return { south: lat - half, north: lat + half, west: lng - half, east: lng + half };
}

/** A map object of its own for every drawing, as in the SDK. Reading an old one would show. */
function newMap(center: LngLatLike, zoom: number) {
  const fake = createFakeInavi();
  const [lng, lat] = center;
  const map = { fake, created: { lng, lat, zoom }, camera: { lng, lat, zoom } };
  vi.spyOn(fake.map, 'getZoom').mockImplementation(() => map.camera.zoom);
  fake.moveMap(boundsOf(map.camera));
  return map;
}

const shapes = createFakeInavi();
let maps: ReturnType<typeof newMap>[] = [];
sdk.inavi = {
  maps: {
    ...shapes.inavi.maps,
    Map: class {
      constructor({ center, zoom }: { center: LngLatLike; zoom: number }) {
        const map = newMap(center, zoom);
        maps.push(map);
        return map.fake.map;
      }
    },
  },
};

const { renderInto } = await import('../../ui/src/render-host');
const { setHostTheme } = await import('../../ui/src/map/theme');
const { setLastToolArguments } = await import('../../ui/src/host/tool-context');

const payload = enveloped(searchFixture, 'rename');
const HERE: Camera = { lng: 127.111, lat: 37.395, zoom: 14.2 };
const THERE: Camera = { lng: 127.112, lat: 37.396, zoom: 14.2 };

/** Places at the given points, and addresses if any. */
function found(places: LngLatLike[], addresses: LngLatLike[] = []): ToolPayload {
  const poi = places.map(([lng, lat], index) => ({
    ...searchFixture.search.poi[0],
    poiid: index,
    dpx: String(lng),
    dpy: String(lat),
    catename: index === 0 ? '카페' : '음식점',
  }));
  const adm = addresses.map(([lng, lat]) => ({
    address: '제주특별자치도 제주시 이도이동',
    posx: String(lng),
    posy: String(lat),
  }));
  const data = {
    poi,
    adm,
    poicount: poi.length,
    poitotalcount: poi.length && 30,
    admcount: adm.length,
    admtotalcount: adm.length,
  };
  return { header: payload.header, data: data as unknown as ToolPayload['data'] };
}

const AROUND_HERE: LngLatLike[] = [
  [127.1115, 37.3955],
  [127.1125, 37.3965],
];
const FAR_AWAY: LngLatLike = [126.53, 33.5];

const answer = (body: unknown) => ({ content: [{ type: 'text', text: JSON.stringify(body) }] });
const answerWith = (body: unknown): void => {
  host.callServerTool.mockImplementation(() => Promise.resolve(answer(body)));
};
const current = () => maps[maps.length - 1] as ReturnType<typeof newMap>;
const fits = () => current().fake.fitCalls;
const researchButton = () => document.querySelector<HTMLElement>('.research-button');
const shown = () => researchButton()?.classList.contains('is-visible');
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The user moves the map there. */
function drag(to: Camera): void {
  const { fake } = current();
  fake.emit('dragstart');
  fake.emit('dragend');
  current().camera = to;
  fake.moveMap(boundsOf(to));
}

async function press(selector: string): Promise<void> {
  const element = document.querySelector<HTMLElement>(selector);
  expect(element, selector).not.toBeNull();
  element?.click();
  await settled();
}

async function searchAgainAt(camera: Camera): Promise<void> {
  drag(camera);
  await press('.research-button');
}

const RESEARCH = '.research-button';
const NEXT = '.pager-button[aria-label="다음 결과"]';
const PREVIOUS = '.pager-button[aria-label="이전 결과"]';

async function pickCategory(name: string): Promise<void> {
  const select = document.querySelector<HTMLSelectElement>('#filter-host select');
  expect(select).not.toBeNull();
  if (!select) return;
  select.value = name;
  select.dispatchEvent(new Event('change'));
  await settled();
}

async function pickView(label: string): Promise<void> {
  const button = [...document.querySelectorAll<HTMLElement>('.view-switch-button')].find(
    (candidate) => candidate.textContent === label,
  );
  expect(button).toBeDefined();
  button?.click();
  await settled();
}

async function changeTheme(theme: 'light' | 'dark'): Promise<void> {
  setHostTheme(theme);
  await settled();
}

function expectCamera(actual: Camera, expected: Camera): void {
  expect(actual.zoom).toBe(expected.zoom);
  expect(actual.lng).toBeCloseTo(expected.lng, 9);
  expect(actual.lat).toBeCloseTo(expected.lat, 9);
}

beforeEach(async () => {
  document.body.innerHTML = `
    <div id="map-host"><div id="map"></div></div>
    <div id="panel">
      <div id="summary"></div>
      <button id="filter-toggle"></button><button id="panel-toggle"></button>
      <div id="filter-host"></div><ul id="result-list"></ul><div id="pager"></div>
    </div>
    <p id="collapsed-note" hidden></p>`;
  host.callServerTool.mockReset();
  answerWith(found(AROUND_HERE));
  maps = [];
  setHostTheme('light');
  setLastToolArguments({ query: '카페', reqcount: 1 });
  await renderInto(structuredClone(payload), meta('search'));
  maps = maps.slice(-1);
});

describe('searching the current view again', () => {
  it('keeps center and zoom, press after press', async () => {
    for (const camera of [HERE, { ...THERE, zoom: 15.4 }]) {
      drag(camera);
      expect(shown()).toBe(true);
      await press(RESEARCH);

      expectCamera(current().created, camera);
      expect(fits()).toEqual([]);
      expect(shown()).toBe(false);
    }
    expect(maps).toHaveLength(3);
  });

  it('offers the search again once the user moves on from the new view', async () => {
    await searchAgainAt(HERE);

    current().fake.moveMap();
    expect(shown()).toBe(false);
    drag(THERE);
    expect(shown()).toBe(true);
  });

  it('stays where the user went while waiting, and offers that area right away', async () => {
    let deliver: (value: unknown) => void = () => undefined;
    host.callServerTool.mockImplementation(() => new Promise((resolve) => (deliver = resolve)));
    await searchAgainAt(HERE);
    drag(THERE);
    deliver(answer(found(AROUND_HERE)));
    await settled();

    expectCamera(current().created, THERE);
    expect(shown()).toBe(true);
    // Back on the searched area there is nothing new to search.
    drag(HERE);
    expect(shown()).toBe(false);
  });

  it('keeps the view when the area has no results', async () => {
    answerWith(found([]));
    await searchAgainAt(HERE);

    expect(maps).toHaveLength(2);
    expectCamera(current().created, HERE);
    expect(fits()).toEqual([]);
  });

  it('leaves the map alone when the search fails, and can be tried again', async () => {
    host.callServerTool.mockImplementation(() => Promise.resolve({ isError: true, content: [] }));
    await searchAgainAt(HERE);

    expect(maps).toHaveLength(1);
    drag(HERE);
    expect(shown()).toBe(true);
  });

  it('goes to the addresses when only those are found, as they can be anywhere', async () => {
    answerWith(found([], [FAR_AWAY]));
    await searchAgainAt(HERE);

    expect(fits()).toEqual([[FAR_AWAY]]);
  });

  it('keeps the view when places are found along with far addresses', async () => {
    answerWith(found(AROUND_HERE, [FAR_AWAY]));
    await searchAgainAt(HERE);

    expectCamera(current().created, HERE);
    expect(fits()).toEqual([]);
  });
});

describe('redrawing or paging a re-searched view', () => {
  const moves = () => vi.mocked(current().fake.map.flyTo).mock.calls;

  /** Drawn at that camera, and neither fitted nor moved afterwards. */
  function expectKept(camera: Camera): void {
    expectCamera(current().created, camera);
    expect(fits()).toEqual([]);
    expect(moves()).toEqual([]);
  }

  beforeEach(async () => {
    answerWith(found(AROUND_HERE, [FAR_AWAY]));
    await searchAgainAt(HERE);
  });

  it('keeps the view on every page, category, theme, and back', async () => {
    const steps = [
      () => press(NEXT),
      () => press(PREVIOUS),
      () => pickCategory('카페'),
      () => changeTheme('dark'),
      () => pickCategory(''),
      () => changeTheme('light'),
    ];
    for (const [index, step] of steps.entries()) {
      await step();
      expect(maps).toHaveLength(index + 3);
      expectKept(HERE);
      expect(shown()).toBe(false);
    }
  });

  it('does not add up over repeated rounds of moving, searching and paging', async () => {
    for (let round = 1; round <= 3; round++) {
      const camera = { ...HERE, lat: HERE.lat + round * 0.002 };
      await searchAgainAt(camera);
      await press(NEXT);
      expect(current().created.zoom).toBe(HERE.zoom);
      expectCamera(current().created, camera);
      expect(fits()).toEqual([]);
    }
  });

  it('stays where the user went, and goes on offering the search there', async () => {
    drag({ ...THERE, zoom: 15 });
    expect(shown()).toBe(true);

    await press(NEXT);
    expectKept({ ...THERE, zoom: 15 });
    expect(shown()).toBe(true);

    drag(HERE);
    expect(shown()).toBe(false);
  });

  it('goes to the nearest place when none of the new ones is in view, without zooming', async () => {
    const away = { lng: 127.2, lat: 37.4, zoom: 16 };
    drag(away);
    await press(NEXT);

    expectCamera(current().created, away);
    expect(fits()).toEqual([]);
    expect(moves()).toEqual([[AROUND_HERE[1], { duration: 300 }]]);
  });

  describe('after a row was tapped', () => {
    const CLOSE_UP: Camera = { lng: 127.1115, lat: 37.3955, zoom: 17 };

    /** The map flies to the row and, unless told otherwise, gets there. */
    async function tapRow(row: number, arrives: Camera | false = CLOSE_UP): Promise<void> {
      await press(`.result-item:nth-child(${row})`);
      expect(moves().at(-1)?.[1]).toMatchObject({ zoom: 17 });
      if (!arrives) return;
      current().camera = arrives;
      current().fake.moveMap(boundsOf(arrives));
    }

    it('goes back to the view before the tap for other pins', async () => {
      for (const change of [() => press(NEXT), () => pickCategory('음식점')]) {
        await tapRow(1);
        await change();
        expectKept(HERE);
        expect(shown()).toBe(false);
      }
    });

    it('goes back to the view before the first of several taps', async () => {
      await tapRow(1);
      await tapRow(2, { lng: 127.1125, lat: 37.3965, zoom: 17 });
      await press(NEXT);
      expectKept(HERE);
    });

    it('goes back when the change comes while the map is still moving', async () => {
      await tapRow(1, false);
      current().camera = { ...HERE, zoom: 15.7 };
      await tapRow(2, false);
      current().camera = { ...HERE, zoom: 16.1 };
      await press(NEXT);
      expectKept(HERE);
    });

    it('keeps the view of a user who has moved since', async () => {
      await tapRow(1);
      const nearby = { ...CLOSE_UP, lat: CLOSE_UP.lat + 0.0002 };
      drag(nearby);
      await press(NEXT);
      expectKept(nearby);
    });

    it('stays for a new theme, and still goes back after it', async () => {
      await tapRow(1);
      await changeTheme('dark');
      expectKept(CLOSE_UP);
      await press(NEXT);
      expectKept(HERE);
    });

    it('goes to the nearest place if the view before shows none either', async () => {
      await tapRow(1);
      answerWith(found([FAR_AWAY]));
      await press(NEXT);
      expectCamera(current().created, HERE);
      expect(moves()).toEqual([[FAR_AWAY, { duration: 300 }]]);
    });
  });

  it('goes to the new places when a category took the map back to the old ones', async () => {
    const there = { lng: 127.2, lat: 37.4, zoom: 14.2 };
    const overThere: LngLatLike = [127.201, 37.401];
    let deliver: (value: unknown) => void = () => undefined;
    host.callServerTool.mockImplementation(() => new Promise((resolve) => (deliver = resolve)));
    await searchAgainAt(there);
    await pickCategory('카페');
    expect(moves()).toEqual([[AROUND_HERE[0], { duration: 300 }]]);
    current().camera = HERE;
    current().fake.moveMap(boundsOf(HERE));

    deliver(answer(found([overThere])));
    await settled();
    expect(current().created.zoom).toBe(there.zoom);
    expect(moves()).toEqual([[overThere, { duration: 300 }]]);
    expect(shown()).toBe(true);
  });

  describe('with the list open across a narrow map', () => {
    const FRAME = { width: 375, height: 420 };
    let panel = { width: 318, bottom: 210 };

    /** The point that many pixels below the top of the view at HERE. */
    const at = (y: number): LngLatLike => {
      const { north, south } = boundsOf(HERE);
      return [HERE.lng, north - (y * (north - south)) / FRAME.height];
    };
    /** Where that latitude ends up on screen once the map has moved to `center`. */
    const pixelOf = (lat: number, center: LngLatLike): number => {
      const { north, south } = boundsOf({ lng: center[0], lat: center[1], zoom: HERE.zoom });
      return ((north - lat) * FRAME.height) / (north - south);
    };

    beforeEach(() => {
      panel = { width: 318, bottom: 210 };
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        if (this.id === 'map') return { ...FRAME, top: 0, left: 0, bottom: 420 } as DOMRect;
        if (this.id === 'panel') return { ...panel, top: 8, left: 8, right: 326 } as DOMRect;
        return { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 } as DOMRect;
      });
    });

    afterEach(() => {
      vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockRestore();
      vi.unstubAllGlobals();
      host.context = undefined;
    });

    it('moves the nearest place out from under the list, at the same zoom', async () => {
      for (const change of [() => press(NEXT), () => press(RESEARCH)]) {
        answerWith(found([at(40), at(150)]));
        await change();
        expectCamera(current().created, HERE);
        const [center, options] = moves()[0] ?? [];
        expect(options).toEqual({ duration: 300 });
        // The middle of what the list leaves free.
        expect(pixelOf(at(150)[1], center as LngLatLike)).toBeCloseTo(315, 6);
      }
    });

    it('does not move while one place is clear of the list', async () => {
      answerWith(found([at(40), at(150), at(212)]));
      await press(NEXT);
      expectKept(HERE);
      await press(RESEARCH);
      expectKept(HERE);
    });

    it('counts places under the bars of the host as hidden too', async () => {
      host.context = { displayMode: 'fullscreen', platform: 'mobile' };
      vi.stubGlobal('innerWidth', FRAME.width);
      answerWith(found([at(40), at(300)]));
      await press(NEXT);
      const [center] = moves()[0] ?? [];
      // The prompt bar and home bar take the lowest 139 pixels.
      expect(pixelOf(at(300)[1], center as LngLatLike)).toBeCloseTo((210 + 281) / 2, 6);
    });

    it('leaves a frame with the list beside the map alone', async () => {
      panel = { width: 180, bottom: 400 };
      answerWith(found([at(40)]));
      await press(NEXT);
      expectKept(HERE);
    });
  });

  it('goes to the nearest place of a category when none is in view', async () => {
    drag({ lng: 127.2, lat: 37.4, zoom: 16 });
    await pickCategory('카페');
    expect(moves()).toEqual([[AROUND_HERE[0], { duration: 300 }]]);
  });

  it('goes to the nearest place on switching back from addresses to a view without one', async () => {
    const away = { lng: 127.2, lat: 37.4, zoom: 16 };
    drag(away);
    await pickView('주소');
    await pickView('장소');
    expectCamera(current().created, away);
    expect(moves()).toEqual([[AROUND_HERE[1], { duration: 300 }]]);
  });

  it('stays where the user went while waiting for a page', async () => {
    let deliver: (value: unknown) => void = () => undefined;
    host.callServerTool.mockImplementation(() => new Promise((resolve) => (deliver = resolve)));
    await press(NEXT);
    drag(THERE);
    deliver(answer(found(AROUND_HERE)));
    await settled();
    expectKept(THERE);
  });

  it('does not move for a new theme, even with no place in view', async () => {
    const away = { lng: 127.2, lat: 37.4, zoom: 16 };
    drag(away);
    await changeTheme('dark');

    expectKept(away);
    expect(shown()).toBe(true);
  });

  it('fits the addresses, and comes back to the view the places were in', async () => {
    drag(THERE);
    await pickView('주소');
    expect(fits()).toEqual([[FAR_AWAY]]);

    current().camera = { lng: FAR_AWAY[0], lat: FAR_AWAY[1], zoom: 17 };
    await changeTheme('dark');
    expect(fits()).toEqual([[FAR_AWAY]]);

    await pickView('장소');
    expectKept(THERE);
  });

  it('comes back to the searched view when the addresses came first', async () => {
    answerWith(found([], [FAR_AWAY]));
    await searchAgainAt(THERE);
    expect(fits()).toEqual([[FAR_AWAY]]);

    answerWith(found(AROUND_HERE));
    await press('[data-rail="panel"]');
    const select = document.querySelector<HTMLSelectElement>('.map-rail select');
    expect(select).not.toBeNull();
    if (select) select.value = 'en';
    select?.dispatchEvent(new Event('change', { bubbles: true }));
    await settled();
    expectKept(THERE);
  });

  it('follows the redrawn map when the theme changes while searching', async () => {
    let deliver: (value: unknown) => void = () => undefined;
    host.callServerTool.mockImplementation(() => new Promise((resolve) => (deliver = resolve)));
    await searchAgainAt(THERE);
    await changeTheme('dark');
    const further = { ...THERE, lat: THERE.lat + 0.001 };
    drag(further);
    deliver(answer(found(AROUND_HERE)));
    await settled();

    expectKept(further);
  });

  it('keeps the view after a failed page, and after a failed search', async () => {
    host.callServerTool.mockImplementation(() => Promise.resolve({ isError: true, content: [] }));
    await press(NEXT);
    expect(maps).toHaveLength(2);
    await searchAgainAt(THERE);
    await changeTheme('dark');

    expectKept(THERE);
    // The failed area is still unsearched, so the slightest move offers it again.
    drag(THERE);
    expect(shown()).toBe(true);
  });

  it('fits again once a new result arrives, even while a page is on its way', async () => {
    let deliver: (value: unknown) => void = () => undefined;
    host.callServerTool.mockImplementation(() => new Promise((resolve) => (deliver = resolve)));
    await press(NEXT);
    setLastToolArguments({ query: '제주', reqcount: 1 });
    await renderInto(found([FAR_AWAY]), meta('search'));
    expect(fits()).toEqual([[FAR_AWAY]]);
    await changeTheme('dark');
    expect(fits()).toEqual([[FAR_AWAY]]);

    deliver(answer(found(AROUND_HERE)));
    await settled();
    expect(fits()).toHaveLength(1);
  });
});

it('still fits pages and redraws of a result the user did not search again', async () => {
  drag(HERE);
  await changeTheme('dark');
  expect(fits()).toHaveLength(1);
  await press(NEXT);
  expect(fits()).toHaveLength(1);
  await pickCategory('카페');
  expect(fits()).toHaveLength(1);
  expect(shown()).toBe(false);
});
