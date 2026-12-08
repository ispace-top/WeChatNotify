import type { ServerChanSettings } from '../channels';
import { ChannelError } from '../errors';
import { callHttp } from './utils';
import type { HttpInstance, NotificationMessage, NotificationProvider } from './types';

interface ServerChanResponse {
  code?: number;
  message?: string;
  info?: string;
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/** Server酱（ServerChan）：POST 到 /{SendKey}.send，支持 markdown 正文 */
export class ServerChanProvider implements NotificationProvider {
  public readonly name = 'serverchan';
  public readonly label = 'Server酱';

  constructor(
    private readonly settings: ServerChanSettings,
    private readonly http: HttpInstance,
  ) {}

  public async send(message: NotificationMessage): Promise<void> {
    const url = `${trimSlash(this.settings.url)}/${encodeURIComponent(this.settings.key)}.send`;
    const body = new URLSearchParams({
      title: message.title === '' ? 'NAS 通知' : message.title,
      desp: message.info,
    });
    const data = await callHttp<ServerChanResponse>(this.name, () =>
      this.http.post<ServerChanResponse>(url, body),
    );
    if (data.code !== undefined && data.code !== 0) {
      throw new ChannelError(this.name, `Server酱返回错误：${data.code} ${data.message ?? data.info ?? ''}`.trim(), {
        errcode: data.code,
      });
    }
  }
}
