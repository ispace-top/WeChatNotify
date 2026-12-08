import type { WeChatConfig } from './config';
import { ValidationError } from './errors';

/**
 * 企业微信应用消息类型。
 * - text：纯文本（最简单，推荐）
 * - textcard：文本卡片（带标题 / 跳转链接）
 * - html：图文消息（mpnews，需要 thumb_media_id）
 */
export type NotifyType = 'text' | 'textcard' | 'html';

/** 企业微信 text 消息内容上限（字节） */
export const TEXT_CONTENT_MAX_BYTES = 2048;
/** 标题上限（字节），textcard / 图文消息标题共用 */
export const TITLE_MAX_BYTES = 128;
/** 图文消息摘要上限（字节） */
export const DIGEST_MAX_BYTES = 512;

const TYPE_ALIASES: Record<string, NotifyType> = {
  text: 'text',
  textcard: 'textcard',
  'text-card': 'textcard',
  text_card: 'textcard',
  card: 'textcard',
  html: 'html',
  mpnews: 'html',
};

function stripQuotes(value: string): string {
  return value.replace(/^['"“”]+|['"“”]+$/g, '');
}

/**
 * 把外部传入的 type 参数规范化为内部枚举。
 *
 * 兼容历史写法：不传时默认 html；大小写不敏感；忽略首尾引号
 * （群晖的短信网关地址里常写成 `type='text'`）；支持 mpnews 作为 html 的别名。
 */
export function normalizeType(raw: unknown, defaultType: NotifyType = 'html'): NotifyType {
  const value = pickString(raw);
  if (value === undefined) return defaultType;
  const normalized = stripQuotes(value).trim().toLowerCase();
  if (normalized === '') return defaultType;
  const type = TYPE_ALIASES[normalized];
  if (type === undefined) {
    throw new ValidationError(`不支持的消息类型：${value}（可选：text / textCard / html）`);
  }
  return type;
}

/**
 * 从任意值中取出一个非空字符串（兼容 query 数组、数字等情况）。
 */
export function pickString(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const picked = pickString(item);
      if (picked !== undefined) return picked;
    }
    return undefined;
  }
  if (typeof value === 'string') {
    return value.length > 0 ? value : undefined;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return undefined;
}

export interface NotifyRequest {
  title: string;
  info: string;
  type: NotifyType;
  toUser?: string;
}

/**
 * 解析 /notify/nas 的请求参数。
 *
 * 兼容 Synology 短信网关的 title / info 字段，同时接受 content 作为 info 的别名，
 * 以及 toUser / to_user / touser 作为接收人覆盖。
 */
export function parseNotifyRequest(
  source: Record<string, unknown>,
  defaultType: NotifyType = 'html',
): NotifyRequest {
  const title = pickString(source.title) ?? '';
  const info = pickString(source.info) ?? pickString(source.content) ?? '';
  if (title === '' && info === '') {
    throw new ValidationError('缺少必需参数：title 或 info');
  }
  const toUser = pickString(source.toUser) ?? pickString(source.to_user) ?? pickString(source.touser);
  return {
    title,
    info,
    type: normalizeType(source.type, defaultType),
    toUser,
  };
}

/**
 * 按 UTF-8 字节数截断字符串，避免把多字节字符截成乱码。
 */
export function truncateBytes(value: string, maxBytes: number): string {
  if (Buffer.byteLength(value, 'utf8') <= maxBytes) return value;
  let result = '';
  let used = 0;
  for (const char of value) {
    const size = Buffer.byteLength(char, 'utf8');
    if (used + size > maxBytes) break;
    result += char;
    used += size;
  }
  return result;
}

function joinTitle(title: string, info: string): string {
  if (title === '') return info;
  if (info === '') return title;
  return `${title}\n\n${info}`;
}

/**
 * 按消息类型构建企业微信 message/send 的请求体（不含 touser / agentid）。
 */
export function buildMessage(
  type: NotifyType,
  title: string,
  info: string,
  config: WeChatConfig,
): Record<string, unknown> {
  switch (type) {
    case 'text':
      return {
        msgtype: 'text',
        text: {
          content: truncateBytes(joinTitle(title, info), TEXT_CONTENT_MAX_BYTES),
        },
      };
    case 'textcard':
      return {
        msgtype: 'textcard',
        textcard: {
          title: truncateBytes(title === '' ? 'NAS 通知' : title, TITLE_MAX_BYTES),
          description: info,
          url: config.url,
          btntxt: '更多',
        },
      };
    case 'html': {
      // 图文消息必须有 thumb_media_id，否则企业微信会返回 40007/40008。
      if (config.thumbId === undefined) {
        throw new ValidationError(
          'html（图文）消息需要配置 THUMB_ID 环境变量（企业微信素材的 media_id），可改用 type=text 或 type=textCard',
        );
      }
      const plainText = info.replace(/\r?\n/g, ' ');
      return {
        msgtype: 'mpnews',
        mpnews: {
          articles: [
            {
              title: truncateBytes(title === '' ? 'NAS 通知' : title, TITLE_MAX_BYTES),
              thumb_media_id: config.thumbId,
              author: config.author,
              content_source_url: config.url,
              content: info.replace(/\r?\n/g, '<br/>'),
              digest: truncateBytes(plainText, DIGEST_MAX_BYTES),
            },
          ],
        },
      };
    }
  }
}
