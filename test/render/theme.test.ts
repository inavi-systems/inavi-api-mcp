// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const applied = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock('@modelcontextprotocol/ext-apps', () => ({
  applyDocumentTheme: (theme: string) => {
    applied.calls.push(theme);
  },
}));

/**
 * theme.ts keeps state in a module variable. Import it fresh each time so tests do not affect
 * each other.
 */
async function freshTheme() {
  vi.resetModules();
  applied.calls = [];
  return import('../../ui/src/map/theme');
}

function stubSystemTheme(dark: boolean): void {
  window.matchMedia = ((query: string) => ({
    matches: dark,
    media: query,
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  stubSystemTheme(false);
});

describe('setHostTheme', () => {
  it('follows the theme the host reports', async () => {
    const { setHostTheme } = await freshTheme();

    setHostTheme('dark');

    expect(applied.calls.at(-1)).toBe('dark');
  });

  it('keeps the known value when the host reports unknown', async () => {
    // The context sent on a display mode change sometimes lacks theme.
    // Taking it as is would drop a dark view to light when going fullscreen.
    const { setHostTheme } = await freshTheme();

    setHostTheme('dark');
    setHostTheme(undefined);

    expect(applied.calls.at(-1)).toBe('dark');
  });
});

describe('setThemePreference', () => {
  it('the user choice takes precedence over the host', async () => {
    const { setHostTheme, setThemePreference } = await freshTheme();

    setHostTheme('dark');
    setThemePreference('light');

    expect(applied.calls.at(-1)).toBe('light');

    // The chosen value wins even if the host reports again.
    setHostTheme('dark');
    expect(applied.calls.at(-1)).toBe('light');
  });

  it('follows the host value again when switched back to auto', async () => {
    const { setHostTheme, setThemePreference } = await freshTheme();

    setHostTheme('dark');
    setThemePreference('light');
    setThemePreference('auto');

    expect(applied.calls.at(-1)).toBe('dark');
  });
});

describe('when the host has never reported', () => {
  it('follows the device setting', async () => {
    stubSystemTheme(true);
    const { setThemePreference } = await freshTheme();

    setThemePreference('auto');

    expect(applied.calls.at(-1)).toBe('dark');
  });

  it('light when the device is light', async () => {
    stubSystemTheme(false);
    const { setThemePreference } = await freshTheme();

    setThemePreference('auto');

    expect(applied.calls.at(-1)).toBe('light');
  });
});
