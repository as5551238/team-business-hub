/**
 * 「本周和以后」卡片的内容规则（工作台合并），只放规则、不依赖界面
 *
 * 列出今天以后到期、还没有完成的任务：
 * - 近 7 天：到期日在今天之后、7 天之内（含第 7 天）
 * - 更晚：7 天以后到期
 * 每一组里按到期日从早到晚排列。
 *
 * 今天到期的任务在「我的今日」的「到期今日」里，已经逾期的在「逾期未完」里，这里都不重复列出。
 *
 * 列出谁的任务由 scope 决定：
 * - 默认：只列与 userId 有关的任务（本人负责，或者本人是协作人），与「我的今日」的其他卡片相同
 * - everyone 为 true：列出传入的全部任务。给管理员用：调用方按当前查看的范围传入任务，
 *   团队整体视图下是整个团队的任务，查看某位成员时是这位成员的任务
 * 已删除的任务在哪种情况下都不列出。
 *
 * 「今天」按本地日期算：调用方可以传入，不传时用本地日期（lib/assistant/core 的 todayISO）。
 * 不能用世界时（UTC）的日期，否则在北京时间 0 点到 8 点之间会把日期算错一天。
 */
import { todayISO } from '@/lib/assistant/core';

/** 计算规则需要的信息 */
export interface UpcomingItem {
  id: string;
  dueDate?: string | null;
  status?: string | null;
  deletedAt?: string | null;
  leaderId?: string | null;
  supporterIds?: string[] | null;
}

/** 分组结果里的一项：到期日一定有，所以这里不再是 null */
export type UpcomingDueItem<I> = I & { dueDate: string };

/** 分组结果：soon 是近 7 天内到期的，later 是更晚到期的 */
export interface UpcomingGroups<I> { soon: UpcomingDueItem<I>[]; later: UpcomingDueItem<I>[] }

/** 列出谁的任务 */
export interface UpcomingScope {
  /**
   * true：列出传入的全部任务，不再按「与 userId 有关」筛选（管理员用，调用方已经按查看的范围传入任务）。
   * 不传或 false：只列 userId 负责或参与的任务。
   */
  everyone?: boolean;
}

/** 「近 7 天」的天数 */
export const SOON_DAYS = 7;

/** 某一天（YYYY-MM-DD）之后第 n 天，同样写成 YYYY-MM-DD */
export function addDays(day: string, n: number): string {
  const time = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(time) ? day : new Date(time + n * 86400000).toISOString().slice(0, 10);
}

/** 从 today 到 day 相隔几天：1 表示明天，0 表示同一天 */
export function daysUntil(day: string, today: string): number {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
}

/**
 * 列表里每一项前面的时间说明：
 * 近 7 天的写「明天」「3天后」；更晚的写「12月25日」，不是今年的写「2027年1月5日」
 */
export function dueLabel(day: string, today: string, group: 'soon' | 'later'): string {
  const [year, month, date] = day.split('-').map(Number);
  if (group === 'later') {
    return year === Number(today.slice(0, 4)) ? `${month}月${date}日` : `${year}年${month}月${date}日`;
  }
  const left = daysUntil(day, today);
  return left === 1 ? '明天' : `${left}天后`;
}

/** 与某人有关：本人负责，或者本人是协作人 */
function involves(item: UpcomingItem, userId: string): boolean {
  return item.leaderId === userId || !!item.supporterIds && item.supporterIds.includes(userId);
}

function isOpen(item: UpcomingItem): boolean {
  return item.status !== 'done' && item.status !== 'cancelled';
}

function byDueDate(a: { dueDate: string }, b: { dueDate: string }): number {
  return a.dueDate.localeCompare(b.dueDate);
}

/**
 * 把今天以后到期的任务分成「近 7 天」和「更晚」两组。
 * items 是任务，userId 是本人；today 是今天的日期（YYYY-MM-DD，按本地日期），不传时取本地的今天。
 * 不传 scope 时只列与本人有关的任务；传 { everyone: true } 时列出 items 里的全部任务。
 * 没有登录用户时两组都是空的。不会改动传入的列表。
 */
export function splitUpcoming<I extends UpcomingItem>(
  items: readonly I[], userId: string | undefined, today: string = todayISO(), scope: UpcomingScope = {},
): UpcomingGroups<I> {
  const weekEnd = addDays(today, SOON_DAYS);
  const upcoming = items.filter((item): item is UpcomingDueItem<I> =>
    !!userId && typeof item.dueDate === 'string' && item.dueDate > today && !item.deletedAt && isOpen(item)
    && (scope.everyone === true || involves(item, userId)));
  const soon = upcoming.filter(item => item.dueDate <= weekEnd);
  const later = upcoming.filter(item => item.dueDate > weekEnd);
  return { soon: soon.sort(byDueDate), later: later.sort(byDueDate) };
}
