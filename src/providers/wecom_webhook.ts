import type { WeComWebhookSettings } from '../channels';
import { ChannelError } from '../errors';
import { toMarkdown, toPlainText } from '../messages';
import { callHttp } from './utils';
import type { HttpInstance, NotificationMessage, NotificationProvider } from './types';

const WEBHOOK_URL = 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=';

interface WebhookResponse {
  errcode?: number;
  errmsg?: string;
}

/**
 * 企业微信群机器人（Webhook）渠道。
 *
 * 零配置门槛：只需要群机器人的 Webhook key，不需要 corpid / secret / 可信 IP。
 * 支持 text 与 markdown 消息；text 支持 @成员 / @所有人。
 */
export class WeComWebhookProvider implements NotificationProvider {
  public readonly name = 'wecom-webhook';
  public readonly label = '企业微信群机器人';

  constructor(
    private readonly settings: WeComWebhookSettings,
    private readonly http: HttpInstance,
    private readonly baseUrl: string = WEBHOOK_URL,
  ) {}

  public async send(message: NotificationMessage): Promise<void> {
    const payload =
      message.type === 'text' ? this.buildTextPayload(message) : this.buildMarkdownPayload(message);
    const data = await callHttp<WebhookResponse>(this.name, () =>
      this.http.post<WebhookResponse>(`${this.baseUrl}${encodeURIComponent(this.settings.key)}`, payload),
    );
    if (data.errcode !== undefined && data.errcode !== 0) {
      throw new ChannelError(this.name, `企业微信群机器人返回错误：${data.errcode} ${data.errmsg ?? ''}`.trim(), {
        errcode: data.errcode,
      });
    }
  }

  private buildTextPayload(message: NotificationMessage): Record<string, unknown> {
    const mentioned = message.at !== undefined && message.at.length > 0 ? message.at : undefined;
    return {
      msgtype: 'text',
      text: {
        content: toPlainText(message.title, message.info),
        ...(mentioned === undefined ? {} : { mentioned_list: mentioned }),
      },
    };
  }

  private buildMarkdownPayload(message: NotificationMessage): Record<string, unknown> {
    let content = toMarkdown(message.title, message.info);
    if (message.at !== undefined && message.at.length > 0) {
      const mentions = message.at.map((target) => (target === '@all' ? '<@all>' : `<@${target}>`)).join(' ');
      content += `\n\n${mentions}`;
    }
    return { msgtype: 'markdown', markdown: { content } };
  }
}
