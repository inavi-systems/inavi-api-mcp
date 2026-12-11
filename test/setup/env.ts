// env.config.ts validates env vars at import time, so set the values before the tests.
import { vi } from 'vitest';
import { appKeyContext } from '@/context/app-key.context';

vi.stubEnv('INAVI_APPKEY', 'test-appkey');
vi.stubEnv('INAVI_DOMAIN', 'https://test-imaps.inavi.com');
vi.stubEnv('NODE_ENV', 'test');

// Mirrors the stdio entry point: calls outside a request scope use this key.
appKeyContext.useDefault('test-appkey');
