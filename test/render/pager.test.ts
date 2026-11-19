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
  it('한 쪽에 다 들어오면 만들지 않는다', () => {
    // It tells nothing and only takes up space.
    renderPager(host, { start: 0, count: 30, total: 12, onMove: vi.fn() });

    expect(host.hidden).toBe(true);
    expect(buttons()).toHaveLength(0);
  });

  it('사람이 세는 번호(1부터)로 지금 쪽을 적는다', () => {
    renderPager(host, { start: 20, count: 20, total: 263, onMove: vi.fn() });

    expect(host.hidden).toBe(false);
    expect(range()).toBe('21–40 / 263건');
  });

  it('첫 쪽에서는 이전이 눌리지 않는다', () => {
    renderPager(host, { start: 0, count: 20, total: 263, onMove: vi.fn() });

    expect(buttons()[0]?.disabled).toBe(true);
    expect(buttons()[1]?.disabled).toBe(false);
  });

  it('마지막 쪽에서는 다음이 눌리지 않는다', () => {
    // One more call at the end returns nothing and shows "결과 없음" (no results), which is not
    // really a page turn.
    renderPager(host, { start: 260, count: 20, total: 263, onMove: vi.fn() });

    expect(range()).toBe('261–263 / 263건');
    expect(buttons()[1]?.disabled).toBe(true);
  });

  it('쪽을 넘기면 시작 번호로 다시 부른다', () => {
    const onMove = vi.fn();
    renderPager(host, { start: 20, count: 20, total: 263, onMove });

    buttons()[1]?.click();
    expect(onMove).toHaveBeenLastCalledWith(40);

    buttons()[0]?.click();
    expect(onMove).toHaveBeenLastCalledWith(0);
  });

  it('값이 없으면 자리를 비운다', () => {
    renderPager(host, { start: 0, count: 20, total: 263, onMove: vi.fn() });
    renderPager(host, undefined);

    expect(host.hidden).toBe(true);
    expect(host.innerHTML).toBe('');
  });
});

describe('pageTotal', () => {
  it('지오코딩은 totalcount로 센다 — admtotalcount는 이번에 받은 건수다', () => {
    // Real response to a 10-result `남양` request (2026-10-20). Trusting admtotalcount makes the
    // pager row disappear.
    const data = { totalcount: 17, admtotalcount: 10, admcount: 10 };

    expect(pageTotal(data, 'address', 'geocode_address')).toBe(17);
  });

  it('통합 검색은 보고 있는 종류의 것으로 센다', () => {
    const data = { totalcount: 120, poitotalcount: 100, admtotalcount: 20 };

    expect(pageTotal(data, 'place', 'search_places')).toBe(100);
    expect(pageTotal(data, 'address', 'search_places')).toBe(20);
  });

  it('종류별 건수가 없으면 totalcount로 센다 — 주변 분류 검색', () => {
    expect(pageTotal({ totalcount: 119 }, 'place', 'search_nearby_category')).toBe(119);
  });
});
