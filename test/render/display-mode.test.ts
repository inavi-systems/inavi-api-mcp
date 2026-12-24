// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
  context: undefined as Record<string, unknown> | undefined,
  requestDisplayMode: vi.fn((params: { mode: string }) => Promise.resolve({ mode: params.mode })),
}));

vi.mock('../../ui/src/host/app-instance', () => ({
  app: {
    getHostContext: () => host.context,
    requestDisplayMode: host.requestDisplayMode,
  },
}));

const {
  canToggleFullscreen,
  currentDisplayMode,
  fullscreenButtonLabel,
  isModeChanging,
  noteHostDisplayMode,
  toggleFullscreen,
} = await import('../../ui/src/host/display-mode');

beforeEach(() => {
  host.context = undefined;
  host.requestDisplayMode.mockClear();
  // Clear the permission value kept from the previous test (module variable).
  noteHostDisplayMode('inline');
});

describe('canToggleFullscreen', () => {
  it('true only when the host reports it', () => {
    host.context = { availableDisplayModes: ['inline', 'fullscreen'] };
    expect(canToggleFullscreen()).toBe(true);
  });

  it('false when fullscreen is not in the list', () => {
    host.context = { availableDisplayModes: ['inline'] };
    expect(canToggleFullscreen()).toBe(false);
  });

  it('false when the host reports nothing', () => {
    // It is optional, so some hosts do not report it. No button must be created then.
    expect(canToggleFullscreen()).toBe(false);

    host.context = {};
    expect(canToggleFullscreen()).toBe(false);
  });
});

describe('currentDisplayMode', () => {
  it('assumes inline when unknown', () => {
    expect(currentDisplayMode()).toBe('inline');
  });

  it('uses the value the host reported', () => {
    host.context = { displayMode: 'fullscreen' };
    expect(currentDisplayMode()).toBe('fullscreen');
  });
});

describe('toggleFullscreen', () => {
  it('requests fullscreen when inline', async () => {
    host.context = { displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] };

    await toggleFullscreen();

    expect(host.requestDisplayMode).toHaveBeenCalledWith({ mode: 'fullscreen' });
  });

  it('returns to inline when fullscreen', async () => {
    host.context = { displayMode: 'fullscreen', availableDisplayModes: ['inline', 'fullscreen'] };

    await toggleFullscreen();

    expect(host.requestDisplayMode).toHaveBeenCalledWith({ mode: 'inline' });
  });

  it('dispatches resize so the map remeasures its size', async () => {
    host.context = { displayMode: 'inline' };
    const onResize = vi.fn();
    window.addEventListener('resize', onResize);

    await toggleFullscreen();

    expect(onResize).toHaveBeenCalled();
    window.removeEventListener('resize', onResize);
  });
});

describe('display mode trusts the request response first', () => {
  // The host context keeps the old value for a while after the request ends. Reading only that,
  // the button stays `전체화면` (fullscreen) after switching to fullscreen, and flips late when
  // some other button triggers a redraw.
  it('uses the mode received in the response immediately', async () => {
    host.context = { displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] };

    await toggleFullscreen();

    expect(currentDisplayMode()).toBe('fullscreen');
    expect(fullscreenButtonLabel()).toBe('창 모드');
  });

  it('the host context becomes the truth once the host reports it', async () => {
    host.context = { displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] };
    await toggleFullscreen();

    // The user switched back to inline mode through the host UI.
    host.context = { displayMode: 'inline' };
    noteHostDisplayMode('inline');

    expect(currentDisplayMode()).toBe('inline');
  });
});

describe('answers and reports in any order', () => {
  type Answer = { resolve: (mode: string) => void; reject: () => void };
  let answers: Answer[];

  /** The host moves to a mode and says so through the context. */
  const report = (displayMode: 'inline' | 'fullscreen'): void => {
    host.context = { displayMode };
    noteHostDisplayMode(displayMode);
  };

  beforeEach(() => {
    host.context = { displayMode: 'inline' };
    answers = [];
    host.requestDisplayMode.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          answers.push({
            resolve: (mode) => {
              resolve({ mode });
            },
            reject: () => {
              reject(new Error('refused'));
            },
          });
        }),
    );
  });

  afterEach(() => {
    host.requestDisplayMode.mockImplementation(({ mode }) => Promise.resolve({ mode }));
  });

  it('ignores an answer that arrives after the user already left through the host', async () => {
    const entering = toggleFullscreen();
    report('fullscreen');
    report('inline');
    answers[0]?.resolve('fullscreen');
    await entering;

    expect(currentDisplayMode()).toBe('inline');
    expect(isModeChanging()).toBe(false);
  });

  it('ends in the right mode when the host reports first and answers after', async () => {
    const entering = toggleFullscreen();
    report('fullscreen');
    answers[0]?.resolve('fullscreen');
    await entering;
    expect(currentDisplayMode()).toBe('fullscreen');

    const leaving = toggleFullscreen();
    report('inline');
    answers[1]?.resolve('inline');
    await leaving;
    expect(currentDisplayMode()).toBe('inline');
  });

  it('ends in the right mode when the host only reports', () => {
    void toggleFullscreen();
    report('fullscreen');
    expect(currentDisplayMode()).toBe('fullscreen');

    void toggleFullscreen();
    report('inline');
    expect(currentDisplayMode()).toBe('inline');
    expect(isModeChanging()).toBe(false);
  });

  it('believes the answer when only the old mode was reported meanwhile', async () => {
    const entering = toggleFullscreen();
    report('inline');
    answers[0]?.resolve('fullscreen');
    await entering;

    expect(currentDisplayMode()).toBe('fullscreen');
  });

  it('takes the first answer of two overlapping requests, even if the second fails', async () => {
    const first = toggleFullscreen();
    const second = toggleFullscreen();
    answers[0]?.resolve('fullscreen');
    await first;
    expect(currentDisplayMode()).toBe('fullscreen');
    expect(isModeChanging()).toBe(false);

    answers[1]?.reject();
    await expect(second).rejects.toThrow('refused');
    expect(currentDisplayMode()).toBe('fullscreen');
  });

  it('keeps waiting for the second request when the first one fails', async () => {
    const first = toggleFullscreen();
    const second = toggleFullscreen();
    answers[0]?.reject();
    await expect(first).rejects.toThrow('refused');
    expect(isModeChanging()).toBe(true);

    answers[1]?.resolve('fullscreen');
    await second;
    expect(currentDisplayMode()).toBe('fullscreen');
    expect(isModeChanging()).toBe(false);
  });

  it('does not go back to fullscreen when the second answer comes after leaving', async () => {
    const first = toggleFullscreen();
    const second = toggleFullscreen();
    answers[0]?.resolve('fullscreen');
    await first;
    const leaving = toggleFullscreen();
    answers[2]?.resolve('inline');
    await leaving;
    answers[1]?.resolve('fullscreen');
    await second;

    expect(currentDisplayMode()).toBe('inline');
  });
});

describe('fullscreenButtonLabel', () => {
  it('points to the opposite of the current mode', () => {
    host.context = { displayMode: 'inline' };
    expect(fullscreenButtonLabel()).toBe('전체화면');

    host.context = { displayMode: 'fullscreen' };
    expect(fullscreenButtonLabel()).toBe('창 모드');
  });
});
