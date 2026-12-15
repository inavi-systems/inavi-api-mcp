/**
 * Removes `isHighWay` from route responses.
 *
 * **Removed because it is wrong, not because it is duplicated.** The two fields dropped by
 * `drop-duplicates.ts` can be rebuilt from other fields in the same response, but this one has
 * nothing to rebuild from; it is simply incorrect.
 *
 * Measured (Pangyo Station to Gangnam Station, twice: 2026-10-09 and 2026-10-14):
 *
 * | | `road_code: 1` (highway) | `toll_fee` | `isHighWay` |
 * |---|---|---|---|
 * | Highway priority | 14.4km / 16.8km | KRW 800 | **`false`** |
 * | Predicted routing | 14.4km / 16.8km | KRW 800 | **`false`** |
 *
 * A route that drives 14 km on the Gyeongbu Expressway and even pays a toll is reported as
 * `false`. Noting "do not trust this" in the output schema description was not enough: the
 * template summary showed "includes highway: no" as a fact, and the model
 * can read the value as is too. **Not providing a wrong value beats wrapping it in caveats.**
 *
 * To know whether the route uses a highway, check for `1` in `paths[].road_code`; it is in the
 * same response and also gives the distance.
 */

import type { DataEnvelope } from '@/tools/common/envelope';

export function dropIsHighWay(envelope: DataEnvelope): DataEnvelope {
  if (!('isHighWay' in envelope.data)) return envelope;

  const body = structuredClone(envelope);
  delete body.data.isHighWay;
  return body;
}
