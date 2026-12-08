import { describe, expect, it } from 'vitest';
import type { WeChatConfig } from '../src/config';
import { ValidationError } from '../src/errors';
import {
  buildMessage,
  normalizeType,
  parseNotifyRequest,
  truncateBytes,
  TEXT_CONTENT_MAX_BYTES,
  TITLE_MAX_BYTES,
} from '../src/messages';

const baseConfig: WeChatConfig = {
  corpId: 'corp-id',
  corpSecret: 'corp-secret',
  agentId: '1000002',
  toUser: '@all',
  author: 'NAS 通知',
  url: 'https://example.com',
  thumbId: 'media-id',
};

describe('normalizeType', () => {
  it('默认使用 html（保持历史兼容）', () => {
    expect(normalizeType(undefined)).toBe('html');
    expect(normalizeType('')).toBe('html');
  });

  it('大小写不敏感，并忽略首尾引号', () => {
    expect(normalizeType('text')).toBe('text');
    expect(normalizeType("'text'")).toBe('text');
    expect(normalizeType('TEXTCARD')).toBe('textcard');
    expect(normalizeType(' textCard ')).toBe('textcard');
    expect(normalizeType('mpnews')).toBe('html');
  });

  it('未知类型抛出 ValidationError', () => {
    expect(() => normalizeType('markdown')).toThrow(ValidationError);
  });

  it('兼容 query 数组', () => {
    expect(normalizeType(['text', 'html'])).toBe('text');
  });
});

describe('parseNotifyRequest', () => {
  it('解析 title / info', () => {
    expect(parseNotifyRequest({ title: '标题', info: '内容' })).toEqual({
      title: '标题',
      info: '内容',
      type: 'html',
      toUser: undefined,
    });
  });

  it('content 可作为 info 的别名', () => {
    expect(parseNotifyRequest({ title: '标题', content: '内容' }).info).toBe('内容');
  });

  it('支持接收人覆盖参数', () => {
    expect(parseNotifyRequest({ info: 'x', toUser: 'user1|user2' }).toUser).toBe('user1|user2');
    expect(parseNotifyRequest({ info: 'x', to_user: 'user3' }).toUser).toBe('user3');
    expect(parseNotifyRequest({ info: 'x', touser: 'user4' }).toUser).toBe('user4');
  });

  it('title 与 info 同时缺失时抛出错误', () => {
    expect(() => parseNotifyRequest({})).toThrow(ValidationError);
    expect(() => parseNotifyRequest({ p: '' })).toThrow(ValidationError);
  });

  it('title 可以为空，只要有 info', () => {
    const parsed = parseNotifyRequest({ info: 'only content' });
    expect(parsed.title).toBe('');
    expect(parsed.info).toBe('only content');
  });
});

describe('truncateBytes', () => {
  it('不超限时原样返回', () => {
    expect(truncateBytes('hello', 10)).toBe('hello');
  });

  it('按字节截断且不产生乱码', () => {
    const truncated = truncateBytes('中'.repeat(1000), TEXT_CONTENT_MAX_BYTES);
    expect(Buffer.byteLength(truncated, 'utf8')).toBeLessThanOrEqual(TEXT_CONTENT_MAX_BYTES);
    expect(truncated).not.toContain('�');
  });

  it('不会截断半个 emoji', () => {
    const truncated = truncateBytes('😀'.repeat(10), 7);
    expect(truncated).toBe('😀');
  });
});

describe('buildMessage', () => {
  it('text：标题拼接在正文前并限制在 2048 字节内', () => {
    const message = buildMessage('text', '标题', '内容', baseConfig) as {
      msgtype: string;
      text: { content: string };
    };
    expect(message.msgtype).toBe('text');
    expect(message.text.content).toBe('标题\n\n内容');

    const long = buildMessage('text', '', 'a'.repeat(5000), baseConfig) as {
      text: { content: string };
    };
    expect(Buffer.byteLength(long.text.content, 'utf8')).toBeLessThanOrEqual(TEXT_CONTENT_MAX_BYTES);
  });

  it('textCard：包含标题、描述、跳转链接', () => {
    const message = buildMessage('textcard', '标题', '描述', baseConfig) as {
      msgtype: string;
      textcard: Record<string, string>;
    };
    expect(message.msgtype).toBe('textcard');
    expect(message.textcard.title).toBe('标题');
    expect(message.textcard.description).toBe('描述');
    expect(message.textcard.url).toBe(baseConfig.url);
    expect(message.textcard.btntxt).toBe('更多');
  });

  it('textCard：空标题时使用默认标题', () => {
    const message = buildMessage('textcard', '', '描述', baseConfig) as {
      textcard: { title: string };
    };
    expect(message.textcard.title.length).toBeGreaterThan(0);
  });

  it('html：换行转换为 <br/>，并生成摘要', () => {
    const message = buildMessage('html', '标题', '第一行\n第二行', baseConfig) as {
      msgtype: string;
      mpnews: { articles: Array<Record<string, string>> };
    };
    expect(message.msgtype).toBe('mpnews');
    const article = message.mpnews.articles[0]!;
    expect(article.content).toBe('第一行<br/>第二行');
    expect(article.digest).toBe('第一行 第二行');
    expect(article.thumb_media_id).toBe('media-id');
  });

  it('html：缺少 THUMB_ID 时给出明确错误', () => {
    expect(() => buildMessage('html', '标题', '内容', { ...baseConfig, thumbId: undefined })).toThrow(
      ValidationError,
    );
  });

  it('标题超长时会被截断', () => {
    const message = buildMessage('textcard', '标'.repeat(200), '描述', baseConfig) as {
      textcard: { title: string };
    };
    expect(Buffer.byteLength(message.textcard.title, 'utf8')).toBeLessThanOrEqual(TITLE_MAX_BYTES);
  });
});
