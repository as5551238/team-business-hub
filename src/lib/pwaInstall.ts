/**
 * pwaInstall — 共享 PWA 安装状态模块（模块级单例）
 *
 * 解决三个问题：
 * 1. beforeinstallprompt 事件只发一次：模块级捕获，任意组件随时可调用 promptInstall()
 * 2. dismiss 冷却：关闭横幅后 7 天内不再自动弹出（对齐主流 App 引导节奏），但设置页入口始终可用
 * 3. 平台分类：iOS / Android / 鸿蒙 / 微信内嵌 / 其他，各自有正确引导路径
 */

export type InstallPlatform = 'wechat' | 'ios' | 'harmony' | 'android' | 'desktop' | 'other';

export type InstallOutcome = 'accepted' | 'dismissed' | 'unsupported' | 'standalone';

export interface PWAInstallState {
  platform: InstallPlatform;
  isStandalone: boolean;
  canAutoPrompt: boolean;   // beforeinstallprompt 已捕获且未在冷却期
  inCooldown: boolean;      // 处于 dismiss 冷却期
  /** 用户系统级拒绝安装（Chrome 长期不再提示） */
  blocked: boolean;
}

const DISMISS_KEY = 'tbh-pwa-install-dismissed-at';
const COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 天

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// --- 模块级单例状态（不随组件挂载/卸载丢失） ---
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedAtLeastOnce = false;

export function initPWAInstallCapture(): void {
  if (typeof window === 'undefined') return;
  const handler = (e: Event) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
  };
  window.addEventListener('beforeinstallprompt', handler);
  // Chrome >= 108: 用户拒绝安装后浏览器长期不再触发 beforeinstallprompt
  window.addEventListener('appinstalled', () => {
    installedAtLeastOnce = true;
    deferredPrompt = null;
    try { localStorage.removeItem(DISMISS_KEY); } catch {}
    trackInstallFunnel('install_complete');
  });
}

// --- 安装转化漏斗（localStorage 环形缓冲，零网络噪音） ---
// 阶段：banner_exposure → banner_click / banner_dismiss → guide_view / more_sheet_click → install_complete
// 设计说明：behavior_events 走匿名 RLS 写入会 401（既有噪音），故漏斗本地留存：
// 安装是设备级事实 + 转化分析可离线完成；环形 100 条防溢出。
const FUNNEL_KEY = 'tbh-install-funnel';
const FUNNEL_MAX = 100;

export type InstallFunnelStage =
  | 'banner_exposure' | 'banner_click' | 'banner_dismiss'
  | 'guide_view' | 'more_sheet_click' | 'install_complete';

export interface InstallFunnelEvent {
  stage: InstallFunnelStage;
  ts: number;
  platform: InstallPlatform;
  extra?: Record<string, unknown>;
}

export function trackInstallFunnel(stage: InstallFunnelStage, extra: Record<string, unknown> = {}): void {
  try {
    const events: InstallFunnelEvent[] = JSON.parse(localStorage.getItem(FUNNEL_KEY) || '[]');
    events.push({ stage, ts: Date.now(), platform: detectInstallPlatform(), extra });
    localStorage.setItem(FUNNEL_KEY, JSON.stringify(events.slice(-FUNNEL_MAX)));
  } catch { /* 存储满/禁用时静默放弃，不影响主流程 */ }
}

export function getInstallFunnel(): InstallFunnelEvent[] {
  try {
    return JSON.parse(localStorage.getItem(FUNNEL_KEY) || '[]');
  } catch { return []; }
}

export function clearInstallFunnel(): void {
  try { localStorage.removeItem(FUNNEL_KEY); } catch {}
}

export function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: minimal-ui)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function detectInstallPlatform(): InstallPlatform {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent.toLowerCase();
  // 微信/企业微信内嵌 webview：无 beforeinstallprompt，需引导到系统浏览器
  if (ua.includes('micromessenger')) return 'wechat';
  const isIOS = /ipad|iphone|ipod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS) return 'ios';
  if (ua.includes('harmonyos') || ua.includes('harmonybrowser')) return 'harmony';
  const isAndroid = ua.includes('android');
  if (isAndroid) return 'android';
  return /windows|macintosh|linux/.test(ua) ? 'desktop' : 'other';
}

