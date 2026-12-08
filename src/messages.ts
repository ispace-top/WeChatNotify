import { ValidationError } from './errors';

/**
 * 通知消息类型：
 * - text：纯文本（所有渠道都支持，最稳妥）
 * - textcard：文本卡片（企业微信应用专属，其他渠道自动转为 markdown/文本）
 * - markdown：Markdown 富文本（企业微信应用/群机器人、钉钉、飞书等原生支持）
 * - html：企业微信图文消息（mpnews，需要 THUMB_ID）
 */
export type NotifyType = 'text' | 'textcard' | 'markdown' | 'html';

/** 企业微信 text 消息内容上限（字节） */
export const TEXT_CONTENT_MAX_BYTES = 2048;
/** 标题上限（字节） */
export const TITLE_MAX_BYTES = 128;
/** 图文消息摘要上限（字节） */
export const DIGEST_MAX_BYTES = 512;

const TYPE_ALIASES: Record<string, NotifyType> = {
  text: 'text',
  textcard: 'textcard',
  'text-card': 'textcard',
  text_card: 'textcard',
  card: 'textcard',
  markdown: 'markdown',
  md: 'markdown',
  html: 'html',
  mpnews: 'html',
};

function stripQuotes(value: string): string {
  return value.replace(/^['"“”]+|['"“”]+$/g, '');
}

/**
 * 把外部传入的 type 参数规范化为内部枚举。
 *
 * 兼容历史写法：不传时使用 defaultType（默认为 html）；大小写不敏感；
 * 忽略首尾引号（群晖地址里常写 `type='text'`）；支持 md / mpnews 等别名。
 */
export function normalizeType(raw: unknown, defaultType: NotifyType = 'html'): NotifyType {
  const value = pickString(raw);
  if (value === undefined) return defaultType;
  const normalized = stripQuotes(value).trim().toLowerCase();
  if (normalized === '') return defaultType;
  const type = TYPE_ALIASES[normalized];
  if (type === undefined) {
    throw new ValidationError(`不支持的消息类型：${value}（可选：text / textCard / markdown / html）`);
  }
  return type;
}

/** 从任意值中取出一个非空字符串（兼容 query 数组、数字等情况） */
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

/**
 * 解析 @ 提醒参数：支持英文/中文逗号、竖线分隔，`all` / `@all` 表示所有人。
 */
export function parseAtList(value: unknown): string[] | undefined {
  const raw = pickString(value);
  if (raw === undefined) return undefined;
  const tokens = raw
    .split(/[,，|]/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
  if (tokens.length === 0) return undefined;
  const normalized = tokens.map((token) =>
    token.toLowerCase() === 'all' || token.toLowerCase() === '@all' ? '@all' : token,
  );
  return [...new Set(normalized)];
}

export interface NotifyRequest {
  title: string;
  info: string;
  type: NotifyType;
  toUser?: string;
  at?: string[];
  /** 仅发送到指定渠道（逗号分隔），缺省发送到所有已启用渠道 */
  channels?: string[];
}

/**
 * 解析 /notify/nas 的请求参数。
 *
 * 兼容 Synology 短信网关的 title / info 字段，同时接受 content 作为 info 的别名、
 * toUser / to_user / touser 作为接收人覆盖、channels / channel 指定渠道、at / mentioned 做 @提醒。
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
  const at = parseAtList(pickString(source.at) ?? pickString(source.mentioned));
  const channels = parseChannelList(
    pickString(source.channels) ?? pickString(source.channel) ?? pickString(source.to),
  );
  return {
    title,
    info,
    type: normalizeType(source.type, defaultType),
    toUser,
    at,
    channels,
  };
}

function parseChannelList(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const channels = value
    .split(/[,，]/)
    .map((channel) => channel.trim().toLowerCase())
    .filter((channel) => channel.length > 0);
  return channels.length > 0 ? [...new Set(channels)] : undefined;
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

export interface TemplateVariables {
  title: string;
  info: string;
  time: string;
  host: string;
  type: string;
}

/**
 * 渲染消息模板：支持 {{title}} / {{info}} / {{time}} / {{host}} / {{type}}。
 * 未知变量保持原样，便于用户排查拼写错误。
 */
export function renderTemplate(template: string, variables: TemplateVariables): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) => {
    const value = (variables as unknown as Record<string, string>)[key];
    return value === undefined ? match : value;
  });
}

/** 把本地时间格式化为 YYYY-MM-DD HH:mm:ss（使用进程 TZ 时区） */
export function formatLocalTime(date: Date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** 把 markdown 风格的标题 + 正文拼接为纯文本（用于不支持 markdown 的渠道） */
export function toPlainText(title: string, info: string): string {
  if (title === '') return info;
  if (info === '') return title;
  return `${title}\n\n${info}`;
}

/** 把标题 + 正文拼接为 markdown（标题加粗） */
export function toMarkdown(title: string, info: string): string {
  const escapedTitle = title.replace(/([*_`])/g, '\\$1');
  if (escapedTitle === '') return info;
  if (info === '') return `**${escapedTitle}**`;
  return `**${escapedTitle}**\n\n${info}`;
}
