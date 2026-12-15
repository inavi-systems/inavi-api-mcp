import type { RouteTimeSlot, ToolPayloadData } from '../shared/payload';
import { formatDuration } from '../shared/dom';

/**
 * Turns candidate times (`times[]`) from predicted route search into sidebar rows. Empty for
 * real-time search.
 *
 * **No `Date`.** The template runs in the browser on that device's time zone, so
 * `new Date(iso).getHours()` varies with the viewer's location. The server pins times to Korea
 * time (`src/tools/route/kst-time.ts`), so read them straight from the string.
 */
const ISO_PARTS = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/;

export function predictedTimeRows(data: ToolPayloadData | undefined): [string, string][] {
  const slots = (data?.times ?? []).filter(
    (slot) => slot.departAt !== undefined || slot.arriveAt !== undefined,
  );
  if (slots.length === 0) return [];

  // With one cell there is nothing to compare. Write start and end on separate rows for
  // readability.
  if (slots.length === 1) {
    const only = slots[0] as RouteTimeSlot;
    return [
      ['출발 시각', describeMoment(only.departAt)],
      ['도착 예정', describeMoment(only.arriveAt)],
    ].filter((row): row is [string, string] => row[1] !== '-');
  }

  return slots.map((slot) => [slotLabel(slot), slotValue(slot)]);
}

/**
 * Not written as "30 min earlier": the server sets the interval, so write the departure time
 * itself.
 */
function slotLabel(slot: RouteTimeSlot): string {
  const clock = clockOf(slot.departAt) ?? clockOf(slot.arriveAt) ?? '-';
  return slot.index === 0 ? `${clock} 출발 (요청)` : `${clock} 출발`;
}

function slotValue(slot: RouteTimeSlot): string {
  const arrival = clockOf(slot.arriveAt);
  return [formatDuration(slot.spend_time), arrival && `${arrival} 도착`]
    .filter(Boolean)
    .join(' · ');
}

/** One line including the date. Used when there is only one slot. */
function describeMoment(iso: string | undefined): string {
  const parts = ISO_PARTS.exec(iso?.trim() ?? '');
  if (!parts) return '-';

  return `${Number(parts[2])}월 ${Number(parts[3])}일 ${parts[4]}:${parts[5]}`;
}

/** Hours and minutes only. Picking within the same day, so the date is dropped. */
function clockOf(iso: string | undefined): string | undefined {
  const parts = ISO_PARTS.exec(iso?.trim() ?? '');
  return parts ? `${parts[4]}:${parts[5]}` : undefined;
}
