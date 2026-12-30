import type { InaviMap } from './inavi';
import { currentCoveredArea } from '../host/covered-area';

/** Gap kept between the card and whatever is next to it. */
const GAP = 8;
const PAN_DURATION = 300;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How far to move `card` so it lies inside `free`. If it does not fit, its top left wins. */
export function shiftIntoView(card: Box, free: Box): { x: number; y: number } {
  const along = (start: number, end: number, min: number, max: number): number => {
    if (start < min || end - start > max - min) return min - start;
    return end > max ? max - end : 0;
  };
  return {
    x: along(card.left, card.right, free.left, free.right),
    y: along(card.top, card.bottom, free.top, free.bottom),
  };
}

/**
 * Brings the info window a tap opened into view.
 *
 * The SDK always opens it straight above the point, so on a phone it can end up past the edge or
 * under the list. The list is folded when no room is left beside it, then the map moves only as
 * far as needed.
 */
export function bringCardIntoView(map: InaviMap, foldList: () => void): void {
  const mapElement = document.getElementById('map');
  const card = [...(mapElement?.querySelectorAll('.inavi-popup') ?? [])].at(-1);
  if (!mapElement || !card) return;

  const frame = mapElement.getBoundingClientRect();
  const cardBox = card.getBoundingClientRect();
  const covered = currentCoveredArea();
  const rail = document.querySelector('.map-rail')?.getBoundingClientRect();
  const panel = document.getElementById('panel');

  const free: Box = {
    left: frame.left + GAP,
    top: frame.top + covered.top + GAP,
    right: (rail && rail.width > 0 ? rail.left : frame.right) - GAP,
    bottom: frame.bottom - covered.bottom - GAP,
  };

  const beside = panel?.getBoundingClientRect();
  if (panel && beside && beside.width > 0) {
    if (free.right - beside.right - GAP >= cardBox.width) {
      free.left = beside.right + GAP;
    } else {
      foldList();
      free.top = panel.getBoundingClientRect().bottom + GAP;
    }
  }

  const shift = shiftIntoView(cardBox, free);
  if (shift.x === 0 && shift.y === 0) return;

  // Small enough a move that degrees per pixel can be taken as constant.
  const bounds = map.getBounds();
  const center = map.getCenter();
  map.flyTo(
    [
      center.lng - (shift.x * (bounds.east - bounds.west)) / frame.width,
      center.lat + (shift.y * (bounds.north - bounds.south)) / frame.height,
    ],
    { zoom: map.getZoom(), duration: PAN_DURATION },
  );
}
