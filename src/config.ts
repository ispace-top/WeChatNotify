import { ConfigError } from './errors';

/**
 * 企业微信自建应用配置。
 */
export interface WeChatConfig {
  /** 企业 ID（我的企业 → 企业信息） */
  corpId: string;
  /** 应用 Secret（应用管理 → 自建应用 → 查看 Secret） */
  corpSecret: string;
  /** 应用 AgentId */
  agentId: string;
  /** 默认接收人，多个成员用 | 分隔，@all 表示全部 */
  toUser: string;
  /** 图文消息作者 */
  author: string;
  /** 点击消息跳转链接 */
  url: string;
  /** 图文消息缩略图 media_id（使用 html 消息类型时必填） */
  thumbId?: string;
}

/**
 * 服务运行配置。
 */
export interface AppConfig {
  port: number;
  /** 可选的访问令牌：配置后所有通知接口都必须携带 */
  authToken?: string;
  logLevel: string;
  wechat: WeChatConfig;
}

const REQUIRED_KEYS = ['CORP_ID', 'CORP_SECRET', 'AGENT_ID'] as const;
const DEFAULT_PORT = 80;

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

function parsePort(raw: string | undefined): number {
  const normalized = optional(raw);
  if (normalized === undefined) return DEFAULT_PORT;
  const port = Number(normalized);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigError(`PORT 必须是 1-65535 之间的整数，当前值：${raw}`);
  }
  return port;
}

/**
 * 从环境变量加载配置，缺少必要配置时抛出 {@link ConfigError}。
 *
 * @param env 环境变量表（默认为 process.env，便于测试注入）
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const missing = REQUIRED_KEYS.filter((key) => !hasValue(env[key]));
  if (missing.length > 0) {
    throw new ConfigError(
      `缺少必需的环境变量：${missing.join('、')}\n` +
        '请参考 README 的「环境变量」章节或 .env.example 完成配置后重新启动。',
    );
  }

  return {
    port: parsePort(env.PORT),
    authToken: optional(env.AUTH_TOKEN),
    logLevel: optional(env.LOG_LEVEL) ?? 'info',
    wechat: {
      corpId: required(env.CORP_ID, 'CORP_ID'),
      corpSecret: required(env.CORP_SECRET, 'CORP_SECRET'),
      agentId: required(env.AGENT_ID, 'AGENT_ID'),
      toUser: optional(env.TO_USER) ?? '@all',
      author: optional(env.AUTHOR) ?? 'NAS 通知',
      url: optional(env.URL) ?? 'https://work.weixin.qq.com/',
      thumbId: optional(env.THUMB_ID),
    },
  };
}
