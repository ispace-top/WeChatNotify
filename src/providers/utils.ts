import axios, { type AxiosResponse } from 'axios';
import { ChannelError } from '../errors';
import type { HttpInstance } from './types';

/**
 * 统一执行 HTTP 请求并把异常转换为 ChannelError。
 *
 * 网络错误 / 超时 / 5xx / 429 会被标记为可重试，业务错误（4xx、平台错误码）不重试。
 */
export async function callHttp<T>(
  channel: string,
  request: () => Promise<AxiosResponse<T>>,
): Promise<T> {
  try {
    const response = await request();
    return response.data;
  } catch (error) {
    if (error instanceof ChannelError) throw error;
    if (axios.isAxiosError(error)) {
      const status = error.response?.status;
      const retriable = status === undefined || status === 429 || status >= 500;
      const detail =
        status === undefined
          ? error.message
          : `HTTP ${status} ${summarize(error.response?.data)}`.trim();
      throw new ChannelError(channel, `请求失败：${detail}`, { retriable });
    }
    throw new ChannelError(
      channel,
      `请求失败：${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function summarize(data: unknown): string {
  if (data === undefined || data === null) return '';
  if (typeof data === 'string') return data.slice(0, 200);
  try {
    return JSON.stringify(data).slice(0, 200);
  } catch {
    return String(data).slice(0, 200);
  }
}

/** 创建共享的 axios 实例（可注入 baseURL / 超时等） */
export function createHttpClient(options: { timeoutMs: number; headers?: Record<string, string> }): HttpInstance {
  return axios.create({
    timeout: options.timeoutMs,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
}
