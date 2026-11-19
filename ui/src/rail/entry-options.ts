import type { RailSelect } from './map-rail';

/**
 * Changes the **option parameters** of entry points (`find_entry_points`) from the rail.
 *
 * Only `type` is exposed: switching the same point's entrances between car and taxi.
 * `count` is not exposed. A point has only a few entrances, so there is no count to pick.
 */

/** Only the entry point arguments **we touch**. The rest are inherited as-is. */
export interface EntryPointArguments {
  kind?: 'all' | 'car' | 'taxi-building' | 'taxi-complex';
  [key: string]: unknown;
}

/** Uses the same wording as the info window/list tags (render/entry-points.ts). */
const KIND_CHOICES = [
  { value: 'all', label: '전체' },
  { value: 'car', label: '차량 진입로' },
  { value: 'taxi-building', label: '택시 정차(건물)' },
  { value: 'taxi-complex', label: '택시 정차(단지)' },
];

const DEFAULT_KIND = 'all';

/** One picker row for the rail. Picking re-calls immediately. */
export function entryPointSelects(
  args: EntryPointArguments,
  apply: (next: EntryPointArguments) => void,
): RailSelect[] {
  return [
    {
      label: '종류',
      value: readKind(args.kind) ?? DEFAULT_KIND,
      choices: KIND_CHOICES,
      onChange: (value) => {
        apply({ ...args, kind: readKind(value) });
      },
    },
  ];
}

/** Unknown values are not sent; the tool default (`all`) applies. */
function readKind(value: unknown): EntryPointArguments['kind'] {
  return KIND_CHOICES.some((choice) => choice.value === value)
    ? (value as EntryPointArguments['kind'])
    : undefined;
}
