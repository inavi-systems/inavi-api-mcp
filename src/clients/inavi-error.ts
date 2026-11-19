/**
 * Attaches an **action hint** to iNavi failure responses.
 *
 * The raw message alone (`300 - Authentication Failed`) leaves the model with nothing to do. Keep
 * the original and append one sentence saying what to do next. Four branches are enough.
 *
 * Hints are **read by the model, so they are written in English**; Korean costs 2-3x the tokens.
 *
 * Not every error code is turned into a sentence. The full code table is documented separately,
 * and we use six categories (search/geocoding/spatial/route/optimize/matrix). What is listed here
 * are **the ones likely to come up in a conversation**.
 *
 * Hints are for the model only. The template does not show this string; it picks its wording from
 * the result code (`ui/src/host/error-text.ts`).
 */

/** What the model should do when it hits a failure. */
export type INaviErrorKind =
  /** Transient failure. Worth one more call with the same arguments. */
  | 'retryable'
  /** Invalid arguments. Fix them and call again. */
  | 'bad-argument'
  /** Server or permission problem. Retrying is pointless; tell the user. */
  | 'tell-user'
  /** Call quota exhausted. Retrying will not help; the user must be told. */
  | 'quota';

interface ErrorAdvice {
  kind: INaviErrorKind;
  hint: string;
}

const RETRY = (hint: string): ErrorAdvice => ({ kind: 'retryable', hint });
const ARG = (hint: string): ErrorAdvice => ({ kind: 'bad-argument', hint });
const TELL = (hint: string): ErrorAdvice => ({ kind: 'tell-user', hint });

/** Per-code hints. Codes not listed fall through to the default branches below. */
const ADVICE: Record<number, ErrorAdvice> = {
  100: ARG('Nothing matched. Broaden the search or try different wording, then call again.'),
  101: ARG(
    'An argument is invalid. Check the required arguments and coordinate ranges, then retry.',
  ),
  102: RETRY(
    'Temporary INAVI Maps server error. Retrying once with the same arguments is reasonable.',
  ),

  201: TELL('This is a restricted site that cannot be searched. Suggest a different location.'),
  202: ARG(
    'The longitude or latitude is out of range. Check it falls inside South Korea ' +
      '(longitude 124 to 132, latitude 33 to 39).',
  ),
  204: ARG('The query is not usable. Rephrase it and call again.'),
  205: ARG('No results inside that district. Drop admcode or widen it to a larger district.'),
  206: ARG('No results inside that area. Widen the radius or the bounding box.'),
  207: ARG('No results in that category. Change catecode or drop it and call again.'),
  208: ARG('Only a nearby search is possible here. Supply a centre coordinate and a radius.'),

  300: TELL(
    'App key authentication failed. Retrying will not help — tell the user this is a ' +
      'configuration problem on the server side.',
  ),
  301: TELL('The request path is not permitted. Retrying will not help. Tell the user.'),
  302: {
    kind: 'quota',
    hint:
      'The daily call quota for this API is used up. Retrying will not help. Tell the user the ' +
      'limit has been reached, and fall back to another tool if one can answer the question.',
  },

  400: ARG('The request was malformed. Fix the arguments and call again.'),
  401: TELL('Authentication is required. This is a configuration problem — tell the user.'),
  403: TELL('Access denied. This app key lacks permission for that API. Tell the user.'),
  404: TELL('No such API. This is a server configuration problem. Tell the user.'),
  500: RETRY(
    'Internal INAVI Maps server error. Retrying once with the same arguments is reasonable.',
  ),

  501: ARG(
    'No route was found. Try the road-entrance coordinates (rpx/rpy) for the origin and ' +
      'destination instead.',
  ),
  505: ARG('Every route attempt failed. Move the origin or destination closer to a road.'),
  510: ARG('An argument is invalid. Check the coordinates and option values.'),
  532: ARG('A request argument is invalid. Check the coordinate format and option values.'),
  533: ARG('The origin is not usable. Correct it with find_entry_points and call again.'),
  534: ARG('The destination is not usable. Correct it with find_entry_points and call again.'),
  535: ARG('A waypoint is not usable. Check its coordinates or drop it.'),
  537: TELL(
    'The trip exceeds the routable distance (1,000 km driving, 20 km walking). Split it into ' +
      'shorter legs.',
  ),
  543: TELL(
    'The destination is an island with no ferry route. Tell the user no driving route exists.',
  ),
  544: TELL('The origin or destination is an island, so no route can be built. Tell the user.'),

  670: ARG('The origin did not match the road network. Correct it with find_entry_points.'),
  671: ARG('The destination did not match the road network. Correct it with find_entry_points.'),
  672: ARG('A waypoint did not match the road network. Correct or remove that point.'),
  690: TELL('The routing range was exceeded. Reduce the distance between the points.'),
  691: RETRY('Routing timed out. Reduce the number of points and try again.'),
};

/** Picks the branch and hint for a code. Codes not in the table are judged by code range. */
export function adviseError(resultCode: number): ErrorAdvice {
  const known = ADVICE[resultCode];
  if (known) return known;

  // Route, optimize and matrix have many detailed failure kinds, but the model's action is the
  // same.
  if (resultCode >= 500) {
    return ARG(
      'Routing failed. Check the origin, destination and waypoint coordinates, then call again.',
    );
  }
  if (resultCode >= 400) {
    return ARG('The request was rejected. Check the arguments and call again.');
  }
  return TELL('Unknown failure. Pass the original message through to the user as it is.');
}
