/**
 * Service Worker 更新自愈模块
 *
 * 解决问题：PWA 的 Service Worker precache 会锁定旧 bundle，导致用户在部署后
 * 仍看到旧版本（"僵尸 SW" 问题）。
 *
 * 三层防御：
 * 1. 版本标记自愈：构建时注入 __APP_VERSION__，启动时与 localStorage 比对，
 *    不一致则清除 Cache Storage 并重载（确保新代码运行在新缓存之上）
 * 2. 可见性触发更新：用户切回标签页/PWA 时主动调用 registration.update()
 * 3. 控制权变更重载：新 SW 通过 skipWaiting 激活后，controllerchange 触发重载
 *
 * 防无限重载：使用时间戳守卫，10s 内最多重载一次。
 */

const VERSION_KEY = 'tbh-app-version';
const RELOAD_GUARD_KEY = 'tbh-sw-reload-guard';
const RELOAD_GUARD_MS = 10_000;

/** 读取构建时注入的应用版本号 */
export function getAppVersion(): string {
  try {
    if (typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__) return __APP_VERSION__;
  } catch { /* 未定义时走默认 */ }
  return 'dev';
}

/** 判断是否处于重载守卫窗口内（防止无限重载） */
export function isWithinReloadGuard(now = Date.now()): boolean {
  try {
    const last = Number(localStorage.getItem(RELOAD_GUARD_KEY) || '0');
    return Number.isFinite(last) && now - last < RELOAD_GUARD_MS;
  } catch {
    return false;
  }
}

/** 清除所有 Cache Storage（SW precache + 运行时缓存） */
export async function clearAllCaches(): Promise<number> {
  if (typeof caches === 'undefined') return 0;
  const keys = await caches.keys();
  await Promise.all(keys.map((k) => caches.delete(k)));
  return keys.length;
}

/**
 * 层1：版本标记自愈
 *
 * 返回 true 表示已触发重载（调用方不应继续初始化）。
 * 返回 false 表示版本一致或处于守卫窗口，正常继续。
 */
export async function checkVersionAndHeal(): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  const current = getAppVersion();
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(VERSION_KEY);
  } catch { /* 隐私模式等场景忽略 */ }

  // 版本一致：无需处理
  if (stored === current) return false;

  // 版本不一致：先清缓存
  try {
    await clearAllCaches();
  } catch (e) {
    console.warn('[SW] cache clear failed:', e);
  }

  // 写入新版本号（即使不重载也要记录，避免下次重复清除）
  try {
    localStorage.setItem(VERSION_KEY, current);
  } catch { /* ignore */ }

  // 守卫窗口内不重载（防止新版本本身有问题导致无限循环）
  if (isWithinReloadGuard()) return false;

  try {
    localStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
  } catch { /* ignore */ }

  window.location.reload();
  return true;
}

/**
 * 层2：可见性触发更新检查
 * 返回取消订阅函数。
 */
export function setupVisibilityUpdateCheck(): () => void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }
  const handler = () => {
    if (document.visibilityState !== 'visible') return;
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.update())
      .catch(() => { /* 离线等场景忽略 */ });
  };
  document.addEventListener('visibilitychange', handler);
  return () => document.removeEventListener('visibilitychange', handler);
}

/**
 * 层3：控制权变更重载
 * 新 SW 通过 skipWaiting + clientsClaim 接管后触发。
 * 首次安装（无旧控制器）不重载，避免首访闪烁。
 * 返回取消订阅函数。
 */
export function setupControllerChangeReload(): () => void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }
  const hadController = !!navigator.serviceWorker.controller;
  const handler = () => {
    // 首次安装：无旧控制器 → 新 SW 接管，不需要重载（页面已是最新）
    if (!hadController) return;
    if (isWithinReloadGuard()) return;
    try {
      localStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
    } catch { /* ignore */ }
    window.location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', handler);
  return () => navigator.serviceWorker.removeEventListener('controllerchange', handler);
}

/**
 * 若存在等待中的 SW，通知其立即激活
 */
export function activateWaitingSW(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker
    .getRegistration()
    .then((reg) => {
      if (reg?.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    })
    .catch(() => { /* ignore */ });
}

/**
 * 一键初始化：按顺序执行三层防御
 * 返回清理函数
 */
export async function initSwUpdateGuard(): Promise<() => void> {
  const healed = await checkVersionAndHeal();
  if (healed) return () => {}; // 正在重载，无需后续订阅

  const cleanupVisibility = setupVisibilityUpdateCheck();
  const cleanupController = setupControllerChangeReload();
  activateWaitingSW();

  return () => {
    cleanupVisibility();
    cleanupController();
  };
}
