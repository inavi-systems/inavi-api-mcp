// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import routeTimeFixture from '../fixtures/route-time.response.json';
import routeFixture from '../fixtures/route.response.json';
import { predictedTimeRows } from '../../ui/src/render/route-times';
import { renderRoute } from '../../ui/src/render/route';
import { enveloped } from './envelope';
import { createFakeInavi } from './fake-inavi';
import type { ToolPayload } from '../../ui/src/shared/payload';

/**
 * What the server's `mergeRouteTimes` does. Fixtures are raw, so times are still split into
 * five numbers.
 */
function mergedTimes(payload: ToolPayload): ToolPayload {
  const slots = (payload.data as { times?: Record<string, unknown>[] } | undefined)?.times ?? [];
  for (const slot of slots) {
    slot.departAt = toIso(slot.start_time);
    slot.arriveAt = toIso(slot.end_time);
    delete slot.start_time;
    delete slot.end_time;
  }
  return payload;
}

function toIso(time: unknown): string {
  const { year, month, day, hour, minutes } = time as Record<string, number>;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minutes)}:00+09:00`;
}

const predictedPayload = mergedTimes(enveloped(routeTimeFixture, 'unwrap'));
const livePayload = enveloped(routeFixture, 'unwrap');

describe('predictedTimeRows', () => {
  it('real-time search has no times, so no row is created', () => {
    expect(livePayload.data?.times).toBeUndefined();
    expect(predictedTimeRows(livePayload.data)).toEqual([]);
    expect(predictedTimeRows(undefined)).toEqual([]);
    expect(predictedTimeRows({ times: [] })).toEqual([]);
  });

  it('with one slot, writes departure and arrival with the date, one row each', () => {
    const rows = predictedTimeRows({
      times: [
        {
          index: 0,
          spend_time: 2940,
          departAt: '2026-09-30T08:00:00+09:00',
          arriveAt: '2026-09-30T08:49:00+09:00',
        },
      ],
    });

    expect(rows).toEqual([
      ['출발 시각', '9월 30일 08:00'],
      ['도착 예정', '9월 30일 08:49'],
    ]);
  });

  it('compareNearby has one row per slot and marks only the base slot with (요청)', () => {
    const rows = predictedTimeRows(predictedPayload.data);

    expect(rows).toEqual([
      ['07:30 출발', '42분 · 08:12 도착'],
      ['08:00 출발 (요청)', '49분 · 08:49 도착'],
      ['08:30 출발', '45분 · 09:15 도착'],
    ]);
  });

  it('does not count slots without times', () => {
    expect(predictedTimeRows({ times: [{ index: 0, spend_time: 100 }] })).toEqual([]);
  });

  it('writes the row even when only the arrival time is given (asked with arriveAt)', () => {
    const rows = predictedTimeRows({
      times: [{ index: 0, spend_time: 1800, arriveAt: '2026-09-30T09:00:00+09:00' }],
    });

    expect(rows).toEqual([['도착 예정', '9월 30일 09:00']]);
  });

  it('shows Korean time as-is even when the host time zone differs', () => {
    const slot = {
      index: 0,
      spend_time: 2940,
      departAt: '2026-09-30T08:00:00+09:00',
      arriveAt: '2026-09-30T08:49:00+09:00',
    };

    // Had it gone through Date, a UTC host would have shown 23:00 the previous day.
    expect(new Date(slot.departAt).getUTCHours()).toBe(23);
    expect(predictedTimeRows({ times: [slot] })[0]).toEqual(['출발 시각', '9월 30일 08:00']);
  });
});

describe('predicted time rows of renderRoute', () => {
  it('predictive search shows candidate times in the sidebar', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderRoute(inavi, map, predictedPayload);

    expect(result.listHtml).toContain('08:00 출발 (요청)');
    expect(result.listHtml).toContain('49분 · 08:49 도착');
  });

  it('real-time search has no time row at all', () => {
    const { inavi, map } = createFakeInavi();

    const result = renderRoute(inavi, map, livePayload);

    expect(result.listHtml).not.toContain('출발');
    expect(result.listHtml).not.toContain('도착 예정');
    // The default rows stay as they are.
    expect(result.listHtml).toContain('총 거리');
    expect(result.listHtml).toContain('탐색 옵션');
  });
});
