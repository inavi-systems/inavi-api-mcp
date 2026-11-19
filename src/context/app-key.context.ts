import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Supplies the INAVI Maps API key for the call in progress.
 *
 * stdio serves one user per process, so its entry point sets one default key from the
 * environment. The remote (HTTP) transport serves many users in one process: each request runs
 * inside `run()` with the key of the app its token selected, and no default is set, so a call
 * outside a request fails instead of borrowing someone else's key.
 *
 * AsyncLocalStorage keeps the value across `await`, so tools and clients read it without the key
 * being passed through every function.
 */
export class AppKeyContext {
  private readonly storage = new AsyncLocalStorage<string>();
  private defaultAppKey: string | undefined;

  /** stdio only: the key used when no request scope is active. */
  useDefault(appKey: string): void {
    this.defaultAppKey = appKey;
  }

  run<T>(appKey: string, callback: () => T): T {
    return this.storage.run(appKey, callback);
  }

  current(): string {
    const appKey = this.storage.getStore() ?? this.defaultAppKey;
    if (!appKey) {
      throw new Error('No INAVI Maps API key is bound to this call.');
    }
    return appKey;
  }
}

export const appKeyContext = new AppKeyContext();
