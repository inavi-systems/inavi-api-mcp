import type { RailSelect } from './map-rail';

/**
 * Changes the **option parameters** of the distance matrix (`get_distance_matrix`) from the rail.
 *
 * Only `traffic` is exposed: see how times between the same points change with live traffic.
 * Vehicle specs (`carWeight`, `carHeight`) are not exposed, for the same reason as car routes:
 * they take numbers, so they cannot be a picker row (route-options.ts).
 */

/** Only the distance matrix arguments **we touch**. The rest are inherited as-is. */
export interface MatrixArguments {
  traffic?: boolean;
  [key: string]: unknown;
}

const TRAFFIC_CHOICES = [
  { value: 'off', label: '미반영' },
  { value: 'on', label: '실시간 반영' },
];

/** One picker row for the rail. Picking re-calls immediately. */
export function matrixOptionSelects(
  args: MatrixArguments,
  apply: (next: MatrixArguments) => void,
): RailSelect[] {
  return [
    {
      label: '교통',
      // The tool default is `false`, so absent from the arguments means not applied.
      value: args.traffic === true ? 'on' : 'off',
      choices: TRAFFIC_CHOICES,
      onChange: (value) => {
        apply({ ...args, traffic: value === 'on' });
      },
    },
  ];
}
