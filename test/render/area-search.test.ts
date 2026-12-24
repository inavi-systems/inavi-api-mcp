// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import searchFixture from '../fixtures/search.response.json';
import type { InaviBounds, LngLatLike } from '../../ui/src/map/inavi';
import type { ToolPayload } from '../../ui/src/shared/payload';
import { enveloped, meta } from './envelope';
import { createFakeInavi } from './fake-inavi';

/**
 * `현재 지도에서 재검색` (search this area) must leave the view where the user put it. Fitting the
 * searched area with padding around it zoomed the map out a step further on every press.
 */

const host = vi.hoisted(() => ({ callServerTool: vi.fn() }));
const sdk = vi.hoisted(() => ({ inavi: undefined as unknown }));

vi.mock('../../ui/src/host/app-instance', () => ({
  app: {
    callServerTool: host.callServerTool,
    getHostContext: () => undefined,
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
