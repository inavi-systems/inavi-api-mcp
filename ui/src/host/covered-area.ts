import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import { app } from './app-instance';
import { currentDisplayMode } from './display-mode';

/**
 * How much of the frame the host covers from above and below, in pixels.
 *
 * On phones, a fullscreen template lies **under** the host's own header and prompt bar. Controls
 * placed there can be neither seen nor pressed, the button that leaves fullscreen included.
 *
 * `safeAreaInsets` is optional, and a host may count only the notch and home bar in it, not its
 * own bars. So it is a floor, and the bars are added when the value is too small to hold them.
 * Inline frames and desktop hosts cover nothing.
 */
export interface CoveredArea {
  top: number;
  bottom: number;
}

/** Heights of the host's bars, without the notch above or the home bar below. */
const HEADER_HEIGHT = 46;
const PROMPT_HEIGHT = 105;

/** Phone notch and home bar when the host gives no insets. The tallest common ones. */
const NOTCH_HEIGHT = 59;
const HOME_BAR_HEIGHT = 34;

/** A larger inset than this already contains the host's bar. */
const NOTCH_MAX = 70;
const HOME_BAR_MAX = 50;

/** Widest frame treated as a phone held upright. Same as the narrow layout in styles.css. */
const PHONE_MAX_WIDTH = 480;

export function coveredArea(
  context: Pick<McpUiHostContext, 'platform' | 'safeAreaInsets'> | undefined,
  frame: { fullscreen: boolean; width: number; coarsePointer: boolean },
): CoveredArea {
  const phone = context?.platform === 'mobile' || frame.coarsePointer;
  if (!frame.fullscreen || !phone) return { top: 0, bottom: 0 };

  const top = context?.safeAreaInsets?.top ?? 0;
  const bottom = context?.safeAreaInsets?.bottom ?? 0;
  // Sideways or on a tablet, the bars are unknown and guessing would waste a short screen.
  if (frame.width > PHONE_MAX_WIDTH) return { top, bottom };

  return {
    top: top > NOTCH_MAX ? top : (top || NOTCH_HEIGHT) + HEADER_HEIGHT,
    bottom: bottom > HOME_BAR_MAX ? bottom : (bottom || HOME_BAR_HEIGHT) + PROMPT_HEIGHT,
  };
}

export function currentCoveredArea(): CoveredArea {
  return coveredArea(app.getHostContext(), {
    fullscreen: currentDisplayMode() === 'fullscreen',
    width: window.innerWidth,
    coarsePointer: window.matchMedia('(pointer: coarse)').matches,
  });
}

/** Passes the values to styles.css, which moves everything floating over the map. */
export function applyCoveredArea(): void {
  const { top, bottom } = currentCoveredArea();
  document.documentElement.style.setProperty('--covered-top', `${top}px`);
  document.documentElement.style.setProperty('--covered-bottom', `${bottom}px`);
}
