// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageTotal, renderPager } from '../../ui/src/panel/pager';

/**
 * Paging. The next results used to be reachable **only by retyping the prompt**.
 */

let host: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = '<div id="pager" hidden></div>';
  host = document.getElementById('pager') as HTMLElement;
});

const range = () => document.querySelector('.pager-range')?.textContent;
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('.pager-button')];

describe('renderPager', () => {
  it('is not created when everything fits on one page', () => {
    // It tells nothing and only takes up space.
    renderPager(host, { start: 0, count: 30, total: 12, onMove: vi.fn() });

    expect(host.hidden).toBe(true);
    expect(buttons()).toHaveLength(0);
  });

  it('shows the current page as a human-counted number (from 1)', () => {
    renderPager(host, { start: 20, count: 20, total: 263, onMove: vi.fn() });

    expect(host.hidden).toBe(false);
    expect(range()).toBe('21–40 / 263건');
  });

  it('previous is disabled on the first page', () => {
    renderPager(host, { start: 0, count: 20, total: 263, onMove: vi.fn() });

    expect(buttons()[0]?.disabled).toBe(true);
    expect(buttons()[1]?.disabled).toBe(false);
  });

  it('next is disabled on the last page', () => {
    // One more call at the end returns nothing and shows "결과 없음" (no results), which is not
    // really a page turn.
    renderPager(host, { start: 260, count: 20, total: 263, onMove: vi.fn() });

    expect(range()).toBe('261–263 / 263건');
    expect(buttons()[1]?.disabled).toBe(true);
  });

  it('paging calls again with the start number', () => {
    const onMove = vi.fn();
    renderPager(host, { start: 20, count: 20, total: 263, onMove });

    buttons()[1]?.click();
    expect(onMove).toHaveBeenLastCalledWith(40);

    buttons()[0]?.click();
    expect(onMove).toHaveBeenLastCalledWith(0);
  });

  it('leaves the slot empty when there is no value', () => {
    renderPager(host, { start: 0, count: 20, total: 263, onMove: vi.fn() });
    renderPager(host, undefined);

    expect(host.hidden).toBe(true);
    expect(host.innerHTML).toBe('');
  });
});

describe('pageTotal', () => {
  it('geocoding counts by totalcount — admtotalcount is the count received this time', () => {
    // Real response to a 10-result `남양` request (2026-10-20). Trusting admtotalcount makes the
    // pager row disappear.
    const data = { totalcount: 17, admtotalcount: 10, admcount: 10 };

    expect(pageTotal(data, 'address', 'geocode_address')).toBe(17);
  });

  it('integrated search counts by the type being viewed', () => {
    const data = { totalcount: 120, poitotalcount: 100, admtotalcount: 20 };

    expect(pageTotal(data, 'place', 'search_places')).toBe(100);
    expect(pageTotal(data, 'address', 'search_places')).toBe(20);
  });

  it('counts by totalcount when per-type counts are missing — nearby category search', () => {
    expect(pageTotal({ totalcount: 119 }, 'place', 'search_nearby_category')).toBe(119);
  });
});
