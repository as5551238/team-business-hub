/**
 * swUpdate.ts 单元测试
 * 覆盖：版本读取 / 重载守卫 / 缓存清除 / 版本自愈 / 可见性触发 / 控制权变更重载
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// 注入测试版本号（模拟 vite define）
(globalThis as Record<string, unknown>).__APP_VERSION__ = 'test-abc123';

// 模拟 reload（jsdom 不实现）
const reloadMock = vi.fn();
Object.defineProperty(window, 'location', {
  value: { ...window.location, reload: reloadMock },
  writable: true,
});

import {
  getAppVersion,
  isWithinReloadGuard,
  clearAllCaches,
  checkVersionAndHeal,
  setupVisibilityUpdateCheck,
  setupControllerChangeReload,
  activateWaitingSW,
} from './swUpdate';

describe('swUpdate', () => {
  let cachesKeys: string[];
  let cacheDeleteMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    reloadMock.mockClear();
    cachesKeys = ['workbox-precache-v1', 'cdn-cache', 'supabase-api'];
    cacheDeleteMock = vi.fn(async (k: string) => {
      cachesKeys = cachesKeys.filter((x) => x !== k);
      return true;
    });
    (globalThis as Record<string, unknown>).caches = {
      keys: vi.fn(async () => [...cachesKeys]),
      delete: cacheDeleteMock,
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getAppVersion', () => {
    it('返回注入的版本号', () => {
      expect(getAppVersion()).toBe('test-abc123');
    });

    it('未注入时返回 dev', () => {
      const saved = (globalThis as Record<string, unknown>).__APP_VERSION__;
      delete (globalThis as Record<string, unknown>).__APP_VERSION__;
      expect(getAppVersion()).toBe('dev');
      (globalThis as Record<string, unknown>).__APP_VERSION__ = saved;
    });
  });

  describe('isWithinReloadGuard', () => {
    it('无记录时不在守卫窗口', () => {
      expect(isWithinReloadGuard()).toBe(false);
    });

    it('10s 内的记录在守卫窗口', () => {
      localStorage.setItem('tbh-sw-reload-guard', String(Date.now() - 5_000));
      expect(isWithinReloadGuard()).toBe(true);
    });

    it('超过 10s 的记录不在守卫窗口', () => {
      localStorage.setItem('tbh-sw-reload-guard', String(Date.now() - 15_000));
      expect(isWithinReloadGuard()).toBe(false);
    });
  });

  describe('clearAllCaches', () => {
    it('删除所有缓存并返回数量', async () => {
      const n = await clearAllCaches();
      expect(n).toBe(3);
      expect(cacheDeleteMock).toHaveBeenCalledTimes(3);
      expect(cachesKeys).toHaveLength(0);
    });
  });

  describe('checkVersionAndHeal', () => {
    it('首次访问（无存储版本）：清缓存并重载', async () => {
      const healed = await checkVersionAndHeal();
      expect(healed).toBe(true);
      expect(cacheDeleteMock).toHaveBeenCalledTimes(3);
      expect(reloadMock).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem('tbh-app-version')).toBe('test-abc123');
    });

    it('版本一致：不清缓存不重载', async () => {
      localStorage.setItem('tbh-app-version', 'test-abc123');
      const healed = await checkVersionAndHeal();
      expect(healed).toBe(false);
      expect(cacheDeleteMock).not.toHaveBeenCalled();
      expect(reloadMock).not.toHaveBeenCalled();
    });

    it('版本不一致：清缓存并重载', async () => {
      localStorage.setItem('tbh-app-version', 'old-version');
      const healed = await checkVersionAndHeal();
      expect(healed).toBe(true);
      expect(cacheDeleteMock).toHaveBeenCalledTimes(3);
      expect(reloadMock).toHaveBeenCalledTimes(1);
    });

    it('守卫窗口内版本不一致：清缓存但不再重载（防无限循环）', async () => {
      localStorage.setItem('tbh-app-version', 'old-version');
      localStorage.setItem('tbh-sw-reload-guard', String(Date.now()));
      const healed = await checkVersionAndHeal();
      expect(healed).toBe(false);
      expect(cacheDeleteMock).toHaveBeenCalledTimes(3);
      expect(reloadMock).not.toHaveBeenCalled();
      // 版本号仍被更新，下次不再重复清除
      expect(localStorage.getItem('tbh-app-version')).toBe('test-abc123');
    });
  });

  describe('setupVisibilityUpdateCheck', () => {
    it('页面可见时调用 registration.update', async () => {
      const updateMock = vi.fn();
      const addEventListenerSpy = vi.spyOn(document, 'addEventListener');
      (globalThis as Record<string, unknown>).navigator = {
        ...navigator,
        serviceWorker: {
          getRegistration: vi.fn(async () => ({ update: updateMock })),
        },
      };

      setupVisibilityUpdateCheck();
      expect(addEventListenerSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));

      // 模拟切回标签页
      const handler = addEventListenerSpy.mock.calls.find((c) => c[0] === 'visibilitychange')?.[1];
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      // addEventListener 的监听器可能是对象形式，这里只会是函数
      if (typeof handler === 'function') handler(new Event('visibilitychange'));

      // 等待 getRegistration Promise 解析
      await new Promise((r) => setTimeout(r, 0));
      expect(updateMock).toHaveBeenCalled();
    });
  });

  describe('setupControllerChangeReload', () => {
    it('已有控制器时 controllerchange 触发重载', () => {
      const listeners: EventListener[] = [];
      (globalThis as Record<string, unknown>).navigator = {
        ...navigator,
        serviceWorker: {
          controller: { scriptURL: '/sw-hooks.js' },
          addEventListener: vi.fn((_t: string, fn: EventListener) => listeners.push(fn)),
          removeEventListener: vi.fn(),
        },
      };

      setupControllerChangeReload();
      expect(listeners).toHaveLength(1);

      listeners[0](new Event('controllerchange'));
      expect(reloadMock).toHaveBeenCalledTimes(1);
    });

    it('首次安装（无控制器）时 controllerchange 不重载', () => {
      const listeners: EventListener[] = [];
      (globalThis as Record<string, unknown>).navigator = {
        ...navigator,
        serviceWorker: {
          controller: null,
          addEventListener: vi.fn((_t: string, fn: EventListener) => listeners.push(fn)),
          removeEventListener: vi.fn(),
        },
      };

      setupControllerChangeReload();
      listeners[0](new Event('controllerchange'));
      expect(reloadMock).not.toHaveBeenCalled();
    });

    it('守卫窗口内不重载', () => {
      localStorage.setItem('tbh-sw-reload-guard', String(Date.now()));
      const listeners: EventListener[] = [];
      (globalThis as Record<string, unknown>).navigator = {
        ...navigator,
        serviceWorker: {
          controller: { scriptURL: '/sw-hooks.js' },
          addEventListener: vi.fn((_t: string, fn: EventListener) => listeners.push(fn)),
          removeEventListener: vi.fn(),
        },
      };

      setupControllerChangeReload();
      listeners[0](new Event('controllerchange'));
      expect(reloadMock).not.toHaveBeenCalled();
    });
  });

  describe('activateWaitingSW', () => {
    it('有 waiting SW 时发送 SKIP_WAITING', () => {
      const postMessageMock = vi.fn();
      (globalThis as Record<string, unknown>).navigator = {
        ...navigator,
        serviceWorker: {
          getRegistration: vi.fn(async () => ({ waiting: { postMessage: postMessageMock } })),
        },
      };

      activateWaitingSW();
      return new Promise((r) => setTimeout(r, 0)).then(() => {
        expect(postMessageMock).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
      });
    });

    it('无 waiting SW 时不发送', () => {
      const postMessageMock = vi.fn();
      (globalThis as Record<string, unknown>).navigator = {
        ...navigator,
        serviceWorker: {
          getRegistration: vi.fn(async () => ({ waiting: null })),
        },
      };

      activateWaitingSW();
      return new Promise((r) => setTimeout(r, 0)).then(() => {
        expect(postMessageMock).not.toHaveBeenCalled();
      });
    });
  });
});
