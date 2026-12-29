/**
 * Expanding and collapsing "details" on list rows.
 *
 * A list row **shows only name and address** and collapses the rest (category, phone, distance,
 * coordinates) (`featureItem` in `render/result.ts`). At five lines per row only two and a half
 * rows fit on screen. The list is **for scanning which one to pick**; the
 * collapsed values are looked at after picking.
 *
 * The list is reinserted wholesale each time, so the listener is delegated **on the list, not
 * items** (like "to conversation"). Whether it was attached is marked **on the element itself**: a
 * module variable would leave it attached only to the old element when the list element changes.
 */
export function attachDetailToggles(list: HTMLElement): void {
  if (list.dataset.detailAttached) return;

  list.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const button = target.closest<HTMLButtonElement>('[data-detail], [data-stat-detail]');
    if (!button) return;

    // In metric lists the collapsible rows are **siblings** (`.stat-item.is-detail`). A list row
    // holds its collapsed part inside (`.result-detail`). One handler covers both.
    const stats =
      button.dataset.statDetail === undefined
        ? []
        : [...list.querySelectorAll<HTMLElement>('.stat-item.is-detail')];
    const inline = button.parentElement?.querySelector<HTMLElement>('.result-detail');
    const targets = stats.length > 0 ? stats : inline ? [inline] : [];
    if (targets.length === 0) return;

    const detail = targets[0] as HTMLElement;

    // Clicking a row flies the map to that pin, or picks start/end in route building.
    // Expanding/collapsing is different (marker-link.ts and render-host.ts also skip this button).
    event.stopPropagation();

    const open = detail.hidden;
    targets.forEach((node) => {
      node.hidden = !open;
    });
    button.textContent = open ? '접기' : '상세';
    button.classList.toggle('is-open', open);
    // On narrow frames the name and address are cut to one line until then (styles.css).
    button.closest('.result-item')?.classList.toggle('is-expanded', open);
  });

  list.dataset.detailAttached = 'true';
}
