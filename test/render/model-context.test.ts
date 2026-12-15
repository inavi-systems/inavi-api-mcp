// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToolPayload } from '../../ui/src/shared/payload';

const host = vi.hoisted(() => ({
  updateModelContext: vi.fn(() => Promise.resolve({})),
  getHostCapabilities: vi.fn((): Record<string, unknown> | undefined => ({
    updateModelContext: { text: {} },
  })),
}));

vi.mock('../../ui/src/host/app-instance', () => ({
  app: {
    updateModelContext: host.updateModelContext,
    getHostCapabilities: host.getHostCapabilities,
  },
}));

const { buildSearchReport, reportToModel } = await import('../../ui/src/host/model-context');

function payloadOf(count: number, total = count): ToolPayload {
  return {
    data: {
      totalcount: total,
      poi: Array.from({ length: count }, (_, index) => ({
        name1: `장소 ${index + 1}`,
        catename: '카페',
        roadname: `어딘가로 ${index + 1}`,
      })),
    },
  };
}

beforeEach(() => {
  host.updateModelContext.mockClear();
  host.updateModelContext.mockImplementation(() => Promise.resolve({}));
  host.getHostCapabilities.mockImplementation(() => ({ updateModelContext: { text: {} } }));
});

describe('buildSearchReport', () => {
  it('states first what was done and how many results came back', () => {
    const text = buildSearchReport('"카페"로 이 영역 재검색을 했다', payloadOf(3));

    expect(text).toContain('대화를 거치지 않고');
    expect(text).toContain('"카페"로 이 영역 재검색을 했다');
    expect(text).toContain('3건');
  });

  it('lists places with numbers', () => {
    const text = buildSearchReport('찾았다', payloadOf(2));

    expect(text).toContain('1. 장소 1 · 카페 · 어딘가로 1');
    expect(text).toContain('2. 장소 2 · 카페 · 어딘가로 2');
  });

  it('includes only the top 5', () => {
    // What was trimmed to handle large payloads must not grow back here.
    const text = buildSearchReport('찾았다', payloadOf(20));

    expect(text).toContain('5. 장소 5');
    expect(text).not.toContain('6. 장소 6');
    expect(text).toContain('상위 5건만');
    expect(text).toContain('20건');
  });

  it('adds no omission note when everything is included', () => {
    expect(buildSearchReport('찾았다', payloadOf(3))).not.toContain('상위');
  });

  it('also lists geocoding address candidates — without saying there are no places (poi)', () => {
    const text = buildSearchReport('다음 쪽으로 검색을 다시 했다', {
      data: {
        totalcount: 25,
        adm: [
          {
            address: '경기도 성남시 분당구 삼평동',
            jibun: '678',
            roadname: '경기도 성남시 분당구 판교역로',
            roadjibun: '240',
          },
        ],
      },
    });

    expect(text).toContain(
      '1. 경기도 성남시 분당구 판교역로 240 · 경기도 성남시 분당구 삼평동 678',
    );
    expect(text).not.toContain('표시할 장소가 없다');
  });

  it('lists entry points by type and coordinates', () => {
    const text = buildSearchReport('진입 지점 종류를 바꿔 다시 찾았다', {
      data: { entrypoints: [{ x: 127.11, y: 37.4, type: 1 }] },
    });

    expect(text).toContain('결과 1건');
    expect(text).toContain('1. 차량 진입로 · 127.11, 37.4');
  });

  it('reports what happened even when there are no results', () => {
    const text = buildSearchReport('찾았다', { data: { poi: [], totalcount: 0 } });

    expect(text).toContain('찾았다');
    expect(text).toContain('표시할 장소가 없다');
  });

  it('does not crash on non-search results', () => {
    expect(() => buildSearchReport('했다', undefined)).not.toThrow();
    expect(() => buildSearchReport('했다', { data: { adm: [] } })).not.toThrow();
  });
});

describe('reportToModel', () => {
  it('true when the host accepts it', async () => {
    await expect(reportToModel('안녕')).resolves.toBe(true);
    expect(host.updateModelContext).toHaveBeenCalledWith({
      content: [{ type: 'text', text: '안녕' }],
    });
  });

  it('returns false instead of throwing when the host does not accept it', async () => {
    // Optional in the spec, so some hosts do not support it. The map must still work.
    host.updateModelContext.mockImplementation(() => Promise.reject(new Error('unsupported')));

    await expect(reportToModel('안녕')).resolves.toBe(false);
  });

  it('does not even call when the host does not declare the capability', async () => {
    // Trusting `resolve` as success meant that on hosts that silently drop it, we counted a
    // success and the user got no notice. Check capabilities before calling.
    host.getHostCapabilities.mockImplementation(() => ({}));

    await expect(reportToModel('안녕')).resolves.toBe(false);
    expect(host.updateModelContext).not.toHaveBeenCalled();
  });

  it('does not call when the host says it does not accept text blocks', async () => {
    // The capability is a list of modalities, not a boolean. Checking only that an object
    // exists would let `{}` (accepted, but no supported modality) through.
    host.getHostCapabilities.mockImplementation(() => ({ updateModelContext: {} }));

    await expect(reportToModel('안녕')).resolves.toBe(false);
    expect(host.updateModelContext).not.toHaveBeenCalled();
  });

  it('does not crash when the host context is not available yet', async () => {
    host.getHostCapabilities.mockImplementation(() => undefined);

    await expect(reportToModel('안녕')).resolves.toBe(false);
  });
});
