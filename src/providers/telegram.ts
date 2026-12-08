import type { TelegramSettings } from '../channels';
import { ChannelError } from '../errors';
import { callHttp } from './utils';
import type { HttpInstance, NotificationMessage, NotificationProvider } from './types';

interface TelegramResponse {
  ok?: boolean;
  description?: string;
  error_code?: number;
}

const TELEGRAM_MAX_TEXT_LENGTH = 4096;

function truncateText(value: string): string {
  return value.length <= TELEGRAM_MAX_TEXT_LENGTH
    ? value
    : `${value.slice(0, TELEGRAM_MAX_TEXT_LENGTH - 1)}…`;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Telegram Bot：使用 HTML parse_mode，标题加粗 */
export class TelegramProvider implements NotificationProvider {
  public readonly name = 'telegram';
  public readonly label = 'Telegram Bot';

  constructor(
    private readonly settings: TelegramSettings,
    private readonly http: HttpInstance,
    private readonly baseUrl: string = 'https://api.telegram.org',
  ) {}

  public async send(message: NotificationMessage): Promise<void> {
    const title = message.title === '' ? '' : `<b>${escapeHtml(message.title)}</b>\n\n`;
    const text = truncateText(`${title}${escapeHtml(message.info)}`);
    const url = `${this.baseUrl}/bot${this.settings.botToken}/sendMessage`;
    const data = await callHttp<TelegramResponse>(this.name, () =>
      this.http.post<TelegramResponse>(url, {
        chat_id: this.settings.chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    );
    if (data.ok !== true) {
      throw new ChannelError(this.name, `Telegram 返回错误：${data.description ?? 'ok=false'}`.trim(), {
        errcode: data.error_code,
        retriable: data.error_code === 429 || (data.error_code ?? 0) >= 500,
      });
    }
  }
}
