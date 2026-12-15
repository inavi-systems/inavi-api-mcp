/**
 * Tools for removing **duplicated fields** from responses. The body's `result` (boolean) is
 * removed by `envelope.ts` when the envelope is moved.
 *
 * These only drop fields whole, so **they can be restored from the remaining fields.** Unlike the
 * coordinate arrays (`split-coords.ts`), there is no input to reverse it, because restoring needs
 * no value kept by the server.
 *
 * Takes the `{ header, data }` structure produced by `toDataEnvelope` as input.
 */

import type { DataEnvelope } from '@/tools/common/envelope';

/** Distance and duration held by one RDM cell. `value` is numeric; `text` is human-readable. */
interface Measure {
  value?: number;
  text?: string;
  [key: string]: unknown;
}

interface Element {
  distance?: Measure;
  duration?: Measure;
  [key: string]: unknown;
}

/**
 * Removes `rows[].elements[].distance.text` and `.duration.text` from RDM responses.
 *
 * Both are derived directly from `value` in the same cell (all 6 measured cells match):
 *
 * ```
 * distance.text = round(value / 1000, 1) + " km"    18494 → "18.5 km"
 * duration.text = floor(value / 60)      + " mins"   2038 → "33 mins"
 * ```
 *
 * Moreover, `text` is rounded, so it **carries less information.** `text` can be built from
 * `value` but not the other way around. It uses English units (`km`, `mins`), so it would be
 * rewritten in a Korean conversation anyway.
 *
 * Each cell is 37.5 bytes. A 10×10 matrix wastes 3.7 KB on duplicates alone; 20×20, 15 KB.
 *
 * For an unknown shape, does nothing and returns the original as is.
 */
export function dropMatrixText(envelope: DataEnvelope): DataEnvelope {
  const elements = readElements(envelope);
  if (
    !elements.some(
      (element) => element.distance?.text !== undefined || element.duration?.text !== undefined,
    )
  ) {
    return envelope;
  }

  const body = structuredClone(envelope);
  for (const element of readElements(body)) {
    delete element.distance?.text;
    delete element.duration?.text;
  }
  return body;
}

function readElements(envelope: DataEnvelope): Element[] {
  const rows = envelope.data.rows;
  if (!Array.isArray(rows)) return [];

  const out: Element[] = [];
  for (const row of rows) {
    const elements = (row as { elements?: unknown } | null)?.elements;
    if (Array.isArray(elements)) out.push(...(elements as Element[]));
  }
  return out;
}
