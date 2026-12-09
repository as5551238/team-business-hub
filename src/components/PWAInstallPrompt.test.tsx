/**
 * 「添加到主屏幕」提示的出现时机（组件层面的验证，规则本身见 pwaPromptTiming.test.ts）
 *
 * 用本地存储里留下的打开次数和本次打开的信息，模拟「第一次使用」和「第二次打开应用」。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { APP_SESSION_KEY, APP_VISITS_KEY, INSTALL_PROMPT_DELAY_MS } from '@/lib/pwaPromptTiming';

// jsdom 没有 matchMedia：是否已安装的检测会用到，这里替换成空实现
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

import { PWAInstallPrompt } from './PWAInstallPrompt';

/** 模拟打开应用：previousVisits 是以前打开过的次数 */
function openApp(previousVisits: number) {
  localStorage.clear();
  sessionStorage.clear();
  if (previousVisits > 0) localStorage.setItem(APP_VISITS_KEY, String(previousVisits));
  sessionStorage.removeItem(APP_SESSION_KEY);
}

function passTime(ms: number) {
  act(() => { vi.advanceTimersByTime(ms); });
}

const banner = () => screen.queryByLabelText('关闭安装提示');

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); sessionStorage.clear(); });

describe('PWAInstallPrompt：什么时候自动出现', () => {
  it('第一次使用：进入应用很久以后也不出现', () => {
    openApp(0);
    render(<PWAInstallPrompt />);
    passTime(INSTALL_PROMPT_DELAY_MS + 60_000);
    expect(banner()).toBeNull();
  });

  it('第二次打开应用：进入应用不满 30 秒时不出现', () => {
    openApp(1);
    render(<PWAInstallPrompt />);
    passTime(INSTALL_PROMPT_DELAY_MS - 1000);
    expect(banner()).toBeNull();
  });

  it('第二次打开应用：进入应用满 30 秒后出现', () => {
    openApp(1);
    render(<PWAInstallPrompt />);
    passTime(INSTALL_PROMPT_DELAY_MS - 1);
    expect(banner()).toBeNull();
    passTime(2);
    expect(banner()).not.toBeNull();
  });

  it('进入应用已经超过 30 秒后才挂载（例如切换了界面）：不需要再等 30 秒', () => {
    openApp(1);
    const first = render(<PWAInstallPrompt />);
    first.unmount();
    passTime(INSTALL_PROMPT_DELAY_MS + 5000);
    render(<PWAInstallPrompt />);
    passTime(1600);
    expect(banner()).not.toBeNull();
  });

  it('点过「暂不需要」后的 7 天内不自动出现', () => {
    openApp(1);
    localStorage.setItem('tbh-pwa-install-dismissed-at', String(Date.now()));
    render(<PWAInstallPrompt />);
    passTime(INSTALL_PROMPT_DELAY_MS + 60_000);
    expect(banner()).toBeNull();
  });
});
