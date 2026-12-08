import { hostname as osHostname } from 'node:os';
import type { ChannelsSettings } from './channels';
import {
  CHANNEL_DEFINITIONS,
  applyChannelDefaults,
  collectChannelErrors,
  enabledChannelNames,
  normalizeChannelName,
} from './channels';
import { mergeChannels, readConfigFile, type StoredConfig } from './config_store';
import { ConfigError } from './errors';

export interface RetrySettings {
  maxAttempts: number;
  baseDelayMs: number;
}

export interface DedupeSettings {
  windowMs: number;
}

export interface RateLimitSettings {
  windowMs: number;
  max: number;
}

export interface AdminSettings {
  username: string;
  password?: string;
  configFile: string;
}

export interface AppConfig {
  port: number;
  /** 模板变量 {{host}} 的取值，可用 HOST_LABEL 覆盖 */
  hostname: string;
  authToken?: string;
  logLevel: string;
  /** 消息模板，支持 {{title}} / {{info}} / {{time}} / {{host}} / {{type}} */
  template: string;
  httpTimeoutMs: number;
  channels: ChannelsSettings;
  retry: RetrySettings;
  dedupe: DedupeSettings;
  rateLimit: RateLimitSettings;
  admin: AdminSettings;
}

export interface LoadConfigOptions {
  env?: NodeJS.ProcessEnv;
  /** 覆盖配置文件路径（测试用） */
  configFile?: string;
  /** 读取配置文件的函数（测试注入，避免真实文件 IO） */
  readFile?: (path: string) => StoredConfig | undefined;
}

const DEFAULT_PORT = 80;
const DEFAULT_CONFIG_FILE = 'data/config.json';

function hasValue(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function optional(value: string | undefined): string | undefined {
  return hasValue(value) ? value.trim() : undefined;
}

function required(value: string | undefined, key: string): string {
  const normalized = optional(value);
  if (normalized === undefined) {
    throw new ConfigError(`缺少必需的环境变量：${key}`);
  }
  return normalized;
}

function parseIntEnv(
  value: string | undefined,
  key: string,
  defaultValue: number,
  options: { min?: number; max?: number } = {},
): number {
  const normalized = optional(value);
  if (normalized === undefined) return defaultValue;
  const parsed = Number(normalized);
  const min = options.min ?? Number.MIN_SAFE_INTEGER;
  const max = options.max ?? Number.MAX_SAFE_INTEGER;
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new ConfigError(`${key} 必须是 ${min}~${max} 之间的整数，当前值：${value}`);
  }
  return parsed;
}

function parsePort(raw: string | undefined): number {
  return parseIntEnv(raw, 'PORT', DEFAULT_PORT, { min: 1, max: 65535 });
}

/** 从企业微信群机器人 Webhook URL 中提取 key */
export function extractWebhookKey(url: string | undefined): string | undefined {
  const normalized = optional(url);
  if (normalized === undefined) return undefined;
  try {
    const parsed = new URL(normalized);
    const key = parsed.searchParams.get('key');
    if (key !== null && key !== '') return key;
  } catch {
    // 不是合法 URL 时按 key 本身处理
  }
  return normalized;
}

function envChannels(env: NodeJS.ProcessEnv): ChannelsSettings {
  const explicitRaw = optional(env.CHANNELS);
  const explicit =
    explicitRaw === undefined ? undefined : explicitRaw.split(/[,，]/).map((item) => item.trim()).filter(Boolean);

  let requested: Set<string> | undefined;
  if (explicit !== undefined) {
    requested = new Set<string>();
    for (const name of explicit) {
      const normalized = normalizeChannelName(name);
      if (normalized === undefined) {
        throw new ConfigError(
          `CHANNELS 中包含未知渠道：${name}（可选：${CHANNEL_DEFINITIONS.map((item) => item.name).join(' / ')}）`,
        );
      }
      requested.add(normalized);
    }
    if (requested.size === 0) {
      throw new ConfigError('CHANNELS 不能为空；如需自动探测渠道请删除该变量');
    }
  }

  const enabled = (name: string, present: boolean): boolean =>
    requested === undefined ? present : requested.has(name);

  const channels: ChannelsSettings = {};

  if (enabled('wecom-app', optional(env.CORP_ID) !== undefined && optional(env.CORP_SECRET) !== undefined && optional(env.AGENT_ID) !== undefined)) {
    channels.wecomApp = {
      corpId: required(env.CORP_ID, 'CORP_ID'),
      corpSecret: required(env.CORP_SECRET, 'CORP_SECRET'),
      agentId: required(env.AGENT_ID, 'AGENT_ID'),
      toUser: optional(env.TO_USER) ?? '@all',
      author: optional(env.AUTHOR) ?? 'NAS 通知',
      url: optional(env.URL) ?? 'https://work.weixin.qq.com/',
      thumbId: optional(env.THUMB_ID),
    };
  }

  const wecomWebhookKey = extractWebhookKey(env.WECOM_WEBHOOK_KEY) ?? extractWebhookKey(env.WECOM_WEBHOOK_URL);
  if (enabled('wecom-webhook', wecomWebhookKey !== undefined)) {
    channels.wecomWebhook = { key: required(wecomWebhookKey, 'WECOM_WEBHOOK_KEY') };
  }

  if (enabled('dingtalk', optional(env.DINGTALK_WEBHOOK_URL) !== undefined)) {
    channels.dingtalk = {
      webhookUrl: required(env.DINGTALK_WEBHOOK_URL, 'DINGTALK_WEBHOOK_URL'),
      secret: optional(env.DINGTALK_SECRET),
    };
  }

  if (enabled('feishu', optional(env.FEISHU_WEBHOOK_URL) !== undefined)) {
    channels.feishu = {
      webhookUrl: required(env.FEISHU_WEBHOOK_URL, 'FEISHU_WEBHOOK_URL'),
      secret: optional(env.FEISHU_SECRET),
    };
  }

  if (enabled('telegram', optional(env.TELEGRAM_BOT_TOKEN) !== undefined && optional(env.TELEGRAM_CHAT_ID) !== undefined)) {
    channels.telegram = {
      botToken: required(env.TELEGRAM_BOT_TOKEN, 'TELEGRAM_BOT_TOKEN'),
      chatId: required(env.TELEGRAM_CHAT_ID, 'TELEGRAM_CHAT_ID'),
    };
  }

  if (enabled('bark', optional(env.BARK_KEY) !== undefined)) {
    channels.bark = {
      url: optional(env.BARK_URL) ?? 'https://api.day.app',
      key: required(env.BARK_KEY, 'BARK_KEY'),
      group: optional(env.BARK_GROUP),
    };
  }

  if (enabled('pushdeer', optional(env.PUSHDEER_KEY) !== undefined)) {
    channels.pushdeer = {
      url: optional(env.PUSHDEER_URL) ?? 'https://api2.pushdeer.com',
      key: required(env.PUSHDEER_KEY, 'PUSHDEER_KEY'),
    };
  }

  const serverchanKey = optional(env.SERVERCHAN_KEY) ?? optional(env.SERVERCHAN_SENDKEY);
  if (enabled('serverchan', serverchanKey !== undefined)) {
    channels.serverchan = {
      key: required(serverchanKey, 'SERVERCHAN_KEY'),
      url: optional(env.SERVERCHAN_URL) ?? 'https://sctapi.ftqq.com',
    };
  }

  return channels;
}

