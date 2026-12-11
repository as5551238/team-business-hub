/**
 * 断网时顶部的网络横幅（DegradedBanner）
 * - 文字说明修改会先保存在本机、联网后自动同步
 * - 有「重试」和「关闭」两个按钮；重试后仍然连不上时给出提示
 * - 关闭后本次断网期间不再出现，网络恢复后再次断网时重新出现
 * - DegradedPage（服务完全不可用时的整页提示）保持不变
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { SupabaseClient } from '@supabase/supabase-js';

const mocks = vi.hoisted(() => ({ getSupabaseClient: vi.fn() }));
vi.mock('@/supabase/client', () => ({ getSupabaseClient: mocks.getSupabaseClient }));

import { DegradedBanner, DegradedPage, OFFLINE_BANNER_TEXT, OFFLINE_RETRY_FAILED_TEXT, RETRY_TIMEOUT_MS } from './DegradedMode';
import { isOfflineBannerDismissed, resetOfflineBanner } from '@/lib/offlineBanner';

/** 假的数据服务客户端：request 决定那一个很小的请求返回什么 */
function fakeClient(request: 'ok' | 'error' | 'reject' | 'hang'): SupabaseClient {
  const respond = () => {
    if (request === 'ok') return Promise.resolve({ error: null });
    if (request === 'error') return Promise.resolve({ error: { message: 'network' } });
    if (request === 'reject') return Promise.reject(new Error('Failed to fetch'));
    return new Promise<never>(() => {});
  };
  const client = { from: () => ({ select: () => ({ limit: respond }) }) };
  return client as unknown as SupabaseClient;
}

const reloadMock = vi.fn();
Object.defineProperty(window, 'location', {
  value: { ...window.location, reload: reloadMock },
  writable: true,
});

function setBrowserOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
}

function goOffline() { setBrowserOnline(false); fireEvent(window, new Event('offline')); }
function goOnline() { setBrowserOnline(true); fireEvent(window, new Event('online')); }

beforeEach(() => {
  mocks.getSupabaseClient.mockReset();
  mocks.getSupabaseClient.mockReturnValue(fakeClient('reject'));
  reloadMock.mockReset();
  resetOfflineBanner();
  setBrowserOnline(true);
  fireEvent(window, new Event('online'));
});
afterEach(() => { cleanup(); vi.useRealTimers(); resetOfflineBanner(); });

