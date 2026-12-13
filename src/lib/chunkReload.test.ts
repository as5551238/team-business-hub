/**
 * 页面文件加载失败时的自动恢复
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { isChunkLoadError, reloadForNewVersion } from './chunkReload';

describe('页面文件加载失败的自动恢复', () => {
  afterEach(() => { vi.restoreAllMocks(); sessionStorage.clear(); });

  it('认得出「按需加载的页面文件取不到」这类错误，其他错误不算', () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: https://example.com/assets/HelpPage-abc.js"))).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Loading chunk 123 failed'))).toBe(true);
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it('第一次遇到时重新加载页面；30 秒内再次遇到时不再自动加载', () => {
    const reload = vi.fn();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload } });
    expect(reloadForNewVersion(1000000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reloadForNewVersion(1000000 + 5000)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reloadForNewVersion(1000000 + 31000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
