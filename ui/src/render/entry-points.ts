import type { InaviMap, InaviNamespace } from '../map/inavi';
import type { EntryPoint, ToolPayload } from '../shared/payload';
import { PIN_COLORS } from '../map/map-colors';
import { arrowSvgDataUri } from './pin';
import { drawFeatures, featureList, featurePositions, type MapFeature } from './result';
import type { RenderResult } from './result';

/** Entry/exit point rendering. Coordinates come as numbers. (Based on example: marker-numbering) */

/** Meaning of `type`. Same as the output schema (`optimalPositionDataSchema`). */
const ENTRY_TYPE_NAMES: Record<number, string> = {
  1: '차량 진입로',
  2: '택시 정차(건물)',
  3: '택시 정차(단지)',
};

export function renderEntryPoints(
  inavi: InaviNamespace,
  map: InaviMap,
  payload: ToolPayload,
): RenderResult {
  const features = (payload.data?.entrypoints ?? [])
    .map(toFeature)
    .filter((feature): feature is MapFeature => feature !== undefined);

  drawFeatures(inavi, map, features);

  return {
    coordinates: featurePositions(features),
    listHtml: featureList(features),
    summary:
      features.length === 0 ? '진출입 지점을 찾지 못했습니다.' : `진출입 지점 ${features.length}곳`,
  };
}

function toFeature(entry: EntryPoint): MapFeature | undefined {
  const { x, y } = entry;
  if (x === undefined || y === undefined) return undefined;

  return {
    position: [x, y],
    role: 'entry',
    title: describeType(entry.type),
    note: entry.angle === undefined ? undefined : `진입 각도 ${entry.angle}°`,
    showCoordinate: true,
    // An arrow only when the angle is known. Otherwise keep the numbered pin (see `withArrow`).
    art: entry.angle === undefined ? 'pin' : 'arrow',
    decorate: (pin) => withArrow(pin, entry.angle),
  };
}

/**
 * **Swaps** the numbered pin **for an arrow** (see the `ARROW_SIZE` comment in pin.ts for why).
 *
 * **The pin element is kept; only its contents are swapped.** The list-to-marker registration is
 * already attached to it (`registerMarkerPin` in `marker-link.ts`), so returning a new element
 * would make a list click affect the wrong node. The info window also attaches to the returned
 * element (`drawFeatures`), so this way it opens **when hovering the arrow**.
 *
 * `angle` is clockwise from true north at 0 degrees, so rotating the upward art by it is correct.
 * Without an angle no arrow is used: it would be indistinguishable from 0 (north), so keep the pin.
 */
function withArrow(pin: HTMLElement, angle: number | undefined): HTMLElement {
  if (angle === undefined) return pin;

  const image = document.createElement('img');
  image.className = 'entry-arrow';
  image.src = arrowSvgDataUri(PIN_COLORS.entry);
  image.style.transform = `rotate(${angle}deg)`;

  // Remove the drop and index text, leaving only the arrow.
  pin.replaceChildren(image);
  pin.classList.add('entry-marker');
  return pin;
}

/**
 * Names of entry point types. The summary sent to the model uses the same words (model-context.ts).
 */
export function describeType(type: number | undefined): string {
  if (type === undefined) return '진출입 지점';
  return ENTRY_TYPE_NAMES[type] ?? `종류 ${type}`;
}
