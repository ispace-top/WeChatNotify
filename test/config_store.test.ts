import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { mergeChannels, readConfigFile, saveConfigFile } from '../src/config_store';
import { ConfigError } from '../src/errors';
import type { ChannelsSettings } from '../src/channels';

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wechat-notify-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
});

describe('readConfigFile', () => {
  it('文件不存在时返回 undefined', () => {
    expect(readConfigFile(join(tempDir(), 'missing.json'))).toBeUndefined();
  });

  it('读取合法配置', () => {
    const dir = tempDir();
    const path = join(dir, 'config.json');
    writeFileSync(path, JSON.stringify({ template: 'hi', channels: { bark: { key: 'k' } } }));
    expect(readConfigFile(path)).toEqual({ template: 'hi', channels: { bark: { key: 'k' } } });
  });

  it('非法 JSON 抛出 ConfigError', () => {
    const dir = tempDir();
    const path = join(dir, 'config.json');
    writeFileSync(path, '{invalid');
    expect(() => readConfigFile(path)).toThrow(ConfigError);
  });

  it('空文件视为未配置', () => {
    const dir = tempDir();
    const path = join(dir, 'config.json');
    writeFileSync(path, '   ');
    expect(readConfigFile(path)).toBeUndefined();
  });
});

describe('saveConfigFile', () => {
  it('保存后可读回，并自动创建目录', () => {
    const dir = tempDir();
    const path = join(dir, 'nested', 'config.json');
    const channels: ChannelsSettings = { wecomWebhook: { key: 'k' } };
    saveConfigFile(path, { template: '{{host}}', channels });
    expect(readConfigFile(path)).toEqual({ template: '{{host}}', channels });
  });

  it('保存的文件为格式化 JSON', () => {
    const dir = tempDir();
    const path = join(dir, 'config.json');
    saveConfigFile(path, { template: '', channels: { bark: { url: 'https://api.day.app', key: 'k' } } });
    const raw = readFileSync(path, 'utf8');
    expect(raw).toContain('"bark"');
    expect(raw.endsWith('\n')).toBe(true);
  });
});

describe('mergeChannels', () => {
  it('文件中的字段覆盖环境变量同名渠道', () => {
    const base: ChannelsSettings = { wecomWebhook: { key: 'env' }, telegram: { botToken: 't', chatId: 'c' } };
    const merged = mergeChannels(base, { wecomWebhook: { key: 'file' } });
    expect(merged.wecomWebhook).toEqual({ key: 'file' });
    expect(merged.telegram).toEqual({ botToken: 't', chatId: 'c' });
  });

  it('null 表示禁用渠道', () => {
    const merged = mergeChannels({ bark: { url: 'https://api.day.app', key: 'k' } }, { bark: null });
    expect(merged.bark).toBeUndefined();
  });

  it('忽略空字符串，空对象不报错', () => {
    const merged = mergeChannels({ wecomWebhook: { key: 'env' } }, { wecomWebhook: { key: '' } });
    expect(merged.wecomWebhook).toEqual({ key: 'env' });
    expect(mergeChannels({}, {})).toEqual({});
  });
});
