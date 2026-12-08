import type { AxiosInstance } from 'axios';
import { describe, expect, it } from 'vitest';
import { ChannelError } from '../src/errors';
import { BarkProvider } from '../src/providers/bark';
import { DingTalkProvider } from '../src/providers/dingtalk';
import { FeishuProvider } from '../src/providers/feishu';
import { PushDeerProvider } from '../src/providers/pushdeer';
import { ServerChanProvider } from '../src/providers/serverchan';
import { TelegramProvider } from '../src/providers/telegram';
import type { HttpInstance } from '../src/providers/types';
import { WeComAppProvider } from '../src/providers/wecom_app';
import { WeComWebhookProvider } from '../src/providers/wecom_webhook';
import { fakeHttp } from './helpers';

function asHttp(http: ReturnType<typeof fakeHttp>): HttpInstance {
  return http as unknown as AxiosInstance & HttpInstance;
}

describe('WeComAppProvider（企业微信应用）', () => {
  function createProvider() {
    const http = fakeHttp();
    http.get.mockResolvedValue({ data: { errcode: 0, access_token: 'token-1', expires_in: 7200 } });
    http.post.mockResolvedValue({ data: { errcode: 0, errmsg: 'ok' } });
    const provider = new WeComAppProvider(
      {
        corpId: 'corp',
        corpSecret: 'secret',
        agentId: '1000002',
        toUser: '@all',
        author: 'NAS',
        url: 'https://example.com',
        thumbId: 'media-id',
      },
      asHttp(http),
      { baseUrl: 'https://example.test/cgi-bin/' },
    );
    return { http, provider };
  }

  it('text：拼接标题正文、默认接收人、@提醒', async () => {
    const { http, provider } = createProvider();
    await provider.send({ title: '标题', info: '正文', type: 'text', at: ['user1', '@all'] });
    expect(http.post.mock.calls[0]![1]).toMatchObject({
      msgtype: 'text',
      touser: '@all',
      agentid: '1000002',
      text: { content: '标题\n\n正文', mentioned_list: ['user1', '@all'] },
    });
  });

  it('markdown / textcard / html 分别构建对应 payload', async () => {
    const { http, provider } = createProvider();
    await provider.send({ title: '标题', info: '正文', type: 'markdown' });
    expect(http.post.mock.calls[0]![1]).toMatchObject({
      msgtype: 'markdown',
      markdown: { content: '**标题**\n\n正文' },
    });

    await provider.send({ title: '标题', info: '描述', type: 'textcard' });
    expect(http.post.mock.calls[1]![1]).toMatchObject({
      msgtype: 'textcard',
      textcard: { title: '标题', description: '描述', url: 'https://example.com' },
    });

    await provider.send({ title: '标题', info: '第一行\n第二行', type: 'html' });
    const htmlPayload = http.post.mock.calls[2]![1] as {
      mpnews: { articles: Array<Record<string, string>> };
    };
    expect(htmlPayload.mpnews.articles[0]).toMatchObject({
      title: '标题',
      thumb_media_id: 'media-id',
      content: '第一行<br/>第二行',
    });
  });

  it('html 缺少 THUMB_ID 时抛出明确错误', async () => {
    const http = fakeHttp();
    const provider = new WeComAppProvider(
      {
        corpId: 'c',
        corpSecret: 's',
        agentId: '1',
        toUser: '@all',
        author: 'NAS',
        url: '',
      },
      asHttp(http),
    );
    await expect(provider.send({ title: 't', info: 'i', type: 'html' })).rejects.toMatchObject({
      name: 'ChannelError',
    });
    expect(http.post).not.toHaveBeenCalled();
  });

  it('缓存 access_token，多条消息只调用一次 gettoken', async () => {
    const { http, provider } = createProvider();
    await provider.send({ title: 't', info: 'i', type: 'text' });
    await provider.send({ title: 't', info: 'i', type: 'text' });
    expect(http.get).toHaveBeenCalledTimes(1);
    expect(http.post).toHaveBeenCalledTimes(2);
  });

  it('token 失效（40014）时自动刷新并重试一次', async () => {
    const http = fakeHttp();
    http.get
      .mockResolvedValueOnce({ data: { errcode: 0, access_token: 'token-1', expires_in: 7200 } })
      .mockResolvedValueOnce({ data: { errcode: 0, access_token: 'token-2', expires_in: 7200 } });
    http.post
      .mockResolvedValueOnce({ data: { errcode: 40014, errmsg: 'invalid access_token' } })
      .mockResolvedValueOnce({ data: { errcode: 0 } });
    const provider = new WeComAppProvider(
      { corpId: 'c', corpSecret: 's', agentId: '1', toUser: '@all', author: 'a', url: '' },
      asHttp(http),
    );
    await provider.send({ title: 't', info: 'i', type: 'text' });
    expect(http.get).toHaveBeenCalledTimes(2);
    expect(http.post.mock.calls[1]![0]).toContain('token-2');
  });

  it('gettoken 返回错误码时抛出 ChannelError（带 errcode）', async () => {
    const http = fakeHttp();
    http.get.mockResolvedValue({ data: { errcode: 40013, errmsg: 'invalid corpid' } });
    const provider = new WeComAppProvider(
      { corpId: 'c', corpSecret: 's', agentId: '1', toUser: '@all', author: 'a', url: '' },
      asHttp(http),
    );
    await expect(provider.send({ title: 't', info: 'i', type: 'text' })).rejects.toMatchObject({
      name: 'ChannelError',
      errcode: 40013,
      retriable: false,
    });
  });
});

