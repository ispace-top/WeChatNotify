import { createHash } from 'node:crypto';
import type { NotificationMessage } from './providers/types';

/**
 * 消息去重：相同渠道 + 相同内容的告警在窗口期内只发送一次。
 * windowMs <= 0 时不启用。
 */
export class DedupeCache {
  private readonly entries = new Map<string, number>();
  private lastPruneAt = 0;

  constructor(private readonly windowMs: number) {}

  public get enabled(): boolean {
    return this.windowMs > 0;
  }

  /**
   * @returns true 表示该消息在窗口期内已经发送过（应当丢弃）
   */
  public seen(key: string): boolean {
    if (this.windowMs <= 0) return false;
    const now = Date.now();
    this.prune(now);
    const previous = this.entries.get(key);
    this.entries.set(key, now);
    return previous !== undefined && now - previous < this.windowMs;
  }

  /** 生成去重 key：渠道 + 标题 + 正文 */
  public static keyOf(message: Pick<NotificationMessage, 'title' | 'info'>, channels?: string[]): string {
    const hash = createHash('sha256').update(`${message.title}\u0000${message.info}`).digest('hex');
    return `${(channels ?? []).join(',')}:${hash}`;
  }

  private prune(now: number): void {
    if (now - this.lastPruneAt < Math.min(this.windowMs, 60_000)) return;
    this.lastPruneAt = now;
    for (const [key, timestamp] of this.entries) {
      if (now - timestamp >= this.windowMs) this.entries.delete(key);
    }
  }
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * 简单的滑动窗口限流（按客户端标识，例如 IP）。
 * max <= 0 时不启用。
 */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  public get enabled(): boolean {
    return this.max > 0;
  }

  public consume(key: string): RateLimitResult {
    if (this.max <= 0) return { allowed: true, remaining: Number.MAX_SAFE_INTEGER, retryAfterSeconds: 0 };
    const now = Date.now();
    const windowStart = now - this.windowMs;
    const timestamps = (this.hits.get(key) ?? []).filter((timestamp) => timestamp > windowStart);
    if (timestamps.length >= this.max) {
      const oldest = timestamps[0] ?? now;
      this.hits.set(key, timestamps);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000)),
      };
    }
    timestamps.push(now);
    this.hits.set(key, timestamps);
    return { allowed: true, remaining: this.max - timestamps.length, retryAfterSeconds: 0 };
  }

  public reset(): void {
    this.hits.clear();
  }
}
