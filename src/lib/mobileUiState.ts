/**
 * 手机端壳层需要知道的页面状态（「手机端快捷操作」开关打开时使用）。
 *
 * 列表页面进入批量模式时通知壳层：壳层据此暂时隐藏右下角的悬浮新建按钮，
 * 避免它挡住批量操作栏里的按钮。开关关闭时页面不调用，壳层也不读取，界面与原来一致。
 */
import { useSyncExternalStore } from 'react';

type Listener = () => void;

let batchActive = false;
const listeners = new Set<Listener>();

/** 当前是否有列表页面处在批量模式（由任务、目标、项目列表在进入和退出批量模式时调用） */
export function setBatchModeActive(active: boolean): void {
  if (batchActive === active) return;
  batchActive = active;
  listeners.forEach(l => l());
}

export function isBatchModeActive(): boolean { return batchActive; }

function subscribe(l: Listener): () => void { listeners.add(l); return () => { listeners.delete(l); }; }

/** React 钩子：当前是否有列表页面处在批量模式 */
export function useBatchModeActive(): boolean {
  return useSyncExternalStore(subscribe, isBatchModeActive, () => false);
}

/* ================= 列表页的次要操作是否收起 ================= */

let chromeCollapsed = true;
const chromeListeners = new Set<Listener>();

/**
 * 手机上目标、项目这类列表页，标题行、视图切换、搜索筛选这些次要操作默认收起，从壳层顶栏的菜单里打开（2026-12-19）。
 * 每个页面只留一个主要操作（新建，由悬浮按钮承担）。批量模式下由壳层强制展开，保证「全选」等操作可见。
 * 只在手机端壳层里生效，电脑端界面不变。
 */
export function setChromeCollapsed(collapsed: boolean): void {
  if (chromeCollapsed === collapsed) return;
  chromeCollapsed = collapsed;
  chromeListeners.forEach(l => l());
}
export function isChromeCollapsed(): boolean { return chromeCollapsed; }
function subscribeChrome(l: Listener): () => void { chromeListeners.add(l); return () => { chromeListeners.delete(l); }; }
export function useChromeCollapsed(): boolean {
  return useSyncExternalStore(subscribeChrome, isChromeCollapsed, () => true);
}
