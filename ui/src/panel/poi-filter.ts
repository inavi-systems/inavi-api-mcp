import type { ToolPayload } from '../shared/payload';

/**
 * Filters search results by category. **Calls neither the server nor the model**: only redraws.
 *
 * There is no distance filter. The response's `distance` is filled **only for searches with a
 * reference point** (`spopt=1`/`2`); the model's first keyword search returns all `0` (measured).
 */

/** State that filters nothing. Matches "all" in the dropdown. */
export const ALL_CATEGORIES = '';

/** Keeps only categories that actually appear in the results. No picking absent categories. */
export function listPoiCategories(payload: ToolPayload | undefined): string[] {
  const names = new Set<string>();
  for (const poi of payload?.data?.poi ?? []) {
    const name = poi.catename?.trim();
    if (name) names.add(name);
  }
  return [...names].sort((a, b) => a.localeCompare(b, 'ko'));
}

/**
 * Builds a new result with only the picked category. The original is untouched.
 *
 * With nothing to filter, returns the original as-is: redraws decide whether to keep the filter
 * by object identity (render-host), so no needless new object is made.
 */
export function filterPoiByCategory(
  payload: ToolPayload | undefined,
  category: string,
): ToolPayload | undefined {
  if (!payload || category === ALL_CATEGORIES) return payload;

  const poi = payload.data?.poi;
  if (!Array.isArray(poi)) return payload;

  const kept = poi.filter((item) => item.catename?.trim() === category);
  if (kept.length === poi.length) return payload;

  // **Counts are left alone.** The summary shows filtered and original counts together, like
  // "4 places / 19 total" (`buildSummary` in render/search.ts), meaning "viewing 4 of 19".
  // Reducing the count here would break that pairing.
  return { ...payload, data: { ...payload.data, poi: kept } };
}
