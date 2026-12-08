import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RetryQueue } from '../src/queue';
import type { ChannelSendResult, NotificationMessage } from '../src/providers/types';

const message: NotificationMessage = { title: '标题', info: '正文', type: 'text' };

function failure(retriable: boolean): ChannelSendResult {
  return {
    channel: 'dingtalk',
    label: '钉钉群机器人',
    success: false,
    error: 'boom',
    retriable,
    durationMs: 5,
  };
}

function success(): ChannelSendResult {
  return { channel: 'dingtalk', label: '钉钉群机器人', success: true, retriable: false, durationMs: 5 };
}

describe('RetryQueue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('不可重试的错误不会入队', () => {
    const send = vi.fn().mockResolvedValue([]);
    const queue = new RetryQueue(send, { maxAttempts: 3, baseDelayMs: 1000 });
    expect(queue.schedule(message, undefined, 2, [failure(false)])).toBeUndefined();
    expect(queue.getStats().pending).toBe(0);
  });

  it('可重试错误按指数退避重试，成功后清空任务', async () => {
    const send = vi.fn().mockResolvedValueOnce([failure(true)]).mockResolvedValueOnce([success()]);
    const queue = new RetryQueue(send, { maxAttempts: 3, baseDelayMs: 1000 });

    const job = queue.schedule(message, ['dingtalk'], 2, [failure(true)]);
    expect(job).toBeDefined();
    expect(queue.getStats().pending).toBe(1);

    // 第一次重试仍失败，会继续排队（等待 2s 后再试）
    await vi.advanceTimersByTimeAsync(1000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toEqual(message);
    expect(send.mock.calls[0]![1]).toEqual(['dingtalk']);
    expect(queue.getStats().pending).toBe(1);

    // 第二次重试成功，任务清空
    await vi.advanceTimersByTimeAsync(2000);
    expect(send).toHaveBeenCalledTimes(2);
    expect(queue.getStats().pending).toBe(0);
  });

  it('用尽最大次数后停止重试', async () => {
    const send = vi.fn().mockResolvedValue([failure(true)]);
    const queue = new RetryQueue(send, { maxAttempts: 2, baseDelayMs: 1000 });

    queue.schedule(message, undefined, 2, [failure(true)]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(queue.getStats().pending).toBe(0);

    await vi.advanceTimersByTimeAsync(5000);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('重试时再次失败并仍可重试时会继续排队', async () => {
    const send = vi.fn().mockResolvedValue([failure(true)]);
    const queue = new RetryQueue(send, { maxAttempts: 4, baseDelayMs: 1000 });

    queue.schedule(message, undefined, 2, [failure(true)]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(queue.getStats().pending).toBe(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(send).toHaveBeenCalledTimes(2);
    expect(queue.getStats().pending).toBe(1);
  });

  it('stop() 清理定时器与任务', async () => {
    const send = vi.fn().mockResolvedValue([failure(true)]);
    const queue = new RetryQueue(send, { maxAttempts: 3, baseDelayMs: 1000 });
    queue.schedule(message, undefined, 2, [failure(true)]);
    queue.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(send).not.toHaveBeenCalled();
    expect(queue.schedule(message, undefined, 2, [failure(true)])).toBeUndefined();
  });
});
