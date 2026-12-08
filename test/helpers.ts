import { vi } from 'vitest';
import type { AppConfig } from '../src/config';
import type { NotificationProvider } from '../src/providers/types';

export function createTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: 8080,
    hostname: 'nas-test',
    logLevel: 'error',
    template: '',
    httpTimeoutMs: 5000,
    channels: { wecomWebhook: { key: 'test-key' } },
    retry: { maxAttempts: 1, baseDelayMs: 100 },
    dedupe: { windowMs: 0 },
    rateLimit: { windowMs: 60_000, max: 0 },
    admin: { username: 'admin', configFile: 'data/test-config.json' },
    ...overrides,
  };
}

export function fakeProvider(
  name: string,
  label: string,
  impl?: (message: unknown) => Promise<void>,
): NotificationProvider & { send: ReturnType<typeof vi.fn> } {
  return {
    name,
    label,
    send: vi.fn(impl ?? (async () => undefined)),
  } as unknown as NotificationProvider & { send: ReturnType<typeof vi.fn> };
}

/** 用于测试的假 HTTP 客户端 */
export function fakeHttp() {
  return {
    get: vi.fn(),
    post: vi.fn(),
  };
}
