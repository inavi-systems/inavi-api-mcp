import type { InaviMap, InaviMarker, InaviNamespace } from '../map/inavi';
import type { ToolPayload } from '../shared/payload';
import { buildRoutePrompt, pickFromLocation, samePickPosition, type MapPick } from './map-picks';
import { createPinElement, PIN_COLORS } from '../render/pin';

/**
 * Route building mode: pick start and end in order.
 *
 * There are two places to pick: click a **list item** (for a POI, vehicle entrance coordinates are
 * used) or click **any point on the map** (reverse geocoding provides the name).
 * Once both are in, a sentence is built, and the model calls `find_route` with it.
 *
 * **Picking the end does not send right away.** Sending immediately moved on to the conversation
 * **before users even saw where their end point was**. The pins stay and we
 * **confirm before asking**. A wrong pick can be redone from the start with "pick again".
 *
 * It is a mode rather than "start"/"end" buttons on each item, so the narrow sidebar gets no more
 * buttons and **list and map blend into one flow**.
 */

export interface RoutePicker {
  /**
   * Adds a point picked from a list item.
   *
   * **Returns which slot was filled**: the caller must mark that list row, and counting steps
   * separately would drift from the picker.
   */
  add(pick: MapPick): 'start' | 'end' | undefined;
  /** Clears all picks and starts again from the start point. Used after a wrong pick. */
  reset(): void;
  cancel(): void;
}

export interface RoutePickerOptions {
  /**
   * Gets the name of the clicked map coordinates. On failure, the coordinates serve as the name.
   */
  lookup: (lng: number, lat: number) => Promise<ToolPayload>;
  /** Shows a hint. Things that cannot be done come as `warn` (`setMapHint` in render-host.ts). */
  onStatus: (message: string, tone?: 'info' | 'warn') => void;
  /** Whether the current pick is the start or the end. Used in the list items' hint text. */
  onStep?: (step: 'start' | 'end') => void;
  /**
   * Both are picked. **Not sent yet**: the pins stay on the map, and the caller asks the user
   * before handing `prompt` to the conversation.
   */
  onReady: (prompt: string, start: MapPick, end: MapPick) => void;
}

export function startRoutePicker(
  inavi: InaviNamespace,
  map: InaviMap,
  options: RoutePickerOptions,
): RoutePicker {
  const picks: MapPick[] = [];
  const markers: InaviMarker[] = [];
  let done = false;
  /** Both picked and **awaiting confirmation.** No more picking at this point. */
  let waiting = false;

  const label = (): string => (picks.length === 0 ? '출발지' : '도착지');

  const announce = (): void => {
    options.onStep?.(picks.length === 0 ? 'start' : 'end');
    // **Keep it short.** Turning on route building also expands the list with "set as start"/"set
    // as end" tags on each row, so the screen already says picking from the list works. The strip
    // mentions **only what the screen does not**: that the map can be clicked too.
    options.onStatus('지도를 클릭하여 선택할 수도 있어요');
  };

  const add = (pick: MapPick): 'start' | 'end' | undefined => {
    if (done || waiting) return undefined;

    const slot = picks.length === 0 ? 'start' : 'end';

    const previous = picks[0];
    if (previous && samePickPosition(previous.position, pick.position)) {
      // Sending would not search. Explain why, or it becomes "why won't it pick?".
      options.onStatus('출발지와 같은 지점입니다 — 두 장소의 차량 진입로가 같습니다.', 'warn');
      return undefined;
    }

    markers.push(
      new inavi.maps.Marker({
        map,
        // The pin goes **at the same spot as the picked row's numbered pin**. Entrance coordinates
        // for routing are on the road.
        position: pick.pinPosition ?? pick.position,
        // Only short text fits inside the pin. The title gives the spot's name.
        icon: createPinElement(
          picks.length === 0 ? 'S' : 'E',
          picks.length === 0 ? PIN_COLORS.start : PIN_COLORS.end,
        ),
        title: `${picks.length === 0 ? '출발' : '도착'} · ${pick.name}`,
      }),
    );
    picks.push(pick);

    if (picks.length < 2) {
      announce();
      return slot;
    }

    // Ask **with the pins left in place.** Removing them would hide the end point the user picked.
    waiting = true;
    const [start, end] = picks;
    if (start && end) options.onReady(buildRoutePrompt(start, end), start, end);
    return slot;
  };

  const handleClick = ({ lngLat }: { lngLat: { lng: number; lat: number } }): void => {
    if (done || waiting) return;

    options.onStatus(`${label()}를 확인하는 중...`);
    options
      .lookup(lngLat.lng, lngLat.lat)
      .then((payload) => {
        if (!done) add(pickFromLocation(payload, [lngLat.lng, lngLat.lat]));
      })
      .catch(() => {
        // Even without a name there are coordinates. That is enough for route search.
        if (!done) add(pickFromLocation(undefined, [lngLat.lng, lngLat.lat]));
      });
  };

  function clearMarkers(): void {
    markers.forEach((marker) => {
      marker.setMap(null);
    });
    markers.length = 0;
  }

  function finish(): void {
    if (done) return;
    done = true;
    map.off('click', handleClick);
    clearMarkers();
  }

  map.on('click', handleClick);
  announce();

  return {
    add,
    reset(): void {
      if (done) return;
      waiting = false;
      picks.length = 0;
      clearMarkers();
      announce();
    },
    cancel: finish,
  };
}
