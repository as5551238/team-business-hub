import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// jsdom 无 matchMedia — 先 stub 再 import 被测模块
const matchMediaStub = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
Object.defineProperty(window, 'matchMedia', { writable: true, configurable: true, value: matchMediaStub });

import {
  detectInstallPlatform, isStandaloneMode, initPWAInstallCapture,
  markInstallDismissed, clearInstallDismissed, isInCooldown, cooldownRemainingMs,
  getInstallGuide, promptInstall, hasDeferredPrompt, getPWAInstallState,
  trackInstallFunnel, getInstallFunnel, clearInstallFunnel,
} from './pwaInstall';

const DISMISS_KEY = 'tbh-pwa-install-dismissed-at';
const FUNNEL_KEY = 'tbh-install-funnel';

function setUA(ua: string) {
  Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
}

describe('pwaInstall — 平台检测', () => {
  afterEach(() => {
    setUA('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36');
  });

  it('检测微信内嵌 webview', () => {
    setUA('Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 MicroMessenger/8.0.42');
    expect(detectInstallPlatform()).toBe('wechat');
  });

  it('检测 iOS Safari（iPhone）', () => {
    setUA('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1');
    expect(detectInstallPlatform()).toBe('ios');
  });

  it('检测 iPadOS Safari（Macintosh + 触点）', () => {
    setUA('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/604.1');
    Object.defineProperty(window.navigator, 'platform', { value: 'MacIntel', configurable: true });
    Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 5, configurable: true });
    expect(detectInstallPlatform()).toBe('ios');
    Object.defineProperty(window.navigator, 'platform', { value: '', configurable: true });
    Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true });
  });

  it('检测鸿蒙浏览器', () => {
    setUA('Mozilla/5.0 (Phone; OpenHarmony 5.0) AppleWebKit/537.36 HarmonyBrowser');
    expect(detectInstallPlatform()).toBe('harmony');
  });

  it('检测安卓 Chrome', () => {
    setUA('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36');
    expect(detectInstallPlatform()).toBe('android');
  });

  it('桌面浏览器归类为 desktop', () => {
    setUA('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36');
    expect(detectInstallPlatform()).toBe('desktop');
  });
});

