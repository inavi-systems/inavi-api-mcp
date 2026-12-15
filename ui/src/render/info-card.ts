import { escapeHtml } from '../shared/dom';

/**
 * Card drawn inside an InfoWindow. **Every info window on the map uses this.**
 *
 * Separate markup per result meant fixing one left others in the old look.
 *
 * Header with title and category chip, body with tagged address lines, then phone and short meta.
 */
export interface InfoCard {
  title: string;
  /** Chip under the title. Category or kind in a word. */
  chip?: string;
  /** Tagged rows. Rows with empty values are **not built.** */
  rows?: [label: string, value: string | undefined][];
  /** A line written without a tag, like a phone number. */
  tel?: string;
  /** Small trailing lines like distance or coordinates. */
  meta?: string[];
}

export function infoCardHtml(card: InfoCard): string {
  const rows = (card.rows ?? [])
    .filter((row): row is [string, string] => Boolean(row[1]))
    .map(
      ([label, value]) =>
        `<div class="iw-row"><span class="iw-label">${escapeHtml(label)}</span>` +
        `<span class="iw-value">${escapeHtml(value)}</span></div>`,
    )
    .join('');

  const meta = (card.meta ?? [])
    .filter(Boolean)
    .map((line) => `<div class="iw-meta">${escapeHtml(line)}</div>`)
    .join('');

  const tel = card.tel ? `<div class="iw-tel">${escapeHtml(card.tel)}</div>` : '';
  const body = rows + tel + meta;

  return `
    <div class="iw">
      <div class="iw-head">
        <strong class="iw-title">${escapeHtml(card.title)}</strong>
        ${card.chip ? `<span class="iw-chip">${escapeHtml(card.chip)}</span>` : ''}
      </div>
      ${body ? `<div class="iw-body">${body}</div>` : ''}
    </div>
  `;
}
