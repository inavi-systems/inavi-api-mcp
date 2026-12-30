/**
 * Taps on the map.
 *
 * The SDK calls `preventDefault` on every `touchstart` on the map, so the browser sends neither
 * `click` nor the emulated mouse events after a tap, and everything that waits for a click on the
 * map (markers, clusters, route building, route sections) stays silent on phones. A tap is turned
 * back into a `click` here, so all of them keep their one code path.
 */

/** A finger resting longer than this, or moving further, is not a tap. */
const TAP_MAX_MS = 500;
const TAP_MAX_MOVE = 10;

let lastPointerType: string | undefined;

function notePointer(event: PointerEvent): void {
  lastPointerType = event.pointerType;
}
// Emulated mouse events carry no pointer event of their own, so they still count as touch.
window.addEventListener('pointerdown', notePointer, { capture: true, passive: true });
window.addEventListener('pointermove', notePointer, { capture: true, passive: true });

/** Whether the user is on a touch screen right now. Laptops can switch between the two. */
export function isTouchInput(): boolean {
  return lastPointerType === 'touch';
}

/**
 * Whether a marker tap opens its card. While a route is being built, a tap picks a point instead,
 * as a click does.
 */
export function tapOpensCard(): boolean {
  return isTouchInput() && !document.body.classList.contains('route-mode');
}

/** The marker under an event, whether the pin we made or the clusterer's clone of it. */
export function pinAt(target: EventTarget | null | undefined): HTMLElement | undefined {
  if (!(target instanceof Element)) return undefined;
  return target.closest<HTMLElement>('.map-pin[data-pin-index]') ?? undefined;
}

/** @param container Map element (`#map`). Listeners go away with it when the map is recreated. */
export function forwardTaps(container: HTMLElement): void {
  let start: { event: TouchEvent; x: number; y: number } | undefined;

  container.addEventListener(
    'touchstart',
    (event) => {
      const touch = event.touches[0];
      // A second finger makes it a pinch.
      start =
        touch && event.touches.length === 1
          ? { event, x: touch.clientX, y: touch.clientY }
          : undefined;
    },
    { passive: true },
  );
  container.addEventListener('touchcancel', () => {
    start = undefined;
  });
  container.addEventListener('touchend', (event) => {
    const from = start;
    start = undefined;
    const touch = event.changedTouches[0];
    // Without `preventDefault` (controls, info windows) the browser sends the click itself.
    if (!from?.event.defaultPrevented || !touch) return;
    if (event.timeStamp - from.event.timeStamp > TAP_MAX_MS) return;
    if (Math.hypot(touch.clientX - from.x, touch.clientY - from.y) > TAP_MAX_MOVE) return;

    event.target?.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: touch.clientX,
        clientY: touch.clientY,
      }),
    );
  });
}
