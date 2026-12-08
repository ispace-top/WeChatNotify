import { describe, expect, it } from 'vitest';
import { applyTemplate } from '../src/service';
import { createTestConfig } from './helpers';

describe('applyTemplate', () => {
  it('模板为空时返回原文', () => {
    expect(applyTemplate(createTestConfig(), { title: 't', info: 'i', type: 'text' })).toBe('i');
  });

  it('支持 title/info/host/type 变量', () => {
    const config = createTestConfig({ template: '[{{host}}] {{title}} ({{type}})：{{info}}' });
    expect(
      applyTemplate(config, { title: '磁盘告警', info: '温度过高', type: 'markdown' }),
    ).toBe('[nas-test] 磁盘告警 (markdown)：温度过高');
  });

  it('支持 {{time}} 变量（本地时间）', () => {
    const config = createTestConfig({ template: '{{time}}' });
    expect(applyTemplate(config, { title: '', info: '', type: 'text' })).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
    );
  });
});
