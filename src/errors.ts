/**
 * 错误类型定义。
 *
 * 约定：
 * - ValidationError → HTTP 400（调用方参数问题）
 * - ConfigError     → 启动失败并退出（环境变量问题）
 * - WeChatApiError  → HTTP 502（上游企业微信接口问题）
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

export class WeChatApiError extends Error {
  readonly statusCode = 502;
  readonly errcode?: number;
  readonly errmsg?: string;

  constructor(message: string, errcode?: number, errmsg?: string) {
    super(message);
    this.name = 'WeChatApiError';
    this.errcode = errcode;
    this.errmsg = errmsg;
  }
}
