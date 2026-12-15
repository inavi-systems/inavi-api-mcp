import type { InaviClustererOptions } from '../map/inavi';
import { CLUSTER_STEPS } from '../map/map-colors';
import { clusterIconDataUri } from './pin';

/**
 * Rules for clustering markers.
 *
 * Only unified search uses it now, but **"how many points cluster" is a rule independent of the
 * result kind**, so it lives outside renderers. Other results with many points cluster the same way
 * (`drawFeatures` in render/result.ts).
 */

/**
 * Clustering distance.
 *
 * SDK defaults are `gridSize: 80` and `maxZoom: 18`, so **two-marker clusters only split at max
 * zoom**. Narrow the grid, and lower the cap so zooming past it stops clustering.
 */
const CLUSTER_SPACING = { gridSize: 30, maxZoom: 15 };

/**
 * **Computes step thresholds from the current marker count.**
 *
 * `ClusterStyle.steps` takes not counts but **the fraction of all markers clustered** (0-1).
 * SDK defaults (`[.1, .05, .025, .0125]`) assume hundreds of markers, so in a 47-marker result
 * even a 7-marker cluster exceeded 10% and **all fell into the same step**: why they all looked
 * the same size.
 *
 * So "this step from n markers" is converted back to a fraction. With few markers thresholds can
 * collide and break descending order, so nudge them down slightly; steps above 1 are not used.
 */
export function clusterThresholds(total: number): number[] {
  const steps: number[] = [];

  for (const { from } of CLUSTER_STEPS) {
    if (from <= 0) break;

    const ratio = from / total;
    if (ratio >= 1) continue;

    const previous = steps[steps.length - 1];
    steps.push(previous !== undefined && ratio >= previous ? previous - 0.005 : ratio);
  }
  return steps.filter((step) => step > 0);
}

/**
 * Bubbles that grow with cluster size. Color and size come from `CLUSTER_STEPS` in map-colors.ts.
 *
 * It needs `steps` count + 1 icons. If drawing fails, **the style is not passed at all**: the SDK's
 * default bubble beats losing the markers too (`clusterIconDataUri` in pin.ts).
 */
export function clusterOptions(total: number): InaviClustererOptions {
  const steps = clusterThresholds(total);
  // Trim unused larger steps.
  const used = CLUSTER_STEPS.slice(CLUSTER_STEPS.length - (steps.length + 1));

  const icons = used.map(({ size, color }) => {
    const url = clusterIconDataUri(size, color);
    return url
      ? { url, size: [size, size] as [number, number], position: [0, 0] as [number, number] }
      : undefined;
  });
  if (icons.some((icon) => icon === undefined)) return { ...CLUSTER_SPACING };

  return {
    ...CLUSTER_SPACING,
    styles: {
      steps,
      icons: icons as NonNullable<InaviClustererOptions['styles']>['icons'],
      textColor: '#FFFFFF',
      textSize: 13,
    },
  };
}

/**
 * The clusterer gives declustered markers ids shaped `cluster_<n>_<index>s`.
 * The trailing `s` marks a single marker. (See the infowindow-clustered-markers example.)
 */
export function individualMarkerIndex(id: string | undefined): number | undefined {
  const match = id?.match(/_(\d+)s$/);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}
