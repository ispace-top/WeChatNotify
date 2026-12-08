import type { ChannelSendResult } from './providers/types';

export interface SendLogEntry {
  id: number;
  time: string;
  clientIp?: string;
  title: string;
  /** 正文预览（最多 200 字） */
  infoPreview: string;
  type: string;
  channels?: string[];
  results: ChannelSendResult[];
  success: boolean;
  deduped: boolean;
  queued: boolean;
  statusCode: number;
  durationMs: number;
}

export type SendLogInput = Omit<SendLogEntry, 'id' | 'time'>;

/** 内存环形缓冲，保存最近的发送记录供 /admin 页面查看 */
export class SendLogStore {
  private entries: SendLogEntry[] = [];
  private nextId = 1;

  constructor(private readonly capacity = 200) {}

  public add(input: SendLogInput): SendLogEntry {
    const entry: SendLogEntry = {
      id: this.nextId++,
      time: new Date().toISOString(),
      ...input,
      infoPreview: input.infoPreview.length > 200 ? `${input.infoPreview.slice(0, 200)}…` : input.infoPreview,
    };
    this.entries.push(entry);
    if (this.entries.length > this.capacity) {
      this.entries.splice(0, this.entries.length - this.capacity);
    }
    return entry;
  }

  public list(limit = 50): SendLogEntry[] {
    const size = Math.max(1, Math.min(limit, this.capacity));
    return this.entries.slice(-size).reverse();
  }

  public clear(): void {
    this.entries = [];
  }
}
