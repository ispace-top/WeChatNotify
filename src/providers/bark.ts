import type { BarkSettings } from '../channels';
import { ChannelError } from '../errors';
import { callHttp } from './utils';
import type { HttpInstance, NotificationMessage, NotificationProvider } from './types';

interface BarkResponse {
  code?: number;
  message?: string;
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/** Bark（iOS 推送）：通过自建或官方 Bark 服务推送到 iPhone */
export class BarkProvider implements NotificationProvider {
  public readonly name = 'bark';
  public readonly label = 'Bark（iOS）';

  constructor(
    private readonly settings: BarkSettings,
    private readonly http: HttpInstance,
  ) {}

  public async send(message: NotificationMessage): Promise<void> {
    const url = `${trimSlash(this.settings.url)}/${encodeURIComponent(this.settings.key)}`;
    const payload: Record<string, unknown> = {
      title: message.title === '' ? 'NAS 通知' : message.title,
      body: message.info,
      ...(this.settings.group === undefined ? {} : { group: this.settings.group }),
    };
    const data = await callHttp<BarkResponse>(this.name, () => this.http.post<BarkResponse>(url, payload));
    if (data.code !== undefined && data.code !== 200) {
      throw new ChannelError(this.name, `Bark 返回错误：${data.code} ${data.message ?? ''}`.trim(), {
        errcode: data.code,
      });
    }
  }
}
