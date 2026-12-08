import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { AppConfig } from './config';
import { ValidationError, WeChatApiError } from './errors';
import { logger } from './logger';
import { parseNotifyRequest, pickString, type NotifyRequest } from './messages';
import type { WeChatClient } from './wechat';

export interface AppDependencies {
  config: AppConfig;
  client: WeChatClient;
}

function readVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as {
      version?: string;
    };
    return pkg.version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

const VERSION = readVersion();

function successBody(message: string): Record<string, unknown> {
  return { code: 200, data: { success: true, msg: message } };
}

function failureBody(
  code: number,
  message: string,
  extra?: Record<string, unknown>,
): Record<string, unknown> {
  return { code, data: { success: false, msg: message, ...extra } };
}

/** 定长比较，避免通过响应时间猜测 token */
function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, 'utf8');
  const rightBuffer = Buffer.from(right, 'utf8');
  if (leftBuffer.length !== rightBuffer.length) return false;
  return timingSafeEqual(leftBuffer, rightBuffer);
}

function extractAuthToken(req: Request): string | undefined {
  const fromQuery =
    pickString(req.query.token) ?? pickString(req.query.access_token) ?? pickString(req.query.key);
  if (fromQuery !== undefined && fromQuery.trim() !== '') return fromQuery.trim();

  // POST 表单 / JSON 场景下 token 也可能放在请求体里
  const body = typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {};
  const fromBody = pickString(body.token) ?? pickString(body.access_token) ?? pickString(body.key);
  if (fromBody !== undefined && fromBody.trim() !== '') return fromBody.trim();

  const header = req.header('x-auth-token');
  if (header !== undefined && header.trim() !== '') return header.trim();

  const authorization = req.header('authorization');
  if (authorization !== undefined && authorization.toLowerCase().startsWith('bearer ')) {
    return authorization.slice('bearer '.length).trim();
  }
  return undefined;
}

function pickRequestParameters(req: Request): Record<string, unknown> {
  const fromQuery = req.query as Record<string, unknown>;
  const fromBody =
    typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {};
  return { ...fromQuery, ...fromBody };
}

/**
 * 创建 Express 应用（不负责 listen，便于单元测试）。
 */
export function createApp({ config, client }: AppDependencies): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.use((req, res, next) => {
    const startedAt = Date.now();
    res.on('finish', () => {
      logger.info(`${req.method} ${req.path} ${res.statusCode} ${Date.now() - startedAt}ms`);
    });
    next();
  });

  const authorize = (req: Request, res: Response, next: NextFunction): void => {
    if (config.authToken === undefined) {
      next();
      return;
    }
    const provided = extractAuthToken(req);
    if (provided !== undefined && safeEqual(provided, config.authToken)) {
      next();
      return;
    }
    logger.warn('鉴权失败', { path: req.path });
    res.status(401).json(failureBody(401, '未授权：token 缺失或不正确'));
  };

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      name: 'wechat-notify',
      version: VERSION,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/', (_req, res) => {
    res.json({
      name: 'WeChatNotify',
      version: VERSION,
      description: 'NAS 通知 → 企业微信转发服务',
      endpoints: { notify: '/notify/nas', health: '/health' },
    });
  });

  const notifyHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // 未显式指定 type 时：配置了 THUMB_ID 用 html（图文，保持历史行为），否则用 text 保证开箱可用
      const defaultType = config.wechat.thumbId === undefined ? 'text' : 'html';
      const request: NotifyRequest = parseNotifyRequest(pickRequestParameters(req), defaultType);
      await client.send(request.type, request.title, request.info, request.toUser);
      res.status(200).json(successBody('Msg send!'));
    } catch (error) {
      next(error);
    }
  };

  app.get('/notify/nas', authorize, notifyHandler);
  app.post('/notify/nas', authorize, notifyHandler);
  // 兼容更短的路径，方便手动测试
  app.get('/notify', authorize, notifyHandler);
  app.post('/notify', authorize, notifyHandler);

  app.use((_req, res) => {
    res.status(404).json(failureBody(404, '接口不存在，可用接口：GET/POST /notify/nas、GET /health'));
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ValidationError) {
      logger.warn('请求参数错误', { message: error.message });
      res.status(400).json(failureBody(400, error.message));
      return;
    }
    if (error instanceof WeChatApiError) {
      logger.error('企业微信接口错误', { message: error.message, errcode: error.errcode });
      res.status(502).json(failureBody(502, error.message, { errcode: error.errcode }));
      return;
    }
    // body-parser 等中间件抛出的 4xx 错误（例如 JSON 解析失败、请求体过大）
    const status = (error as { statusCode?: number; status?: number }).statusCode ??
      (error as { status?: number }).status;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      res
        .status(status)
        .json(failureBody(status, error instanceof Error ? error.message : '请求无效'));
      return;
    }
    logger.error('未处理的服务端异常', {
      error: error instanceof Error ? error.message : String(error),
    });
    res.status(500).json(failureBody(500, '服务内部错误'));
  });

  return app;
}
