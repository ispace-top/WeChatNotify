import axios, { type AxiosInstance, type AxiosResponse } from 'axios';
import type { WeChatConfig } from './config';
import { WeChatApiError } from './errors';
import { logger } from './logger';
import { buildMessage, type NotifyType } from './messages';

const BASE_URL = 'https://qyapi.weixin.qq.com/cgi-bin/';
const DEFAULT_TIMEOUT_MS = 5000;
/** access_token 提前失效的安全窗口（毫秒），避免边界时刻用到过期 token */
const TOKEN_SAFETY_WINDOW_MS = 5 * 60 * 1000;
/** 企业微信 access_token 默认有效期（秒） */
const DEFAULT_TOKEN_TTL_SECONDS = 7200;
/** 可通过刷新 token 重试一次的错误码：40001 凭据无效 / 40014 token 不合法 / 42001 token 已过期 */
const TOKEN_RELATED_ERRCODES = new Set([40001, 40014, 42001]);

interface TokenResponse {
  errcode?: number;
  errmsg?: string;
  access_token?: string;
  expires_in?: number;
}

interface SendResponse {
  errcode?: number;
  errmsg?: string;
}

interface CachedToken {
  value: string;
  /** 过期时间戳（毫秒） */
  expiresAt: number;
}

type HttpInstance = Pick<AxiosInstance, 'get' | 'post'>;

/**
 * 企业微信接口客户端。
 *
 * 相比旧实现的关键改进：
 * - access_token 带缓存（默认 7200s，提前 5 分钟过期），避免每条消息都调用 gettoken 触发频率限制；
 * - 并发请求共用同一个 gettoken 请求（single-flight），避免 token 击穿；
 * - token 失效（40001/40014/42001）时自动刷新并重试一次；
 * - 接口返回 errcode != 0 时抛出带错误码的异常，而不是静默失败。
 */
export class WeChatClient {
  private readonly config: WeChatConfig;
  private readonly http: HttpInstance;
  private token: CachedToken | undefined;
  private tokenRequest: Promise<string> | undefined;

  constructor(config: WeChatConfig, http?: HttpInstance) {
    this.config = config;
    this.http =
      http ??
      axios.create({
        baseURL: BASE_URL,
        timeout: DEFAULT_TIMEOUT_MS,
        headers: { 'Content-Type': 'application/json' },
      });
  }

  /**
   * 发送一条企业微信应用消息。
   *
   * @param type 消息类型
   * @param title 标题（text 类型下会拼在正文前面）
   * @param info 正文
   * @param toUser 接收人覆盖，缺省使用配置中的 TO_USER
   */
  public async send(type: NotifyType, title: string, info: string, toUser?: string): Promise<void> {
    const receiver = toUser !== undefined && toUser.trim() !== '' ? toUser.trim() : this.config.toUser;
    const payload = {
      ...buildMessage(type, title, info, this.config),
      touser: receiver,
      agentid: this.config.agentId,
    };

    let token = await this.getAccessToken();
    try {
      await this.postMessage(token, payload);
      return;
    } catch (error) {
      if (!this.isTokenRelatedError(error)) throw error;
      logger.warn('access_token 已失效，刷新后重试一次', { errcode: error.errcode });
      this.invalidateToken();
      token = await this.getAccessToken();
      await this.postMessage(token, payload);
    }
  }

  /**
   * 获取 access_token（带缓存与 single-flight）。
   */
  public async getAccessToken(): Promise<string> {
    if (this.token !== undefined && Date.now() < this.token.expiresAt) {
      return this.token.value;
    }
    if (this.tokenRequest !== undefined) {
      return this.tokenRequest;
    }
    this.tokenRequest = this.requestAccessToken().finally(() => {
      this.tokenRequest = undefined;
    });
    return this.tokenRequest;
  }

  /** 清除缓存的 token（token 失效或配置变更时调用） */
  public invalidateToken(): void {
    this.token = undefined;
  }

  private isTokenRelatedError(error: unknown): error is WeChatApiError {
    return (
      error instanceof WeChatApiError &&
      error.errcode !== undefined &&
      TOKEN_RELATED_ERRCODES.has(error.errcode)
    );
  }

  private async requestAccessToken(): Promise<string> {
    const data = await this.request<SendResponse & TokenResponse>(
      () =>
        this.http.get<TokenResponse>('gettoken', {
          params: { corpid: this.config.corpId, corpsecret: this.config.corpSecret },
        }),
      'gettoken',
    );

    if (data.errcode !== undefined && data.errcode !== 0) {
      throw new WeChatApiError(
        `获取 access_token 失败：${data.errcode} ${data.errmsg ?? ''}`.trim(),
        data.errcode,
        data.errmsg,
      );
    }
    if (data.access_token === undefined || data.access_token === '') {
      throw new WeChatApiError('获取 access_token 失败：响应中没有 access_token');
    }

    const ttlSeconds =
      data.expires_in !== undefined && data.expires_in > 0 ? data.expires_in : DEFAULT_TOKEN_TTL_SECONDS;
    const ttlMs = Math.max(ttlSeconds * 1000 - TOKEN_SAFETY_WINDOW_MS, 60 * 1000);
    this.token = { value: data.access_token, expiresAt: Date.now() + ttlMs };
    logger.debug('已获取新的 access_token', { expiresIn: ttlSeconds });
    return data.access_token;
  }

  private async postMessage(token: string, payload: Record<string, unknown>): Promise<void> {
    const data = await this.request<SendResponse>(
      () => this.http.post<SendResponse>(`message/send?access_token=${encodeURIComponent(token)}`, payload),
      'message/send',
    );

    if (data.errcode !== undefined && data.errcode !== 0) {
      throw new WeChatApiError(
        `发送消息失败：${data.errcode} ${data.errmsg ?? ''}`.trim(),
        data.errcode,
        data.errmsg,
      );
    }
    logger.info('企业微信消息发送成功', { errcode: data.errcode ?? 0 });
  }

  private async request<T>(send: () => Promise<AxiosResponse<T>>, action: string): Promise<T> {
    try {
      const response = await send();
      return response.data;
    } catch (error) {
      if (error instanceof WeChatApiError) throw error;
      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        const statusText = status === undefined ? '' : `HTTP ${status} `;
        const detail =
          typeof error.response?.data === 'string'
            ? error.response.data.slice(0, 200)
            : error.message;
        throw new WeChatApiError(`调用企业微信接口（${action}）失败：${statusText}${detail}`);
      }
      throw new WeChatApiError(
        `调用企业微信接口（${action}）失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
