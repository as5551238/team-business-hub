/**
 * 四象限的范围（「四象限新样式与手机端四象限首页」开关打开时，手机端的四象限和清单视图按这个范围显示）。
 *
 * - 今天：今天到期、已逾期，以及没有填写截止日期的待办任务
 * - 近 7 天：从今天起七天之内到期、已逾期，以及没有填写截止日期的待办任务
 * - 全部：所有未完成的任务
 * 这里故意不叫「本周」：筛选条件里已经有一个按日历周计算的「本周」，两者含义不同。
 */
import type { Task } from '@/types';
import { schedulePrefsPush } from '@/lib/assistant/prefsCloud';

export type QuadRange = 'today' | 'week' | 'all';

export const QUAD_RANGES: readonly { key: QuadRange; label: string }[] = [
  { key: 'today', label: '今天' },
  { key: 'week', label: '近 7 天' },
  { key: 'all', label: '全部' },
];

const RANGE_KEY = 'tbh-tasks-quad-range';

/** 本人上次选的范围；没有选过时是「今天」。只接受已知的三个值 */
export function loadQuadRange(): QuadRange {
  try {
    const v = localStorage.getItem(RANGE_KEY);
    if (v === 'today' || v === 'week' || v === 'all') return v;
  } catch { /* 存储不可用时用默认值 */ }
  return 'today';
}

export function saveQuadRange(range: QuadRange): void {
  try { localStorage.setItem(RANGE_KEY, range); schedulePrefsPush(); } catch { /* 忽略 */ }
}

/** 日期 yyyy-mm-dd 的几天之后 */
function addDaysISO(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * 一条任务是否在范围内。已完成的任务由调用方按「显示已完成」处理，这里只看截止日期。
 * 没有截止日期的任务在工厂里很常见，所以「今天」和「近 7 天」都包含它们。
 */
export function taskInQuadRange(task: Pick<Task, 'dueDate'>, range: QuadRange, today: string): boolean {
  if (range === 'all') return true;
  if (!task.dueDate) return true;
  if (task.dueDate <= today) return true; // 今天到期和已逾期
  return range === 'week' && task.dueDate <= addDaysISO(today, 6);
}

/** 底部「任务」入口和侧栏「任务中心」上的数字：今天到期和已逾期的待办任务数量（不含没有截止日期的） */
export function todayDueCount(tasks: readonly Pick<Task, 'dueDate' | 'status'>[], today: string): number {
  return tasks.filter(t => t.status !== 'done' && t.status !== 'cancelled' && !!t.dueDate && t.dueDate <= today).length;
}
