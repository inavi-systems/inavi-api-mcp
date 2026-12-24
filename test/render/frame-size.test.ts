// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
  context: {} as Record<string, unknown>,
  requestDisplayMode: vi.fn((params: { mode: string }) => Promise.resolve({ mode: params.mode })),
  sendSizeChanged: vi.fn((_size: { width: number; height: number }) => Promise.resolve()),
}));

vi.mock('../../ui/src/host/app-instance', () => ({
  app: {
    getHostContext: () => host.context,
    requestDisplayMode: host.requestDisplayMode,
    sendSizeChanged: host.sendSizeChanged,
  },
}));

const { noteHostDisplayMode, toggleFullscreen } = await import('../../ui/src/host/display-mode');
const { startSizeReports } = await import('../../ui/src/host/frame-size');

/** Height the content needs by itself. `undefined` means it fills the frame. */
let content: number | undefined;
let notifyObserver: () => void;
let stop: () => void;

/** The host gives the frame a height, and the browser notices. */
function resizeFrame(height: number): void {
  Object.defineProperty(window, 'innerHeight', { value: height, configurable: true });
  notifyObserver();
  vi.advanceTimersByTime(20);
}

function hostMode(displayMode: string): void {
  host.context = { displayMode };
  noteHostDisplayMode(displayMode as 'inline');
}

const heights = (): number[] => host.sendSizeChanged.mock.calls.map(([size]) => size.height);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        notifyObserver = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  content = undefined;
  // The layout fills the frame but never gets shorter than 420.
  vi.spyOn(document.documentElement, 'getBoundingClientRect').mockImplementation(
    () => ({ height: content ?? Math.max(window.innerHeight, 420) }) as DOMRect,
  );
  Object.defineProperty(window, 'innerHeight', { value: 420, configurable: true });
  hostMode('inline');
  host.sendSizeChanged.mockClear();
  stop = startSizeReports();
});

afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('startSizeReports', () => {
  it('reports the inline height once at the start', () => {
    vi.advanceTimersByTime(3000);
    expect(heights()).toEqual([420]);
  });

  it('never reports the fullscreen height, and restores the inline one on our own exit', async () => {
    await toggleFullscreen();
    resizeFrame(812);
    vi.advanceTimersByTime(3000);
    expect(heights()).toEqual([420]);

    await toggleFullscreen();
    expect(heights()).toEqual([420, 420]);
  });

  it('restores the inline height when the host leaves fullscreen by itself', () => {
    hostMode('fullscreen');
    resizeFrame(812);
    hostMode('inline');

    expect(heights()).toEqual([420, 420]);
  });

  it('stays quiet when the frame grows before the host reports fullscreen', () => {
    resizeFrame(812);
    vi.advanceTimersByTime(300);
    hostMode('fullscreen');
    vi.advanceTimersByTime(3000);
    expect(heights()).toEqual([420]);

    hostMode('inline');
    expect(heights()).toEqual([420, 420]);
  });

  describe('while our own request is open', () => {
    let resolve: (result: { mode: string }) => void;
    let reject: (reason: Error) => void;

    beforeEach(() => {
      host.requestDisplayMode.mockImplementationOnce(
        () =>
          new Promise((onResolve, onReject) => {
            resolve = onResolve;
            reject = onReject;
          }),
      );
    });

    it('does not take the fullscreen height for the inline one, however late the answer', async () => {
      const entering = toggleFullscreen();
      resizeFrame(812);
      vi.advanceTimersByTime(5000);
      resolve({ mode: 'fullscreen' });
      await entering;
      expect(heights()).toEqual([420]);

      hostMode('inline');
      expect(heights()).toEqual([420, 420]);
    });

    it('resumes when the host refuses', async () => {
      const entering = toggleFullscreen();
      resizeFrame(600);
      vi.advanceTimersByTime(3000);
      expect(heights()).toEqual([420]);

      resolve({ mode: 'inline' });
      await entering;
      vi.advanceTimersByTime(2000);
      expect(heights()).toEqual([420, 600]);
    });

    it('resumes when the request fails', async () => {
      const entering = toggleFullscreen();
      resizeFrame(600);
      vi.advanceTimersByTime(3000);

      reject(new Error('timeout'));
      await expect(entering).rejects.toThrow('timeout');
      vi.advanceTimersByTime(2000);
      expect(heights()).toEqual([420, 600]);
    });

    it('resumes when the host reports the mode but never answers', () => {
      void toggleFullscreen();
      resizeFrame(812);
      hostMode('fullscreen');
      hostMode('inline');
      resizeFrame(600);
      vi.advanceTimersByTime(2000);
      expect(heights()).toEqual([420, 420, 600]);
    });

    it('keeps waiting when the host reports the old mode meanwhile', async () => {
      const entering = toggleFullscreen();
      resizeFrame(812);
      hostMode('inline');
      vi.advanceTimersByTime(3000);
      expect(heights()).toEqual([420]);

      resolve({ mode: 'fullscreen' });
      await entering;
    });

    it('restores the inline height once an exit is confirmed late', async () => {
      hostMode('fullscreen');
      resizeFrame(812);
      const leaving = toggleFullscreen();
      resizeFrame(420);
      vi.advanceTimersByTime(3000);
      expect(heights()).toEqual([420]);

      resolve({ mode: 'inline' });
      await leaving;
      vi.advanceTimersByTime(3000);
      expect(heights()).toEqual([420, 420]);
    });
  });

  it('asks once more when the frame is still screen-tall after the return', () => {
    hostMode('fullscreen');
    resizeFrame(812);
    hostMode('inline');
    vi.advanceTimersByTime(5000);

    expect(heights()).toEqual([420, 420, 420]);
  });

  it('keeps a taller inline height the host chose, across fullscreen too', () => {
    resizeFrame(600);
    vi.advanceTimersByTime(2000);
    expect(heights()).toEqual([420, 600]);

    hostMode('fullscreen');
    resizeFrame(900);
    hostMode('inline');
    expect(heights()).toEqual([420, 600, 600]);
  });

  it('does not creep when a fractional height rounds up', () => {
    content = 421;
    resizeFrame(420);
    vi.advanceTimersByTime(3000);
    expect(heights()).toEqual([420]);
  });

  it('shrinks to a collapsed view and grows back', () => {
    content = 40;
    resizeFrame(420);
    expect(heights()).toEqual([420, 40]);

    resizeFrame(40);
    content = undefined;
    resizeFrame(40);
    expect(heights()).toEqual([420, 40, 420]);
  });
});
