/**
 * TBH 助手层 · 我的四象限（工作台「AI对话」页签里的缩略表）
 *
 * 划分方法与任务中心的四象限一致（按紧急程度）：紧急 → 重要且紧急，高 → 重要不紧急，
 * 中 → 紧急不重要，低 → 不重要不紧急。只统计未完成的任务，已完成的不再占位置。
 */
import { getQuadrantForPriority } from '@/pages/tasks/constants';

export const QUADRANTS: ReadonlyArray<{ key: string; label: string }> = [
  { key: '紧急重要', label: '重要且紧急' },
  { key: '重要不紧急', label: '重要不紧急' },
  { key: '紧急不重要', label: '紧急不重要' },
  { key: '不紧急不重要', label: '不重要不紧急' },
];

export interface QuadrantTask { id: string; title: string; status: string; priority?: string; dueDate?: string | null; deletedAt?: string | null }

export interface QuadrantGroup<T> { key: string; label: string; tasks: T[] }

/** 把任务分到四个象限。每个象限里，有截止日期的排在前面，日期早的在前 */
export function buildQuadrants<T extends QuadrantTask>(tasks: readonly T[], today: string = ''): QuadrantGroup<T>[] {
  const open = tasks.filter(t => !!t && typeof t.id === 'string' && !t.deletedAt && t.status !== 'done' && t.status !== 'cancelled');
  const groups = QUADRANTS.map(q => ({ ...q, tasks: [] as T[] }));
  for (const t of open) {
    const key = getQuadrantForPriority((t.priority ?? 'medium') as Parameters<typeof getQuadrantForPriority>[0]);
    groups.find(g => g.key === key)?.tasks.push(t);
  }
  for (const g of groups) {
    g.tasks.sort((a, b) => {
      const da = a.dueDate || '', db = b.dueDate || '';
      // 已经逾期的最靠前，其余按截止日期从早到晚，没有截止日期的排在最后
      const rank = (d: string) => (d ? (today && d < today ? 0 : 1) : 2);
      return rank(da) - rank(db) || da.localeCompare(db);
    });
  }
  return groups;
}
