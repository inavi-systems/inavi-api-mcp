// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import searchFixture from '../fixtures/search.response.json';
import geocodeFixture from '../fixtures/geocode.response.json';
import { renderSearch } from '../../ui/src/render/search';
import { renderGeocode } from '../../ui/src/render/geocode';
import { detectKind, readAdmList } from '../../ui/src/shared/payload';
import { enveloped, meta } from './envelope';
import { createFakeInavi } from './fake-inavi';

const searchPayload = enveloped(searchFixture, 'rename');
const geocodePayload = enveloped(geocodeFixture, 'rename');

describe('detectKind', () => {
  it('identifies the tool only by the top-level keys of the raw response', () => {
    expect(detectKind(meta('search'))).toBe('search');
    expect(detectKind(meta('geocode'))).toBe('geocode');
    expect(detectKind(meta('walking-route'))).toBe('route');
    expect(detectKind(meta('boundary'))).toBe('boundary');
    expect(detectKind(meta('entry-points'))).toBe('entry-points');
    expect(detectKind(undefined)).toBeUndefined();
    expect(detectKind(meta('something-new'))).toBeUndefined();
  });
});

describe('renderSearch (based on a real integrated search response)', () => {
  it('converts POI dpx/dpy string coordinates to numbers to build markers', () => {
    const { inavi, map, markers } = createFakeInavi();
    const pois = searchPayload.data?.poi ?? [];

    const result = renderSearch(inavi, map, searchPayload);

    expect(markers).toHaveLength(pois.length);
    expect(result.coordinates).toHaveLength(pois.length);
    expect(result.coordinates[0]).toEqual([Number(pois[0]?.dpx), Number(pois[0]?.dpy)]);
    expect(
      result.coordinates.every(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat)),
    ).toBe(true);
  });

  it('passes cluster markers to the clusterer instead of attaching them to the map', () => {
    const { inavi, map, markers, clusterHandlers } = createFakeInavi();

    renderSearch(inavi, map, searchPayload);

    expect(markers.every((m) => m.attachedToMap === false)).toBe(true);
    expect([...clusterHandlers.keys()].sort()).toEqual(['click', 'mouseenter', 'mouseleave']);
  });

  it('fills the InfoWindow with that POI info on individual marker hover', () => {
    const { inavi, map, clusterHandlers, infoWindowContents } = createFakeInavi();
    renderSearch(inavi, map, searchPayload);

    // The clusterer gives each marker an id of the form `cluster_<n>_<index>s`.
    clusterHandlers.get('mouseenter')?.({
      target: { id: 'cluster_12_1s' },
      lngLat: { lng: 0, lat: 0 },
    });

    const name = searchPayload.data?.poi?.[1]?.name1 ?? '';
    expect(infoWindowContents[0]).toContain(name);
  });

  it('clicking a cluster zooms in one level', () => {
    const { inavi, map, clusterHandlers } = createFakeInavi();
    renderSearch(inavi, map, searchPayload);

    clusterHandlers.get('click')?.({ target: { cluster: true }, lngLat: { lng: 127, lat: 37 } });

    expect(map.flyTo).toHaveBeenCalledWith({ lng: 127, lat: 37 }, { zoom: 14, duration: 600 });
  });

  it('escapes POI names in the list HTML', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderSearch(inavi, map, {
      data: { poi: [{ name1: '<script>bad</script>', dpx: '127.1', dpy: '37.4' }] },
    });

    expect(result.listHtml).not.toContain('<script>');
    expect(result.listHtml).toContain('&lt;script&gt;');
  });

  it('skips items without coordinates', () => {
    const { inavi, map, markers } = createFakeInavi();

    const result = renderSearch(inavi, map, {
      data: { poi: [{ name1: '좌표 없음' }, { name1: '정상', dpx: '127.1', dpy: '37.4' }] },
    });

    expect(markers).toHaveLength(1);
    expect(result.coordinates).toEqual([[127.1, 37.4]]);
  });

  it('puts only places on the map when places and addresses arrive together', () => {
    const { inavi, map, markers } = createFakeInavi();

    const result = renderSearch(inavi, map, {
      data: {
        poi: [{ name1: '판교역', dpx: '127.1', dpy: '37.4' }],
        adm: [{ address: '경상남도 김해시', posx: '128.8', posy: '35.1' }],
      },
    });

    expect(markers).toHaveLength(1);
    expect(result.coordinates).toEqual([[127.1, 37.4]]);
    // The hidden side is still reported by count.
    expect(result.summary).toBe('장소 1건');
  });

  it('numbers pins and list rows from the page start, not from 1 on every page', () => {
    const { inavi, map, markers } = createFakeInavi();

    const result = renderSearch(inavi, map, searchPayload, { firstNumber: 21 });

    expect((markers[0]?.icon as HTMLElement).textContent).toBe('21');
    expect((markers[1]?.icon as HTMLElement).textContent).toBe('22');
    expect(result.listHtml).toContain('<b>21</b>');
    expect(result.listHtml).not.toContain('<b>1</b>');
  });
});

describe('renderGeocode (based on a real geocoding response)', () => {
  it('creates a map-attached marker for each candidate', () => {
    const { inavi, map, markers } = createFakeInavi();
    const candidates = readAdmList(geocodePayload.data);

    const result = renderGeocode(inavi, map, geocodePayload);

    expect(markers).toHaveLength(candidates.length);
    expect(markers.every((m) => m.attachedToMap)).toBe(true);
    expect(result.coordinates[0]).toEqual([
      Number(candidates[0]?.posx),
      Number(candidates[0]?.posy),
    ]);
  });

  it('shows the road-name address and coordinates together in the list', () => {
    const { inavi, map } = createFakeInavi();
    const first = readAdmList(geocodePayload.data)[0];

    const result = renderGeocode(inavi, map, geocodePayload);

    expect(result.listHtml).toContain(String(first?.roadname));
    expect(result.listHtml).toContain(Number(first?.posx).toFixed(6));
    expect(result.summary).toContain('좌표 후보');
  });

  it('returns a notice message when there are no results', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderGeocode(inavi, map, { data: { adm: [] } });

    expect(result.coordinates).toHaveLength(0);
    expect(result.summary).toBe('변환된 좌표가 없습니다.');
  });

  it('numbers candidates from the page start, the same on pins and list rows', () => {
    const { inavi, map, markers } = createFakeInavi();

    const result = renderGeocode(inavi, map, geocodePayload, { firstNumber: 11 });

    expect((markers[0]?.icon as HTMLElement).textContent).toBe('11');
    expect(result.listHtml).toContain('<b>11</b>');
  });
});
