/**
 * 「显示已完成」：列表的筛选，以及每个人在各个列表上的选择（保存在浏览器本地存储里）。
 */
import type { BatchKind } from './types';
import { isCancelledItem, isDoneItem } from './items';

export interface ShowDoneFilterOptions {
  /** 功能开关是否打开；关闭时原样返回列表 */
  enabled: boolean;
  showDone: boolean;
  /** 现有的「状态」筛选里是否明确勾选了「已完成」 */
  doneInStatusFilter: boolean;
  /** 现有的「状态」筛选里是否明确勾选了「已取消」；不传时按没有勾选处理 */
  cancelledInStatusFilter?: boolean;
}

/**
 * 「显示已完成」没有勾选时，从列表里去掉已完成的事项，也去掉已取消的事项（2026-12-19 起：已取消的默认不显示）。
 * 功能开关关闭时照常显示（返回原来的列表）。
 * 勾选了「显示已完成」后，已完成和已取消的事项都显示出来；
 * 状态筛选里明确选了「已完成」或「已取消」时，对应的那一类照常显示。
 * hiddenDone、hiddenCancelled 是仅因这个开关而被隐藏的事项数量。
 */
export function applyShowDoneFilter<T extends { status: string }>(
  list: T[],
  opts: ShowDoneFilterOptions,
): { visible: T[]; hiddenDone: number; hiddenCancelled: number } {
  const hideDone = opts.enabled && !opts.showDone && !opts.doneInStatusFilter;
  const hideCancelled = opts.enabled && !opts.showDone && !opts.cancelledInStatusFilter;
  if (!hideDone && !hideCancelled) return { visible: list, hiddenDone: 0, hiddenCancelled: 0 };
  let hiddenDone = 0;
  let hiddenCancelled = 0;
  const visible = list.filter(item => {
    if (hideDone && isDoneItem(item)) { hiddenDone += 1; return false; }
    if (hideCancelled && isCancelledItem(item)) { hiddenCancelled += 1; return false; }
    return true;
  });
  // 没有藏起来任何事项时返回原来的列表（保持引用不变）
  return { visible: visible.length === list.length ? list : visible, hiddenDone, hiddenCancelled };
}

/** 「显示已完成」的选择按列表分别保存在浏览器本地存储里 */
export const SHOW_DONE_PREF_KEY: Record<BatchKind, string> = {
  task: 'tbh-list-show-done:tasks',
  goal: 'tbh-list-show-done:goals',
  project: 'tbh-list-show-done:projects',
};

type PrefStorage = Pick<Storage, 'getItem' | 'setItem'>;

function prefStorage(storage?: PrefStorage): PrefStorage | null {
  if (storage) return storage;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** 读取某个人在某个列表上的选择。没有保存过或数据已损坏时按「不显示」处理，不会抛出错误 */
export function loadShowDonePref(kind: BatchKind, storage?: PrefStorage): boolean {
  try {
    const raw = prefStorage(storage)?.getItem(SHOW_DONE_PREF_KEY[kind]);
    if (typeof raw !== 'string') return false;
    return raw === '1' || JSON.parse(raw) === true;
  } catch {
    return false;
  }
}

export function saveShowDonePref(kind: BatchKind, value: boolean, storage?: PrefStorage): void {
  try {
    prefStorage(storage)?.setItem(SHOW_DONE_PREF_KEY[kind], value ? '1' : '0');
  } catch {
    // 浏览器不允许写入（隐私模式、存储已满）时忽略
  }
}
