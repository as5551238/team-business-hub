/**
 * 页面文件加载失败的自动恢复：按需加载的页面取不到文件时，自动重新加载或给出清楚的说明
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { Component, Suspense, type ReactNode } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() { return this.state.error ? <div>出错提示：{this.state.error.message}</div> : this.props.children; }
}

type Modules = typeof import('./chunkReload') & Pick<typeof import('./lazyLoad'), 'lazyLoad'>;

/**
 * 取一份新的模块，相当于「页面重新加载了一次」：重新加载的次数记录还在本机存储里，
 * 但「这个页面已经安排过重新加载」的标记回到了没有。
 */
async function reloaded(): Promise<Modules> {
  vi.resetModules();
  return { ...(await import('./chunkReload')), ...(await import('./lazyLoad')) };
}

const CHUNK_ERROR = () => new TypeError('Failed to fetch dynamically imported module: x');

describe('页面文件加载失败的自动恢复', () => {
  let reload: ReturnType<typeof vi.fn>;
  const originalLocation = window.location;
  beforeEach(() => {
    sessionStorage.clear(); localStorage.clear();
    reload = vi.fn();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload } });
    // 出错边界接住错误时 React 会在控制台打印，测试里不需要
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
    vi.restoreAllMocks();
  });

  it('认得出「按需加载的页面文件取不到」这类错误，其他错误不算', async () => {
    const { isChunkLoadError, isChunkMissing, CHUNK_MISSING_TEXT } = await reloaded();
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://example.com/assets/HelpPage-abc.js'))).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('error loading dynamically imported module: x'))).toBe(true);
    expect(isChunkLoadError(new Error('Loading chunk 123 failed'))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/x.css'))).toBe(true);
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkMissing(CHUNK_ERROR())).toBe(true);
    expect(isChunkMissing(new Error(CHUNK_MISSING_TEXT))).toBe(true);
    expect(isChunkMissing(new Error('别的错误'))).toBe(false);
  });

  it('10 分钟内最多自动重新加载 2 次，两次之间至少间隔 30 秒；过了 10 分钟重新计算', async () => {
    const start = 1000000000;
    // 每一步都是一个新的页面
    expect((await reloaded()).reloadForNewVersion(start)).toBe(true);
    expect((await reloaded()).reloadForNewVersion(start + 5000)).toBe(false);
    expect((await reloaded()).reloadForNewVersion(start + 31000)).toBe(true);
    expect((await reloaded()).reloadForNewVersion(start + 120000)).toBe(false);
    expect((await reloaded()).reloadForNewVersion(start + 120000 + 10 * 60 * 1000 + 1000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(3);
  });

  it('同一个页面里只安排一次重新加载：之后再有文件取不到，等着重新加载即可', async () => {
    const { reloadForNewVersion, isReloadRequested } = await reloaded();
    expect(isReloadRequested()).toBe(false);
    expect(reloadForNewVersion(1000000000)).toBe(true);
    expect(reloadForNewVersion(1000000000 + 31000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(isReloadRequested()).toBe(true);
  });

  it('会话存储和本地存储都不可用时，照常可以安排重新加载，不报错', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect((await reloaded()).reloadForNewVersion()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('浏览器没有执行重新加载时，这次不算数：界面改为提示手动刷新，之后还能再安排', async () => {
    reload.mockImplementation(() => { throw new Error('not allowed'); });
    const { reloadForNewVersion } = await reloaded();
    expect(reloadForNewVersion(1000000000)).toBe(false);
    expect(JSON.parse(localStorage.getItem('tbh-chunk-reload-history') || '[]')).toEqual([]);
    reload.mockImplementation(() => {});
    expect(reloadForNewVersion(1000000000 + 1000)).toBe(true);
  });

  it('监听构建工具的加载失败事件：安排重新加载，但不阻止默认处理（错误要照常交给发起加载的一方）', async () => {
    const { setupChunkReloadGuard } = await reloaded();
    const stop = setupChunkReloadGuard();
    const event = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(event);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(false);
    stop();
    // 取消监听之后不再处理
    window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('没有被处理的「文件取不到」错误：可以自动加载时不再当作错误报出来；不能自动加载时照常报出', async () => {
    const { setupChunkReloadGuard } = await reloaded();
    const stop = setupChunkReloadGuard();
    const fire = (reason: unknown) => {
      // jsdom 没有这个事件类型：用一个普通的事件对象带上需要的内容
      const event = new Event('unhandledrejection', { cancelable: true });
      Object.defineProperty(event, 'reason', { value: reason });
      window.dispatchEvent(event as PromiseRejectionEvent);
      return event.defaultPrevented;
    };
    expect(fire(CHUNK_ERROR())).toBe(true);
    expect(fire(new Error('别的错误'))).toBe(false);
    expect(fire(CHUNK_ERROR())).toBe(true); // 这个页面已经安排过重新加载：继续等着，不当作错误
    expect(reload).toHaveBeenCalledTimes(1);
    stop();

    // 自动加载的次数已经用完：不再拦下这个错误，由按需加载的一方给出清楚的说明
    const again = await reloaded();
    localStorage.setItem('tbh-chunk-reload-history', JSON.stringify([Date.now() - 60000, Date.now() - 31000]));
    const stopSecond = again.setupChunkReloadGuard();
    expect(fire(CHUNK_ERROR())).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    stopSecond();
  });

  it('按需加载的页面取不到文件：自动重新加载一次，期间不显示报错', async () => {
    const { lazyLoad } = await reloaded();
    const Page = lazyLoad(() => Promise.reject(CHUNK_ERROR()));
    render(<Boundary><Suspense fallback={<div>加载中</div>}><Page /></Suspense></Boundary>);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(screen.getByText('加载中')).toBeTruthy();
    expect(screen.queryByText(/出错提示/)).toBeNull();
  });

  it('同时有两个按需加载的页面取不到文件：也只重新加载一次，都不显示报错', async () => {
    const { lazyLoad } = await reloaded();
    const PageA = lazyLoad(() => Promise.reject(CHUNK_ERROR()));
    const PageB = lazyLoad(() => Promise.reject(new Error('Unable to preload CSS for /assets/x.css')));
    render(<Boundary><Suspense fallback={<div>加载中</div>}><PageA /><PageB /></Suspense></Boundary>);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(screen.queryByText(/出错提示/)).toBeNull();
  });

  it('安排重新加载后页面一直没有重新加载（例如用户选择留在页面上）：过一会儿改为显示清楚的说明', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { lazyLoad } = await reloaded();
      const Page = lazyLoad(() => Promise.reject(CHUNK_ERROR()));
      render(<Boundary><Suspense fallback={<div>加载中</div>}><Page /></Suspense></Boundary>);
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(screen.getByText('加载中')).toBeTruthy();
      expect(reload).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(4500); });
      expect(screen.getByText('出错提示：应用刚刚更新过，这个页面的文件需要重新加载。请刷新页面。')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('自动加载的次数用完：显示清楚的说明，不再重新加载', async () => {
    localStorage.setItem('tbh-chunk-reload-history', JSON.stringify([Date.now() - 60000, Date.now() - 31000]));
    const { lazyLoad } = await reloaded();
    const Page = lazyLoad(() => Promise.reject(CHUNK_ERROR()));
    render(<Boundary><Suspense fallback={<div>加载中</div>}><Page /></Suspense></Boundary>);
    await screen.findByText('出错提示：应用刚刚更新过，这个页面的文件需要重新加载。请刷新页面。');
    expect(reload).not.toHaveBeenCalled();
  });

  it('上一次自动加载就在 30 秒之内：不再自动加载，显示清楚的说明', async () => {
    localStorage.setItem('tbh-chunk-reload-history', JSON.stringify([Date.now() - 5000]));
    const { lazyLoad } = await reloaded();
    const Page = lazyLoad(() => Promise.reject(CHUNK_ERROR()));
    render(<Boundary><Suspense fallback={<div>加载中</div>}><Page /></Suspense></Boundary>);
    await screen.findByText(/应用刚刚更新过/);
    expect(reload).not.toHaveBeenCalled();
  });

  it('按需加载时遇到其他错误照常抛出，不会触发重新加载', async () => {
    const { lazyLoad } = await reloaded();
    const Page = lazyLoad(() => Promise.reject(new Error('别的错误')));
    render(<Boundary><Suspense fallback={<div>加载中</div>}><Page /></Suspense></Boundary>);
    await screen.findByText('出错提示：别的错误');
    expect(reload).not.toHaveBeenCalled();
  });
});
