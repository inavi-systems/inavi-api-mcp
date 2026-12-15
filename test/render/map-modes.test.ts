// @vitest-environment happy-dom
import { enveloped } from './envelope';
import { describe, expect, it, vi } from 'vitest';
import { startRoutePicker } from '../../ui/src/route-pick/route-picker';
import type { InaviMapMouseEvent } from '../../ui/src/map/inavi';
import reverseFixture from '../fixtures/reverse-geocode.response.json';
import { createFakeInavi } from './fake-inavi';

const found = enveloped(reverseFixture, 'rename');

function clickMap(
  handlers: Map<string, (e: InaviMapMouseEvent) => void>,
  lng: number,
  lat: number,
): void {
  handlers.get('click')?.({ lngLat: { lng, lat } });
}

/** Waits until the click handler finishes its async lookup. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('startRoutePicker', () => {
  function picker(onReady = vi.fn()) {
    const fake = createFakeInavi();
    const started = startRoutePicker(fake.inavi, fake.map, {
      lookup: () => Promise.resolve(found),
      onStatus: vi.fn(),
      onReady,
    });
    return { ...fake, picker: started, onReady };
  }

  it('builds a message when two places are picked from the list but **does not send it**', () => {
    const { picker: started, onReady, markers } = picker();

    started.add({ name: '판교역', position: [127.110862, 37.394834] });
    expect(onReady).not.toHaveBeenCalled();

    started.add({ name: '강남역', position: [127.027621, 37.497942] });

    expect(onReady).toHaveBeenCalledWith(
      '판교역(127.110862, 37.394834)에서 강남역(127.027621, 37.497942)까지 자동차 경로를 알려줘.',
      expect.objectContaining({ name: '판교역' }),
      expect.objectContaining({ name: '강남역' }),
    );
    // **The pin stays on the map.** Removing it would hide the destination the user picked.
    expect(markers).toHaveLength(2);
    expect(markers.every((marker) => marker.attachedToMap)).toBe(true);
  });

  it('picking again clears the pins and starts over from the origin', () => {
    const { picker: started, markers, onReady } = picker();

    started.add({ name: 'A', position: [127.1, 37.4] });
    started.add({ name: 'B', position: [127.2, 37.5] });
    started.reset();

    expect(markers.every((marker) => !marker.attachedToMap)).toBe(true);
    expect(started.add({ name: 'C', position: [127.3, 37.6] })).toBe('start');
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('can also pick by clicking the map', async () => {
    const { picker: started, mapHandlers, onReady } = picker();

    started.add({ name: '판교역', position: [127.11, 37.39] });
    clickMap(mapHandlers, 127.02, 37.49);
    await settle();

    // The clicked point's name and coordinates come from the reverse geocoding result.
    expect(onReady).toHaveBeenCalledWith(
      expect.stringContaining('삼환하이펙스A동'),
      expect.anything(),
      expect.anything(),
    );
  });

  it('picks by coordinates even when the name cannot be obtained', async () => {
    const fake = createFakeInavi();
    const onReady = vi.fn();
    const started = startRoutePicker(fake.inavi, fake.map, {
      lookup: () => Promise.reject(new Error('실패')),
      onStatus: vi.fn(),
      onReady,
    });

    started.add({ name: '판교역', position: [127.11, 37.39] });
    clickMap(fake.mapHandlers, 127.02, 37.49);
    await settle();

    expect(onReady).toHaveBeenCalledWith(
      expect.stringContaining('127.020000, 37.490000'),
      expect.anything(),
      expect.anything(),
    );
  });

  it('returns which slot was filled — the basis for marking the list row', () => {
    // If the caller tracked the step itself, it would drift from the picker. It gets the filled
    // slots directly.
    const { picker: started } = picker();

    expect(started.add({ name: 'A', position: [127.1, 37.4] })).toBe('start');
    expect(started.add({ name: 'B', position: [127.2, 37.5] })).toBe('end');
    // After two picks it waits for confirmation. No more picks meanwhile.
    expect(started.add({ name: 'C', position: [127.3, 37.6] })).toBeUndefined();
  });

  it('sets the pin at the numbered pin spot of the picked row and passes the entrance coordinates to the route', () => {
    // A POI has separate display (building center) and entrance coordinates. An S at the
    // entrance sits on a road about 100 m away, and users wonder "is that what I picked?"
    const { picker: started, markers, onReady } = picker();

    started.add({
      name: '판교역',
      position: [127.112525, 37.394727],
      pinPosition: [127.111412, 37.395],
    });

    expect(markers[0]?.position).toEqual([127.111412, 37.395]);

    started.add({ name: '서현역', position: [127.123774, 37.384753] });
    // The sentence carries the entrance coordinates.
    expect(onReady).toHaveBeenCalledWith(
      expect.stringContaining('127.112525, 37.394727'),
      expect.anything(),
      expect.anything(),
    );
  });

  it('cannot pick two places with the same entrance', () => {
    // 판교역 (KTX) and 판교역 (Gyeonggang Line) share `rpx/rpy`. Sent as is, origin and
    // destination match and routing fails.
    const fake = createFakeInavi();
    const onStatus = vi.fn();
    const onReady = vi.fn();
    const started = startRoutePicker(fake.inavi, fake.map, {
      lookup: () => Promise.resolve(found),
      onStatus,
      onReady,
    });

    started.add({ name: '판교역(KTX)', position: [127.112525, 37.394727] });
    const slot = started.add({ name: '판교역(경강선)', position: [127.112525, 37.394727] });

    expect(slot).toBeUndefined();
    expect(onReady).not.toHaveBeenCalled();
    expect(onStatus).toHaveBeenLastCalledWith(
      expect.stringContaining('차량 진입로가 같습니다'),
      'warn',
    );

    // Blocked, not finished. Picking another place continues.
    started.add({ name: '서현역', position: [127.123774, 37.384753] });
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('tells whether the origin or the destination is being picked', () => {
    // This is what list items use to show "출발지로"/"도착지로" (set as origin/destination).
    const fake = createFakeInavi();
    const onStep = vi.fn();
    const started = startRoutePicker(fake.inavi, fake.map, {
      lookup: () => Promise.resolve(found),
      onStatus: vi.fn(),
      onStep,
      onReady: vi.fn(),
    });

    expect(onStep).toHaveBeenLastCalledWith('start');

    started.add({ name: 'A', position: [127.1, 37.4] });
    expect(onStep).toHaveBeenLastCalledWith('end');
  });

  it('ignores map clicks while waiting for confirmation', async () => {
    // The handler is still attached, since `다시 고르기` (pick again) must be able to return.
    // Even so, a third point must not slip in.
    const { picker: started, mapHandlers, markers } = picker();

    started.add({ name: 'A', position: [127.1, 37.4] });
    started.add({ name: 'B', position: [127.2, 37.5] });
    clickMap(mapHandlers, 127.3, 37.6);
    await settle();

    expect(markers).toHaveLength(2);
  });

  it('cancelling clears the pins and removes the handler', () => {
    const { picker: started, mapHandlers, markers } = picker();

    started.add({ name: 'A', position: [127.1, 37.4] });
    started.add({ name: 'B', position: [127.2, 37.5] });
    started.cancel();

    expect(mapHandlers.size).toBe(0);
    expect(markers.every((marker) => !marker.attachedToMap)).toBe(true);
  });

  it('cancelling builds no message', () => {
    const { picker: started, mapHandlers, onReady } = picker();

    started.add({ name: 'A', position: [127.1, 37.4] });
    started.cancel();
    started.add({ name: 'B', position: [127.2, 37.5] });

    expect(onReady).not.toHaveBeenCalled();
    expect(mapHandlers.size).toBe(0);
  });
});
