// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
  it('호스트가 알려 줄 때만 참', () => {
    host.context = { availableDisplayModes: ['inline', 'fullscreen'] };
    expect(canToggleFullscreen()).toBe(true);
  });

  it('전체화면이 목록에 없으면 거짓', () => {
    host.context = { availableDisplayModes: ['inline'] };
    expect(canToggleFullscreen()).toBe(false);
  });

  it('호스트가 아무것도 알려 주지 않으면 거짓', () => {
    // It is optional, so some hosts do not report it. No button must be created then.
    expect(canToggleFullscreen()).toBe(false);

    host.context = {};
    expect(canToggleFullscreen()).toBe(false);
  });
});

describe('currentDisplayMode', () => {
  it('모르면 인라인으로 본다', () => {
    expect(currentDisplayMode()).toBe('inline');
  });

  it('호스트가 알려 준 값을 쓴다', () => {
    host.context = { displayMode: 'fullscreen' };
    expect(currentDisplayMode()).toBe('fullscreen');
  });
});

describe('toggleFullscreen', () => {
  it('인라인이면 전체화면을 요청한다', async () => {
    host.context = { displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] };

    await toggleFullscreen();

    expect(host.requestDisplayMode).toHaveBeenCalledWith({ mode: 'fullscreen' });
  });

  it('전체화면이면 인라인으로 되돌린다', async () => {
    host.context = { displayMode: 'fullscreen', availableDisplayModes: ['inline', 'fullscreen'] };

    await toggleFullscreen();

    expect(host.requestDisplayMode).toHaveBeenCalledWith({ mode: 'inline' });
  });

  it('지도가 크기를 다시 재도록 resize를 흘린다', async () => {
    host.context = { displayMode: 'inline' };
    const onResize = vi.fn();
    window.addEventListener('resize', onResize);

    await toggleFullscreen();

    expect(onResize).toHaveBeenCalled();
    window.removeEventListener('resize', onResize);
  });
});

describe('표시 모드는 요청 응답을 앞세운다', () => {
  // The host context keeps the old value for a while after the request ends. Reading only that,
  // the button stays `전체화면` (fullscreen) after switching to fullscreen, and flips late when
  // some other button triggers a redraw.
  it('응답으로 받은 모드를 곧바로 쓴다', async () => {
    host.context = { displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] };

    await toggleFullscreen();

    expect(currentDisplayMode()).toBe('fullscreen');
    expect(fullscreenButtonLabel()).toBe('창 모드');
  });

  it('호스트가 컨텍스트로 알려 오면 그쪽이 사실이 된다', async () => {
    host.context = { displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] };
    await toggleFullscreen();

    // The user switched back to inline mode through the host UI.
    host.context = { displayMode: 'inline' };
    noteHostDisplayMode('inline');

    expect(currentDisplayMode()).toBe('inline');
  });
});

describe('fullscreenButtonLabel', () => {
  it('현재 모드의 반대를 가리킨다', () => {
    host.context = { displayMode: 'inline' };
    expect(fullscreenButtonLabel()).toBe('전체화면');

    host.context = { displayMode: 'fullscreen' };
    expect(fullscreenButtonLabel()).toBe('창 모드');
  });
});
