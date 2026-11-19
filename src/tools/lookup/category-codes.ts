import table from '@/tools/lookup/data/category-codes.json';

/**
 * iNavi category code table. Bundled so lookups happen **without calling the API**.
 *
 * The table has 1,045 rows; shipping it whole as a resource would blow up the context. A search
 * tool is the only answer. Codes form a 6-digit hierarchy: the first 2 digits are the major
 * class, 4 digits the middle class, 6 digits the minor class. `path` includes parent names
 * because child names like "annex" or "other" mean nothing on their own.
 */
export interface CategoryCode {
  code: string;
  name: string;
  /** Path joining the parent categories. e.g. "쇼핑/편의 > 편의점 > CU" (Shopping > Conv. store > CU) */
  path: string;
}

const CATEGORIES = table as CategoryCode[];

export const CATEGORY_COUNT = CATEGORIES.length;

/**
 * Finds categories by name or code.
 *
 * Ranked as exact match, then prefix match, then substring match. Within the same rank,
 * **shorter codes (higher levels) come first**. When searching "카페" (cafe), `100600 카페` should
 * rank above `100604 스타벅스DT` to be useful.
 */
export function findCategoryCodes(query: string, limit: number): CategoryCode[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  // If a code was given verbatim, return only that entry.
  if (/^\d{2,6}$/.test(needle)) {
    const byCode = CATEGORIES.filter((entry) => entry.code.startsWith(needle));
    if (byCode.length > 0) return byCode.slice(0, limit);
  }

  const scored: { entry: CategoryCode; rank: number }[] = [];
  for (const entry of CATEGORIES) {
    const name = entry.name.toLowerCase();
    const rank = name === needle ? 0 : name.startsWith(needle) ? 1 : name.includes(needle) ? 2 : -1;
    if (rank >= 0) {
      scored.push({ entry, rank });
      continue;
    }
    // If the name does not match, also search the parent category path (so "편의점" finds GS25).
    if (entry.path.toLowerCase().includes(needle)) scored.push({ entry, rank: 3 });
  }

  scored.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.entry.code.replace(/0+$/, '').length - b.entry.code.replace(/0+$/, '').length ||
      a.entry.code.localeCompare(b.entry.code),
  );

  return scored.slice(0, limit).map(({ entry }) => entry);
}
