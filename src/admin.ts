import { timingSafeEqual } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { ADMIN_HTML } from './admin_page';
import type { AppConfig } from './config';
import {
  CHANNEL_DEFINITIONS,
  applyChannelDefaults,
  collectChannelErrors,
  enabledChannelNames,
  type ChannelsSettings,
  type ChannelSettingsKey,
} from './channels';
import { ValidationError } from './errors';
import { logger } from './logger';
import { normalizeType, pickString, renderTemplate, formatLocalTime } from './messages';
import type { Runtime } from './runtime';
import { APP_VERSION } from './version';

export interface AdminField {
  key: string;
  label: string;
  required?: boolean;
  secret?: boolean;
  placeholder?: string;
}

const FIELDS: Record<ChannelSettingsKey, AdminField[]> = {
  wecomApp: [
    { key: 'corpId', label: '企业 ID', required: true },
    { key: 'corpSecret', label: '应用 Secret', required: true, secret: true },
    { key: 'agentId', label: 'AgentId', required: true },
    { key: 'toUser', label: '默认接收人', placeholder: '@all' },
    { key: 'author', label: '作者', placeholder: 'NAS 通知' },
    { key: 'url', label: '跳转链接', placeholder: 'https://work.weixin.qq.com/' },
    { key: 'thumbId', label: '图文 media_id' },
  ],
  wecomWebhook: [
    { key: 'key', label: 'Webhook Key', required: true, secret: true, placeholder: '群机器人 webhook 的 key' },
  ],
  dingtalk: [
    { key: 'webhookUrl', label: 'Webhook 地址', required: true, placeholder: 'https://oapi.dingtalk.com/robot/send?access_token=...' },
    { key: 'secret', label: '加签 Secret', secret: true, placeholder: '安全设置选择「加签」时填写' },
  ],
  feishu: [
    { key: 'webhookUrl', label: 'Webhook 地址', required: true, placeholder: 'https://open.feishu.cn/open-apis/bot/v2/hook/...' },
    { key: 'secret', label: '签名校验 Secret', secret: true, placeholder: '开启签名校验时填写' },
  ],
  telegram: [
    { key: 'botToken', label: 'Bot Token', required: true, secret: true },
    { key: 'chatId', label: 'Chat ID', required: true, placeholder: '用户 ID 或群 ID（-100...）' },
  ],
  bark: [
    { key: 'key', label: 'Bark Key', required: true, secret: true },
    { key: 'url', label: 'Bark 服务地址', placeholder: 'https://api.day.app' },
    { key: 'group', label: '分组' },
  ],
  pushdeer: [
    { key: 'key', label: 'PushKey', required: true, secret: true },
    { key: 'url', label: '服务地址', placeholder: 'https://api2.pushdeer.com' },
  ],
  serverchan: [
    { key: 'key', label: 'SendKey', required: true, secret: true },
    { key: 'url', label: '服务地址', placeholder: 'https://sctapi.ftqq.com' },
  ],
};

const ADMIN_SCHEMA = CHANNEL_DEFINITIONS.map((definition) => ({
  name: definition.name,
  settingsKey: definition.settingsKey,
  label: definition.label,
  fields: (FIELDS[definition.settingsKey] ?? []).map((field) => ({
    ...field,
    type: field.secret ? 'password' : 'text',
  })),
}));

export interface AdminDependencies {
  runtime: Runtime;
  /** 校验并保存配置（写文件 + 热更新），返回应用后的新配置 */
  saveConfig: (channels: ChannelsSettings, template: string) => AppConfig;
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, 'utf8');
  const rightBuffer = Buffer.from(right, 'utf8');
  if (leftBuffer.length !== rightBuffer.length) return false;
  return timingSafeEqual(leftBuffer, rightBuffer);
}

function unauthorized(res: Response): void {
  res
    .set('WWW-Authenticate', 'Basic realm="WeChatNotify Admin", charset="UTF-8"')
    .status(401)
    .send('需要登录');
}

function basicAuth(runtime: Runtime) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const admin = runtime.config.admin;
    const header = req.header('authorization') ?? '';
    if (!header.toLowerCase().startsWith('basic ')) {
      unauthorized(res);
      return;
    }
    const decoded = Buffer.from(header.slice('basic '.length), 'base64').toString('utf8');
    const separator = decoded.indexOf(':');
    const username = separator === -1 ? decoded : decoded.slice(0, separator);
    const password = separator === -1 ? '' : decoded.slice(separator + 1);
    if (admin.password !== undefined && safeEqual(username, admin.username) && safeEqual(password, admin.password)) {
      next();
      return;
    }
    logger.warn('Web 控制台鉴权失败', { ip: req.ip });
    unauthorized(res);
  };
}