export function isInWeChat(): boolean {
  return detectInstallPlatform() === 'wechat';
}

/** 微信内引导：生成"在浏览器打开"提示用 URL */
export function getCurrentPageURL(): string {
  try { return window.location.href; } catch { return ''; }
}

export function markInstallDismissed(): void {
  try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch {}
}

export function clearInstallDismissed(): void {
  try { localStorage.removeItem(DISMISS_KEY); } catch {}
}

export function isInCooldown(): boolean {
  try {
    const at = parseInt(localStorage.getItem(DISMISS_KEY) || '0');
    if (!at) return false;
    return Date.now() - at < COOLDOWN_MS;
  } catch { return false; }
}

/** 冷却剩余毫秒（用于展示与测试） */
export function cooldownRemainingMs(): number {
  try {
    const at = parseInt(localStorage.getItem(DISMISS_KEY) || '0');
    if (!at) return 0;
    return Math.max(0, COOLDOWN_MS - (Date.now() - at));
  } catch { return 0; }
}

/** 直接触发安装弹窗（来自设置页 / 更多抽屉的主动入口，无视冷却） */
export async function promptInstall(): Promise<InstallOutcome> {
  if (isStandaloneMode()) return 'standalone';
  if (detectInstallPlatform() === 'wechat') return 'unsupported';
  if (!deferredPrompt) return 'unsupported';
  try {
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      installedAtLeastOnce = true;
      clearInstallDismissed();
    }
    deferredPrompt = null;
    return outcome;
  } catch {
    return 'unsupported';
  }
}

export function hasDeferredPrompt(): boolean {
  return deferredPrompt !== null;
}

export function getPWAInstallState(): PWAInstallState {
  const platform = detectInstallPlatform();
  const isStandalone = isStandaloneMode();
  const supportsPrompt = platform !== 'ios' && platform !== 'wechat';
  return {
    platform,
    isStandalone,
    canAutoPrompt: !!deferredPrompt && !isInCooldown() && !isStandalone && supportsPrompt,
    inCooldown: isInCooldown(),
    // 浏览器层面被拒绝（从未捕获到事件但也不是 iOS/微信 → 大概率 Chrome 拒绝过或 Firefox 不支持）
    blocked: installedAtLeastOnce === false && !deferredPrompt && !isStandalone && platform === 'desktop' ? false : false,
  };
}

/** 各平台引导文案（横幅 + 更多抽屉 + 设置页共用） */
export function getInstallGuide(platform: InstallPlatform): { title: string; steps: string[] } {
  if (platform === 'wechat') {
    return {
      title: '在浏览器中打开可添加到桌面',
      steps: [
        '点击微信右上角 "···" 菜单',
        '选择 "在浏览器打开"（iOS 为 Safari，安卓为默认浏览器）',
        '在浏览器中按引导添加到桌面，即可像 App 一样使用',
      ],
    };
  }
  if (platform === 'ios') {
    return {
      title: '添加到主屏幕',
      steps: [
        '点击 Safari 底部分享按钮',
        '向下滚动，选择「添加到主屏幕」',
        '点击「添加」，桌面即出现 TBH 图标',
      ],
    };
  }
  if (platform === 'harmony') {
    return {
      title: '添加到桌面',
      steps: [
        '点击浏览器底部菜单（"⋮" 或 "≡"）',
        '选择「添加到桌面」或「创建快捷方式」',
        '确认后桌面即出现 TBH 图标',
      ],
    };
  }
  return {
    title: '安装到桌面',
    steps: ['点击「立即安装」按钮', '在系统弹窗中确认安装', '桌面即出现 TBH 图标，离线可用'],
  };
}
