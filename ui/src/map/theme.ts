import { applyDocumentTheme } from '@modelcontextprotocol/ext-apps';
import type { McpUiTheme } from '@modelcontextprotocol/ext-apps';

/**
 * Template theme.
 *
 * Follows the host by default (`auto`), but the user can change it.
 * Even if the host reports a theme change, the user's choice wins if there is one.
 *
 * The controls show **only two states, light and dark** (`toggleTheme`). Cycling three states on
 * one icon button leaves it unclear what is on. `auto` remains only as the initial state before
 * the user ever presses it.
 */
export type ThemePreference = 'auto' | 'light' | 'dark';

let preference: ThemePreference = 'auto';
let hostTheme: McpUiTheme | undefined;

/**
 * Last applied effective theme. Subscribers are notified only on change.
 *
 * The initial value must not be empty. The host context **can arrive after the first result is
 * drawn**, so without announcing the first one the map stays light even if the host says dark.
 */
let applied: McpUiTheme = systemTheme();

/**
 * Gets notified when the effective theme changes.
 *
 * Needed because the map style follows the theme: the dark theme uses the night style, and calling
 * `setStyle` on a drawn map makes markers vanish, so it **must be redrawn from scratch**
 * (see the `applyStoredMapStyle` comment in map-style.ts).
 */
const listeners = new Set<() => void>();

export function onEffectiveThemeChange(listener: () => void): void {
  listeners.add(listener);
}

/**
 * Theme the host reported. Used only in `auto`.
 *
 * **An "unknown" report does not erase the known value.** Context sent on display mode changes
 * sometimes lacks `theme`; taking it as-is would drop a dark screen to light the moment it goes
 * fullscreen.
 */
export function setHostTheme(theme: McpUiTheme | undefined): void {
  if (theme === undefined) return;

  hostTheme = theme;
  applyTheme();
}

export function setThemePreference(next: ThemePreference): void {
  preference = next;
  applyTheme();
}

export function getThemePreference(): ThemePreference {
  return preference;
}

/** The theme currently shown. Resolves host-following (`auto`) into one of the two. */
export function resolvedTheme(): McpUiTheme {
  return preference === 'auto' ? (hostTheme ?? systemTheme()) : preference;
}

export function isDarkTheme(): boolean {
  return resolvedTheme() === 'dark';
}

/** Flips to the opposite. From that press on, it stops following the host and is a user choice. */
export function toggleTheme(): void {
  setThemePreference(isDarkTheme() ? 'light' : 'dark');
}

function applyTheme(): void {
  const next = resolvedTheme();
  applyDocumentTheme(next);
  // **Mark `body` too.** `applyDocumentTheme` sets `data-theme` on `:root`, but the host also
  // injects its own variables inline on `:root` (`applyHostStyleVariables`).
  // Values set on `body`, one level in, are closer than that inline style and reliably win.
  document.body.classList.toggle('theme-dark', next === 'dark');

  if (next === applied) return;

  applied = next;
  listeners.forEach((listener) => listener());
}

/** When the host never reported one. Following the device setting beats forcing light. */
function systemTheme(): McpUiTheme {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
