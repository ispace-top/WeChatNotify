import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import type { AppConfig } from '../src/config';
import { WeChatApiError } from '../src/errors';
import type { WeChatClient } from '../src/wechat';

const config: AppConfig = {
  port: 8080,
  logLevel: 'error',
  wechat: {
    corpId: 'corp-id',
    corpSecret: 'corp-secret',
    agentId: '1000002',
    toUser: '@all',
    author: 'NAS 通知',
    url: 'https://example.com',
    thumbId: 'media-id',
  },
};

function createMockClient() {
  return { send: vi.fn().mockResolvedValue(undefined) };
}

function buildApp(overrides: Partial<AppConfig> = {}, client = createMockClient()) {
  const app = createApp({
    config: { ...config, ...overrides, wechat: { ...config.wechat, ...(overrides.wechat ?? {}) } },
    client: client as unknown as WeChatClient,
  });
  return { app, client };
}

describe('HTTP 接口', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('GET /health 返回健康状态', async () => {
    const { app } = buildApp();
    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.version).toBeTypeOf('string');
  });

  it('GET / 返回服务信息', async () => {
    const { app } = buildApp();
    const response = await request(app).get('/');

    expect(response.status).toBe(200);
    expect(response.body.name).toBe('WeChatNotify');
  });

  it('缺少参数时返回 400 且不发送消息', async () => {
    const { app, client } = buildApp();
    const response = await request(app).get('/notify/nas');

    expect(response.status).toBe(400);
    expect(response.body.data.success).toBe(false);
    expect(client.send).not.toHaveBeenCalled();
  });

  it('正常发送 text 消息并返回兼容的响应结构', async () => {
    const { app, client } = buildApp();
    const response = await request(app)
      .get('/notify/nas')
      .query({ title: 'NAS 告警', info: '磁盘温度过高', type: 'text' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ code: 200, data: { success: true, msg: 'Msg send!' } });
    expect(client.send).toHaveBeenCalledWith('text', 'NAS 告警', '磁盘温度过高', undefined);
  });

  it('支持 POST 表单参数', async () => {
    const { app, client } = buildApp();
    const response = await request(app)
      .post('/notify/nas')
      .type('form')
      .send({ title: '标题', info: '内容', type: 'textCard' });

    expect(response.status).toBe(200);
    expect(client.send).toHaveBeenCalledWith('textcard', '标题', '内容', undefined);
  });

  it('支持 JSON body 与接收人覆盖参数', async () => {
    const { app, client } = buildApp();
    const response = await request(app)
      .post('/notify/nas')
      .send({ title: '标题', info: '内容', type: 'text', toUser: 'user1|user2' });

    expect(response.status).toBe(200);
    expect(client.send).toHaveBeenCalledWith('text', '标题', '内容', 'user1|user2');
  });

  it('未指定 type 且配置了 THUMB_ID 时默认 html（保持历史行为）', async () => {
    const { app, client } = buildApp();
    const response = await request(app).get('/notify/nas').query({ title: '标题', info: '内容' });

    expect(response.status).toBe(200);
    expect(client.send).toHaveBeenCalledWith('html', '标题', '内容', undefined);
  });

  it('未指定 type 且没有 THUMB_ID 时默认 text（开箱可用）', async () => {
    const { app, client } = buildApp({ wechat: { ...config.wechat, thumbId: undefined } });
    const response = await request(app).get('/notify/nas').query({ info: '内容' });

    expect(response.status).toBe(200);
    expect(client.send).toHaveBeenCalledWith('text', '', '内容', undefined);
  });

  it('兼容 /notify 短路径', async () => {
    const { app } = buildApp();
    const response = await request(app).get('/notify').query({ info: 'hello' });

    expect(response.status).toBe(200);
  });

  it('不支持的消息类型返回 400', async () => {
    const { app, client } = buildApp();
    const response = await request(app)
      .get('/notify/nas')
      .query({ info: 'hello', type: 'markdown' });

    expect(response.status).toBe(400);
    expect(response.body.data.msg).toContain('不支持的消息类型');
    expect(client.send).not.toHaveBeenCalled();
  });

  it('企业微信接口错误返回 502 与错误码', async () => {
    const { app, client } = buildApp();
    client.send.mockRejectedValueOnce(new WeChatApiError('发送消息失败：40013 invalid corpid', 40013, 'invalid corpid'));

    const response = await request(app).get('/notify/nas').query({ info: 'hello', type: 'text' });

    expect(response.status).toBe(502);
    expect(response.body.data).toMatchObject({ success: false, errcode: 40013 });
  });

  it('未知路径返回 404', async () => {
    const { app } = buildApp();
    const response = await request(app).get('/not-a-route');

    expect(response.status).toBe(404);
  });

  it('不暴露 X-Powered-By 响应头', async () => {
    const { app } = buildApp();
    const response = await request(app).get('/health');

    expect(response.headers['x-powered-by']).toBeUndefined();
  });
});

describe('可选访问令牌（AUTH_TOKEN）', () => {
  const authConfig: Partial<AppConfig> = { authToken: 'super-secret-token' };

  it('未携带 token 时返回 401', async () => {
    const { app, client } = buildApp(authConfig);
    const response = await request(app).get('/notify/nas').query({ info: 'hello' });

    expect(response.status).toBe(401);
    expect(client.send).not.toHaveBeenCalled();
  });

  it('query 携带正确 token 时放行', async () => {
    const { app } = buildApp(authConfig);
    const response = await request(app)
      .get('/notify/nas')
      .query({ info: 'hello', token: 'super-secret-token' });

    expect(response.status).toBe(200);
  });

  it('X-Auth-Token 请求头放行', async () => {
    const { app } = buildApp(authConfig);
    const response = await request(app)
      .post('/notify/nas')
      .set('X-Auth-Token', 'super-secret-token')
      .send({ info: 'hello' });

    expect(response.status).toBe(200);
  });

  it('Authorization: Bearer 放行', async () => {
    const { app } = buildApp(authConfig);
    const response = await request(app)
      .get('/notify/nas')
      .query({ info: 'hello' })
      .set('Authorization', 'Bearer super-secret-token');

    expect(response.status).toBe(200);
  });

  it('错误 token 返回 401', async () => {
    const { app } = buildApp(authConfig);
    const response = await request(app)
      .get('/notify/nas')
      .query({ info: 'hello', token: 'wrong-token' });

    expect(response.status).toBe(401);
  });

  it('健康检查不需要 token', async () => {
    const { app } = buildApp(authConfig);
    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
  });
});

describe('POST 请求体中的令牌', () => {
  it('表单 body 携带 token 时放行', async () => {
    const { app } = buildApp({ authToken: 'super-secret-token' });
    const response = await request(app)
      .post('/notify/nas')
      .type('form')
      .send({ token: 'super-secret-token', info: 'hello', type: 'text' });

    expect(response.status).toBe(200);
  });
});
