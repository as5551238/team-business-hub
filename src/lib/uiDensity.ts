/**
 * 界面密度：紧凑（默认，2026-12-19 起）或舒适。
 *
 * 紧凑时页面的根字号是浏览器默认的 93.75%，按 rem 计算的文字和间距都约小 6%，一屏能看到更多内容、更容易找到重点；
 * 觉得太小的可以在「外观」里改回舒适大小。选择只保存在本机。
 * 这个模块被应用入口引用，加载时就把选择写到页面根元素上（data-density），样式见 index.css。
 */
import { useSyncExternalStore } from 'react';
import { schedulePrefsPush } from '@/lib/assistant/prefsCloud';

export type UiDensity = 'compact' | 'comfortable';
export const UI_DENSITY_KEY = 'tbh-ui-density';
const LABELS: Record<UiDensity, string> = { compact: '紧凑（默认）', comfortable: '舒适（较大）' };
const listeners = new Set<() => void>();

function read(): UiDensity {
  try { return localStorage.getItem(UI_DENSITY_KEY) === 'comfortable' ? 'comfortable' : 'compact'; } catch { return 'compact'; }
}
function apply(density: UiDensity): void {
  try { document.documentElement.setAttribute('data-density', density); } catch { /* 环境不支持时忽略 */ }
}

let current: UiDensity = read();
apply(current);

export function getUiDensity(): UiDensity { return current; }
export function uiDensityLabel(density: UiDensity): string { return LABELS[density]; }
export function setUiDensity(density: UiDensity): void {
  current = density;
  try { localStorage.setItem(UI_DENSITY_KEY, density); } catch { /* 浏览器不允许写入时只在本次打开期间有效 */ }
  schedulePrefsPush();
  apply(density);
  listeners.forEach(l => { try { l(); } catch { /* 单个监听出错不影响其他 */ } });
}
function subscribe(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; }
/** React 钩子：当前的界面密度 */
export function useUiDensity(): UiDensity {
  return useSyncExternalStore(subscribe, getUiDensity, () => 'compact');
}
