/**
 * PWA 安装提示 — 三端适配（安卓/iOS/鸿蒙）+ 微信降级引导
 * - 安卓 Chrome: beforeinstallprompt → 自动弹出安装横幅
 * - iOS Safari: 检测未安装 → 显示"分享→添加到主屏幕"分步引导
 * - 鸿蒙: 类安卓流程 + 桌面快捷方式提示
 * - 微信内嵌: 引导"···→在浏览器打开"后安装（微信 webview 不支持安装）
 * v2: dismiss 改为 7 天冷却（非永久关闭）；主动安装逻辑收敛到 lib/pwaInstall
 * v3（2026-12 登录提速）：第一次使用不出现；从第二次打开应用开始，并且进入应用满 30 秒以后才自动出现（规则见 lib/pwaPromptTiming）
 */
import { useState, useEffect, useCallback } from 'react';
import { Download, X, Smartphone, Share, PlusCircle } from 'lucide-react';
import {
  initPWAInstallCapture, promptInstall, markInstallDismissed, clearInstallDismissed,
  getInstallGuide, getPWAInstallState, hasDeferredPrompt, trackInstallFunnel,
  type InstallPlatform,
} from '@/lib/pwaInstall';
import { recordAppVisit, installPromptWaitMs } from '@/lib/pwaPromptTiming';

// 模块级只注册一次事件捕获（不随组件挂载丢失事件）
initPWAInstallCapture();

export function PWAInstallPrompt() {
  const [showBanner, setShowBanner] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [platform, setPlatform] = useState<InstallPlatform>('other');
  const [canDirectInstall, setCanDirectInstall] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [inCooldown, setInCooldown] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    const s = getPWAInstallState();
    setIsStandalone(s.isStandalone);
    setInCooldown(s.inCooldown);
    setPlatform(s.platform);
    if (s.isStandalone) return; // 已安装：不打扰

    // 冷却期内（用户点过"暂不需要"）不自动弹；主动入口仍然可用
    if (s.inCooldown) return;

    // 登录提速：第一次使用不出现；从第二次打开应用开始，并且进入应用满 30 秒以后才出现。
    // 存储不可用、无法判断是第几次访问时也不出现。
    const wait = installPromptWaitMs(recordAppVisit(), Date.now());
    if (wait === null) return;

    const delay = setTimeout(() => setCanDirectInstall(hasDeferredPrompt()), 800);
    // 自动横幅：Android（事件已捕获）直接弹；iOS/鸿蒙/微信 弹引导型横幅
    const showTimer = setTimeout(() => {
      setShowBanner(true);
      trackInstallFunnel('banner_exposure', { canDirectInstall: hasDeferredPrompt() });
    }, wait);
    return () => { clearTimeout(delay); clearTimeout(showTimer); };
  }, []);

  const handleInstall = useCallback(async () => {
    setInstalling(true);
    trackInstallFunnel('banner_click', { canDirectInstall });
    const outcome = await promptInstall();
    setInstalling(false);
    if (outcome === 'accepted') {
      setShowBanner(false);
    } else if (outcome === 'unsupported') {
      // 无法直接调起（iOS/微信/事件已过期）→ 展示分步引导
      setShowGuide(true);
      trackInstallFunnel('guide_view', { outcome });
    }
  }, [canDirectInstall]);

  const handleDismiss = useCallback(() => {
    setShowBanner(false);
    setShowGuide(false);
    trackInstallFunnel('banner_dismiss');
    markInstallDismissed();
    setInCooldown(true);
  }, []);

  const handleReopen = useCallback(() => {
    clearInstallDismissed();
    setInCooldown(false);
    setShowBanner(true);
  }, []);

  if (isStandalone) return null;

  const guide = getInstallGuide(platform);

  // 分步引导浮层（iOS/鸿蒙/微信）
  if (showGuide) {
    return (
      <div className="fixed inset-0 z-[100] bg-black/60 flex items-end justify-center animate-fade-in" onClick={handleDismiss}>
        <div className="bg-card rounded-t-2xl w-full max-w-md p-6 pb-8" onClick={e => e.stopPropagation()}>
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
              <Smartphone size={20} className="text-primary" />
            </div>
            <div>
              <h3 className="font-semibold text-base">{guide.title}</h3>
              <p className="text-xs text-muted-foreground">像 App 一样全屏打开，无需浏览器</p>
            </div>
          </div>

          <div className="space-y-4 mb-6">
            {guide.steps.map((step, i) => (
              <div key={i} className="flex items-start gap-3">
                <span className="w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-xs font-bold shrink-0">{i + 1}</span>
                <div>
                  <p className="text-sm font-medium">{step}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 p-3 bg-primary/5 rounded-lg mb-4">
            <Share size={16} className="text-primary shrink-0" />
            <p className="text-xs text-muted-foreground">
              {platform === 'ios' ? '安装后支持离线使用和推送通知（需 iOS 16.4+）' : '安装后桌面直达，离线也可查看缓存数据'}
            </p>
          </div>

          <div className="flex gap-3">
            <button onClick={handleDismiss} className="flex-1 px-4 py-2.5 border border-border rounded-lg text-sm hover:bg-muted/50 transition-colors">
              稍后再说
            </button>
            <button onClick={handleDismiss} className="flex-1 px-4 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors">
              我知道了
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!showBanner) return null;

  // 冷却提示条（轻量，用户主动唤起后不再显示）
  return (
    <div className="fixed bottom-16 md:bottom-4 left-4 right-4 md:left-auto md:right-4 md:max-w-sm z-50 animate-fade-in">
      <div className="bg-card border border-primary/20 rounded-xl shadow-lg p-4 flex items-start gap-3">
        <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
          <Smartphone size={18} className="text-primary" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium">{guide.title}</p>
          <p className="text-xs text-muted-foreground mt-0.5">像 App 一样快速打开，无需浏览器</p>
          <div className="flex items-center gap-2 mt-2">
            {canDirectInstall ? (
              <button
                onClick={handleInstall}
                disabled={installing}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-60"
              >
                <Download size={12} /> {installing ? '安装中...' : '立即安装'}
              </button>
            ) : (
              <button
                onClick={() => { trackInstallFunnel('guide_view'); setShowGuide(true); }}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors"
              >
                <PlusCircle size={12} /> 查看安装步骤
              </button>
            )}
            <button onClick={handleDismiss} className="text-xs text-muted-foreground hover:text-foreground transition-colors">
              暂不需要
            </button>
            {inCooldown && (
              <button onClick={handleReopen} className="text-xs text-primary hover:underline">
                重新查看
              </button>
            )}
          </div>
        </div>
        <button onClick={handleDismiss} className="text-muted-foreground/50 hover:text-muted-foreground p-0.5" aria-label="关闭安装提示">
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
