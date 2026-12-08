/**
 * 通知渠道元数据与配置结构。
 *
 * 单独放一个模块，避免 config / config_store / providers 之间出现运行时循环依赖。
 */

export interface WeComAppSettings {
  corpId: string;
  corpSecret: string;
  agentId: string;
  toUser: string;
  author: string;
  url: string;
  thumbId?: string;
}

export interface WeComWebhookSettings {
  key: string;
}

export interface DingTalkSettings {
  webhookUrl: string;
  secret?: string;
}

export interface FeishuSettings {
  webhookUrl: string;
  secret?: string;
}

export interface TelegramSettings {
  botToken: string;
  chatId: string;
}

export interface BarkSettings {
  url: string;
  key: string;
  group?: string;
}

export interface PushDeerSettings {
  url: string;
  key: string;
}

export interface ServerChanSettings {
  key: string;
  url: string;
}

/** 所有通知渠道配置（存在即启用） */
export interface ChannelsSettings {
  wecomApp?: WeComAppSettings;
  wecomWebhook?: WeComWebhookSettings;
  dingtalk?: DingTalkSettings;
  feishu?: FeishuSettings;
  telegram?: TelegramSettings;
  bark?: BarkSettings;
  pushdeer?: PushDeerSettings;
  serverchan?: ServerChanSettings;
}

export type ChannelSettingsKey = keyof ChannelsSettings;

export interface ChannelDefinition {
  /** 对外渠道标识（API 参数 channels 使用） */
  name: string;
  /** ChannelsSettings 中的字段名 */
  settingsKey: ChannelSettingsKey;
  label: string;
  /** 必填字段 */
  requiredFields: string[];
  /** 额外别名，便于用户填写 */
  aliases: string[];
}

export const CHANNEL_DEFINITIONS: ChannelDefinition[] = [
  {
    name: 'wecom-app',
    settingsKey: 'wecomApp',
    label: '企业微信应用消息',
    requiredFields: ['corpId', 'corpSecret', 'agentId'],
    aliases: ['wecom', 'wecomapp', 'wechat', 'wxwork'],
  },
  {
    name: 'wecom-webhook',
    settingsKey: 'wecomWebhook',
    label: '企业微信群机器人',
    requiredFields: ['key'],
    aliases: ['wecomwebhook', 'wecom-bot', 'groupbot', 'wecombot'],
  },
  {
    name: 'dingtalk',
    settingsKey: 'dingtalk',
    label: '钉钉群机器人',
    requiredFields: ['webhookUrl'],
    aliases: ['dingding'],
  },
  {
    name: 'feishu',
    settingsKey: 'feishu',
    label: '飞书群机器人',
    requiredFields: ['webhookUrl'],
    aliases: ['lark'],
  },
  {
    name: 'telegram',
    settingsKey: 'telegram',
    label: 'Telegram Bot',
    requiredFields: ['botToken', 'chatId'],
    aliases: ['tg'],
  },
  {
    name: 'bark',
    settingsKey: 'bark',
    label: 'Bark（iOS）',
    requiredFields: ['key'],
    aliases: [],
  },
  {
    name: 'pushdeer',
    settingsKey: 'pushdeer',
    label: 'PushDeer',
    requiredFields: ['key'],
    aliases: [],
  },
  {
    name: 'serverchan',
    settingsKey: 'serverchan',
    label: 'Server酱',
    requiredFields: ['key'],
    aliases: ['server-chan', 'sc'],
  },
];

export function findChannelDefinition(settingsKey: ChannelSettingsKey): ChannelDefinition | undefined {
  return CHANNEL_DEFINITIONS.find((definition) => definition.settingsKey === settingsKey);
}

/** 归一化渠道别名，例如 wecom → wecom-app */
export function normalizeChannelName(raw: string): string | undefined {
  const value = raw.trim().toLowerCase();
  if (value === '') return undefined;
  for (const definition of CHANNEL_DEFINITIONS) {
    if (definition.name === value || definition.aliases.includes(value)) return definition.name;
  }
  return undefined;
}

/** 校验渠道配置是否完整，返回错误列表（空数组表示通过） */
export function collectChannelErrors(channels: ChannelsSettings): string[] {
  const errors: string[] = [];
  for (const definition of CHANNEL_DEFINITIONS) {
    const settings = channels[definition.settingsKey] as Record<string, unknown> | undefined;
    if (settings === undefined) continue;
    const missing = definition.requiredFields.filter((field) => {
      const value = settings[field];
      return typeof value !== 'string' || value.trim() === '';
    });
    if (missing.length > 0) {
      errors.push(`渠道 ${definition.name}（${definition.label}）缺少字段：${missing.join('、')}`);
    }
  }
  return errors;
}

/** 返回已启用渠道的名称列表（顺序与 CHANNEL_DEFINITIONS 一致） */
export function enabledChannelNames(channels: ChannelsSettings): string[] {
  return CHANNEL_DEFINITIONS.filter((definition) => channels[definition.settingsKey] !== undefined).map(
    (definition) => definition.name,
  );
}

/** 各渠道可选字段的默认值 */
const CHANNEL_DEFAULTS: Record<ChannelSettingsKey, Record<string, string>> = {
  wecomApp: { toUser: '@all', author: 'NAS 通知', url: 'https://work.weixin.qq.com/' },
  wecomWebhook: {},
  dingtalk: {},
  feishu: {},
  telegram: {},
  bark: { url: 'https://api.day.app' },
  pushdeer: { url: 'https://api2.pushdeer.com' },
  serverchan: { url: 'https://sctapi.ftqq.com' },
};

/** 为已启用渠道补齐可选字段默认值（返回新对象，不修改入参） */
export function applyChannelDefaults(channels: ChannelsSettings): ChannelsSettings {
  const result: ChannelsSettings = {};
  for (const definition of CHANNEL_DEFINITIONS) {
    const settings = channels[definition.settingsKey] as Record<string, unknown> | undefined;
    if (settings === undefined) continue;
    const next: Record<string, unknown> = { ...settings };
    for (const [key, value] of Object.entries(CHANNEL_DEFAULTS[definition.settingsKey])) {
      const current = next[key];
      if (typeof current !== 'string' || current.trim() === '') next[key] = value;
    }
    (result as Record<string, unknown>)[definition.settingsKey] = next;
  }
  return result;
}

/** 从渠道名称查找对应的配置对象 */
export function channelSettings(
  channels: ChannelsSettings,
  name: string,
): { definition: ChannelDefinition; settings: Record<string, unknown> } | undefined {
  const definition = CHANNEL_DEFINITIONS.find((item) => item.name === name);
  if (definition === undefined) return undefined;
  const settings = channels[definition.settingsKey] as Record<string, unknown> | undefined;
  if (settings === undefined) return undefined;
  return { definition, settings };
}
