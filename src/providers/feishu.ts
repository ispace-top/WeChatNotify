import { createHmac } from 'node:crypto';
import type { FeishuSettings } from '../channels';
import { ChannelError } from '../errors';
import { toPlainText } from '../messages';
import { callHttp } from './utils';
import type { HttpInstance, NotificationMessage, NotificationProvider } from './types';

interface FeishuResponse {
  code?: number;
  msg?: string;
  StatusCode?: number;
  StatusMessage?: string;
}

/** 飞书群机器人：文本 / 富文本（post），可选签名校验 */
export class FeishuProvider implements NotificationProvider {
  public readonly name = 'feishu';
  public readonly label = '飞书群机器人';

  constructor(
    private readonly settings: FeishuSettings,
    private readonly http: HttpInstance,
  ) {}

  public async send(message: NotificationMessage): Promise<void> {
    const payload: Record<string, unknown> = {
      ...(this.settings.secret === undefined ? {} : this.signPayload(this.settings.secret)),
      ...this.buildContent(message),
    };
    const data = await callHttp<FeishuResponse>(this.name, () =>
      this.http.post<FeishuResponse>(this.settings.webhookUrl, payload),
    );
    const code = data.code ?? data.StatusCode ?? 0;
    if (code !== 0) {
      throw new ChannelError(this.name, `飞书机器人返回错误：${code} ${data.msg ?? data.StatusMessage ?? ''}`.trim(), {
        errcode: code,
      });
    }
  }

  private buildContent(message: NotificationMessage): Record<string, unknown> {
    if (message.type === 'text') {
      return { msg_type: 'text', content: { text: toPlainText(message.title, message.info) } };
    }
    const lines = message.info.split(/\r?\n/).map((line) => [{ tag: 'text', text: line }]);
    return {
      msg_type: 'post',
      content: {
        post: {
          zh_cn: {
            title: message.title === '' ? 'NAS 通知' : message.title,
            content: lines,
          },
        },
      },
    };
  }

  private signPayload(secret: string): { timestamp: string; sign: string } {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const sign = createHmac('sha256', `${timestamp}\n${secret}`).update('').digest('base64');
    return { timestamp, sign };
  }
}
