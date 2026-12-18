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
