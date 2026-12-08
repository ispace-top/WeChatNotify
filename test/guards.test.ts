import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DedupeCache, RateLimiter } from '../src/guards';

describe('DedupeCache', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('窗口为 0 时禁用', () => {
    const cache = new DedupeCache(0);
    expect(cache.enabled).toBe(false);
    expect(cache.seen('k')).toBe(false);
    expect(cache.seen('k')).toBe(false);
  });

  it('窗口内重复出现返回 true，过期后重新放行', () => {
    const cache = new DedupeCache(60_000);
    expect(cache.seen('k')).toBe(false);
    expect(cache.seen('k')).toBe(true);
    vi.advanceTimersByTime(61_000);
    expect(cache.seen('k')).toBe(false);
  });

  it('不同内容互不影响', () => {
    const cache = new DedupeCache(60_000);
    expect(cache.seen('a')).toBe(false);
    expect(cache.seen('b')).toBe(false);
    expect(cache.seen('a')).toBe(true);
  });

  it('keyOf 生成稳定且区分渠道的 key', () => {
    const first = DedupeCache.keyOf({ title: 't', info: 'i' }, ['a']);
    const second = DedupeCache.keyOf({ title: 't', info: 'i' }, ['a']);
    const otherChannel = DedupeCache.keyOf({ title: 't', info: 'i' }, ['b']);
    expect(first).toBe(second);
    expect(first).not.toBe(otherChannel);
  });
});

describe('RateLimiter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('max=0 时禁用', () => {
    const limiter = new RateLimiter(0, 60_000);
    expect(limiter.enabled).toBe(false);
    for (let index = 0; index < 100; index += 1) {
      expect(limiter.consume('ip').allowed).toBe(true);
    }
  });

  it('超过窗口内最大次数后拒绝，并给出重试等待时间', () => {
    const limiter = new RateLimiter(2, 60_000);
    expect(limiter.consume('ip').allowed).toBe(true);
    expect(limiter.consume('ip').allowed).toBe(true);
    const blocked = limiter.consume('ip');
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('窗口过期后恢复', () => {
    const limiter = new RateLimiter(1, 1_000);
    expect(limiter.consume('ip').allowed).toBe(true);
    expect(limiter.consume('ip').allowed).toBe(false);
    vi.advanceTimersByTime(1_100);
    expect(limiter.consume('ip').allowed).toBe(true);
  });

  it('不同 IP 互不影响', () => {
    const limiter = new RateLimiter(1, 60_000);
    expect(limiter.consume('1.1.1.1').allowed).toBe(true);
    expect(limiter.consume('2.2.2.2').allowed).toBe(true);
    expect(limiter.consume('1.1.1.1').allowed).toBe(false);
  });
});
