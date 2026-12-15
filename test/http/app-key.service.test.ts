import { describe, expect, it, vi } from 'vitest';
import type { AppKeyLookupClient, AppKeyLookupResult } from '@/clients/app-key-lookup.client';
import { createAppKeyCache } from '@/http/app';
import { AlertService } from '@/http/services/alert.service';
import { AppKeyService } from '@/http/services/app-key.service';

function serviceWith(
  result: (appId: string) => AppKeyLookupResult,
  cache: { lifetimeSeconds?: number; maxEntries?: number } = {},
) {
  // lru-cache treats a start time of 0 as "no expiry", so the fake clock starts later.
  let now = 1_000_000;
  const findAppKey = vi.fn((appId: string) => Promise.resolve(result(appId)));
  const client = { findAppKey } as unknown as AppKeyLookupClient;
  const alertService = new AlertService({ environment: 'TEST', webhook: undefined });
  const notify = vi.spyOn(alertService, 'notify');
  const appKeyCache = createAppKeyCache({
    lifetimeSeconds: cache.lifetimeSeconds ?? 60,
    maxEntries: cache.maxEntries ?? 100,
    now: () => now,
  });
  return {
    service: new AppKeyService(client, alertService, appKeyCache),
    findAppKey,
    notify,
    advance: (milliseconds: number) => {
      now += milliseconds;
    },
  };
}

const found = (appId: string): AppKeyLookupResult => ({ status: 'found', appKey: `key-${appId}` });

describe('AppKeyService', () => {
  it('serves a repeated lookup from the cache within the lifetime', async () => {
    const { service, findAppKey, advance } = serviceWith(found);

    await service.resolve('1', 'subject');
    advance(59_000);
    await expect(service.resolve('1', 'subject')).resolves.toEqual(found('1'));

    expect(findAppKey).toHaveBeenCalledTimes(1);
  });

  it('looks up again after the lifetime', async () => {
    const { service, findAppKey, advance } = serviceWith(found);

    await service.resolve('1', 'subject');
    advance(61_000);
    await service.resolve('1', 'subject');

    expect(findAppKey).toHaveBeenCalledTimes(2);
  });

  it('keys the cache by app and user', async () => {
    const { service, findAppKey } = serviceWith(found);

    await service.resolve('1', 'subject-a');
    await service.resolve('1', 'subject-b');

    expect(findAppKey).toHaveBeenCalledTimes(2);
  });

  it('evicts the least recently used entry beyond the maximum size', async () => {
    const { service, findAppKey } = serviceWith(found, { maxEntries: 2 });

    await service.resolve('1', 's');
    await service.resolve('2', 's');
    await service.resolve('3', 's');
    await service.resolve('1', 's');

    expect(findAppKey).toHaveBeenCalledTimes(4);
  });

  it('does not cache failures or misses', async () => {
    const { service, findAppKey } = serviceWith(() => ({ status: 'not-found' }));

    await service.resolve('1', 's');
    await service.resolve('1', 's');

    expect(findAppKey).toHaveBeenCalledTimes(2);
  });

  it('does not cache or alert on a suspended app', async () => {
    const { service, findAppKey, notify } = serviceWith(() => ({ status: 'suspended' }));

    await expect(service.resolve('1', 's')).resolves.toEqual({ status: 'suspended' });
    await service.resolve('1', 's');

    expect(findAppKey).toHaveBeenCalledTimes(2);
    expect(notify).not.toHaveBeenCalled();
  });

  it('looks up again once a suspended app is resumed', async () => {
    let suspended = true;
    const { service, findAppKey } = serviceWith((appId) =>
      suspended ? { status: 'suspended' } : found(appId),
    );

    await service.resolve('1', 's');
    suspended = false;

    await expect(service.resolve('1', 's')).resolves.toEqual(found('1'));
    expect(findAppKey).toHaveBeenCalledTimes(2);
  });

  it('builds no cache when the lifetime is 0', async () => {
    expect(createAppKeyCache({ lifetimeSeconds: 0, maxEntries: 10 })).toBeUndefined();

    const { service, findAppKey } = serviceWith(found, { lifetimeSeconds: 0 });
    await service.resolve('1', 's');
    await service.resolve('1', 's');

    expect(findAppKey).toHaveBeenCalledTimes(2);
  });

  it('alerts on a lookup failure but not on a miss', async () => {
    const failing = serviceWith(() => ({ status: 'failed', reason: 'HTTP 401' }));
    await failing.service.resolve('1', 's');
    expect(failing.notify).toHaveBeenCalledWith('app-key-lookup', expect.any(String), 'HTTP 401');

    const missing = serviceWith(() => ({ status: 'not-found' }));
    await missing.service.resolve('1', 's');
    expect(missing.notify).not.toHaveBeenCalled();
  });
});
