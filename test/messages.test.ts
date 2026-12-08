import { describe, expect, it } from 'vitest';
import { ValidationError } from '../src/errors';
import {
  formatLocalTime,
  normalizeType,
  parseAtList,
  parseNotifyRequest,
  renderTemplate,
  toMarkdown,
  toPlainText,
  truncateBytes,
  TEXT_CONTENT_MAX_BYTES,
} from '../src/messages';

describe('normalizeType', () => {
  it('默认类型可配置（默认 html）', () => {
    expect(normalizeType(undefined)).toBe('html');
    expect(normalizeType('', 'text')).toBe('text');
    expect(normalizeType(undefined, 'markdown')).toBe('markdown');
  });

  it('大小写不敏感并去除首尾引号', () => {
    expect(normalizeType('text')).toBe('text');
    expect(normalizeType("'text'")).toBe('text');
    expect(normalizeType('TEXTCARD')).toBe('textcard');
    expect(normalizeType('Markdown')).toBe('markdown');
    expect(normalizeType('md')).toBe('markdown');
    expect(normalizeType('mpnews')).toBe('html');
  });

  it('未知类型抛出 ValidationError', () => {
    expect(() => normalizeType('video')).toThrow(ValidationError);
  });
});

describe('parseAtList', () => {
  it('支持逗号 / 竖线 / 中文逗号分隔', () => {
    expect(parseAtList('user1,user2|user3，user4')).toEqual(['user1', 'user2', 'user3', 'user4']);
  });

  it('all / @all 归一化为 @all', () => {
    expect(parseAtList('all')).toEqual(['@all']);
    expect(parseAtList('@ALL')).toEqual(['@all']);
  });

  it('空值返回 undefined 并去重', () => {
    expect(parseAtList(undefined)).toBeUndefined();
    expect(parseAtList(' , ')).toBeUndefined();
    expect(parseAtList('u1,u1,u2')).toEqual(['u1', 'u2']);
  });
});

describe('parseNotifyRequest', () => {
  it('解析 title / info 与 type', () => {
    expect(parseNotifyRequest({ title: '标题', info: '内容', type: 'markdown' })).toEqual({
      title: '标题',
      info: '内容',
      type: 'markdown',
      toUser: undefined,
      at: undefined,
      channels: undefined,
    });
  });

  it('content 可作为 info 别名，toUser / at / channels 可覆盖', () => {
    const parsed = parseNotifyRequest({
      title: 't',
      content: 'body',
      toUser: 'user1',
      at: 'all',
      channels: 'wecom-app,dingtalk',
    });
    expect(parsed.info).toBe('body');
    expect(parsed.toUser).toBe('user1');
    expect(parsed.at).toEqual(['@all']);
    expect(parsed.channels).toEqual(['wecom-app', 'dingtalk']);
  });

  it('channels 支持单数参数与别名归一化（保留原值由 registry 处理）', () => {
    expect(parseNotifyRequest({ info: 'x', channel: 'WeCom' }).channels).toEqual(['wecom']);
  });

  it('title 与 info 同时为空时抛出错误', () => {
    expect(() => parseNotifyRequest({})).toThrow(ValidationError);
  });
});

describe('truncateBytes', () => {
  it('按 UTF-8 字节安全截断', () => {
    const truncated = truncateBytes('中'.repeat(1000), TEXT_CONTENT_MAX_BYTES);
    expect(Buffer.byteLength(truncated, 'utf8')).toBeLessThanOrEqual(TEXT_CONTENT_MAX_BYTES);
    expect(truncated).not.toContain('�');
    expect(truncateBytes('😀'.repeat(10), 7)).toBe('😀');
  });
});

describe('renderTemplate', () => {
  it('替换已知变量并保留未知变量', () => {
    const rendered = renderTemplate('[{{host}}] {{title}} {{unknown}}', {
      title: '报警',
      info: '正文',
      time: '2026-01-01 00:00:00',
      host: 'nas',
      type: 'text',
    });
    expect(rendered).toBe('[nas] 报警 {{unknown}}');
  });

  it('支持变量两侧空格', () => {
    expect(
      renderTemplate('{{ info }}', { title: '', info: 'x', time: '', host: '', type: 'text' }),
    ).toBe('x');
  });
});

describe('toPlainText / toMarkdown', () => {
  it('拼接标题与正文', () => {
    expect(toPlainText('标题', '正文')).toBe('标题\n\n正文');
    expect(toPlainText('', '正文')).toBe('正文');
    expect(toMarkdown('标题', '正文')).toBe('**标题**\n\n正文');
  });

  it('markdown 标题中的特殊字符会被转义', () => {
    expect(toMarkdown('a*b_c', 'x')).toBe('**a\\*b\\_c**\n\nx');
  });
});

describe('formatLocalTime', () => {
  it('输出 YYYY-MM-DD HH:mm:ss', () => {
    const formatted = formatLocalTime(new Date(2026, 0, 2, 3, 4, 5));
    expect(formatted).toBe('2026-01-02 03:04:05');
  });
});
