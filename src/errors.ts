/**
 * 错误类型定义。
 *
 * 约定：
 * - ValidationError   → HTTP 400（调用方参数问题）
 * - ConfigError       → 启动失败并退出（配置问题）
 * - ChannelError      → 单个通知渠道发送失败（HTTP 502 或进入重试队列）
 * - WeChatApiError    → 兼容旧代码的企业微信接口错误（ChannelError 的子类）
 */
export class ValidationError extends Error {
  readonly statusCode = 400;

  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export interface ChannelErrorOptions {
  /** 企业微信等平台的错误码 */
  errcode?: number;
  /** 是否可重试（网络抖动、5xx、限流等） */
  retriable?: boolean;
}

export class ChannelError extends Error {
  readonly statusCode = 502;
  readonly channel: string;
  readonly errcode?: number;
  readonly retriable: boolean;

  constructor(channel: string, message: string, options: ChannelErrorOptions = {}) {
    super(message);
    this.name = 'ChannelError';
    this.channel = channel;
    this.errcode = options.errcode;
    this.retriable = options.retriable ?? false;
  }
}

/** 兼容 v1.1.0 的命名 */
export class WeChatApiError extends ChannelError {
  readonly errmsg?: string;

  constructor(message: string, errcode?: number, errmsg?: string) {
    super('wecom-app', message, { errcode });
    this.name = 'WeChatApiError';
    this.errmsg = errmsg;
  }
}
