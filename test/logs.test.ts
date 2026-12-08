import { describe, expect, it } from 'vitest';
import { SendLogStore } from '../src/logs';
import type { ChannelSendResult } from '../src/providers/types';

const results: ChannelSendResult[] = [
  { channel: 'bark', label: 'Bark（iOS）', success: true, retriable: false, durationMs: 3 },
];

describe('SendLogStore', () => {
  it('按容量保留最新记录，倒序返回', () => {
    const store = new SendLogStore(2);
    store.add({ title: '1', infoPreview: 'a', type: 'text', results, success: true, deduped: false, queued: false, statusCode: 200, durationMs: 1 });
    store.add({ title: '2', infoPreview: 'b', type: 'text', results, success: true, deduped: false, queued: false, statusCode: 200, durationMs: 1 });
    store.add({ title: '3', infoPreview: 'c', type: 'text', results, success: true, deduped: false, queued: false, statusCode: 200, durationMs: 1 });

    const logs = store.list(10);
    expect(logs).toHaveLength(2);
    expect(logs[0]!.title).toBe('3');
    expect(logs[1]!.title).toBe('2');
  });

  it('正文预览超过 200 字会截断', () => {
    const store = new SendLogStore();
    store.add({
      title: 't',
      infoPreview: 'x'.repeat(300),
      type: 'text',
      results: [],
      success: true,
      deduped: false,
      queued: false,
      statusCode: 200,
      durationMs: 1,
    });
    const entry = store.list(1)[0]!;
    expect(entry.infoPreview.length).toBeLessThanOrEqual(201);
    expect(entry.infoPreview.endsWith('…')).toBe(true);
  });

  it('limit 参数会被限制在合理范围', () => {
    const store = new SendLogStore(5);
    for (let index = 0; index < 5; index += 1) {
      store.add({ title: String(index), infoPreview: '', type: 'text', results: [], success: true, deduped: false, queued: false, statusCode: 200, durationMs: 1 });
    }
    expect(store.list(0)).toHaveLength(1);
    expect(store.list(100)).toHaveLength(5);
  });
});