describe('断网横幅', () => {
  it('联网时不显示', () => {
    render(<DegradedBanner />);
    expect(screen.queryByTestId('degraded-banner')).toBeNull();
  });

  it('断网时显示新的说明，不再说“只读”，并且有「重试」和「关闭」两个按钮', () => {
    render(<DegradedBanner />);
    goOffline();
    expect(screen.getByTestId('degraded-banner-text').textContent).toBe(OFFLINE_BANNER_TEXT);
    expect(screen.getByTestId('degraded-banner-text').textContent).not.toContain('只读');
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '关闭' })).toBeTruthy();
  });

  it('打开页面时已经断网：直接显示横幅', () => {
    setBrowserOnline(false);
    render(<DegradedBanner />);
    expect(screen.getByTestId('degraded-banner')).toBeTruthy();
  });

  it('网络没有恢复时点「重试」：给出提示，横幅还在', async () => {
    render(<DegradedBanner />);
    goOffline();
    expect(screen.getByTestId('degraded-retry-hint').textContent).toBe('');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重试' })); });
    expect(screen.getByTestId('degraded-retry-hint').textContent).toBe(OFFLINE_RETRY_FAILED_TEXT);
    expect(screen.getByTestId('degraded-banner')).toBeTruthy();
    expect(reloadMock).not.toHaveBeenCalled();
  });

  it('请求返回错误（没有连上）时同样给出提示', async () => {
    mocks.getSupabaseClient.mockReturnValue(fakeClient('error'));
    render(<DegradedBanner />);
    goOffline();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重试' })); });
    expect(screen.getByTestId('degraded-retry-hint').textContent).toBe(OFFLINE_RETRY_FAILED_TEXT);
  });

  it('请求长时间没有返回：超过等待时间后给出提示，按钮恢复可以点击', async () => {
    vi.useFakeTimers();
    mocks.getSupabaseClient.mockReturnValue(fakeClient('hang'));
    render(<DegradedBanner />);
    goOffline();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重试' })); });
    expect(screen.getByTestId('degraded-retry-hint').textContent).toBe('');
    expect((screen.getByRole('button', { name: '重试' }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime(RETRY_TIMEOUT_MS); });
    expect(screen.getByTestId('degraded-retry-hint').textContent).toBe(OFFLINE_RETRY_FAILED_TEXT);
    expect((screen.getByRole('button', { name: '重试' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('没有配置数据服务时，按浏览器报告的联网状态判断；仍然断网就给出提示', async () => {
    mocks.getSupabaseClient.mockReturnValue(null);
    render(<DegradedBanner />);
    goOffline();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重试' })); });
    expect(screen.getByTestId('degraded-retry-hint').textContent).toBe(OFFLINE_RETRY_FAILED_TEXT);
  });

  it('重试成功：重新加载页面，并清除“已关闭”状态', async () => {
    mocks.getSupabaseClient.mockReturnValue(fakeClient('ok'));
    render(<DegradedBanner />);
    goOffline();
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    expect(isOfflineBannerDismissed()).toBe(true);
    // 关闭后没有入口可以重试，这里直接恢复状态后再重试
    act(() => resetOfflineBanner());
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重试' })); });
    expect(reloadMock).toHaveBeenCalledTimes(1);
    expect(isOfflineBannerDismissed()).toBe(false);
  });

  it('点「关闭」后横幅消失；仍然断网时不再出现', () => {
    render(<DegradedBanner />);
    goOffline();
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    expect(screen.queryByTestId('degraded-banner')).toBeNull();
    expect(isOfflineBannerDismissed()).toBe(true);
    // 仍然断网：浏览器再次报告断网，也不出现
    fireEvent(window, new Event('offline'));
    expect(screen.queryByTestId('degraded-banner')).toBeNull();
  });

  it('网络恢复后再次断网：横幅重新出现，上一次“重试失败”的提示不再带着', async () => {
    render(<DegradedBanner />);
    goOffline();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重试' })); });
    expect(screen.getByTestId('degraded-retry-hint').textContent).toBe(OFFLINE_RETRY_FAILED_TEXT);
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    goOnline();
    expect(screen.queryByTestId('degraded-banner')).toBeNull();
    goOffline();
    expect(screen.getByTestId('degraded-banner')).toBeTruthy();
    expect(screen.getByTestId('degraded-retry-hint').textContent).toBe('');
  });

  it('网络恢复时横幅消失', () => {
    render(<DegradedBanner />);
    goOffline();
    expect(screen.getByTestId('degraded-banner')).toBeTruthy();
    goOnline();
    expect(screen.queryByTestId('degraded-banner')).toBeNull();
  });

  it('关闭横幅后重新打开页面：如果已经联网，关闭状态会被清除，下次断网时横幅照常出现', () => {
    const first = render(<DegradedBanner />);
    goOffline();
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    expect(isOfflineBannerDismissed()).toBe(true);
    // 关闭横幅期间没有收到“网络恢复”（例如刷新了页面）：重新打开时已经联网
    setBrowserOnline(true);
    first.unmount();
    render(<DegradedBanner />);
    expect(isOfflineBannerDismissed()).toBe(false);
    goOffline();
    expect(screen.getByTestId('degraded-banner')).toBeTruthy();
  });

  it('关闭横幅后重新打开页面：如果仍然断网，横幅继续不出现', () => {
    const first = render(<DegradedBanner />);
    goOffline();
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    first.unmount();
    setBrowserOnline(false);
    render(<DegradedBanner />);
    expect(screen.queryByTestId('degraded-banner')).toBeNull();
  });
});

describe('服务完全不可用时的整页提示（保持不变）', () => {
  it('仍然显示「服务暂不可用」和「重新连接」按钮', () => {
    render(<DegradedPage />);
    expect(screen.getByText('服务暂不可用')).toBeTruthy();
    expect(screen.getByRole('button', { name: '重新连接' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '关闭' })).toBeNull();
  });
});
