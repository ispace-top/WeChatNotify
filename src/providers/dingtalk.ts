import { createHmac } from 'node:crypto';
import type { DingTalkSettings } from '../channels';
import { ChannelError } from '../errors';
import { toMarkdown, toPlainText } from '../messages';
import { callHttp } from './utils';
import type { HttpInstance, NotificationMessage, NotificationProvider } from './types';

interface DingTalkResponse {
  errcode?: number;
  errmsg?: string;
}

/** 钉钉群机器人：支持文本 / markdown，可选加签，支持 @手机号与 @所有人 */
export class DingTalkProvider implements NotificationProvider {
  public readonly name = 'dingtalk';
  public readonly label = '钉钉群机器人';

  constructor(
    private readonly settings: DingTalkSettings,
    private readonly http: HttpInstance,
  ) {}

  public async send(message: NotificationMessage): Promise<void> {
    const at = this.buildAt(message);
    const payload =
      message.type === 'text'
        ? { msgtype: 'text', text: { content: toPlainText(message.title, message.info) }, at }
        : {
            msgtype: 'markdown',
            markdown: {
              title: message.title === '' ? 'NAS 通知' : message.title,
              text: toMarkdown(message.title, message.info),
            },
            at,
          };

    const url = this.settings.secret === undefined ? this.settings.webhookUrl : this.signedUrl(this.settings.secret);
    const data = await callHttp<DingTalkResponse>(this.name, () => this.http.post<DingTalkResponse>(url, payload));
    if (data.errcode !== undefined && data.errcode !== 0) {
      throw new ChannelError(this.name, `钉钉机器人返回错误：${data.errcode} ${data.errmsg ?? ''}`.trim(), {
        errcode: data.errcode,
      });
    }
  }

  private buildAt(message: NotificationMessage): { atMobiles?: string[]; isAtAll?: boolean } {
    if (message.at === undefined || message.at.length === 0) return {};
    const mobiles = message.at.filter((target) => /^\+?\d{6,}$/.test(target));
    const isAtAll = message.at.some((target) => target === '@all' || target.toLowerCase() === 'all');
    return {
      ...(mobiles.length === 0 ? {} : { atMobiles: mobiles }),
      ...(isAtAll ? { isAtAll: true } : {}),
    };
  }

  private signedUrl(secret: string): string {
    const timestamp = Date.now();
    const stringToSign = `${timestamp}\n${secret}`;
    const sign = encodeURIComponent(createHmac('sha256', secret).update(stringToSign).digest('base64'));
    const separator = this.settings.webhookUrl.includes('?') ? '&' : '?';
    return `${this.settings.webhookUrl}${separator}timestamp=${timestamp}&sign=${sign}`;
  }
}
