/**
 * 「列表批量操作（新）」开关对列表视图的影响，任务、目标、项目三个列表的视图共用。
 * 开关关闭时都返回原来的结果，视图与原来完全一致。
 */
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
