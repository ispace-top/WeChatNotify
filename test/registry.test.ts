import { describe, expect, it } from 'vitest';
import { ChannelError, ValidationError } from '../src/errors';
import { ChannelRegistry } from '../src/providers/registry';
import { fakeProvider } from './helpers';

describe('ChannelRegistry', () => {
  it('未指定渠道时返回全部', () => {
    const registry = new ChannelRegistry([
      fakeProvider('wecom-webhook', '企业微信群机器人'),
      fakeProvider('bark', 'Bark（iOS）'),
    ]);
    expect(registry.names()).toEqual(['wecom-webhook', 'bark']);
    expect(registry.select()).toHaveLength(2);
    expect(registry.select([])).toHaveLength(2);
  });

  it('支持渠道别名选择', () => {
    const registry = new ChannelRegistry([
      fakeProvider('wecom-app', '企业微信应用消息'),
      fakeProvider('dingtalk', '钉钉群机器人'),
    ]);
    expect(registry.select(['wecom']).map((provider) => provider.name)).toEqual(['wecom-app']);
    expect(registry.select(['dingding']).map((provider) => provider.name)).toEqual(['dingtalk']);
  });

  it('未知渠道 / 未配置渠道抛出 ValidationError', () => {
    const registry = new ChannelRegistry([fakeProvider('bark', 'Bark（iOS）')]);
    expect(() => registry.select(['unknown'])).toThrow(ValidationError);
    expect(() => registry.select(['telegram'])).toThrow(/未配置/);
  });

  it('并行发送并汇总每个渠道的结果，失败互不影响', async () => {
    const success = fakeProvider('wecom-webhook', '企业微信群机器人', async () => undefined);
    const failure = fakeProvider('dingtalk', '钉钉群机器人', async () => {
      throw new ChannelError('dingtalk', '发送超时', { errcode: 500, retriable: true });
    });
    const registry = new ChannelRegistry([success, failure]);

    const results = await registry.send({ title: 't', info: 'i', type: 'text' });

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ channel: 'wecom-webhook', success: true, retriable: false });
    expect(results[1]).toMatchObject({
      channel: 'dingtalk',
      success: false,
      error: '发送超时',
      errcode: 500,
      retriable: true,
    });
    expect(results[1]!.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('非 ChannelError 的异常也会被转换为渠道结果', async () => {
    const provider = fakeProvider('bark', 'Bark（iOS）', async () => {
      throw new Error('unexpected');
    });
    const results = await new ChannelRegistry([provider]).send({ title: 't', info: 'i', type: 'text' });
    expect(results[0]).toMatchObject({ success: false, error: 'unexpected', retriable: false });
  });
});
