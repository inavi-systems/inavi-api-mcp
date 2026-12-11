import { registerMarkerPin } from '../panel/marker-link';
import { PIN_COLORS, rgba } from '../map/map-colors';

// Colors live in one place (map-colors.ts). This file is responsible only for **shape**.
export { PIN_COLORS };

/**
 * Markers placed on the map.
 *
 * **One unified shape; only the color changes.** When result kinds split into dots, numbered pins
 * and SDK default markers, the visual grammar looked mixed on the same map.
 *
 * The look follows INAVI Maps' own pins: a filled drop with a white circle on top and
 * short text inside. The white rim keeps the outline on light maps, the white inner circle on night
 * maps. (Based on example: marker-numbering)
 */

/**
 * **The drawing's coordinate space.** `PIN_DROP_PATH` is drawn within this box; changing it clips
 * the art.
 *
 * Shrinking this once did not shrink the pin; **only the top-left remained, clipped**. `viewBox` is
 * the box the art lives in; the on-screen pixel size is set by `PIN_WIDTH`
 * below.
 */
const ART_WIDTH = 32;
const ART_HEIGHT = 44;

/**
 * On-screen size. At 32x44 the map was covered with pins when there were dozens of results. **List
 * badges follow this size too** (`.result-index` in styles.css).
 */
const PIN_WIDTH = 26;
const PIN_HEIGHT = 36;

/**
 * A single marker. If `label` is empty only the white circle remains; used for a lone point
 * (reverse geocoding).
 *
 * Text is overlaid as DOM, not as image. Text inside a data URI cannot find its font and breaks.
 */
export function createPinElement(label: string, color: string): HTMLElement {
  const pin = document.createElement('div');
  pin.className = 'map-pin';
  // Which list item it is gets matched by **creation order** (marker-link.ts).
  registerMarkerPin(pin);

  const image = document.createElement('img');
  image.src = pinSvgDataUri(color);
  pin.append(image);

  if (label) {
    const text = document.createElement('span');
    text.textContent = label;
    // Text sits inside the white circle, so it must be the pin's color to be readable.
    text.style.color = color;
    if (label.length > 1) text.classList.add('small-text');
    pin.append(text);
  }
  return pin;
}

/**
 * Cluster bubble icon.
 *
 * **Must be `data:image/png;base64`.** The SDK inserts `ClusterStyle.icons[].url` into an inline
 * style via `setAttribute('style', 'background-image:url(...)')`, and a percent-encoded
 * SVG data URI shows no image, **leaving only the count number**.
 * The SDK's own default icons are base64 PNG sprites too, so we match that format.
 *
 * The look follows iNavi map clusters: **a filled inner circle plus a halo fading outward**.
 * A white rim with only varying sizes did not feel "clustered".
 *
 * If canvas is unavailable (test environments, etc.) it returns `undefined` and the caller falls
 * back to the SDK default bubble. Failing to draw is no reason to lose the markers too.
 */
export function clusterIconDataUri(size: number, color: string): string | undefined {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;

    const context = canvas.getContext?.('2d');
    if (!context) return undefined;

    const half = size / 2;
    const core = half * CORE_RATIO;

    // Halo: **turns transparent** from inside outward. Blurring like this instead of a rim makes it
    // look like a clump on the map (same visual grammar as iNavi map clusters).
    const halo = context.createRadialGradient(half, half, core * 0.9, half, half, half);
    halo.addColorStop(0, rgba(color, 0.55));
    halo.addColorStop(0.45, rgba(color, 0.22));
    halo.addColorStop(1, rgba(color, 0));
    context.fillStyle = halo;
    context.fillRect(0, 0, size, size);

    // Inner circle: where the number sits. No white rim; it would create an edge against the halo.
    context.beginPath();
    context.arc(half, half, core, 0, Math.PI * 2);
    context.fillStyle = color;
    context.fill();

    return canvas.toDataURL('image/png');
  } catch {
    return undefined;
  }
}

/** Diameter of the **inner circle** relative to the full icon size. The halo uses the rest. */
const CORE_RATIO = 0.5;

/**
 * Drop outline. **The single source of the pin shape.**
 *
 * List index badges also use the same art made by `pinSvgDataUri` (render/result.ts).
 * The ratio is `ART_WIDTH`:`ART_HEIGHT` = 32:44; badge sizes must keep this ratio too.
 * Otherwise the same shape looks fat.
 */
const PIN_DROP_PATH =
  'M16 1.5C8.5 1.5 2.5 7.5 2.5 15c0 9.6 13.5 27.5 13.5 27.5S29.5 24.6 29.5 15' +
  'C29.5 7.5 23.5 1.5 16 1.5z';

/**
 * One SVG layer. **Attributes use double quotes.**
 *
 * `encodeURIComponent` **does not encode single quotes.** With single quotes, raw quotes remain in
 * the data URI, and inside CSS's unquoted `url(...)` the whole value is ignored
 * (the badge art vanished entirely). Double quotes encode to `%22` and are safe.
 */
function pinSvg(body: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${PIN_WIDTH}" height="${PIN_HEIGHT}" ` +
    `viewBox="0 0 ${ART_WIDTH} ${ART_HEIGHT}">${body}</svg>`
  );
}

/**
 * Pin art. Built **only once** per color: the list uses the same string on every row,
 * so 100 results would build the same thing 100 times.
 */
const pinArtCache = new Map<string, string>();

export function pinSvgDataUri(color: string): string {
  const cached = pinArtCache.get(color);
  if (cached) return cached;

  const svg = pinSvg(
    `<path d="${PIN_DROP_PATH}" fill="${color}" stroke="#FFFFFF" stroke-width="2"/>` +
      `<circle cx="16" cy="15" r="7" fill="#FFFFFF"/>`,
  );
  const uri = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  pinArtCache.set(color, uri);
  return uri;
}

/**
 * Entry direction arrow. **Vehicle entry points use this art instead of a pin.**
 *
 * An arrow on top of a numbered pin **looked awkward with both in one spot**.
 * An entry point says only "here, this direction", so an index pin has nothing to do.
 *
 * Only the shape changes; **the grammar matches the pin**: filled color with a white rim. That
 * keeps the two kinds of art from clashing on the same map.
 *
 * The art points up (north). The caller applies rotation (render/entry-points.ts).
 */
const ARROW_SIZE = 34;

/**
 * A pointed guide arrow with a notched tail. The notch makes the direction readable at a glance.
 */
const ARROW_PATH = 'M17 2.5 29.5 29.5 17 23 4.5 29.5Z';

const arrowArtCache = new Map<string, string>();

export function arrowSvgDataUri(color: string): string {
  const cached = arrowArtCache.get(color);
  if (cached) return cached;

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${ARROW_SIZE}" height="${ARROW_SIZE}" ` +
    `viewBox="0 0 ${ARROW_SIZE} ${ARROW_SIZE}">` +
    `<path d="${ARROW_PATH}" fill="${color}" stroke="#FFFFFF" stroke-width="2.5" ` +
    `stroke-linejoin="round"/></svg>`;

  const uri = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  arrowArtCache.set(color, uri);
  return uri;
}
