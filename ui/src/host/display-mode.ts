import { app } from './app-instance';

/**
 * Display mode switching.
 *
 * The area a host gives a template is the same size for every server, other map tools included.
 * That default is narrow for a map, where width matters.
 *
 * The spec's display mode change (Optional) is the only way out. **Being Optional, it is not
 * guaranteed**, so the button is created only when the host lists `availableDisplayModes`.
 */

type DisplayMode = 'inline' | 'fullscreen' | 'pip';

interface DisplayContext {
  displayMode?: DisplayMode;
  availableDisplayModes?: DisplayMode[];
}

function context(): DisplayContext {
  return (app.getHostContext() ?? {}) as DisplayContext;
}

/**
 * Display mode the host has **granted**, taken from the `requestDisplayMode` response.
 *
 * The host context's `displayMode` alone cannot be trusted: right after the request it still holds
 * the old value, so the button keeps saying "fullscreen" after entering fullscreen, and only flips
 * later when some button redraws the rail. So the response value wins until the host reports
 * the mode through its context.
 */
let grantedMode: DisplayMode | undefined;

export function currentDisplayMode(): DisplayMode {
  return grantedMode ?? context().displayMode ?? 'inline';
}

/** The host reported the display mode through its context. That is now the truth. */
export function noteHostDisplayMode(mode: DisplayMode | undefined): void {
  if (mode === undefined) return;
  if (mode === openRequest?.mode) openRequest = undefined;
  grantedMode = undefined;
  announceMode();
}

const modeListeners = new Set<() => void>();

/**
 * Called when the mode is known from either source: our own request or the host's context. A
 * mode the user leaves through the host's own button arrives only through the context.
 *
 * @returns Stops listening.
 */
export function onDisplayModeSettled(listener: () => void): () => void {
  modeListeners.add(listener);
  return () => modeListeners.delete(listener);
}

function announceMode(): void {
  modeListeners.forEach((listener) => {
    listener();
  });
}

/**
 * Our request the host has not settled yet, by a response or by reporting that mode. A host that
 * never answers does not leave it open for good: the library rejects a request after a minute.
 */
let openRequest: { mode: DisplayMode } | undefined;

/** While true, the frame may already have the size of a mode that is not known yet. */
export function isModeChanging(): boolean {
  return openRequest !== undefined;
}

/** True only when the host allows fullscreen. */
export function canToggleFullscreen(): boolean {
  return context().availableDisplayModes?.includes('fullscreen') ?? false;
}

export function fullscreenButtonLabel(): string {
  return currentDisplayMode() === 'fullscreen' ? '창 모드' : '전체화면';
}

/**
 * Toggles between fullscreen and inline.
 *
 * The map canvas does not re-measure itself when its area changes. Dispatching one `resize`
 * makes it do so; it is a window event, not an SDK call, so it stays within the verified surface.
 */
export async function toggleFullscreen(): Promise<void> {
  const next: DisplayMode = currentDisplayMode() === 'fullscreen' ? 'inline' : 'fullscreen';
  const request = { mode: next };
  openRequest = request;
  try {
    // The host may not grant the requested mode as-is. Treat the returned value as the truth.
    const result = await app.requestDisplayMode(request);
    grantedMode = result.mode;
  } finally {
    if (openRequest === request) openRequest = undefined;
  }
  announceMode();
  notifyResize();
}

export function notifyResize(): void {
  window.dispatchEvent(new Event('resize'));
}