describe('WeComWebhookProvider（企业微信群机器人）', () => {
  function createProvider() {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { errcode: 0 } });
    const provider = new WeComWebhookProvider({ key: 'webhook-key' }, asHttp(http), 'https://example.test/webhook?key=');
    return { http, provider };
  }

  it('text 消息支持 @提醒', async () => {
    const { http, provider } = createProvider();
    await provider.send({ title: '标题', info: '正文', type: 'text', at: ['@all'] });
    expect(http.post.mock.calls[0]![0]).toContain('webhook-key');
    expect(http.post.mock.calls[0]![1]).toMatchObject({
      msgtype: 'text',
      text: { content: '标题\n\n正文', mentioned_list: ['@all'] },
    });
  });

  it('markdown 类型追加 @ 标记', async () => {
    const { http, provider } = createProvider();
    await provider.send({ title: '标题', info: '正文', type: 'markdown', at: ['user1'] });
    const payload = http.post.mock.calls[0]![1] as { markdown: { content: string } };
    expect(payload.markdown.content).toContain('**标题**');
    expect(payload.markdown.content).toContain('<@user1>');
  });

  it('企业微信返回错误码时抛出 ChannelError', async () => {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { errcode: 93000, errmsg: 'invalid webhook' } });
    const provider = new WeComWebhookProvider({ key: 'k' }, asHttp(http));
    await expect(provider.send({ title: 't', info: 'i', type: 'text' })).rejects.toMatchObject({
      name: 'ChannelError',
      errcode: 93000,
    });
  });
});

describe('DingTalkProvider（钉钉）', () => {
  it('文本消息支持 @手机号 / @所有人', async () => {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { errcode: 0 } });
    const provider = new DingTalkProvider(
      { webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=x' },
      asHttp(http),
    );
    await provider.send({ title: '标题', info: '正文', type: 'text', at: ['13800000000', '@all'] });
    expect(http.post.mock.calls[0]![1]).toMatchObject({
      msgtype: 'text',
      text: { content: '标题\n\n正文' },
      at: { atMobiles: ['13800000000'], isAtAll: true },
    });
  });

  it('配置 secret 时 URL 追加 timestamp 与 sign', async () => {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { errcode: 0 } });
    const provider = new DingTalkProvider(
      { webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=x', secret: 'SECabc' },
      asHttp(http),
    );
    await provider.send({ title: 't', info: 'i', type: 'markdown' });
    const url = http.post.mock.calls[0]![0] as string;
    expect(url).toContain('timestamp=');
    expect(url).toContain('sign=');
    expect(http.post.mock.calls[0]![1]).toMatchObject({ msgtype: 'markdown' });
  });

  it('钉钉错误码抛出 ChannelError', async () => {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { errcode: 310000, errmsg: 'keywords not found' } });
    const provider = new DingTalkProvider({ webhookUrl: 'https://example.test/hook' }, asHttp(http));
    await expect(provider.send({ title: 't', info: 'i', type: 'text' })).rejects.toMatchObject({
      errcode: 310000,
    });
  });
});

describe('FeishuProvider（飞书）', () => {
  it('text 消息 payload', async () => {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { code: 0 } });
    const provider = new FeishuProvider({ webhookUrl: 'https://open.feishu.cn/hook/x' }, asHttp(http));
    await provider.send({ title: '标题', info: '正文', type: 'text' });
    expect(http.post.mock.calls[0]![1]).toMatchObject({
      msg_type: 'text',
      content: { text: '标题\n\n正文' },
    });
  });

  it('markdown 类型转换为 post 富文本，并支持签名', async () => {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { StatusCode: 0 } });
    const provider = new FeishuProvider(
      { webhookUrl: 'https://open.feishu.cn/hook/x', secret: 'feishu-secret' },
      asHttp(http),
    );
    await provider.send({ title: '标题', info: '第一行\n第二行', type: 'markdown' });
    const payload = http.post.mock.calls[0]![1] as {
      timestamp: string;
      sign: string;
      msg_type: string;
      content: { post: { zh_cn: { title: string; content: unknown[][] } } };
    };
    expect(payload.msg_type).toBe('post');
    expect(payload.timestamp).toBeTypeOf('string');
    expect(payload.sign).toBeTypeOf('string');
    expect(payload.content.post.zh_cn.title).toBe('标题');
    expect(payload.content.post.zh_cn.content).toHaveLength(2);
  });

  it('飞书错误码抛出 ChannelError', async () => {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { code: 19021, msg: 'sign match fail' } });
    const provider = new FeishuProvider({ webhookUrl: 'https://example.test/hook' }, asHttp(http));
    await expect(provider.send({ title: 't', info: 'i', type: 'text' })).rejects.toMatchObject({
      errcode: 19021,
    });
  });
});

