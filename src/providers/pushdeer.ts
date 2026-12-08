import type { PushDeerSettings } from '../channels';
import { ChannelError } from '../errors';
import { toPlainText } from '../messages';
import { callHttp } from './utils';
import type { HttpInstance, NotificationMessage, NotificationProvider } from './types';

interface PushDeerResponse {
  code?: number;
  error?: string;
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/** PushDeer：自建或官方服务的推送渠道 */
export class PushDeerProvider implements NotificationProvider {
  public readonly name = 'pushdeer';
  public readonly label = 'PushDeer';

  constructor(
    private readonly settings: PushDeerSettings,
    private readonly http: HttpInstance,
  ) {}

  public async send(message: NotificationMessage): Promise<void> {
    const url = `${trimSlash(this.settings.url)}/message/push`;
    const body = new URLSearchParams({
      pushkey: this.settings.key,
      text: toPlainText(message.title, message.info),
      desp: message.info,
      type: 'markdown',
    });
    const data = await callHttp<PushDeerResponse>(this.name, () =>
      this.http.post<PushDeerResponse>(url, body),
    );
    if (data.code !== undefined && data.code !== 0) {
      throw new ChannelError(this.name, `PushDeer 返回错误：${data.code} ${data.error ?? ''}`.trim(), {
        errcode: data.code,
      });
    }
  }
}
