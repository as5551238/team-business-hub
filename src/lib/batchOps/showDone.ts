/**
 * 「显示已完成」：列表的筛选，以及每个人在各个列表上的选择（保存在浏览器本地存储里）。
 */
import type { BatchKind } from './types';
import { isDoneItem } from './items';

export interface ShowDoneFilterOptions {
  /** 功能开关是否打开；关闭时原样返回列表 */
  enabled: boolean;
  showDone: boolean;
  /** 现有的「状态」筛选里是否明确勾选了「已完成」 */
  doneInStatusFilter: boolean;
}

/**
 * 「显示已完成」没有勾选时，从列表里去掉已完成的事项。
 * 功能开关关闭、已经勾选显示已完成、或状态筛选里明确选了已完成时，照常显示（返回原来的列表）。
 * hiddenDone 是仅因这个开关而被隐藏的已完成事项数量。
 */
export function applyShowDoneFilter<T extends { status: string }>(
  list: T[],
  opts: ShowDoneFilterOptions,
): { visible: T[]; hiddenDone: number } {
  if (!opts.enabled || opts.showDone || opts.doneInStatusFilter) return { visible: list, hiddenDone: 0 };
  const visible = list.filter(item => !isDoneItem(item));
  return { visible, hiddenDone: list.length - visible.length };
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