describe('TelegramProvider', () => {
  it('HTML 转义并加粗标题', async () => {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { ok: true } });
    const provider = new TelegramProvider({ botToken: '123:abc', chatId: '-100' }, asHttp(http));
    await provider.send({ title: '<标题>', info: 'a & b', type: 'text' });
    expect(http.post.mock.calls[0]![0]).toContain('/bot123:abc/sendMessage');
    expect(http.post.mock.calls[0]![1]).toMatchObject({
      chat_id: '-100',
      text: '<b>&lt;标题&gt;</b>\n\na &amp; b',
      parse_mode: 'HTML',
    });
  });

  it('ok=false 时抛出 ChannelError 并标记 429 可重试', async () => {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { ok: false, description: 'Too Many Requests', error_code: 429 } });
    const provider = new TelegramProvider({ botToken: 't', chatId: 'c' }, asHttp(http));
    await expect(provider.send({ title: 't', info: 'i', type: 'text' })).rejects.toMatchObject({
      name: 'ChannelError',
      retriable: true,
    });
  });
});

describe('BarkProvider', () => {
  it('拼接 URL 并发送 title/body/group', async () => {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { code: 200 } });
    const provider = new BarkProvider({ url: 'https://api.day.app/', key: 'k1', group: 'NAS' }, asHttp(http));
    await provider.send({ title: '标题', info: '正文', type: 'text' });
    expect(http.post.mock.calls[0]![0]).toBe('https://api.day.app/k1');
    expect(http.post.mock.calls[0]![1]).toMatchObject({ title: '标题', body: '正文', group: 'NAS' });
  });

  it('Bark 返回非 200 时抛出 ChannelError', async () => {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { code: 400, message: 'bad key' } });
    const provider = new BarkProvider({ url: 'https://api.day.app', key: 'k' }, asHttp(http));
    await expect(provider.send({ title: 't', info: 'i', type: 'text' })).rejects.toMatchObject({
      errcode: 400,
    });
  });
});

describe('PushDeerProvider', () => {
  it('以表单形式提交 pushkey/text/desp', async () => {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { code: 0 } });
    const provider = new PushDeerProvider({ url: 'https://api2.pushdeer.com/', key: 'pd' }, asHttp(http));
    await provider.send({ title: '标题', info: '正文', type: 'text' });
    expect(http.post.mock.calls[0]![0]).toBe('https://api2.pushdeer.com/message/push');
    const body = http.post.mock.calls[0]![1] as URLSearchParams;
    expect(body.get('pushkey')).toBe('pd');
    expect(body.get('text')).toBe('标题\n\n正文');
    expect(body.get('desp')).toBe('正文');
  });

  it('错误码抛出 ChannelError', async () => {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { code: 1, error: 'invalid key' } });
    const provider = new PushDeerProvider({ url: 'https://api2.pushdeer.com', key: 'k' }, asHttp(http));
    await expect(provider.send({ title: 't', info: 'i', type: 'text' })).rejects.toBeInstanceOf(ChannelError);
  });
});

describe('ServerChanProvider', () => {
  it('POST 到 /{key}.send', async () => {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { code: 0 } });
    const provider = new ServerChanProvider({ url: 'https://sctapi.ftqq.com', key: 'SCT123' }, asHttp(http));
    await provider.send({ title: '标题', info: '正文', type: 'text' });
    expect(http.post.mock.calls[0]![0]).toBe('https://sctapi.ftqq.com/SCT123.send');
    const body = http.post.mock.calls[0]![1] as URLSearchParams;
    expect(body.get('title')).toBe('标题');
    expect(body.get('desp')).toBe('正文');
  });

  it('错误码抛出 ChannelError', async () => {
    const http = fakeHttp();
    http.post.mockResolvedValue({ data: { code: 40001, message: 'bad key' } });
    const provider = new ServerChanProvider({ url: 'https://sctapi.ftqq.com', key: 'k' }, asHttp(http));
    await expect(provider.send({ title: 't', info: 'i', type: 'text' })).rejects.toMatchObject({
      errcode: 40001,
    });
  });
});
