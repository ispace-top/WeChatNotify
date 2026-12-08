import { logger } from './logger';
import type { ChannelSendResult, NotificationMessage } from './providers/types';

export interface RetryOptions {
  /** 包含首次发送在内的最大尝试次数 */
  maxAttempts: number;
  /** 首次重试的等待时间（毫秒），之后指数增长 */
  baseDelayMs: number;
}

export type SendFunction = (
  message: NotificationMessage,
  channels?: string[],
) => Promise<ChannelSendResult[]>;

export interface RetryJob {
  id: number;
  message: NotificationMessage;
  channels?: string[];
  /** 下一次执行的尝试序号（从 2 开始） */
  attempt: number;
  /** 已失败的渠道结果 */
  lastResults: ChannelSendResult[];
  /** 下一次执行时间戳 */
  nextRunAt: number;
}

export interface QueueStats {
  pending: number;
  scheduled: number;
  retried: number;
  dropped: number;
}

/**
 * 失败重试队列（内存实现）。
 *
 * 首次发送失败后，如果存在「可重试」的渠道错误，会把消息放入队列，
 * 按指数退避重试（1s、2s、4s…），直到成功或用尽重试次数。
 * 进程退出时调用 stop() 清理定时器。
 */
export class RetryQueue {
  private readonly timers = new Set<NodeJS.Timeout>();
  private readonly jobs = new Map<number, RetryJob>();
  private nextId = 1;
  private stopped = false;
  private readonly stats: QueueStats = { pending: 0, scheduled: 0, retried: 0, dropped: 0 };

  constructor(
    private readonly send: SendFunction,
    private readonly options: RetryOptions,
  ) {}

  public getStats(): QueueStats {
    return { ...this.stats, pending: this.jobs.size };
  }

  public pendingJobs(): RetryJob[] {
    return [...this.jobs.values()];
  }

  /**
   * 把一次失败的消息加入重试队列。
   *
   * @returns 加入成功时返回任务信息；不可重试 / 已用尽次数时返回 undefined
   */
  public schedule(
    message: NotificationMessage,
    channels: string[] | undefined,
    attempt: number,
    lastResults: ChannelSendResult[],
  ): RetryJob | undefined {
    if (this.stopped) return undefined;
    if (attempt > this.options.maxAttempts) return undefined;
    const retriable = lastResults.some((result) => !result.success && result.retriable);
    if (!retriable) {
      this.stats.dropped += 1;
      return undefined;
    }
    const delay = this.options.baseDelayMs * Math.pow(2, attempt - 2);
    const job: RetryJob = {
      id: this.nextId++,
      message,
      ...(channels === undefined ? {} : { channels }),
      attempt,
      lastResults,
      nextRunAt: Date.now() + delay,
    };
    this.jobs.set(job.id, job);
    this.stats.scheduled += 1;
    logger.info('消息已加入重试队列', {
      queueId: job.id,
      attempt: job.attempt,
      delayMs: delay,
      failedChannels: lastResults.filter((result) => !result.success).map((result) => result.channel),
    });
    this.arm(job);
    return job;
  }

  private arm(job: RetryJob): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      void this.run(job);
    }, Math.max(job.nextRunAt - Date.now(), 0));
    timer.unref();
    this.timers.add(timer);
  }

  private async run(job: RetryJob): Promise<void> {
    if (this.stopped) return;
    this.stats.retried += 1;
    try {
      const results = await this.send(job.message, job.channels);
      const failed = results.filter((result) => !result.success);
      if (failed.length === 0) {
        this.jobs.delete(job.id);
        logger.info('重试发送成功', { queueId: job.id, attempt: job.attempt });
        return;
      }
      this.jobs.delete(job.id);
      const next = this.schedule(job.message, job.channels, job.attempt + 1, results);
      if (next === undefined) {
        logger.error('重试发送失败且不再重试', {
          queueId: job.id,
          attempt: job.attempt,
          failedChannels: failed.map((result) => result.channel),
        });
      }
    } catch (error) {
      this.jobs.delete(job.id);
      logger.error('重试任务执行异常', {
        queueId: job.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** 停止队列并清理定时器（优雅退出时调用） */
  public stop(): void {
    this.stopped = true;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.jobs.clear();
  }
}
