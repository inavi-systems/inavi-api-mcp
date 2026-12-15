import { icon } from '../shared/icons';
import type { SearchTool, ToolPayload } from '../shared/payload';
import type { SearchView } from '../render/search';

/**
 * Paging for the result list.
 *
 * iNavi returns only `reqcount` items at a time and opens the next page via `startposition`
 * (0-based). Telling the model "show more" re-asks the same question; it does not turn the page.
 * The rule for picking the total count is in `pageTotal`.
 */

export interface PagerSpec {
  /** Index of the first result on this page (0-based). */
  start: number;
  /** Page size. */
  count: number;
  /** Total count. */
  total: number;
  /** Re-calls with the start index of the target page. */
  onMove: (start: number) => void;
}

/**
 * **Total count** for paging. Each tool reads a different field.
 *
 * - Unified search: the kind being viewed (`poitotalcount`, `admtotalcount`). Counting the combined
 *   `totalcount` would show more pages than exist on a places-only view.
 * - **Geocoding: `totalcount`.** Same name, but `admtotalcount` is **the count received this
 *   time**, not the total ("Namyang" asking 10 -> `admtotalcount: 10`, `totalcount: 17`; next page
 *   7/17, measured 2026-10-20). Trusting it read as one full page, so no pager showed.
 */
export function pageTotal(
  data: ToolPayload['data'],
  view: SearchView,
  tool: SearchTool,
): number | undefined {
  if (tool === 'geocode_address') return data?.totalcount;
  return (view === 'place' ? data?.poitotalcount : data?.admtotalcount) ?? data?.totalcount;
}

/**
 * Draws the pager row under the list. Leaves it empty when there is nothing to page.
 *
 * **Not built when everything fits on one page**: a `← 1–12 / 12 →` row takes space and tells
 * nothing. Search results often number under ten.
 */
export function renderPager(host: HTMLElement, spec?: PagerSpec): void {
  host.innerHTML = '';
  host.hidden = true;
  if (!spec || spec.total <= spec.count) return;

  const { start, count, total } = spec;
  const last = Math.min(start + count, total);
  const hasPrevious = start > 0;
  // **Trust the total count to detect the end.** Clicking next on the last page returns empty
  // results, showing "no results" while the old list stays: neither paged nor not paged.
  const hasNext = last < total;

  host.append(
    buildButton('chevron-left', '이전 결과', !hasPrevious, () => {
      spec.onMove(Math.max(0, start - count));
    }),
  );

  const range = document.createElement('span');
  range.className = 'pager-range';
  range.textContent = `${start + 1}–${last} / ${total}건`;
  host.append(range);

  host.append(
    buildButton('chevron-right', '다음 결과', !hasNext, () => {
      spec.onMove(start + count);
    }),
  );

  host.hidden = false;
}

function buildButton(
  name: 'chevron-left' | 'chevron-right',
  label: string,
  disabled: boolean,
  onClick: () => void,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'pager-button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = icon(name);
  button.disabled = disabled;
  if (!disabled) button.addEventListener('click', onClick);
  return button;
}
