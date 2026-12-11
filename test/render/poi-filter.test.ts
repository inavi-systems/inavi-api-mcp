// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  ALL_CATEGORIES,
  filterPoiByCategory,
  listPoiCategories,
} from '../../ui/src/panel/poi-filter';
import type { ToolPayload } from '../../ui/src/shared/payload';

function payloadOf(...categories: (string | undefined)[]): ToolPayload {
  return {
    data: {
      totalcount: categories.length,
      poi: categories.map((catename, index) => ({
        poiid: index,
        name1: `장소 ${index}`,
        dpx: '127.1',
        dpy: '37.4',
        catename,
      })),
    },
  };
}

describe('listPoiCategories', () => {
  it('collects only categories that actually appear in the results, without duplicates', () => {
    expect(listPoiCategories(payloadOf('카페', '음식점', '카페'))).toEqual(['음식점', '카페']);
  });

  it('does not count items without a category', () => {
    expect(listPoiCategories(payloadOf('카페', undefined, '  '))).toEqual(['카페']);
  });

  it('empty list when not a search result', () => {
    expect(listPoiCategories(undefined)).toEqual([]);
    expect(listPoiCategories({ data: { adm: [] } })).toEqual([]);
  });
});

describe('filterPoiByCategory', () => {
  it('keeps only the chosen category', () => {
    const filtered = filterPoiByCategory(payloadOf('카페', '음식점', '카페'), '카페');

    expect(filtered?.data?.poi?.map((p) => p.catename)).toEqual(['카페', '카페']);
  });

  it('leaves counts untouched — the summary pairs them as "N건 · 전체 M건"', () => {
    const filtered = filterPoiByCategory(payloadOf('카페', '음식점', '쇼핑'), '카페');

    // `poi.length` gives the filtered count; `totalcount` and `poitotalcount` the original.
    // Reducing the counts here too would make "showing 4 of 19" impossible.
    expect(filtered?.data?.poi).toHaveLength(1);
    expect(filtered?.data?.totalcount).toBe(3);
  });

  it('does not mutate the original', () => {
    const payload = payloadOf('카페', '음식점');
    filterPoiByCategory(payload, '카페');

    expect(payload.data?.poi).toHaveLength(2);
    expect(payload.data?.totalcount).toBe(2);
  });

  it('returns the original as-is when all is chosen', () => {
    const payload = payloadOf('카페', '음식점');

    expect(filterPoiByCategory(payload, ALL_CATEGORIES)).toBe(payload);
  });

  it('returns the same object when there is nothing to filter', () => {
    // render-host uses object identity to decide whether to keep the filter.
    const payload = payloadOf('카페', '카페');

    expect(filterPoiByCategory(payload, '카페')).toBe(payload);
  });

  it('becomes an empty list when a missing category is chosen', () => {
    const filtered = filterPoiByCategory(payloadOf('카페'), '주유소');

    expect(filtered?.data?.poi).toEqual([]);
    expect(filtered?.data?.totalcount).toBe(1);
  });

  it('leaves non-search results untouched', () => {
    const payload: ToolPayload = { data: { adm: [] } };

    expect(filterPoiByCategory(payload, '카페')).toBe(payload);
  });
});
