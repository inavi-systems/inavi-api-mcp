import type { LRUCache } from 'lru-cache';
import type { AlertService } from '@/http/services/alert.service';
import type { AppKeyLookupClient, AppKeyLookupResult } from '@/clients/app-key-lookup.client';
import { logger } from '@/utils/logger';
import { maskSubject } from '@/utils/redact';

/** Successful lookups keyed by `appId:sub`. */
export type AppKeyCache = LRUCache<string, string>;

/** Resolves the API key for an (app, user) pair: cache first, then the lookup client. */
export class AppKeyService {
  constructor(
    private readonly appKeyLookupClient: AppKeyLookupClient,
    private readonly alertService: AlertService,
    /** `undefined` disables caching. */
    private readonly cache: AppKeyCache | undefined,
  ) {}

  async resolve(appId: string, subject: string): Promise<AppKeyLookupResult> {
    const cacheKey = `${appId}:${subject}`;
    const cached = this.cache?.get(cacheKey);
    if (cached) {
      return { status: 'found', appKey: cached };
    }

    const result = await this.appKeyLookupClient.findAppKey(appId, subject);
    if (result.status === 'found') {
      this.cache?.set(cacheKey, result.appKey);
    } else if (result.status === 'suspended') {
      // Not cached: the owner can resume the app at any time.
      logger.log('warning', {
        message: 'The app is suspended by its owner',
        appId,
        subject: maskSubject(subject),
      });
    } else if (result.status === 'not-found') {
      logger.log('warning', {
        message: 'No app key found for this app and user',
        appId,
        subject: maskSubject(subject),
      });
    } else {
      void this.alertService.notify('app-key-lookup', 'App key lookup failed', result.reason);
    }
    return result;
  }
}
