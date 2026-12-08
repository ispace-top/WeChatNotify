import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { AppConfig } from '../src/config';
import { ChannelError } from '../src/errors';
import type { HttpInstance } from '../src/providers/types';
import { Runtime } from '../src/runtime';
import { createTestConfig, fakeHttp, fakeProvider } from './helpers';

interface BuildOptions {
  overrides?: Partial<AppConfig>;
  sendImpl?: () => Promise<void>;
}

function build(options: BuildOptions = {}) {
  const provider = fakeProvider('wecom-webhook', '企业微信群机器人', async () => {
    if (options.sendImpl !== undefined) await options.sendImpl();
  });
  const config = createTestConfig(options.overrides ?? {});
  const runtime = new Runtime(fakeHttp() as unknown as HttpInstance, config, { providers: [provider] });
  const app = createApp({ runtime });
  return { app, runtime, provider, config };
}

describe('HTTP 接口', () => {
  it('GET /health 返回健康状态与已启用渠道', async () => {
    const { app } = build();
    const response = await request(app).get('/health');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'ok', channels: ['wecom-webhook'] });
    expect(response.body.version).toBeTypeOf('string');
  });

  it('GET / 返回服务信息', async () => {
    const { app } = build();
    const response = await request(app).get('/');
    expect(response.status).toBe(200);
    expect(response.body.name).toBe('WeChatNotify');
    expect(response.body.channels).toHaveLength(1);
  });

  it('缺少参数时返回 400 且不发送消息', async () => {
    const { app, provider } = build();
    const response = await request(app).get('/notify/nas');
    expect(response.status).toBe(400);
    expect(response.body.data.success).toBe(false);
    expect(provider.send).not.toHaveBeenCalled();
  });

  it('默认类型：未配置 THUMB_ID 时使用 text', async () => {
    const { app, provider } = build();
    const response = await request(app).get('/notify/nas').query({ info: 'hello' });
    expect(response.status).toBe(200);
    expect(provider.send).toHaveBeenCalledWith(
      expect.objectContaining({ info: 'hello', type: 'text' }),
    );
  });

  it('正常发送并返回兼容的响应结构', async () => {
    const { app, provider } = build();
    const response = await request(app)
      .get('/notify/nas')
      .query({ title: 'NAS 告警', info: '磁盘温度过高', type: 'markdown' });

    expect(response.status).toBe(200);
    expect(response.body.code).toBe(200);
    expect(response.body.data).toMatchObject({ success: true, msg: 'Msg send!' });
    expect(response.body.data.results).toHaveLength(1);
    expect(provider.send).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'NAS 告警', info: '磁盘温度过高', type: 'markdown' }),
    );
  });

  it('支持 POST 表单、@提醒与接收人覆盖', async () => {
    const { app, provider } = build();
    const response = await request(app)
      .post('/notify/nas')
      .type('form')
      .send({ title: 't', info: 'i', type: 'text', at: 'user1,user2', toUser: 'boss' });

    expect(response.status).toBe(200);
    expect(provider.send).toHaveBeenCalledWith(
      expect.objectContaining({ at: ['user1', 'user2'], toUser: 'boss' }),
    );
  });

  it('模板会应用到正文', async () => {
    const { app, provider } = build({ overrides: { template: '[{{host}}] {{info}}' } });
    await request(app).get('/notify/nas').query({ info: 'hello' });
    expect(provider.send).toHaveBeenCalledWith(expect.objectContaining({ info: '[nas-test] hello' }));
  });

  it('不支持的类型返回 400', async () => {
    const { app, provider } = build();
    const response = await request(app).get('/notify/nas').query({ info: 'x', type: 'video' });
    expect(response.status).toBe(400);
    expect(provider.send).not.toHaveBeenCalled();
  });

  it('未知渠道返回 400', async () => {
    const { app } = build();
    const response = await request(app).get('/notify/nas').query({ info: 'x', channels: 'telegram' });
    expect(response.status).toBe(400);
    expect(response.body.data.msg).toContain('未配置');
  });

  it('渠道失败且不可重试时返回 502', async () => {
    const { app } = build({
      overrides: { retry: { maxAttempts: 1, baseDelayMs: 100 } },
      sendImpl: async () => {
        throw new ChannelError('wecom-webhook', 'invalid webhook', { errcode: 93000 });
      },
    });
    const response = await request(app).get('/notify/nas').query({ info: 'x' });
    expect(response.status).toBe(502);
    expect(response.body.data.failures).toHaveLength(1);
    expect(response.body.data.failures[0]).toMatchObject({ channel: 'wecom-webhook', errcode: 93000 });
  });

  it('可重试的失败会加入重试队列并返回 202', async () => {
    const { app, runtime } = build({
      overrides: { retry: { maxAttempts: 3, baseDelayMs: 60000 } },
      sendImpl: async () => {
        throw new ChannelError('wecom-webhook', 'timeout', { retriable: true });
      },
    });
    try {
      const response = await request(app).get('/notify/nas').query({ info: 'x' });
      expect(response.status).toBe(202);
      expect(response.body.data.queued).toBe(true);
      expect(runtime.queue.getStats().pending).toBe(1);
    } finally {
      runtime.stop();
    }
  });

  it('在去重窗口内重复消息只发送一次', async () => {
    const { app, provider } = build({ overrides: { dedupe: { windowMs: 60000 } } });
    const first = await request(app).get('/notify/nas').query({ info: 'same' });
    const second = await request(app).get('/notify/nas').query({ info: 'same' });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.data.deduped).toBe(true);
    expect(provider.send).toHaveBeenCalledTimes(1);
  });

  it('触发限流时返回 429 与 Retry-After', async () => {
    const { app } = build({ overrides: { rateLimit: { windowMs: 60000, max: 1 } } });
    const first = await request(app).get('/notify/nas').query({ info: 'a' });
    const second = await request(app).get('/notify/nas').query({ info: 'b' });
    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
    expect(second.headers['retry-after']).toBeDefined();
  });

  it('记录发送日志', async () => {
    const { app, runtime } = build();
    await request(app).get('/notify/nas').query({ info: 'log-me' });
    const logs = runtime.logs.list(10);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ title: '', infoPreview: 'log-me', success: true, statusCode: 200 });
  });

  it('未知路径返回 404，且不暴露 X-Powered-By', async () => {
    const { app } = build();
    const response = await request(app).get('/nope');
    expect(response.status).toBe(404);
    expect(response.headers['x-powered-by']).toBeUndefined();
  });
});

