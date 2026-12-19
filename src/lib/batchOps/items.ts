/**
 * 事项整理：把某一类事项整理成统一的形状，以及与勾选有关的几个判断。
 */
import type { BatchItem, BatchKind, BatchStateSlice } from './types';

/** 某一类事项里还没有被删除的那些，整理成统一的形状 */
export function batchItems(kind: BatchKind, slice: BatchStateSlice): BatchItem[] {
  if (kind === 'task') {
    return slice.tasks
      .filter(t => !t.deletedAt)
      .map(t => ({ id: t.id, title: t.title, status: t.status, leaderId: t.leaderId, endDate: t.dueDate ?? null, category: t.category ?? '' }));
  }
  if (kind === 'goal') {
    return slice.goals
      .filter(g => !g.deletedAt)
      .map(g => ({ id: g.id, title: g.title, status: g.status, leaderId: g.leaderId, endDate: g.endDate || null, category: g.category ?? '' }));
  }
  return slice.projects
    .filter(p => !p.deletedAt)
    .map(p => ({ id: p.id, title: p.title, status: p.status, leaderId: p.leaderId, endDate: p.endDate || null, category: p.category ?? '' }));
}

/** 还在进行中的目标或项目：没有删除，也没有完成或取消 */
export function isOpen(item: { status: string }): boolean {
  return item.status !== 'done' && item.status !== 'cancelled';
}

export function isDoneItem(item: { status: string }): boolean {
  return item.status === 'done';
}

/** 已取消的事项。与已完成的一样，默认不在列表里显示（2026-12-19 反馈） */
export function isCancelledItem(item: { status: string }): boolean {
  return item.status === 'cancelled';
}

/** 勾选的事项：只保留现在仍在列表里的，顺序跟随列表 */
export function resolveSelection(selectedIds: ReadonlySet<string>, items: readonly BatchItem[]): BatchItem[] {
  return items.filter(item => selectedIds.has(item.id));
}
