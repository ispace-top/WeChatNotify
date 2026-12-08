import type { AppConfig } from './config';
import { DedupeCache, RateLimiter } from './guards';
import { SendLogStore } from './logs';
import { buildProviders, ChannelRegistry } from './providers/registry';
import type { HttpInstance, NotificationProvider } from './providers/types';
import { RetryQueue } from './queue';

/**
 * 运行时状态：保存当前配置、渠道注册表、重试队列、去重/限流与发送日志。
 * Web 配置页保存新配置后通过 applyConfig 热更新渠道，而无需重启容器。
 */
export class Runtime {
  private currentConfig: AppConfig;
  private currentRegistry: ChannelRegistry;
  public readonly logs = new SendLogStore();
  public readonly dedupe: DedupeCache;
  public readonly rateLimiter: RateLimiter;
  public readonly queue: RetryQueue;

  constructor(
    private readonly http: HttpInstance,
    config: AppConfig,
    options: { providers?: NotificationProvider[] } = {},
  ) {
    this.currentConfig = config;
    this.currentRegistry = new ChannelRegistry(options.providers ?? buildProviders(config.channels, http));
    this.dedupe = new DedupeCache(config.dedupe.windowMs);
    this.rateLimiter = new RateLimiter(config.rateLimit.max, config.rateLimit.windowMs);
    this.queue = new RetryQueue(
      (message, channels) => this.currentRegistry.send(message, channels),
      config.retry,
    );
  }

  public get config(): AppConfig {
    return this.currentConfig;
  }

  public get registry(): ChannelRegistry {
    return this.currentRegistry;
  }

  /** 应用新配置（Web 配置页保存后调用） */
  public applyConfig(config: AppConfig): void {
    this.currentConfig = config;
    this.currentRegistry = new ChannelRegistry(buildProviders(config.channels, this.http));
  }

  public stop(): void {
    this.queue.stop();
  }
}
