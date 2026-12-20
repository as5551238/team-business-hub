/**
 * 四象限新样式里任务行下方小字的计算（纯函数，便于测试）。
 */
import type { Task } from '@/types';

/** 留在原位的已完成任务保留多久 */
export const KEEP_DONE_MS = 5000;

function daysBetween(fromISO: string, toISO: string): number {
  const a = new Date(`${fromISO}T00:00:00`).getTime();
  const b = new Date(`${toISO}T00:00:00`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86400000);
}

/** 截止日期的文字：今天到期和逾期用醒目的颜色 */
export function dueText(task: Pick<Task, 'dueDate'>, todayISO: string): { text: string; tone: 'normal' | 'due' | 'overdue' } {
  if (!task.dueDate) return { text: '', tone: 'normal' };
  const d = daysBetween(todayISO, task.dueDate);
  if (d < 0) return { text: `已逾期 ${-d} 天`, tone: 'overdue' };
  if (d === 0) return { text: '今天到期', tone: 'due' };
  if (d === 1) return { text: '明天到期', tone: 'normal' };
  return { text: `${d} 天后到期`, tone: 'normal' };
}

/**
 * 手机端四象限（与演示一致）的日期文字：没有逾期时只写「今天」「明天」「N 天后」，逾期时由调用处显示成红色标签。
 * 没有截止日期时返回空字符串。
 */
export function dueTextShort(task: Pick<Task, 'dueDate'>, todayISO: string): string {
  if (!task.dueDate) return '';
  const d = daysBetween(todayISO, task.dueDate);
  if (d < 0) return `已逾期 ${-d} 天`;
  if (d === 0) return '今天';
  if (d === 1) return '明天';
  return `${d} 天后`;
}

/** 重复任务在任务行里的文字 */
export function repeatText(repeatCycle: Task['repeatCycle'] | undefined): string {
  if (!repeatCycle || repeatCycle === 'none') return '';
  const label: Record<string, string> = { daily: '每天重复', weekly: '每周重复', biweekly: '每两周重复', monthly: '每月重复', quarterly: '每季度重复', yearly: '每年重复' };
  return label[repeatCycle] || '重复';
}
