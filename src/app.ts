import { timingSafeEqual } from 'node:crypto';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { createAdminRouter } from './admin';
import type { ChannelsSettings } from './channels';
import type { AppConfig } from './config';
import { ValidationError } from './errors';
import { DedupeCache } from './guards';
import { logger } from './logger';
import { parseNotifyRequest, pickString } from './messages';
import type { ChannelSendResult, NotificationMessage } from './providers/types';
import type { Runtime } from './runtime';
import { applyTemplate } from './service';
import { APP_VERSION } from './version';

export interface AppDependencies {
  runtime: Runtime;
  /** Web 配置页保存回调（不传则不启用 /admin） */
  saveConfig?: (channels: ChannelsSettings, template: string) => AppConfig;
}

function successBody(message: string, extra?: Record<string, unknown>): Record<string, unknown> {
  return { code: 200, data: { success: true, msg: message, ...extra } };
}

function failureBody(
  code: number,
  message: string,
  extra?: Record<string, unknown>,
): Record<string, unknown> {
  return { code, data: { success: false, msg: message, ...extra } };
}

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

  const body =
    typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {};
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

function defaultMessageType(config: AppConfig): 'text' | 'html' {
  return config.channels.wecomApp?.thumbId === undefined ? 'text' : 'html';
}

function summarizeFailures(results: ChannelSendResult[]): Array<Record<string, unknown>> {
  return results
    .filter((result) => !result.success)
    .map((result) => ({
      channel: result.channel,
      error: result.error,
      errcode: result.errcode,
      retriable: result.retriable,
    }));
}

/**
 * 创建 Express 应用（不负责 listen，便于单元测试）。
 */
export function createApp({ runtime, saveConfig }: AppDependencies): Express {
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
    const authToken = runtime.config.authToken;
    if (authToken === undefined) {
      next();
      return;
    }
    const provided = extractAuthToken(req);
    if (provided !== undefined && safeEqual(provided, authToken)) {
      next();
      return;
    }
    logger.warn('通知接口鉴权失败', { path: req.path, ip: req.ip });
    res.status(401).json(failureBody(401, '未授权：token 缺失或不正确'));
  };

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      name: 'wechat-notify',
      version: APP_VERSION,
      channels: runtime.registry.names(),
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/', (_req, res) => {
    const adminEnabled = runtime.config.admin.password !== undefined && saveConfig !== undefined;
    res.json({
      name: 'WeChatNotify',
      version: APP_VERSION,
      description: 'NAS 通知 → 多通道消息转发服务',
      channels: runtime.registry.list(),
      endpoints: {
        notify: '/notify/nas',
        health: '/health',
        ...(adminEnabled ? { admin: '/admin' } : {}),
      },
    });
  });

  const notifyHandler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const startedAt = Date.now();
    const config = runtime.config;
    try {
      const request = parseNotifyRequest(pickRequestParameters(req), defaultMessageType(config));
      const clientIp = req.ip ?? 'unknown';

      const rate = runtime.rateLimiter.consume(clientIp);
      if (!rate.allowed) {
        logger.warn('触发限流', { ip: clientIp, path: req.path });
        runtime.logs.add({
          clientIp,
          title: request.title,
          infoPreview: request.info,
          type: request.type,
          results: [],
          success: false,
          deduped: false,
          queued: false,
          statusCode: 429,
          durationMs: Date.now() - startedAt,
        });
        res.set('Retry-After', String(rate.retryAfterSeconds));
        res.status(429).json(
          failureBody(429, `请求过于频繁，请 ${rate.retryAfterSeconds} 秒后重试`, {
            retryAfterSeconds: rate.retryAfterSeconds,
          }),
        );
        return;
      }

      const message: NotificationMessage = {
        title: request.title,
        info: applyTemplate(config, { title: request.title, info: request.info, type: request.type }),
        type: request.type,
        ...(request.at === undefined ? {} : { at: request.at }),
        ...(request.toUser === undefined ? {} : { toUser: request.toUser }),
      };

      const dedupeKey = DedupeCache.keyOf(message, request.channels);
      if (runtime.dedupe.seen(dedupeKey)) {
        logger.info('消息命中去重窗口，已忽略', { title: request.title });
        runtime.logs.add({
          clientIp,
          title: request.title,
          infoPreview: request.info,
          type: request.type,
          channels: request.channels,
          results: [],
          success: true,
          deduped: true,
          queued: false,
          statusCode: 200,
          durationMs: Date.now() - startedAt,
        });
        res.status(200).json(
          successBody('消息在去重窗口内已发送过，已忽略', { results: [], deduped: true }),
        );
        return;
      }

      const results = await runtime.registry.send(message, request.channels);
      const failed = results.filter((result) => !result.success);
      const allSuccess = failed.length === 0;
      const retriable = failed.some((result) => result.retriable);

      let queued = false;
      if (!allSuccess && retriable && config.retry.maxAttempts > 1) {
        queued = runtime.queue.schedule(message, request.channels, 2, results) !== undefined;
      }

      const statusCode = allSuccess ? 200 : queued ? 202 : 502;
      runtime.logs.add({
        clientIp,
        title: request.title,
        infoPreview: request.info,
        type: request.type,
        channels: request.channels,
        results,
        success: allSuccess,
        deduped: false,
        queued,
        statusCode,
        durationMs: Date.now() - startedAt,
      });

      if (allSuccess) {
        res.status(200).json(successBody('Msg send!', { results }));
        return;
      }
      if (queued) {
        res.status(202).json(
          failureBody(202, '部分渠道发送失败，已加入重试队列', {
            results,
            failures: summarizeFailures(results),
            queued: true,
          }),
        );
        return;
      }
      res.status(502).json(
        failureBody(502, '消息发送失败', {
          results,
          failures: summarizeFailures(results),
          queued: false,
        }),
      );
    } catch (error) {
      next(error);
    }
  };

  app.get('/notify/nas', authorize, notifyHandler);
  app.post('/notify/nas', authorize, notifyHandler);
  app.get('/notify', authorize, notifyHandler);
  app.post('/notify', authorize, notifyHandler);

  if (saveConfig !== undefined) {
    const adminRouter = createAdminRouter({ runtime, saveConfig });
    if (adminRouter !== undefined) {
      app.use('/admin', adminRouter);
      logger.info('Web 配置页已启用', { path: '/admin', username: runtime.config.admin.username });
    }
  }

  app.use((_req, res) => {
    res
      .status(404)
      .json(failureBody(404, '接口不存在，可用接口：GET/POST /notify/nas、GET /health'));
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ValidationError) {
      logger.warn('请求参数错误', { message: error.message });
      res.status(400).json(failureBody(400, error.message));
      return;
    }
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