function sanitizeChannels(raw: unknown, existing: ChannelsSettings): ChannelsSettings {
  if (typeof raw !== 'object' || raw === null) {
    throw new ValidationError('配置格式错误：channels 必须是对象');
  }
  const result: ChannelsSettings = {};
  for (const definition of CHANNEL_DEFINITIONS) {
    const incoming = (raw as Record<string, unknown>)[definition.settingsKey];
    if (incoming === undefined || incoming === null) continue;
    if (typeof incoming !== 'object') {
      throw new ValidationError(`渠道 ${definition.name} 的配置格式错误`);
    }
    const settings: Record<string, string> = {
      ...((existing[definition.settingsKey] ?? {}) as unknown as Record<string, string>),
    };
    for (const field of FIELDS[definition.settingsKey] ?? []) {
      const value = (incoming as Record<string, unknown>)[field.key];
      if (value === undefined || value === null) continue;
      if (typeof value !== 'string') {
        throw new ValidationError(`渠道 ${definition.name} 字段 ${field.key} 必须是字符串`);
      }
      const trimmed = value.trim();
      if (trimmed !== '') settings[field.key] = trimmed;
    }
    (result as Record<string, unknown>)[definition.settingsKey] = settings;
  }
  return applyChannelDefaults(result);
}

function parseLimit(value: unknown): number {
  const parsed = Number(pickString(value) ?? '50');
  if (!Number.isInteger(parsed) || parsed < 1) return 50;
  return Math.min(parsed, 200);
}

/**
 * Web 配置页路由。仅在设置 ADMIN_PASSWORD 时启用。
 */
export function createAdminRouter(deps: AdminDependencies): Router | undefined {
  const { runtime } = deps;
  if (runtime.config.admin.password === undefined) return undefined;

  const router = Router();
  router.use(basicAuth(runtime));
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Frame-Options', 'DENY');
    next();
  });

  router.get('/', (_req, res) => {
    res.type('html').send(ADMIN_HTML);
  });

  router.get('/api/config', (_req, res) => {
    const config = runtime.config;
    res.json({
      channels: config.channels,
      template: config.template,
      schema: ADMIN_SCHEMA,
      enabled: enabledChannelNames(config.channels),
    });
  });

  router.post('/api/config', (req, res, next) => {
    try {
      const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as {
        channels?: unknown;
        template?: unknown;
      };
      const channels = sanitizeChannels(body.channels, runtime.config.channels);
      const errors = collectChannelErrors(channels);
      if (errors.length > 0) throw new ValidationError(errors.join('；'));
      if (enabledChannelNames(channels).length === 0) {
        throw new ValidationError('至少需要启用一个通知渠道');
      }
      const template = typeof body.template === 'string' ? body.template : '';
      const updated = deps.saveConfig(channels, template);
      logger.info('Web 控制台已更新通知渠道配置', { channels: enabledChannelNames(updated.channels) });
      res.json({ ok: true, enabled: enabledChannelNames(updated.channels) });
    } catch (error) {
      next(error);
    }
  });

  router.post('/api/test', async (req, res, next) => {
    try {
      const body = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as Record<string, unknown>;
      const title = pickString(body.title) ?? '';
      const info = pickString(body.info) ?? '';
      if (title === '' && info === '') throw new ValidationError('测试消息需要 title 或 info');
      const type = normalizeType(body.type, 'text');
      const channel = pickString(body.channel);
      const config = runtime.config;
      const renderedInfo =
        config.template.trim() === ''
          ? info
          : renderTemplate(config.template, {
              title,
              info,
              time: formatLocalTime(),
              host: config.hostname,
              type,
            });
      const results = await runtime.registry.send(
        { title, info: renderedInfo, type },
        channel === undefined ? undefined : [channel],
      );
      res.json({ ok: results.every((result) => result.success), results });
    } catch (error) {
      next(error);
    }
  });

  router.get('/api/logs', (req, res) => {
    res.json({ logs: runtime.logs.list(parseLimit(req.query.limit)) });
  });

  router.get('/api/status', (_req, res) => {
    res.json({
      version: APP_VERSION,
      enabled: runtime.registry.names(),
      channels: runtime.registry.list(),
      queue: runtime.queue.getStats(),
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  router.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ValidationError) {
      res.status(400).json({ ok: false, error: error.message });
      return;
    }
    logger.error('Web 控制台请求处理失败', {
      error: error instanceof Error ? error.message : String(error),
    });
    res.status(500).json({ ok: false, error: error instanceof Error ? error.message : '服务内部错误' });
  });

  return router;
}
