import type { AxiosInstance } from 'axios';
import { describe, expect, it, vi } from 'vitest';
import type { WeChatConfig } from '../src/config';
import { ValidationError, WeChatApiError } from '../src/errors';
import { WeChatClient } from '../src/wechat';

const config: WeChatConfig = {
  corpId: 'corp-id',
  corpSecret: 'corp-secret',
  agentId: '1000002',
  toUser: '@all',
  author: 'NAS 通知',
  url: 'https://example.com',
  thumbId: 'media-id',
};

type FakeHttp = {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
};

function createClient(overrides: Partial<FakeHttp> = {}): {
  client: WeChatClient;
  http: FakeHttp;
} {
  const http: FakeHttp = { get: vi.fn(), post: vi.fn(), ...overrides };
  const client = new WeChatClient(config, http as unknown as AxiosInstance);
  return { client, http };
}

function tokenOk(token = 'token-1') {
  return { data: { errcode: 0, access_token: token, expires_in: 7200 } };
}

function sendOk() {
  return { data: { errcode: 0, errmsg: 'ok' } };
}

describe('WeChatClient', () => {
  it('缓存 access_token，多条消息只调用一次 gettoken', async () => {
    const http = { get: vi.fn().mockResolvedValue(tokenOk()), post: vi.fn().mockResolvedValue(sendOk()) };
    const { client } = createClient(http);

    await client.send('text', '标题', '内容');
    await client.send('text', '标题', '内容');

    expect(http.get).toHaveBeenCalledTimes(1);
    expect(http.post).toHaveBeenCalledTimes(2);
  });

  it('并发请求共用同一个 gettoken 请求（single-flight）', async () => {
    let resolveToken: ((value: unknown) => void) | undefined;
    const http = {
      get: vi.fn().mockReturnValue(
        new Promise((resolve) => {
          resolveToken = resolve;
        }),
      ),
      post: vi.fn().mockResolvedValue(sendOk()),
    };
    const { client } = createClient(http);

    const first = client.getAccessToken();
    const second = client.getAccessToken();
    expect(http.get).toHaveBeenCalledTimes(1);

    resolveToken?.(tokenOk());
    await expect(first).resolves.toBe('token-1');
    await expect(second).resolves.toBe('token-1');
  });

  it('gettoken 返回错误码时抛出 WeChatApiError', async () => {
    const http = {
      get: vi.fn().mockResolvedValue({ data: { errcode: 40013, errmsg: 'invalid corpid' } }),
      post: vi.fn(),
    };
    const { client } = createClient(http);

    await expect(client.send('text', '标题', '内容')).rejects.toMatchObject({
      name: 'WeChatApiError',
      errcode: 40013,
    });
    expect(http.post).not.toHaveBeenCalled();
  });

  it('gettoken 响应缺少 access_token 时抛出错误', async () => {
    const http = {
      get: vi.fn().mockResolvedValue({ data: { errcode: 0 } }),
      post: vi.fn(),
    };
    const { client } = createClient(http);

    await expect(client.getAccessToken()).rejects.toBeInstanceOf(WeChatApiError);
  });

  it('发送返回 42001（token 过期）时刷新 token 并重试一次', async () => {
    const http = {
      get: vi.fn().mockResolvedValueOnce(tokenOk('token-1')).mockResolvedValueOnce(tokenOk('token-2')),
      post: vi
        .fn()
        .mockResolvedValueOnce({ data: { errcode: 42001, errmsg: 'access_token expired' } })
        .mockResolvedValueOnce(sendOk()),
    };
    const { client } = createClient(http);

    await client.send('text', '标题', '内容');

    expect(http.get).toHaveBeenCalledTimes(2);
    expect(http.post).toHaveBeenCalledTimes(2);
    const retriedUrl = http.post.mock.calls[1]![0] as string;
    expect(retriedUrl).toContain('token-2');
  });

  it('发送返回非 token 类错误时不重试', async () => {
    const http = {
      get: vi.fn().mockResolvedValue(tokenOk()),
      post: vi.fn().mockResolvedValue({ data: { errcode: 40013, errmsg: 'invalid corpid' } }),
    };
    const { client } = createClient(http);

    await expect(client.send('text', '标题', '内容')).rejects.toMatchObject({ errcode: 40013 });
    expect(http.post).toHaveBeenCalledTimes(1);
    expect(http.get).toHaveBeenCalledTimes(1);
  });

  it('默认接收人来自配置，可通过参数覆盖', async () => {
    const http = { get: vi.fn().mockResolvedValue(tokenOk()), post: vi.fn().mockResolvedValue(sendOk()) };
    const { client } = createClient(http);

    await client.send('text', '标题', '内容');
    expect(http.post.mock.calls[0]![1]).toMatchObject({ touser: '@all', agentid: '1000002' });

    await client.send('text', '标题', '内容', 'user1|user2');
    expect(http.post.mock.calls[1]![1]).toMatchObject({ touser: 'user1|user2' });
  });

  it('html 缺少 THUMB_ID 时抛出 ValidationError 且不发起请求', async () => {
    const { client, http } = createClient();
    const htmlClient = new WeChatClient({ ...config, thumbId: undefined }, http as unknown as AxiosInstance);

    await expect(htmlClient.send('html', '标题', '内容')).rejects.toBeInstanceOf(ValidationError);
    expect(http.get).not.toHaveBeenCalled();
    expect(http.post).not.toHaveBeenCalled();
    expect(client).toBeDefined();
  });

  it('网络异常被包装为 WeChatApiError', async () => {
    const http = {
      get: vi.fn().mockRejectedValue(new Error('timeout of 5000ms exceeded')),
      post: vi.fn(),
    };
    const { client } = createClient(http);

    await expect(client.getAccessToken()).rejects.toMatchObject({
      name: 'WeChatApiError',
      message: expect.stringContaining('gettoken'),
    });
  });

  it('invalidateToken 后重新获取 token', async () => {
    const http = { get: vi.fn().mockResolvedValue(tokenOk()), post: vi.fn().mockResolvedValue(sendOk()) };
    const { client } = createClient(http);

    await client.getAccessToken();
    await client.getAccessToken();
    expect(http.get).toHaveBeenCalledTimes(1);

    client.invalidateToken();
    await client.getAccessToken();
    expect(http.get).toHaveBeenCalledTimes(2);
  });
});