describe('AUTH_TOKEN 鉴权', () => {
  const authConfig: Partial<AppConfig> = { authToken: 'super-secret-token' };

  it('未携带 token 返回 401', async () => {
    const { app, provider } = build({ overrides: authConfig });
    const response = await request(app).get('/notify/nas').query({ info: 'x' });
    expect(response.status).toBe(401);
    expect(provider.send).not.toHaveBeenCalled();
  });

  it('支持 query / X-Auth-Token / Bearer 三种方式', async () => {
    const { app } = build({ overrides: authConfig });
    await expect(
      request(app).get('/notify/nas').query({ info: 'x', token: 'super-secret-token' }),
    ).resolves.toMatchObject({ status: 200 });
    await expect(
      request(app)
        .post('/notify/nas')
        .set('X-Auth-Token', 'super-secret-token')
        .send({ info: 'x' }),
    ).resolves.toMatchObject({ status: 200 });
    await expect(
      request(app)
        .get('/notify')
        .query({ info: 'x' })
        .set('Authorization', 'Bearer super-secret-token'),
    ).resolves.toMatchObject({ status: 200 });
  });

  it('错误 token 返回 401', async () => {
    const { app } = build({ overrides: authConfig });
    const response = await request(app).get('/notify/nas').query({ info: 'x', token: 'wrong' });
    expect(response.status).toBe(401);
  });
});
