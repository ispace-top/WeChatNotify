import type { WeComAppSettings } from '../channels';
import { ChannelError } from '../errors';
import {
  DIGEST_MAX_BYTES,
  TEXT_CONTENT_MAX_BYTES,
  TITLE_MAX_BYTES,
  toMarkdown,
  toPlainText,
  truncateBytes,
} from '../messages';
import { callHttp } from './utils';
import type { HttpInstance, NotificationMessage, NotificationProvider } from './types';

const TOKEN_URL = 'gettoken';
const SEND_URL = 'message/send?access_token=';
const DEFAULT_TIMEOUT_MS = 5000;
const TOKEN_SAFETY_WINDOW_MS = 5 * 60 * 1000;
const DEFAULT_TOKEN_TTL_SECONDS = 7200;
const MARKDOWN_MAX_BYTES = 4096;
/** 可通过刷新 token 重试的错误码：40001 凭据无效 / 40014 token 不合法 / 42001 token 已过期 */
const TOKEN_RELATED_ERRCODES = new Set([40001, 40014, 42001]);
/** 频率限制错误码，可重试 */
const RATE_LIMIT_ERRCODES = new Set([45009]);

interface CachedToken {
  value: string;
  expiresAt: number;
}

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

/**
 * 企业微信自建应用（应用消息）渠道。
 *
 * 内置 access_token 缓存、并发 single-flight 与 token 失效自动重试。
 */
export class WeComAppProvider implements NotificationProvider {
  public readonly name = 'wecom-app';
  public readonly label = '企业微信应用消息';

  private token: CachedToken | undefined;
  private tokenRequest: Promise<string> | undefined;

  constructor(
    private readonly settings: WeComAppSettings,
    private readonly http: HttpInstance,
    private readonly defaults: { baseUrl?: string; timeoutMs?: number } = {},
  ) {}

  public async send(message: NotificationMessage): Promise<void> {
    const payload = this.buildPayload(message);
    let token = await this.getAccessToken();
    try {
      await this.postMessage(token, payload);
      return;
    } catch (error) {
      if (!(error instanceof ChannelError) || error.errcode === undefined || !TOKEN_RELATED_ERRCODES.has(error.errcode)) {
        throw error;
      }
      this.invalidateToken();
      token = await this.getAccessToken();
      await this.postMessage(token, payload);
    }
  }

  /** 清除缓存的 access_token */
  public invalidateToken(): void {
    this.token = undefined;
  }

  private buildPayload(message: NotificationMessage): Record<string, unknown> {
    const receiver = message.toUser?.trim() || this.settings.toUser;
    const base = { touser: receiver, agentid: this.settings.agentId };
    const mentioned = message.at !== undefined && message.at.length > 0 ? message.at : undefined;

    switch (message.type) {
      case 'text':
        return {
          ...base,
          msgtype: 'text',
          text: {
            content: truncateBytes(toPlainText(message.title, message.info), TEXT_CONTENT_MAX_BYTES),
            ...(mentioned === undefined ? {} : { mentioned_list: mentioned }),
          },
        };
      case 'textcard':
        return {
          ...base,
          msgtype: 'textcard',
          textcard: {
            title: truncateBytes(message.title === '' ? 'NAS 通知' : message.title, TITLE_MAX_BYTES),
            description: message.info,
            url: this.settings.url,
            btntxt: '更多',
          },
        };
      case 'markdown':
        return {
          ...base,
          msgtype: 'markdown',
          markdown: {
            content: truncateBytes(toMarkdown(message.title, message.info), MARKDOWN_MAX_BYTES),
          },
        };
      case 'html': {
        if (this.settings.thumbId === undefined) {
          throw new ChannelError(
            this.name,
            'html（图文）消息需要配置 THUMB_ID（企业微信素材 media_id），可改用 type=text / markdown',
          );
        }
        const plainText = message.info.replace(/\r?\n/g, ' ');
        return {
          ...base,
          msgtype: 'mpnews',
          mpnews: {
            articles: [
              {
                title: truncateBytes(message.title === '' ? 'NAS 通知' : message.title, TITLE_MAX_BYTES),
                thumb_media_id: this.settings.thumbId,
                author: this.settings.author,
                content_source_url: this.settings.url,
                content: message.info.replace(/\r?\n/g, '<br/>'),
                digest: truncateBytes(plainText, DIGEST_MAX_BYTES),
              },
            ],
          },
        };
      }
    }
  }

  private async getAccessToken(): Promise<string> {
    if (this.token !== undefined && Date.now() < this.token.expiresAt) return this.token.value;
    if (this.tokenRequest !== undefined) return this.tokenRequest;
    this.tokenRequest = this.requestAccessToken().finally(() => {
      this.tokenRequest = undefined;
    });
    return this.tokenRequest;
  }

  private async requestAccessToken(): Promise<string> {
    const baseUrl = this.baseUrl();
    const data = await callHttp<TokenResponse>(this.name, () =>
      this.http.get<TokenResponse>(`${baseUrl}${TOKEN_URL}`, {
        params: { corpid: this.settings.corpId, corpsecret: this.settings.corpSecret },
        timeout: this.defaults.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      }),
    );

    if (data.errcode !== undefined && data.errcode !== 0) {
      throw new ChannelError(this.name, `获取 access_token 失败：${data.errcode} ${data.errmsg ?? ''}`.trim(), {
        errcode: data.errcode,
        retriable: RATE_LIMIT_ERRCODES.has(data.errcode),
      });
    }
    if (data.access_token === undefined || data.access_token === '') {
      throw new ChannelError(this.name, '获取 access_token 失败：响应中没有 access_token');
    }

    const ttlSeconds = data.expires_in !== undefined && data.expires_in > 0 ? data.expires_in : DEFAULT_TOKEN_TTL_SECONDS;
    const ttlMs = Math.max(ttlSeconds * 1000 - TOKEN_SAFETY_WINDOW_MS, 60 * 1000);
    this.token = { value: data.access_token, expiresAt: Date.now() + ttlMs };
    return data.access_token;
  }

  private async postMessage(token: string, payload: Record<string, unknown>): Promise<void> {
    const data = await callHttp<SendResponse>(this.name, () =>
      this.http.post<SendResponse>(`${this.baseUrl()}${SEND_URL}${encodeURIComponent(token)}`, payload, {
        timeout: this.defaults.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      }),
    );

    if (data.errcode !== undefined && data.errcode !== 0) {
      throw new ChannelError(this.name, `发送消息失败：${data.errcode} ${data.errmsg ?? ''}`.trim(), {
        errcode: data.errcode,
        retriable: RATE_LIMIT_ERRCODES.has(data.errcode),
      });
    }
  }

  private baseUrl(): string {
    return this.defaults.baseUrl ?? 'https://qyapi.weixin.qq.com/cgi-bin/';
  }
}
