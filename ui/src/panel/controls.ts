import { ALL_CATEGORIES } from './poi-filter';
import type { SearchCounts, SearchView } from '../render/search';

/**
 * Step 2: narrow the results. One cell attached below the sidebar summary line.
 *
 * **Calls neither the server nor the model.** It only picks what to show from results already
 * received and redraws. So it lives in the result panel, not the map rail (map-rail.ts): it
 * belongs to the results.
 *
 * Both appear **only when there is something to pick**. Otherwise nothing is built and `false`
 * is returned so the caller can hide the toggle handle too.
 */
export interface ResultFilterOptions {
  /** Place/address switch. Built only when both arrived; with just one there is nothing to pick. */
  resultViews?: {
    selected: SearchView;
    counts: SearchCounts;
    onChange: (view: SearchView) => void;
  };
  /** Category filter. Not built when there is only one category, since there is nothing to pick. */
  categories?: {
    options: string[];
    selected: string;
    onChange: (category: string) => void;
  };
}

/** @returns True if anything was built. */
export function mountResultFilters(host: HTMLElement, options: ResultFilterOptions): boolean {
  host.innerHTML = '';

  const { resultViews, categories } = options;
  const hasViews = Boolean(
    resultViews && resultViews.counts.place > 0 && resultViews.counts.address > 0,
  );
  const hasCategories = Boolean(categories && categories.options.length > 1);

  if (resultViews && hasViews) {
    host.append(buildViewSwitch(resultViews));
  }
  if (categories && hasCategories) {
    host.append(
      buildSelect(
        '분류',
        [
          { id: ALL_CATEGORIES, label: '전체' },
          ...categories.options.map((name) => ({ id: name, label: name })),
        ],
        categories.selected,
        categories.onChange,
      ),
    );
  }

  return hasViews || hasCategories;
}

/**
 * Place/address switch.
 *
 * tab existing at all** signals results on the other side too (built only when both exist).
 * The count and "view" label were removed: the summary line already gives the count, and **the
 */
function buildViewSwitch(views: NonNullable<ResultFilterOptions['resultViews']>): HTMLElement {
  const group = document.createElement('div');
  group.className = 'view-switch';
  group.setAttribute('role', 'group');

  for (const [view, label] of [
    ['place', '장소'],
    ['address', '주소'],
  ] as [SearchView, string][]) {
    const active = views.selected === view;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = active ? 'view-switch-button is-active' : 'view-switch-button';
    button.setAttribute('aria-pressed', String(active));
    button.textContent = label;
    button.addEventListener('click', () => {
      if (!active) views.onChange(view);
    });
    group.append(button);
  }

  return group;
}

function buildSelect(
  label: string,
  options: { id: string; label: string }[],
  selected: string,
  onChange: (id: string) => void,
): HTMLElement {
  const wrapper = document.createElement('label');
  wrapper.className = 'map-control';

  const text = document.createElement('span');
  text.className = 'map-control-label';
  text.textContent = label;

  const select = document.createElement('select');
  options.forEach((option) => {
    const element = document.createElement('option');
    element.value = option.id;
    element.textContent = option.label;
    element.selected = option.id === selected;
    select.appendChild(element);
  });
  select.addEventListener('change', () => {
    onChange(select.value);
  });

  wrapper.append(text, select);
  return wrapper;
}
