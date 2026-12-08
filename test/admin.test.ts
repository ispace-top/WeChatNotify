import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import type { ChannelsSettings } from '../src/channels';
import type { AppConfig } from '../src/config';
import { ChannelError } from '../src/errors';
import type { HttpInstance } from '../src/providers/types';
import { Runtime } from '../src/runtime';
import { createTestConfig, fakeHttp, fakeProvider } from './helpers';

function build(password?: string) {
  const provider = fakeProvider('wecom-webhook', '企业微信群机器人');
  const config = createTestConfig({
    admin: { username: 'admin', password, configFile: 'data/test-config.json' },
  });
  const runtime = new Runtime(fakeHttp() as unknown as HttpInstance, config, { providers: [provider] });
  const saveConfig = vi.fn((channels: ChannelsSettings, template: string): AppConfig => {
    const next: AppConfig = { ...runtime.config, channels, template };
    runtime.applyConfig(next);
    return next;
  });
  const app = createApp({ runtime, saveConfig });
  return { app, runtime, saveConfig, provider };
}

function adminAuth<T extends { auth: (user: string, pass: string) => T }>(test: T): T {
  return test.auth('admin', 'pass');
}

describe('Web 配置页（/admin）', () => {
  it('未设置 ADMIN_PASSWORD 时 /admin 不存在', async () => {
    const { app } = build(undefined);
    const response = await request(app).get('/admin');
    expect(response.status).toBe(404);
  });

  it('未认证时返回 401 并带 WWW-Authenticate', async () => {
    const { app } = build('pass');
    const response = await request(app).get('/admin');
    expect(response.status).toBe(401);
    expect(response.headers['www-authenticate']).toContain('Basic');
  });

  it('认证后返回控制台页面', async () => {
    const { app } = build('pass');
    const response = await adminAuth(request(app).get('/admin'));
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.text).toContain('WeChatNotify 控制台');
  });

  it('错误密码返回 401', async () => {
    const { app } = build('pass');
    const response = await request(app).get('/admin').auth('admin', 'wrong');
    expect(response.status).toBe(401);
  });

  it('GET /admin/api/config 返回渠道、模板与表单 schema', async () => {
    const { app } = build('pass');
    const response = await adminAuth(request(app).get('/admin/api/config'));
    expect(response.status).toBe(200);
    expect(response.body.channels.wecomWebhook).toEqual({ key: 'test-key' });
    expect(response.body.enabled).toEqual(['wecom-webhook']);
    expect(response.body.schema).toHaveLength(8);
    expect(response.body.schema[0]).toHaveProperty('fields');
  });

  it('保存配置：校验通过后写配置并热更新渠道', async () => {
    const { app, runtime, saveConfig } = build('pass');
    const response = await adminAuth(
      request(app)
        .post('/admin/api/config')
        .send({
          template: '[{{host}}] {{info}}',
          channels: {
            bark: { key: 'bark-key' },
            wecomApp: { corpId: 'c', corpSecret: 's', agentId: '1' },
          },
        }),
    );

    expect(response.status).toBe(200);
    expect(response.body.ok).toBe(true);
    expect(saveConfig).toHaveBeenCalledTimes(1);
    const [channels, template] = saveConfig.mock.calls[0]! as [ChannelsSettings, string];
    expect(template).toBe('[{{host}}] {{info}}');
    expect(channels.bark).toEqual({ url: 'https://api.day.app', key: 'bark-key' });
    expect(channels.wecomApp).toMatchObject({ corpId: 'c', corpSecret: 's', agentId: '1', toUser: '@all' });
    expect(runtime.config.channels.bark?.key).toBe('bark-key');
    expect(runtime.registry.names()).toContain('bark');
  });

  it('保存配置：没有任何渠道时返回 400', async () => {
    const { app, saveConfig } = build('pass');
    const response = await adminAuth(
      request(app).post('/admin/api/config').send({ channels: {}, template: '' }),
    );
    expect(response.status).toBe(400);
    expect(response.body.error).toContain('至少需要启用一个通知渠道');
    expect(saveConfig).not.toHaveBeenCalled();
  });

  it('保存配置：渠道缺少必填字段时返回 400', async () => {
    const { app } = build('pass');
    const response = await adminAuth(
      request(app).post('/admin/api/config').send({ channels: { bark: { group: 'x' } } }),
    );
    expect(response.status).toBe(400);
    expect(response.body.error).toContain('bark');
  });

  it('发送测试消息', async () => {
    const { app, provider } = build('pass');
    const response = await adminAuth(
      request(app)
        .post('/admin/api/test')
        .send({ title: '测试', info: '内容', type: 'text' }),
    );
    expect(response.status).toBe(200);
    expect(response.body.ok).toBe(true);
    expect(response.body.results[0]).toMatchObject({ channel: 'wecom-webhook', success: true });
    expect(provider.send).toHaveBeenCalledWith(expect.objectContaining({ title: '测试', info: '内容' }));
  });

  it('发送测试消息：渠道失败时 ok=false', async () => {
    const { app, provider } = build('pass');
    provider.send.mockRejectedValueOnce(new ChannelError('wecom-webhook', 'invalid webhook', { errcode: 93000 }));
    const response = await adminAuth(
      request(app).post('/admin/api/test').send({ title: '测试', info: '内容', type: 'text' }),
    );
    expect(response.status).toBe(200);
    expect(response.body.ok).toBe(false);
    expect(response.body.results[0]).toMatchObject({ success: false, errcode: 93000 });
  });

  it('测试消息缺少参数时返回 400', async () => {
    const { app } = build('pass');
    const response = await adminAuth(request(app).post('/admin/api/test').send({}));
    expect(response.status).toBe(400);
  });

  it('发送日志可通过 API 查询', async () => {
    const { app } = build('pass');
    await request(app).get('/notify/nas').query({ info: 'from-nas' });
    const response = await adminAuth(request(app).get('/admin/api/logs?limit=10'));
    expect(response.status).toBe(200);
    expect(response.body.logs).toHaveLength(1);
    expect(response.body.logs[0].infoPreview).toBe('from-nas');
  });

  it('GET /admin/api/status 返回渠道与队列状态', async () => {
    const { app } = build('pass');
    const response = await adminAuth(request(app).get('/admin/api/status'));
    expect(response.status).toBe(200);
    expect(response.body.enabled).toEqual(['wecom-webhook']);
    expect(response.body.queue).toHaveProperty('pending');
  });
});
