import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { ChannelsSettings, ChannelSettingsKey } from './channels';
import { CHANNEL_DEFINITIONS } from './channels';
import { ConfigError } from './errors';

/** 配置文件中的 channels 结构：null 表示显式禁用该渠道 */
export type StoredChannels = Partial<Record<ChannelSettingsKey, Record<string, unknown> | null>>;

export interface StoredConfig {
  template?: string;
  channels?: StoredChannels;
}

/** 从配置文件读取配置；文件不存在返回 undefined，格式错误抛出 ConfigError */
export function readConfigFile(path: string): StoredConfig | undefined {
  if (!existsSync(path)) return undefined;
  try {
    const raw = readFileSync(path, 'utf8');
    if (raw.trim() === '') return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      throw new Error('配置文件根节点必须是 JSON 对象');
    }
    const value = parsed as { template?: unknown; channels?: unknown };
    const config: StoredConfig = {};
    if (typeof value.template === 'string') config.template = value.template;
    if (typeof value.channels === 'object' && value.channels !== null) {
      config.channels = value.channels as StoredChannels;
    }
    return config;
  } catch (error) {
    throw new ConfigError(
      `读取配置文件 ${path} 失败：${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** 保存配置到文件（原子写入，权限 0600） */
export function saveConfigFile(
  path: string,
  snapshot: { template: string; channels: ChannelsSettings },
): void {
  const payload: StoredConfig = {
    template: snapshot.template,
    channels: snapshot.channels as unknown as StoredChannels,
  };
  try {
    mkdirSync(dirname(path), { recursive: true });
    const tempPath = `${path}.tmp`;
    writeFileSync(tempPath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
    renameSync(tempPath, path);
  } catch (error) {
    throw new ConfigError(
      `保存配置文件 ${path} 失败：${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * 把配置文件中的渠道配置合并到环境变量配置之上（文件优先，null 表示禁用）。
 */
export function mergeChannels(base: ChannelsSettings, stored: StoredChannels | undefined): ChannelsSettings {
  const merged: ChannelsSettings = { ...base };
  if (stored === undefined) return merged;
  for (const definition of CHANNEL_DEFINITIONS) {
    const storedValue = stored[definition.settingsKey];
    if (storedValue === null) {
      delete (merged as Record<string, unknown>)[definition.settingsKey];
      continue;
    }
    if (typeof storedValue !== 'object') continue;
    const existing = (merged[definition.settingsKey] ?? {}) as Record<string, unknown>;
    const next: Record<string, unknown> = { ...existing };
    for (const [key, value] of Object.entries(storedValue as Record<string, unknown>)) {
      if (value === undefined || value === null) continue;
      const normalized = typeof value === 'string' ? value.trim() : value;
      if (typeof normalized === 'string' && normalized === '') continue;
      next[key] = normalized;
    }
    (merged as Record<string, unknown>)[definition.settingsKey] = next;
  }
  return merged;
}
