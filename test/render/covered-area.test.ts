// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { centerAbove, FIT_PADDING, fitPadding, fitPaddingBelow } from '../../ui/src/map/fit-area';

vi.mock('../../ui/src/host/app-instance', () => ({ app: { getHostContext: () => undefined } }));

const { coveredArea } = await import('../../ui/src/host/covered-area');

const phone = { fullscreen: true, width: 375, coarsePointer: true };
const insets = (top: number, bottom: number) => ({
  safeAreaInsets: { top, bottom, left: 0, right: 0 },
});

describe('coveredArea', () => {
  it('covers nothing inline or on a desktop, whatever the insets say', () => {
    const nothing = { top: 0, bottom: 0 };
    expect(coveredArea(insets(50, 34), { ...phone, fullscreen: false })).toEqual(nothing);
    expect(
      coveredArea({ platform: 'web' }, { fullscreen: true, width: 1300, coarsePointer: false }),
    ).toEqual(nothing);
    // A narrow desktop window is not a phone.
    expect(
      coveredArea({ platform: 'web' }, { fullscreen: true, width: 400, coarsePointer: false }),
    ).toEqual(nothing);
  });

  it('assumes the header and prompt bar when the host gives no insets', () => {
    expect(coveredArea(undefined, phone)).toEqual({ top: 105, bottom: 139 });
    expect(coveredArea(insets(0, 0), phone)).toEqual({ top: 105, bottom: 139 });
  });

  it('adds the bars to insets that hold only the notch and home bar', () => {
    expect(coveredArea(insets(50, 34), phone)).toEqual({ top: 96, bottom: 139 });
  });

  it('uses insets as they are when they already include the bars', () => {
    expect(coveredArea(insets(104, 139), phone)).toEqual({ top: 104, bottom: 139 });
  });

  it('uses only the given insets on wide touch screens', () => {
    const sideways = { ...phone, width: 812 };
    expect(coveredArea(insets(20, 21), sideways)).toEqual({ top: 20, bottom: 21 });
    expect(coveredArea(undefined, sideways)).toEqual({ top: 0, bottom: 0 });
  });
});

describe('fitPadding with covered areas', () => {
  it('adds them above and below', () => {
    expect(fitPadding(375, undefined, { top: 96, bottom: 139 })).toEqual({
      top: FIT_PADDING + 96,
      bottom: FIT_PADDING + 139,
      left: FIT_PADDING,
      right: FIT_PADDING,
    });
  });
});

describe('a panel lying across the map', () => {
  it('fits results into the space below it', () => {
    expect(fitPaddingBelow(420, 210, 0)).toEqual({
      top: 250,
      bottom: 28,
      left: FIT_PADDING,
      right: FIT_PADDING,
    });
    expect(fitPaddingBelow(420, 300, 0)).toBeUndefined();
  });

  it('centers above a picked row so its pin lands lower', () => {
    const view = { latSpan: 0.04, mapHeight: 400, zoomChange: 1 };
    // 100px down at twice the scale is 0.005 degrees.
    const [lng, lat] = centerAbove([127, 37], 100, view);
    expect(lng).toBe(127);
    expect(lat).toBeCloseTo(37.005, 9);
  });
});
