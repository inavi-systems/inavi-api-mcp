import { z } from 'zod';
import { openObject, opt } from '@/tools/common/schema/inavi-response.schema';

/**
 * A single segment of a route. Car, predicted and walking share the same structure.
 *
 * Built anew for each place: sharing an instance within one schema produces `$ref`.
 */
function pathShape() {
  return {
    coords: z
      .array(openObject({ x: opt.num('Longitude'), y: opt.num('Latitude') }))
      .optional()
      .describe('Points making up this segment. Omitted when includeCoords is false'),
    distance: opt.num('Segment distance in metres'),
    spend_time: opt.num('Segment duration in seconds'),
    speed: opt.num('Average speed over the segment in km/h'),
    road_code: opt.num(
      'Road class. 0=ferry, 1=motorway, 2=urban expressway, 3=national road, 4=local road, ' +
        '5=ordinary road',
    ),
    traffic_color: opt.str('Traffic colour for this segment, as a hex code'),
    point_type: opt.str(
      'Segment role. S=origin, E=destination, N=ordinary, V or V1, V2 … =waypoint',
    ),
  };
}

/** Car route summary. Shared by real-time and predicted routing. */
function carRouteShape() {
  return {
    option: opt.str('The routing option actually applied'),
    distance: opt.num('Total distance in metres'),
    spend_time: opt.num('Total duration in seconds'),
    toll_fee: opt.num('Total tolls in KRW'),
    taxiFare: opt.num('Estimated taxi fare. Present only when useTaxifare was set'),
    totalTaxiFare: opt.str('Estimated taxi fare as a string, for example "6500,11500"'),
    // `isHighWay` is not declared. The API returns it but the server removes it: it came back
    // false even for a route that drove 14 km on a highway and paid a toll (measured twice,
    // drop-ishighway.ts). Whether a highway is used is judged by `1` in `paths[].road_code`.
    paths: z.array(openObject(pathShape())).optional().describe('Route segments'),
  };
}

/**
 * Car route body.
 *
 * `times[]` comes only when a time is given. The original splits `start_time`/`end_time` into
 * five numbers (year/month/day/hour/minute); the server merges them into one ISO string like the
 * input and returns `departAt`/`arriveAt` (`src/tools/route/kst-time.ts`).
 *
 * ⚠️ The original field names are **`start_time` and `end_time`**. The spec declares
 * `startTime`/`endTime`, but the actual response differs (verified).
 */
export const routeDataSchema = openObject({
  ...carRouteShape(),
  times: z
    .array(
      openObject({
        index: opt.num('Slot number. 0 is the requested time, negative is earlier'),
        spend_time: opt.num('Duration for this slot in seconds'),
        departAt: opt.str('Actual departure time, ISO 8601 in Korean time'),
        arriveAt: opt.str('Estimated arrival time, ISO 8601 in Korean time'),
      }),
    )
    .optional()
    .describe('Per-time-slot summary. Present only when departAt or arriveAt was given'),
}).describe('Driving route');

/**
 * Walking/PM route body.
 *
 * `facility_type` and `gate_type` allow accessibility guidance; car routes lack these values.
 * `traffic_color` is present, but it is the same for every segment, so effectively one color.
 */
export const walkingRouteDataSchema = openObject({
  option: opt.str('The routing option actually applied, returned by name'),
  distance: opt.num('Total distance in metres'),
  spend_time: opt.num('Total duration in seconds'),
  paths: z
    .array(
      openObject({
        ...pathShape(),
        angle: opt.num('Heading of this segment in degrees'),
        walk_type: opt.num(
          'Footway type. 1=paired road, 2=shared with vehicles, 3=cycle only, ' +
            '4=pedestrian only, 5=virtual path',
        ),
        bicycle_type: opt.num('Cycleway type. 1=cycle only, 2=shared, 3=footway'),
        facility_type: opt.num(
          'Facility crossed. 2=underpass, 3=footbridge, 5=bridge, 6=metro station, ' +
            '8=median bus stop, 10=path through a building',
        ),
        gate_type: opt.num(
          'Access type. 1=ramp, 2=stairs, 3=escalator, 5=lift, 7=crossing, 8=moving walkway. ' +
            'Use this to advise on step-free routes',
        ),
      }),
    )
    .optional()
    .describe('Route segments'),
}).describe('Walking or micromobility route');

/** TSP body. Very light since it has no coordinates. */
export const optimizeDataSchema = openObject({
  distance: opt.num('Total distance of the optimised tour in metres'),
  spend_time: opt.num('Total duration of the optimised tour in seconds'),
  optimize: z
    .array(
      openObject({
        index: opt.num(
          'Position in the original request. 0 is the origin, the last is the destination',
        ),
        x: opt.num('Longitude'),
        y: opt.num('Latitude'),
        distance: opt.num('Distance from the previous stop in metres'),
        spend_time: opt.num('Duration from the previous stop in seconds'),
      }),
    )
    .optional()
    .describe('Stops in the optimised visiting order. Array order IS the visiting order'),
}).describe('Optimised waypoint order');
