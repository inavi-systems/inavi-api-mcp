/**
 * Time conversion for predicted routing: splits input ISO into the year/month/day/hour/minute
 * iNavi accepts, and merges year/month/day/hour/minute in response `times[]` into one ISO string.
 *
 * **Always in Korea time.**
 */

import type { DataEnvelope } from '@/tools/common/envelope';

/** iNavi takes Korean wall-clock time. It serves South Korea only, so this can be fixed. */
const KST = 'Asia/Seoul';

/** ISO without an offset. Such values are read as Korea time. */
const NAIVE_ISO = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/;

interface DateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minutes: number;
}

/**
 * Splits an ISO string into the year/month/day/hour/minute the API takes. **Always in Korea time.**
 *
 * The stdio server is a child process launched by the host, so it inherits the host machine's
 * `TZ`. Using local-time getters on `new Date(iso)` sends the same input as different times
 * depending on the host's location: with `TZ=UTC`, `"…T08:00:00+09:00"` becomes 23:00 the
 * previous day.
 *
 * - Without an offset (`"2026-10-01T08:00"`), **treat it as Korea time.** Extracting directly
 *   from the string leaves no room for the host time zone to interfere.
 * - With an offset (`Z`, `+09:00`, `-04:00`), convert that instant to Korean wall-clock time.
 *   Asking with `"…T08:00:00-04:00"` from New York still goes out as 21:00 Korea time.
 */
export function toDateParts(iso: string): DateParts {
  const naive = NAIVE_ISO.exec(iso.trim());
  if (naive) {
    const parts = {
      year: Number(naive[1]),
      month: Number(naive[2]),
      day: Number(naive[3]),
      hour: Number(naive[4]),
      minutes: Number(naive[5]),
    };
    if (!isRealDate(parts)) throw unreadable(iso);
    return parts;
  }

  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) throw unreadable(iso);
  return seoulParts(at);
}

/** Reads an instant as Korean wall-clock year/month/day/hour/minute. */
function seoulParts(at: Date): DateParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: KST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);

  const read = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value);

  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minutes: read('minute'),
  };
}

/** Rejects dates not on the calendar, like February 30. A regex alone cannot catch these. */
function isRealDate({ year, month, day, hour, minutes }: DateParts): boolean {
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minutes > 59) return false;

  const at = new Date(Date.UTC(year, month - 1, day));
  return at.getUTCMonth() === month - 1 && at.getUTCDate() === day;
}

function unreadable(iso: string): Error {
  return new Error(
    `Could not read the time "${iso}". Pass it in ISO 8601 form, ` +
      'for example "2026-10-01T08:00:00". A time without a zone offset is read as Korean time.',
  );
}

/** Time held by one entry. The original sends year/month/day/hour/minute separately. */
interface ClockTime {
  year?: number;
  month?: number;
  day?: number;
  hour?: number;
  minutes?: number;
}

interface TimeSlot {
  start_time?: ClockTime;
  end_time?: ClockTime;
  departAt?: string;
  arriveAt?: string;
  [key: string]: unknown;
}

/**
 * Merges the `times[]` times in predicted routing responses into single ISO strings.
 *
 * ```
 * start_time: { year: 2026, month: 9, day: 30, hour: 7, minutes: 30 }
 *   → departAt: "2026-09-30T07:30:00+09:00"
 * ```
 *
 * **Returned with the same name and shape as the input.** If asked with `departAt`, each
 * candidate comes back with `departAt`. The model no longer has to reassemble five numbers.
 *
 * `+09:00` is not made up. iNavi covers South Korea only and requests are sent in Korean
 * wall-clock time (`toDateParts`), so responses are in Korea time as well.
 *
 * **Other fields are left untouched**: `index` and `spend_time` pass through. Real-time routing
 * responses without `times` (no time given) are left alone.
 */
export function mergeRouteTimes(envelope: DataEnvelope): DataEnvelope {
  const slots = readSlots(envelope);
  if (!slots.some((slot) => slot.start_time !== undefined || slot.end_time !== undefined)) {
    return envelope;
  }

  const body = structuredClone(envelope);
  for (const slot of readSlots(body)) {
    const departAt = toIso(slot.start_time);
    const arriveAt = toIso(slot.end_time);
    delete slot.start_time;
    delete slot.end_time;
    if (departAt !== undefined) slot.departAt = departAt;
    if (arriveAt !== undefined) slot.arriveAt = arriveAt;
  }
  return body;
}

function readSlots(envelope: DataEnvelope): TimeSlot[] {
  const times = envelope.data.times;
  return Array.isArray(times) ? (times as TimeSlot[]) : [];
}

/** Five numbers into one ISO string. If any is missing, does not merge; never fills gaps with 0. */
function toIso(time: ClockTime | undefined): string | undefined {
  if (!time) return undefined;
  const { year, month, day, hour, minutes } = time;
  if ([year, month, day, hour, minutes].some((part) => typeof part !== 'number')) return undefined;

  const pad = (value: number): string => String(value).padStart(2, '0');
  return (
    `${String(year).padStart(4, '0')}-${pad(month as number)}-${pad(day as number)}` +
    `T${pad(hour as number)}:${pad(minutes as number)}:00+09:00`
  );
}
