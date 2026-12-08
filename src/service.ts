import type { AppConfig } from './config';
import { formatLocalTime, renderTemplate, type NotifyType } from './messages';

export interface TemplateInput {
  title: string;
  info: string;
  type: NotifyType;
}

/**
 * 应用消息模板（作用于正文）。
 *
 * 模板为空时原样返回正文；可用变量：{{title}} {{info}} {{time}} {{host}} {{type}}。
 */
export function applyTemplate(config: AppConfig, input: TemplateInput): string {
  if (config.template.trim() === '') return input.info;
  return renderTemplate(config.template, {
    title: input.title,
    info: input.info,
    time: formatLocalTime(),
    host: config.hostname,
    type: input.type,
  });
}
