import type { ChannelsSettings } from '../channels';
import { CHANNEL_DEFINITIONS, normalizeChannelName } from '../channels';
import { ChannelError, ValidationError } from '../errors';
import { logger } from '../logger';
import { BarkProvider } from './bark';
import { DingTalkProvider } from './dingtalk';
import { FeishuProvider } from './feishu';
import { PushDeerProvider } from './pushdeer';
import { ServerChanProvider } from './serverchan';
import { TelegramProvider } from './telegram';
import { WeComAppProvider } from './wecom_app';
import { WeComWebhookProvider } from './wecom_webhook';
import type {
  ChannelSendResult,
  HttpInstance,
  NotificationMessage,
  NotificationProvider,
} from './types';

/**
 * 根据渠道配置构建所有已启用的渠道 Provider。
 */
export function buildProviders(channels: ChannelsSettings, http: HttpInstance): NotificationProvider[] {
  const providers: NotificationProvider[] = [];
  if (channels.wecomApp !== undefined) {
    providers.push(new WeComAppProvider(channels.wecomApp, http));
  }
  if (channels.wecomWebhook !== undefined) {
    providers.push(new WeComWebhookProvider(channels.wecomWebhook, http));
  }
  if (channels.dingtalk !== undefined) {
    providers.push(new DingTalkProvider(channels.dingtalk, http));
  }
  if (channels.feishu !== undefined) {
    providers.push(new FeishuProvider(channels.feishu, http));
  }
  if (channels.telegram !== undefined) {
    providers.push(new TelegramProvider(channels.telegram, http));
  }
  if (channels.bark !== undefined) {
    providers.push(new BarkProvider(channels.bark, http));
  }
  if (channels.pushdeer !== undefined) {
    providers.push(new PushDeerProvider(channels.pushdeer, http));
  }
  if (channels.serverchan !== undefined) {
    providers.push(new ServerChanProvider(channels.serverchan, http));
  }
  return providers;
}

/**
 * 渠道注册表：负责渠道选择、并行发送与结果汇总。
 */
export class ChannelRegistry {
  constructor(private readonly providers: NotificationProvider[]) {}

  public list(): Array<{ name: string; label: string }> {
    return this.providers.map((provider) => ({ name: provider.name, label: provider.label }));
  }

  public names(): string[] {
    return this.providers.map((provider) => provider.name);
  }

  /** 按名称选择渠道（支持别名）；未指定时返回全部 */
  public select(channelNames?: string[]): NotificationProvider[] {
    if (channelNames === undefined || channelNames.length === 0) return this.providers;
    const selected: NotificationProvider[] = [];
    for (const raw of channelNames) {
      const normalized = normalizeChannelName(raw);
      if (normalized === undefined) {
        throw new ValidationError(
          `未知通知渠道：${raw}（已启用：${this.names().join(' / ')}）`,
        );
      }
      const provider = this.providers.find((item) => item.name === normalized);
      if (provider === undefined) {
        throw new ValidationError(
          `通知渠道 ${normalized} 未配置（已启用：${this.names().join(' / ')}）`,
        );
      }
      if (!selected.includes(provider)) selected.push(provider);
    }
    return selected;
  }

  /**
   * 并行发送到指定渠道，返回每个渠道的结果。
   * 单个渠道失败不会影响其他渠道。
   */
  public async send(
    message: NotificationMessage,
    channelNames?: string[],
  ): Promise<ChannelSendResult[]> {
    const providers = this.select(channelNames);
    const results = await Promise.all(
      providers.map(async (provider): Promise<ChannelSendResult> => {
        const startedAt = Date.now();
        try {
          await provider.send(message);
          return {
            channel: provider.name,
            label: provider.label,
            success: true,
            retriable: false,
            durationMs: Date.now() - startedAt,
          };
        } catch (error) {
          const channelError =
            error instanceof ChannelError
              ? error
              : new ChannelError(provider.name, error instanceof Error ? error.message : String(error));
          logger.warn('渠道发送失败', {
            channel: provider.name,
            error: channelError.message,
            errcode: channelError.errcode,
            retriable: channelError.retriable,
          });
          return {
            channel: provider.name,
            label: provider.label,
            success: false,
            error: channelError.message,
            errcode: channelError.errcode,
            retriable: channelError.retriable,
            durationMs: Date.now() - startedAt,
          };
        }
      }),
    );
    return results;
  }
}

/** 返回渠道的中文显示名 */
export function channelLabel(name: string): string {
  return CHANNEL_DEFINITIONS.find((definition) => definition.name === name)?.label ?? name;
}
