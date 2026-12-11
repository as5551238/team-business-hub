/**
 * 离线横幅的关闭状态
 *
 * 用户点「关闭」后，本次断网期间横幅不再出现；网络恢复后清除这个状态，下次断网时横幅重新出现。
 * 侧边栏底部的「网络离线」一行也读这个状态：横幅被关闭后这一行才可以点击，点一下重新显示横幅。
 * 只记录“本次断网期间是否关闭过”，不写入本机存储；刷新页面后状态会重置（如果仍然断网，横幅会再次出现）。
 */
import { useSyncExternalStore } from 'react';

let dismissed = false;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach(listener => listener());
}

/** 横幅是否已被关闭（本次断网期间不再出现） */
export function isOfflineBannerDismissed(): boolean {
  return dismissed;
}

/** 关闭横幅 */
export function dismissOfflineBanner(): void {
  if (dismissed) return;
  dismissed = true;
  emit();
}

/** 清除关闭状态：网络恢复时调用（侧边栏底部的「网络离线」一行也用它重新显示横幅），下次断网时横幅重新出现 */
export function resetOfflineBanner(): void {
  if (!dismissed) return;
  dismissed = false;
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 在组件里使用：横幅被关闭时返回 true，状态变化时重新渲染 */
export function useOfflineBannerDismissed(): boolean {
  return useSyncExternalStore(subscribe, isOfflineBannerDismissed, isOfflineBannerDismissed);
}
