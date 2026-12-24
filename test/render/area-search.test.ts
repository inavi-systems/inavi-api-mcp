// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import searchFixture from '../fixtures/search.response.json';
import type { InaviBounds } from '../../ui/src/map/inavi';
import { enveloped, meta } from './envelope';
import { createFakeInavi, FAKE_BOUNDS } from './fake-inavi';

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

// One map for the whole file: the template keeps the SDK it loaded first.
const fake = createFakeInavi();
sdk.inavi = fake.inavi;
let zoom = 13;
vi.spyOn(fake.map, 'getZoom').mockImplementation(() => zoom);

const { renderInto } = await import('../../ui/src/render-host');
const { setHostTheme } = await import('../../ui/src/map/theme');
const { setLastToolArguments } = await import('../../ui/src/host/tool-context');

const payload = enveloped(searchFixture, 'rename');
const EMPTY = { header: payload.header, data: { poitotalcount: 0, poicount: 0, poi: [] } };

const MOVED: InaviBounds = { south: 37.395, west: 127.105, north: 37.415, east: 127.125 };
const MOVED_ON: InaviBounds = { south: 37.405, west: 127.115, north: 37.425, east: 127.135 };

const answer = (body: unknown) => ({ content: [{ type: 'text', text: JSON.stringify(body) }] });
const researchButton = () => document.querySelector<HTMLElement>('.research-button');
const shown = () => researchButton()?.classList.contains('is-visible');
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The user drags the map there. */
function drag(to: InaviBounds): void {
  fake.emit('dragstart');
  fake.emit('dragend');
  fake.moveMap(to);
}

async function press(selector: string): Promise<void> {
  document.querySelector<HTMLElement>(selector)?.click();
  await settled();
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
  host.callServerTool.mockReset().mockImplementation(() => Promise.resolve(answer(payload)));
  zoom = 13;
  fake.moveMap(FAKE_BOUNDS);
  setLastToolArguments({ query: '카페', reqcount: 1 });
  await renderInto(structuredClone(payload), meta('search'));
  fake.fitCalls.length = 0;
  fake.mapViews.length = 0;
});

describe('searching the current view again', () => {
  it('keeps center and zoom, press after press', async () => {
    for (const [view, level] of [
      [MOVED, 16.2],
      [MOVED_ON, 15.4],
    ] as const) {
      zoom = level;
      drag(view);
      expect(shown()).toBe(true);
      const { lng, lat } = fake.map.getCenter();

      await press('.research-button');

      expect(fake.mapViews.at(-1)).toEqual({ center: [lng, lat], zoom: level });
      expect(shown()).toBe(false);
    }
    expect(fake.mapViews).toHaveLength(2);
    expect(fake.fitCalls).toEqual([]);
  });

  it('offers the search again once the user moves on from the new view', async () => {
    drag(MOVED);
    await press('.research-button');

    fake.moveMap(MOVED);
    expect(shown()).toBe(false);
    drag(MOVED_ON);
    expect(shown()).toBe(true);
  });

  it('stays where the user went while waiting, and offers that area right away', async () => {
    let deliver: (value: unknown) => void = () => undefined;
    host.callServerTool.mockImplementation(() => new Promise((resolve) => (deliver = resolve)));
    drag(MOVED);
    await press('.research-button');
    drag(MOVED_ON);
    const { lng, lat } = fake.map.getCenter();
    deliver(answer(payload));
    await settled();

    expect(fake.mapViews).toEqual([{ center: [lng, lat], zoom: 13 }]);
    expect(shown()).toBe(true);
    // Back on the searched area there is nothing new to search.
    drag(MOVED);
    expect(shown()).toBe(false);
  });

  it('keeps the view when the area has no results', async () => {
    host.callServerTool.mockImplementation(() => Promise.resolve(answer(EMPTY)));
    drag(MOVED);
    const { lng, lat } = fake.map.getCenter();
    await press('.research-button');

    expect(fake.mapViews).toEqual([{ center: [lng, lat], zoom: 13 }]);
    expect(fake.fitCalls).toEqual([]);
  });

  it('leaves the map alone when the search fails, and can be tried again', async () => {
    host.callServerTool.mockImplementation(() => Promise.resolve({ isError: true, content: [] }));
    drag(MOVED);
    await press('.research-button');

    expect(fake.mapViews).toEqual([]);
    expect(fake.fitCalls).toEqual([]);
    drag(MOVED);
    expect(shown()).toBe(true);
  });

  it('still fits when that result is paged or redrawn', async () => {
    drag(MOVED);
    await press('.research-button');
    await press('.pager-button[aria-label="다음 결과"]');

    expect(fake.fitCalls).toHaveLength(1);
    expect(fake.fitCalls[0]).toContainEqual([MOVED.west, MOVED.north]);

    await press('.research-button');
    setHostTheme('dark');
    await settled();
    expect(fake.fitCalls).toHaveLength(2);
  });
});