export function loadConfig(options: LoadConfigOptions = {}): AppConfig {
  const env = options.env ?? process.env;
  const configFile = options.configFile ?? optional(env.CONFIG_FILE) ?? DEFAULT_CONFIG_FILE;
  const readFile = options.readFile ?? readConfigFile;
  const stored = readFile(configFile);

  const base: AppConfig = {
    port: parsePort(env.PORT),
    hostname: optional(env.HOST_LABEL) ?? osHostname(),
    authToken: optional(env.AUTH_TOKEN),
    logLevel: optional(env.LOG_LEVEL) ?? 'info',
    // 环境变量里不方便写真实换行，支持用字面量 \n
    template: env.TEMPLATE === undefined ? '' : env.TEMPLATE.replace(/\\n/g, '\n'),
    httpTimeoutMs: parseIntEnv(env.HTTP_TIMEOUT_MS, 'HTTP_TIMEOUT_MS', 5000, { min: 500, max: 60000 }),
    channels: envChannels(env),
    retry: {
      maxAttempts: parseIntEnv(env.RETRY_MAX_ATTEMPTS, 'RETRY_MAX_ATTEMPTS', 3, { min: 1, max: 10 }),
      baseDelayMs: parseIntEnv(env.RETRY_BASE_DELAY_MS, 'RETRY_BASE_DELAY_MS', 1000, { min: 100, max: 60000 }),
    },
    dedupe: {
      windowMs:
        parseIntEnv(env.DEDUPE_WINDOW_SECONDS, 'DEDUPE_WINDOW_SECONDS', 0, { min: 0, max: 86400 }) * 1000,
    },
    rateLimit: {
      windowMs:
        parseIntEnv(env.RATE_LIMIT_WINDOW_SECONDS, 'RATE_LIMIT_WINDOW_SECONDS', 60, { min: 1, max: 3600 }) *
        1000,
      max: parseIntEnv(env.RATE_LIMIT_MAX, 'RATE_LIMIT_MAX', 60, { min: 0, max: 100000 }),
    },
    admin: {
      username: optional(env.ADMIN_USERNAME) ?? 'admin',
      password: optional(env.ADMIN_PASSWORD),
      configFile,
    },
  };

  const channels = applyChannelDefaults(mergeChannels(base.channels, stored?.channels));
  const template = stored?.template !== undefined ? stored.template : base.template;

  const channelErrors = collectChannelErrors(channels);
  if (channelErrors.length > 0) {
    throw new ConfigError(`通知渠道配置不完整：\n${channelErrors.map((item) => `- ${item}`).join('\n')}`);
  }
  const names = enabledChannelNames(channels);
  if (names.length === 0) {
    throw new ConfigError(
      '未配置任何通知渠道。\n' +
        '请至少配置一个渠道：企业微信应用（CORP_ID / CORP_SECRET / AGENT_ID）、\n' +
        '企业微信群机器人（WECOM_WEBHOOK_KEY）、钉钉 / 飞书 / Telegram / Bark / PushDeer / Server酱，\n' +
        '或设置 ADMIN_PASSWORD 后访问 /admin 页面进行可视化配置。',
    );
  }

  return { ...base, channels, template };
}
