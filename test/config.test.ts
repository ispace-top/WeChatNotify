import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { ConfigError } from '../src/errors';
import type { StoredConfig } from '../src/config_store';

const noFile = (): StoredConfig | undefined => undefined;

describe('loadConfig：环境变量', () => {
  it('企业微信应用渠道：自动探测并应用默认值', () => {
    const config = loadConfig({
      env: { CORP_ID: 'corp', CORP_SECRET: 'secret', AGENT_ID: '1000002' },
      readFile: noFile,
    });
    expect(config.channels.wecomApp).toEqual({
      corpId: 'corp',
      corpSecret: 'secret',
      agentId: '1000002',
      toUser: '@all',
      author: 'NAS 通知',
      url: 'https://work.weixin.qq.com/',
      thumbId: undefined,
    });
    expect(config.port).toBe(80);
    expect(config.retry).toEqual({ maxAttempts: 3, baseDelayMs: 1000 });
    expect(config.dedupe.windowMs).toBe(0);
    expect(config.rateLimit).toEqual({ windowMs: 60_000, max: 60 });
    expect(config.admin).toMatchObject({ username: 'admin', password: undefined });
  });

  it('企业微信群机器人：支持完整 URL 或 key', () => {
    const fromKey = loadConfig({ env: { WECOM_WEBHOOK_KEY: 'abc' }, readFile: noFile });
    expect(fromKey.channels.wecomWebhook).toEqual({ key: 'abc' });

    const fromUrl = loadConfig({
      env: { WECOM_WEBHOOK_URL: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xyz' },
      readFile: noFile,
    });
    expect(fromUrl.channels.wecomWebhook).toEqual({ key: 'xyz' });
  });

  it('多渠道：钉钉 / 飞书 / Telegram / Bark / PushDeer / Server酱', () => {
    const config = loadConfig({
      env: {
        DINGTALK_WEBHOOK_URL: 'https://oapi.dingtalk.com/robot/send?access_token=a',
        DINGTALK_SECRET: 'sec',
        FEISHU_WEBHOOK_URL: 'https://open.feishu.cn/open-apis/bot/v2/hook/b',
        TELEGRAM_BOT_TOKEN: '123:abc',
        TELEGRAM_CHAT_ID: '-100',
        BARK_KEY: 'bark-key',
        PUSHDEER_KEY: 'pd-key',
        SERVERCHAN_KEY: 'sc-key',
      },
      readFile: noFile,
    });
    expect(config.channels.dingtalk).toEqual({
      webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=a',
      secret: 'sec',
    });
    expect(config.channels.feishu?.webhookUrl).toContain('open.feishu.cn');
    expect(config.channels.telegram).toEqual({ botToken: '123:abc', chatId: '-100' });
    expect(config.channels.bark).toEqual({ url: 'https://api.day.app', key: 'bark-key', group: undefined });
    expect(config.channels.pushdeer).toEqual({ url: 'https://api2.pushdeer.com', key: 'pd-key' });
    expect(config.channels.serverchan).toEqual({ url: 'https://sctapi.ftqq.com', key: 'sc-key' });
  });

  it('CHANNELS 显式指定渠道并校验必填项', () => {
    const config = loadConfig({
      env: { CHANNELS: 'wecom-webhook', WECOM_WEBHOOK_KEY: 'k', DINGTALK_WEBHOOK_URL: 'https://example.com/hook' },
      readFile: noFile,
    });
    expect(config.channels.wecomWebhook).toEqual({ key: 'k' });
    expect(config.channels.dingtalk).toBeUndefined();

    expect(() => loadConfig({ env: { CHANNELS: 'dingtalk' }, readFile: noFile })).toThrow(ConfigError);
    expect(() => loadConfig({ env: { CHANNELS: 'wecom-app' }, readFile: noFile })).toThrow(ConfigError);
    expect(() => loadConfig({ env: { CHANNELS: 'unknown' }, readFile: noFile })).toThrow(/未知渠道/);
  });

  it('没有任何渠道时抛出可读错误', () => {
    expect(() => loadConfig({ env: {}, readFile: noFile })).toThrow(/未配置任何通知渠道/);
  });

  it('非法数值环境变量会报错', () => {
    const base = { WECOM_WEBHOOK_KEY: 'k' };
    expect(() => loadConfig({ env: { ...base, PORT: 'abc' }, readFile: noFile })).toThrow(/PORT/);
    expect(() => loadConfig({ env: { ...base, PORT: '70000' }, readFile: noFile })).toThrow(/PORT/);
    expect(() => loadConfig({ env: { ...base, RETRY_MAX_ATTEMPTS: '0' }, readFile: noFile })).toThrow(/RETRY_MAX_ATTEMPTS/);
    expect(() => loadConfig({ env: { ...base, RATE_LIMIT_MAX: '-1' }, readFile: noFile })).toThrow(/RATE_LIMIT_MAX/);
  });

  it('模板中的字面量 \\n 会转换为换行', () => {
    const config = loadConfig({
      env: { WECOM_WEBHOOK_KEY: 'k', TEMPLATE: '第一行\\n第二行' },
      readFile: noFile,
    });
    expect(config.template).toBe('第一行\n第二行');
  });

  it('模板与动态配置项', () => {
    const config = loadConfig({
      env: {
        WECOM_WEBHOOK_KEY: 'k',
        TEMPLATE: '🏠 {{host}} | {{time}}\n{{title}}\n\n{{info}}',
        HOST_LABEL: '我的NAS',
        DEDUPE_WINDOW_SECONDS: '60',
        RATE_LIMIT_MAX: '120',
        RETRY_MAX_ATTEMPTS: '5',
        RETRY_BASE_DELAY_MS: '500',
        ADMIN_PASSWORD: 'pass',
        ADMIN_USERNAME: 'root',
        AUTH_TOKEN: 'token',
      },
      readFile: noFile,
    });
    expect(config.template).toContain('{{host}}');
    expect(config.hostname).toBe('我的NAS');
    expect(config.dedupe.windowMs).toBe(60_000);
    expect(config.rateLimit.max).toBe(120);
    expect(config.retry).toEqual({ maxAttempts: 5, baseDelayMs: 500 });
    expect(config.admin).toMatchObject({ username: 'root', password: 'pass' });
    expect(config.authToken).toBe('token');
  });
});

describe('loadConfig：配置文件合并', () => {
  it('文件中的渠道配置优先于环境变量', () => {
    const config = loadConfig({
      env: { WECOM_WEBHOOK_KEY: 'env-key' },
      readFile: () => ({ channels: { wecomWebhook: { key: 'file-key' } } }),
    });
    expect(config.channels.wecomWebhook).toEqual({ key: 'file-key' });
  });

  it('不需要环境变量的渠道可以只来自配置文件', () => {
    const config = loadConfig({
      env: {},
      readFile: () => ({ channels: { bark: { key: 'bark-key' } } }),
    });
    expect(config.channels.bark).toEqual({
      url: 'https://api.day.app',
      key: 'bark-key',
      group: undefined,
    });
  });

  it('文件中 null 可显式禁用环境变量配置的渠道', () => {
    const config = loadConfig({
      env: { WECOM_WEBHOOK_KEY: 'k', BARK_KEY: 'bark-key' },
      readFile: () => ({ channels: { wecomWebhook: null } }),
    });
    expect(config.channels.wecomWebhook).toBeUndefined();
    expect(config.channels.bark).toBeDefined();

    expect(() =>
      loadConfig({
        env: { WECOM_WEBHOOK_KEY: 'k' },
        readFile: () => ({ channels: { wecomWebhook: null } }),
      }),
    ).toThrow(/未配置任何通知渠道/);
  });

  it('文件中的模板优先于环境变量', () => {
    const config = loadConfig({
      env: { WECOM_WEBHOOK_KEY: 'k', TEMPLATE: 'env-template' },
      readFile: () => ({ template: 'file-template' }),
    });
    expect(config.template).toBe('file-template');
  });

  it('文件里的渠道缺字段时给出明确错误', () => {
    expect(() =>
      loadConfig({ env: {}, readFile: () => ({ channels: { telegram: { botToken: 'x' } } }) }),
    ).toThrow(/telegram.*chatId/);
  });

  it('CONFIG_FILE 可覆盖配置文件路径', () => {
    let passedPath = '';
    loadConfig({
      env: { WECOM_WEBHOOK_KEY: 'k', CONFIG_FILE: '/data/custom.json' },
      readFile: (path) => {
        passedPath = path;
        return undefined;
      },
    });
    expect(passedPath).toBe('/data/custom.json');
  });
});
