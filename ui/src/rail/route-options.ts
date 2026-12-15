import type { RailSelect } from './map-rail';

/**
 * Changes car route **option parameters** from the rail.
 *
 * The split is the same as unified search: changing **required** inputs (start, end, waypoints)
 * is a different question handed "to conversation"; only **options** change here. Routes have
 * two: **search criteria** and **vehicle type**. Vehicle type changes tolls, so the effect is
 * visible.
 *
 * Vehicle specs (height, weight) are left out: they take numbers, so they cannot be a picker
 * row, and truck drivers do not change them repeatedly on a map.
 */

/** Only the route search arguments **we touch**. The rest are inherited as-is. */
export interface RouteArguments {
  option?: 'default' | 'free_road' | 'highway';
  carType?: number;
  [key: string]: unknown;
}

const OPTION_CHOICES = [
  { value: 'default', label: '추천' },
  { value: 'free_road', label: '무료 도로' },
  { value: 'highway', label: '고속도로' },
];

/** Worded with the same meaning as the tool description (find-route.input.schema.ts). */
const CAR_CHOICES = [
  { value: '1', label: '소형차' },
  { value: '2', label: '중형차' },
  { value: '3', label: '대형차' },
  { value: '4', label: '화물차' },
  { value: '5', label: '특수화물' },
  { value: '6', label: '경차' },
];

const DEFAULT_OPTION = 'default';
const DEFAULT_CAR = '1';

/**
 * Two picker rows for the rail. Picking re-calls immediately, once per row.
 *
 * @param apply Re-calls with the swapped arguments. Handled by the map owner (render-host).
 */
export function routeOptionSelects(
  args: RouteArguments,
  apply: (next: RouteArguments) => void,
): RailSelect[] {
  return [
    {
      label: '탐색',
      value: readOption(args.option) ?? DEFAULT_OPTION,
      choices: OPTION_CHOICES,
      onChange: (value) => {
        apply({ ...args, option: readOption(value) });
      },
    },
    {
      label: '차종',
      value: String(args.carType ?? DEFAULT_CAR),
      choices: CAR_CHOICES,
      onChange: (value) => {
        apply({ ...args, carType: readCarType(value) });
      },
    },
  ];
}

function readOption(value: unknown): RouteArguments['option'] {
  return OPTION_CHOICES.some((choice) => choice.value === value)
    ? (value as RouteArguments['option'])
    : undefined;
}

/** Unknown values are left alone: resetting to default would apply a vehicle type nobody picked. */
function readCarType(value: string): number | undefined {
  const parsed = Number(value);
  return CAR_CHOICES.some((choice) => choice.value === value) ? parsed : undefined;
}

/**
 * The two walking route (`find_walking_route`) options: **travel mode** and **search criteria**.
 *
 * Its scheme is entirely different from car routes, so it is a separate tool (walking.tool.ts)
 * with separate rows. The tool takes only `walk` and `pm` as modes; bicycles fall under `pm`.
 */
export interface WalkingArguments {
  mode?: 'walk' | 'pm';
  option?: 'recommended' | 'shortest' | 'fastest' | 'easy' | 'main_road';
  [key: string]: unknown;
}

const MODE_CHOICES = [
  { value: 'walk', label: '도보' },
  { value: 'pm', label: '킥보드·자전거' },
];

/**
 * Uses the same wording as the panel's search option row (`OPTION_NAMES` in render/route.ts).
 * The "comfortable route" does not avoid stairs; the tool description tells the model so.
 */
const WALKING_OPTION_CHOICES = [
  { value: 'recommended', label: '추천 경로' },
  { value: 'shortest', label: '최단 거리' },
  { value: 'fastest', label: '최소 시간' },
  { value: 'easy', label: '편한 경로' },
  { value: 'main_road', label: '큰길 위주' },
];

const DEFAULT_MODE = 'walk';
const DEFAULT_WALKING_OPTION = 'recommended';

/** Two picker rows for the rail. As with cars, picking re-calls immediately. */
export function walkingOptionSelects(
  args: WalkingArguments,
  apply: (next: WalkingArguments) => void,
): RailSelect[] {
  return [
    {
      label: '이동',
      value: readChoice(MODE_CHOICES, args.mode) ?? DEFAULT_MODE,
      choices: MODE_CHOICES,
      onChange: (value) => {
        apply({ ...args, mode: readChoice(MODE_CHOICES, value) });
      },
    },
    {
      label: '탐색',
      value: readChoice(WALKING_OPTION_CHOICES, args.option) ?? DEFAULT_WALKING_OPTION,
      choices: WALKING_OPTION_CHOICES,
      onChange: (value) => {
        apply({ ...args, option: readChoice(WALKING_OPTION_CHOICES, value) });
      },
    },
  ];
}

/** Only known values are sent. Otherwise `undefined`, and the tool default applies. */
function readChoice<T extends string>(choices: { value: string }[], value: unknown): T | undefined {
  return choices.some((choice) => choice.value === value) ? (value as T) : undefined;
}
