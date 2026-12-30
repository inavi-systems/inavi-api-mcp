import { app } from './app-instance';
import { currentDisplayMode, isModeChanging, onDisplayModeSettled } from './display-mode';

/**
 * Tells the host how tall the template wants its inline frame to be.
 *
 * The layout fills the frame (`100vh`), so the document is as tall as whatever the host gave it.
 * The library's automatic report sends that back in every mode. A host that applies the
 * fullscreen height to the inline frame then keeps a screen-tall frame in the conversation, and
 * the frame sustains itself, because the layout goes on filling it.
 *
 * So there are two rules:
 * - Outside inline mode nothing is reported.
 * - A height that only fills the frame is an echo, not a wish. It is kept once it has settled:
 *   the frame can already have its fullscreen size before the host reports the mode. While our
 *   own request is open, it waits for the answer however long that takes.
 */

/** `min-height` of `.layout` (styles.css). Used when inline was never seen. */
const DEFAULT_INLINE_HEIGHT = 420;

/** How long a frame must keep its height before it counts as the inline height. */
const SETTLE_MS = 1000;

/**
 * A frame this close to the reported height is the host's answer to that report, off by rounding
 * or a border. Reporting it back would get an answer off by the same amount again, without end.
 */
const ANSWER_SLACK = 4;

/** @returns Stops watching. */
export function startSizeReports(): () => void {
  let inlineHeight: number | undefined;
  let sent: { width: number; height: number } | undefined;
  /** Tallest frame seen outside inline mode. */
  let fullHeight = 0;
  let wasInline = true;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let frame: number | undefined;

  const report = (height: number, force = false): void => {
    const width = Math.ceil(window.innerWidth);
    if (!force && sent?.width === width && sent.height === height) return;
    sent = { width, height };
    void app.sendSizeChanged(sent);
  };

  const settleLater = (): void => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, SETTLE_MS);
  };

  const settle = (): void => {
    if (isModeChanging()) {
      settleLater();
      return;
    }
    if (currentDisplayMode() !== 'inline' || !fillsFrame(contentHeight())) return;

    const height = window.innerHeight;
    const stuckTall = fullHeight > 0 && height >= fullHeight - 1;
    if (stuckTall && inlineHeight !== undefined && height > inlineHeight + 1) {
      // Back from fullscreen but still that tall: the host missed or overrode the first report.
      report(inlineHeight, true);
      return;
    }
    const asked = sent?.height ?? height;
    inlineHeight = Math.abs(height - asked) <= ANSWER_SLACK ? asked : height;
    report(inlineHeight);
  };

  const check = (): void => {
    if (currentDisplayMode() !== 'inline') {
      wasInline = false;
      fullHeight = Math.max(fullHeight, window.innerHeight);
      clearTimeout(settleTimer);
      return;
    }

    const height = contentHeight();
    const fills = fillsFrame(height);
    const returned = !wasInline;
    wasInline = true;

    if (!fills) inlineHeight = height;
    else if (returned) inlineHeight ??= DEFAULT_INLINE_HEIGHT;
    else if (sent === undefined) inlineHeight = window.innerHeight;

    if (!fills || returned || sent === undefined) report(inlineHeight ?? height, returned);
    if (fills) settleLater();
  };

  // One check per frame, as several elements change size at once.
  const observer = new ResizeObserver(() => {
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      check();
    });
  });
  observer.observe(document.documentElement);
  observer.observe(document.body);
  const stopListening = onDisplayModeSettled(check);
  check();

  return () => {
    observer.disconnect();
    stopListening();
    clearTimeout(settleTimer);
    if (frame !== undefined) cancelAnimationFrame(frame);
  };
}

/** Height the document takes when the root element does not stretch it. */
function contentHeight(): number {
  const root = document.documentElement;
  const before = root.style.height;
  root.style.height = 'max-content';
  const height = Math.ceil(root.getBoundingClientRect().height);
  root.style.height = before;
  return height;
}

/** One pixel of slack: rounding up a fractional height would otherwise grow the frame each time. */
function fillsFrame(height: number): boolean {
  return Math.abs(height - window.innerHeight) <= 1;
}