describe('pwaInstall — standalone 检测', () => {
  it('display-mode: standalone 时判定已安装', () => {
    matchMediaStub.mockImplementation((q: string) => ({
      matches: q.includes('standalone'),
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
    expect(isStandaloneMode()).toBe(true);
    matchMediaStub.mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  });

  it('普通浏览器 tab 中未安装', () => {
    expect(isStandaloneMode()).toBe(false);
  });
});

describe('pwaInstall — dismiss 冷却（7 天）', () => {
  beforeEach(() => { localStorage.clear(); });

  it('默认不在冷却期', () => {
    expect(isInCooldown()).toBe(false);
    expect(cooldownRemainingMs()).toBe(0);
  });

  it('markInstallDismissed 后进入冷却', () => {
    markInstallDismissed();
    expect(isInCooldown()).toBe(true);
    expect(cooldownRemainingMs()).toBeGreaterThan(6 * 24 * 3600 * 1000);
  });

  it('clearInstallDismissed 解除冷却', () => {
    markInstallDismissed();
    clearInstallDismissed();
    expect(isInCooldown()).toBe(false);
  });

  it('7 天前的 dismiss 记录视为过期', () => {
    localStorage.setItem(DISMISS_KEY, String(Date.now() - 8 * 24 * 3600 * 1000));
    expect(isInCooldown()).toBe(false);
  });
});

describe('pwaInstall — 分平台引导文案', () => {
  it('微信：引导「在浏览器打开」', () => {
    const g = getInstallGuide('wechat');
    expect(g.title).toContain('浏览器');
    expect(g.steps.some(s => s.includes('···'))).toBe(true);
  });

  it('iOS：Safari 分享→添加到主屏幕', () => {
    const g = getInstallGuide('ios');
    expect(g.title).toContain('主屏幕');
    expect(g.steps.join(' ')).toContain('Safari');
  });

  it('鸿蒙：添加到桌面', () => {
    const g = getInstallGuide('harmony');
    expect(g.title).toContain('桌面');
  });

  it('安卓：直接安装', () => {
    const g = getInstallGuide('android');
    expect(g.steps.join(' ')).toContain('立即安装');
  });
});

describe('pwaInstall — promptInstall 降级路径', () => {
  beforeEach(() => { localStorage.clear(); });

  it('无 beforeinstallprompt 事件时返回 unsupported', async () => {
    const outcome = await promptInstall();
    expect(outcome).toBe('unsupported');
    expect(hasDeferredPrompt()).toBe(false);
  });

  it('standalone 模式下返回 standalone 不再弹窗', async () => {
    matchMediaStub.mockImplementation((q: string) => ({
      matches: q.includes('standalone'),
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
    const outcome = await promptInstall();
    expect(outcome).toBe('standalone');
    matchMediaStub.mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  });
});

describe('pwaInstall — initPWAInstallCapture 事件捕获', () => {
  it('注册 beforeinstallprompt/appinstalled 监听（幂等）', () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    initPWAInstallCapture();
    initPWAInstallCapture();
    expect(addSpy).toHaveBeenCalledWith('beforeinstallprompt', expect.any(Function));
    expect(addSpy).toHaveBeenCalledWith('appinstalled', expect.any(Function));
    addSpy.mockRestore();
  });
});

describe('pwaInstall — getPWAInstallState 汇总', () => {
  beforeEach(() => { localStorage.clear(); });

  it('普通桌面浏览器+无事件：不可自动弹', () => {
    const s = getPWAInstallState();
    expect(s.platform).toBeTruthy();
    expect(s.canAutoPrompt).toBe(false);
  });
});

describe('pwaInstall — 安装转化漏斗埋点', () => {
  beforeEach(() => { localStorage.clear(); });

  it('记录漏斗事件并携带平台与时间戳', () => {
    trackInstallFunnel('banner_exposure', { canDirectInstall: false });
    const events = getInstallFunnel();
    expect(events).toHaveLength(1);
    expect(events[0].stage).toBe('banner_exposure');
    expect(events[0].ts).toBeGreaterThan(0);
    expect(events[0].platform).toBeTruthy(); // 与 detectInstallPlatform 同源
    expect((events[0].extra as any)?.canDirectInstall).toBe(false);
  });

  it('完整漏斗链路：曝光→点击→完成 顺序写入', () => {
    trackInstallFunnel('banner_exposure');
    trackInstallFunnel('banner_click');
    trackInstallFunnel('install_complete');
    const events = getInstallFunnel();
    expect(events.map(e => e.stage)).toEqual(['banner_exposure', 'banner_click', 'install_complete']);
    expect(events[2].ts).toBeGreaterThanOrEqual(events[1].ts);
  });

  it('环形缓冲：超 100 条仅保留最新 100 条', () => {
    for (let i = 0; i < 130; i++) trackInstallFunnel('banner_exposure');
    const events = getInstallFunnel();
    expect(events).toHaveLength(100);
  });

  it('clearInstallFunnel 清空漏斗', () => {
    trackInstallFunnel('banner_exposure');
    clearInstallFunnel();
    expect(getInstallFunnel()).toEqual([]);
  });

  it('存储异常时静默不抛错', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('quota'); });
    expect(() => trackInstallFunnel('banner_click')).not.toThrow();
    expect(() => getInstallFunnel()).not.toThrow();
    spy.mockRestore();
  });

  it('appinstalled 事件自动写入 install_complete 埋点', () => {
    initPWAInstallCapture();
    window.dispatchEvent(new Event('appinstalled'));
    const events = getInstallFunnel();
    expect(events.some(e => e.stage === 'install_complete')).toBe(true);
  });
});
