/**
 * 「列表批量操作（新）」开关对列表视图的影响，任务、目标、项目三个列表的视图共用。
 * 开关关闭时都返回原来的结果，视图与原来完全一致。
 */
import type { MouseEvent } from 'react';
import { isFeatureOn } from '@/lib/assistant/core';

/** 行上勾选框的无障碍名称，写明选择哪条事项 */
export function batchRowAriaLabel(title: string): string | undefined {
  return isFeatureOn('batch') ? `选择${title}` : undefined;
}

/**
 * 视图里原有的「全选」（任务清单视图的全选行、项目全量视图表头的全选框）是否显示。
 * 开关打开时全选统一放在标题行，视图里原有的不再显示，避免出现两个「全选」。
 */
export function showInlineSelectAll(): boolean {
  return !isFeatureOn('batch');
}

/**
 * 批量模式下点击整行时调用。
 * id 是这一行的编号；shiftKey 表示点击时按住了 Shift（选中从上一次点击到这一条的一段）；
 * orderedIds 是这个视图当前显示出来的记录编号，按显示顺序排列，没有精确顺序的视图传空数组。
 */
export interface RowSelectEvent {
  shiftKey: boolean;
  orderedIds: readonly string[];
}

export type RowSelectHandler = (id: string, event: RowSelectEvent) => void;

/**
 * 进入批量模式后可以点击整行选中的视图共用的几项。
 * 页面只在功能开关打开时提供 onRowSelect；没有它时点击行仍然是原来的行为（例如打开详情）。
 */
export interface RowSelectable {
  batchMode: boolean;
  selectedIds: ReadonlySet<string>;
  onRowSelect?: RowSelectHandler;
}

/** 这一行现在是否可以点击整行选中：进入了批量模式，并且功能开关打开 */
export function isRowSelecting(batch: Pick<RowSelectable, 'batchMode' | 'onRowSelect'>): boolean {
  return batch.batchMode && !!batch.onRowSelect;
}

/** 行里自己处理点击的元素：按钮、链接、各种输入控件和带角色的可点元素。点击它们不切换选中 */
const CONTROL_SELECTOR = [
  'button', 'a[href]', 'input', 'select', 'textarea', 'label', 'summary',
  '[contenteditable="true"]', '[data-batch-keep]',
  '[role="button"]', '[role="link"]', '[role="menuitem"]', '[role="menuitemcheckbox"]', '[role="option"]',
  '[role="tab"]', '[role="switch"]', '[role="checkbox"]', '[role="radio"]',
].join(', ');

/**
 * 点击的位置是否落在行里的操作元素上。
 * 行本身带着角色（例如四象限里的卡片是 role="button"）时，它就是这一行，不算行里的操作元素。
 */
export function isControlElement(target: Element): boolean {
  const control = target.closest(CONTROL_SELECTOR);
  if (!control) return false;
  return !control.hasAttribute('data-batch-row-id');
}

/** 点击的位置是否落在行里的操作元素上（限定在本行之内） */
function isControlClick(event: MouseEvent): boolean {
  const target = event.target as Element | null;
  if (!target || typeof target.closest !== 'function') return false;
  if (!isControlElement(target)) return false;
  const control = target.closest(CONTROL_SELECTOR);
  // 行本身带着角色（例如四象限里的卡片是 role="button"）时，它就是这一行，不算行里的操作元素
  return control !== null && control !== event.currentTarget && event.currentTarget.contains(control);
}

/**
 * 行的点击处理。
 * 可以点击整行选中时（见 isRowSelecting）：点击行里不是操作元素的位置，切换这一条的选中状态
 * （按住 Shift 时选中一段），不打开详情；行里的按钮、链接、下拉框、状态选择等操作元素保持原有功能。
 * 其他时候直接返回 open，点击行的行为与改动前完全一致。
 * order 用来取这个视图的显示顺序，只在点击时才计算；不传时按没有精确顺序处理。
 */
export function batchRowHandler(
  batch: Pick<RowSelectable, 'batchMode' | 'onRowSelect'>,
  id: string,
  open: () => void,
  order?: () => readonly string[] | undefined,
): (event?: MouseEvent) => void {
  const select = batch.onRowSelect;
  if (!isRowSelecting(batch) || !select) return open;
  return event => {
    // 行里的菜单项（例如“编辑”）会不带事件地调用它：这时按原来的方式打开详情
    if (!event) { open(); return; }
    if (isControlClick(event)) return;
    select(id, { shiftKey: event.shiftKey, orderedIds: order ? order() ?? [] : [] });
  };
}

/** 可以点击选中的行：鼠标移上去显示为可点击；行里的文字不能被拖动选中，这样按住 Shift 点击才是选中一段 */
export const BATCH_ROW_SELECTABLE_CLASS = 'cursor-pointer select-none hover:bg-primary/5';
/** 已经选中的行：明显但克制的底色，鼠标移上去时略深一点 */
export const BATCH_ROW_SELECTED_CLASS = 'bg-primary/10 hover:bg-primary/15';

export interface BatchRowState {
  /** 这一行现在是否可以点击整行选中 */
  active: boolean;
  /** 这一行现在是否被选中 */
  selected: boolean;
  /** 批量模式下行的样式；不能点击整行选中时为空字符串，行的样式与原来一致 */
  className: string;
}

/** 一行在批量模式下的状态和样式：已选中的行有底色，其余的行鼠标移上去有浅浅的底色 */
export function batchRowState(batch: RowSelectable, id: string): BatchRowState {
  const selected = batch.selectedIds.has(id);
  if (!isRowSelecting(batch)) return { active: false, selected, className: '' };
  return { active: true, selected, className: selected ? BATCH_ROW_SELECTED_CLASS : BATCH_ROW_SELECTABLE_CLASS };
}
