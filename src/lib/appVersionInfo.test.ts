import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { appVersionLabel, checkForUpdate, commitPart } from './appVersionInfo';

type Registration = { waiting: ServiceWorker | null; installing: ServiceWorker | null; update: () => Promise<void> };

function mockServiceWorker(reg: Registration | undefined | null, controller: object | null) {
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: reg === null ? undefined : { getRegistration: vi.fn(async () => (reg ? (reg as unknown as ServiceWorkerRegistration) : undefined)), controller },
  });
}
const worker = () => ({ postMessage: vi.fn() }) as unknown as ServiceWorker;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: undefined }); });

describe('版本号的显示（版本号与检查更新）', () => {
  it('只显示版本标记里提交号的那一段', () => {
    expect(commitPart('596b0753f-mxq9la5e')).toBe('596b0753f');
    expect(commitPart('07a7fa1de-mxq8kca6')).toBe('07a7fa1de');
    expect(commitPart('')).toBe('');
    expect(commitPart(undefined)).toBe('');
    // 测试环境下构建配置同样注入了版本标记：要么显示提交号，要么是没有标记时的 dev
    const label = appVersionLabel();
    expect(label === 'dev' || /^[0-9a-f]{7,12}$/.test(label)).toBe(true);
    expect(label).not.toContain('-');
  });
});

describe('检查更新', () => {
  it('浏览器不支持离线缓存脚本、或者没有注册过时，如实返回「暂时无法自动检查」', async () => {
    mockServiceWorker(null, null);
    expect(await checkForUpdate()).toBe('unavailable');
    mockServiceWorker(undefined, null);
    expect(await checkForUpdate()).toBe('unavailable');
  });

  it('没有新版本时返回「已是最新版本」', async () => {
    mockServiceWorker({ waiting: null, installing: null, update: async () => {} }, {});
    expect(await checkForUpdate()).toBe('latest');
  });

  it('有新版本、页面此前受离线缓存脚本控制：让它接管，页面随后自动刷新', async () => {
    const waiting = worker();
    mockServiceWorker({ waiting, installing: null, update: async () => {} }, {});
    expect(await checkForUpdate()).toBe('updating');
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });

  it('有新版本、但页面此前不受离线缓存脚本控制（第一次安装）：不会自动刷新，提示需要手动刷新', async () => {
    mockServiceWorker({ waiting: worker(), installing: null, update: async () => {} }, null);
    expect(await checkForUpdate()).toBe('reload');
  });

  it('新版本还在下载、等待一段时间后仍未装好：返回「正在下载」，不误报为最新', async () => {
    mockServiceWorker({ waiting: null, installing: worker(), update: async () => {} }, {});
    const pending = checkForUpdate();
    await vi.advanceTimersByTimeAsync(9000);
    expect(await pending).toBe('downloading');
  });

  it('检查过程出错时返回「暂时无法自动检查」，不抛出错误', async () => {
    mockServiceWorker({ waiting: null, installing: null, update: async () => { throw new Error('offline'); } }, {});
    expect(await checkForUpdate()).toBe('unavailable');
  });
});
