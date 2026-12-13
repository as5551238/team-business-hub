/**
 * 按需加载页面或组件（代替直接使用 react 的 lazy）
 *
 * 页面文件取不到时（通常是应用发布了新版本，旧页面还在找旧文件）：
 * - 可以自动重新加载时：保持等待，直到页面重新加载，期间不显示报错；
 * - 自动加载的次数已经用完时：给出一句清楚的说明，由页面上的出错提示引导用户手动刷新。
 *
 * 安排重新加载之后，如果页面一直没有重新加载（例如用户正在编辑，在浏览器「离开页面」的提示里选择了留下），
 * 等一小会儿之后改为显示那句说明，不停在「加载中」。
 */
import { lazy, type ComponentType } from 'react';
import { CHUNK_MISSING_TEXT, isChunkLoadError, reloadForNewVersion } from './chunkReload';

/** 安排重新加载之后最多等多久 */
const RELOAD_WAIT_MS = 5000;

function waitForReload<T>(): Promise<{ default: T }> {
  return new Promise((_, reject) => { window.setTimeout(() => reject(new Error(CHUNK_MISSING_TEXT)), RELOAD_WAIT_MS); });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 与 react 的 lazy 相同：组件的参数类型由调用方给出，这里不加限定
export function lazyLoad<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      return await load();
    } catch (error) {
      if (!isChunkLoadError(error)) throw error;
      // 可以自动重新加载：页面马上会重新加载，一直等到那时，不把错误交给界面
      if (reloadForNewVersion()) return waitForReload<T>();
      // 自动加载的次数已经用完：给出一句清楚的说明，由页面上的出错提示引导用户手动刷新
      throw new Error(CHUNK_MISSING_TEXT);
    }
  });
}
