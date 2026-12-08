import type { AxiosInstance } from 'axios';
import type { NotifyType } from '../messages';

/** 统一的通知消息模型（已应用模板，未按渠道适配） */
export interface NotificationMessage {
  title: string;
  info: string;
  type: NotifyType;
  /** @ 提醒目标：成员 UserID / 手机号，@all 表示所有人 */
  at?: string[];
  /** 企业微信应用消息的接收人覆盖 */
  toUser?: string;
}

export interface ChannelSendResult {
  /** 渠道标识，例如 wecom-app */
  channel: string;
  /** 渠道显示名 */
  label: string;
  success: boolean;
  error?: string;
  errcode?: number;
  /** 失败是否可重试（网络抖动 / 5xx / 限流） */
  retriable: boolean;
  durationMs: number;
}

export interface NotificationProvider {
  readonly name: string;
  readonly label: string;
  send(message: NotificationMessage): Promise<void>;
}

/** 仅暴露 get/post 的 HTTP 客户端，便于单元测试注入 */
export type HttpInstance = Pick<AxiosInstance, 'get' | 'post'>;
