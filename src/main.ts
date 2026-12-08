import type { AppConfig } from './config';
import { loadConfig } from './config';
import { ConfigError } from './errors';
import { createApp } from './app';
import { logger, setLogLevel } from './logger';
import { WeChatClient } from './wechat';

/** 优雅关闭的最长等待时间（毫秒） */
const SHUTDOWN_TIMEOUT_MS = 10_000;

function loadConfigOrExit(): AppConfig {
  try {
    return loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`\n[配置错误] ${error.message}\n\n`);
      process.exit(1);
    }
    throw error;
  }
}

function main(): void {
  const config = loadConfigOrExit();
  setLogLevel(config.logLevel);

  const client = new WeChatClient(config.wechat);
  const app = createApp({ config, client });
  const server = app.listen(config.port, () => {
    logger.info('WeChatNotify 已启动', {
      port: config.port,
      node: process.version,
      authEnabled: config.authToken !== undefined,
      logLevel: config.logLevel,
    });
    logger.info(
      `通知接口：http://127.0.0.1:${config.port}/notify/nas?title=标题&info=内容`,
    );
  });
  server.on('error', (error: Error) => {
    logger.error('HTTP 服务启动失败', { error: error.message });
    process.exit(1);
  });

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('收到退出信号，正在关闭服务', { signal });
    const forceExit = setTimeout(() => {
      logger.warn('优雅关闭超时，强制退出');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();
    server.close((error) => {
      if (error !== undefined) {
        logger.error('关闭 HTTP 服务失败', { error: error.message });
        process.exit(1);
      }
      logger.info('服务已关闭');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    logger.error('未处理的 Promise rejection', {
      reason: reason instanceof Error ? reason.message : String(reason),
    });
  });
  process.on('uncaughtException', (error) => {
    logger.error('未捕获异常，进程退出', { error: error.message, stack: error.stack });
    process.exit(1);
  });
}

main();
