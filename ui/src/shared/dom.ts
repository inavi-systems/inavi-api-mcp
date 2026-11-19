/** Small DOM helpers used across the view. */

export function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`필수 DOM 요소를 찾을 수 없습니다: #${id}`);
  }
  return element as T;
}

/** Always pass values through this before inserting them into an HTML string. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDistance(meters: number | undefined): string {
  if (meters === undefined) return '-';
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)}km` : `${meters}m`;
}

export function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined) return '-';
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}시간 ${minutes}분` : `${minutes}분`;
}

/**
 * Duration for a single section.
 *
 * Route sections are often a few seconds long, which rounds to "0 min" in minutes.
 * formatDuration suits the total duration, but sections use this.
 */
export function formatShortDuration(seconds: number | undefined): string {
  if (seconds === undefined) return '-';
  if (seconds < 60) return `${Math.round(seconds)}초`;
  return formatDuration(seconds);
}

export function formatCurrency(won: number | undefined): string {
  if (won === undefined) return '-';
  return `${won.toLocaleString('ko-KR')}원`;
}
