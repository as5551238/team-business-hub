/**
 * TBH 助手层 · 优先级 / 主业务贴合度 / 最近做成的事
 *
 * 全部基于任务与目标的现有字段（截止日期、优先级、业务分类、完成时间），
 * 不需要任何人多填一项。
 */
import { loadJSON, saveJSON, todayISO } from './core';

/** 任务的最小字段集合（与 store 中的 Task 兼容） */
export interface AssistantTask {
  id: string;
  title: string;
  status: string;
  priority?: string;
  dueDate?: string | null;
  category?: string;
  goalId?: string | null;
  completedAt?: string | null;
  updatedAt?: string | null;
  blockedBy?: string[];
  leaderId?: string;
  supporterIds?: string[];
  deletedAt?: string | null;
}

export interface GoalLite { id: string; name: string; category?: string; progress?: number }

const MAIN_KEY = 'tbh-main-categories';
export const DEFAULT_MAIN_CATEGORIES = ['公司重点业务', '部门重点业务', 'N+1业务'];

/** 去掉分类名前的编号，例如「2 公司重点业务」→「公司重点业务」 */
export function normalizeCategory(c: string | undefined | null): string {
  return (c || '').replace(/^[\d\s.、)）]+/, '').trim();
}

export function getMainCategories(): string[] {
  const v = loadJSON<string[]>(MAIN_KEY, DEFAULT_MAIN_CATEGORIES);
  if (!Array.isArray(v)) return DEFAULT_MAIN_CATEGORIES;
  const list = v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map(x => x.trim());
  return list.length ? list : DEFAULT_MAIN_CATEGORIES;
}
/** 与本人有关的任务：本人负责，或本人是协作人；已删除的不算。没有登录用户时返回空 */
export function myTasks(tasks: AssistantTask[], meId: string | undefined): AssistantTask[] {
  if (!meId) return [];
  return tasks.filter(t => !!t && typeof t.id === 'string' && !t.deletedAt && (t.leaderId === meId || (!!t.supporterIds && t.supporterIds.includes(meId))));
}
export function setMainCategories(list: string[]): void { saveJSON(MAIN_KEY, list.filter(x => x.trim()).map(x => x.trim())); }

export function isMainCategory(category: string | undefined | null, mainCats: string[] = getMainCategories()): boolean {
  const n = normalizeCategory(category);
  if (!n) return false;
  return mainCats.some(m => { const mm = normalizeCategory(m); return !!mm && (n.includes(mm) || mm.includes(n)); });
}

/* ================= 优先级 ================= */
export type PriorityKind = 'loop' | 'task';
export interface PriorityInput { id: string; title: string; kind: PriorityKind; dueDate?: string | null; priority?: string; status?: string; category?: string; blocked?: boolean; isMain?: boolean }
export interface PriorityItem { id: string; title: string; kind: PriorityKind; score: number; reasons: string[]; isMain: boolean }

const PRIORITY_WEIGHT: Record<string, number> = { urgent: 5, high: 3, medium: 1, low: 0 };

/**
 * 排序依据：是否逾期、是否今天或近期到期、紧急程度、是否属于团队主业务。
 * 「闭环事项」（来自整体业务里尚未完成的关键动作）固定排在最前。
 */
export function rankPriorities(items: PriorityInput[], today: string = todayISO()): PriorityItem[] {
  const scored = items.map(t => {
    const reasons: string[] = [];
    let score = 0;
    if (t.kind === 'loop') { score += 20; reasons.push('业务闭环的关键动作'); }
    const due = t.dueDate || '';
    if (due && due < today) { const days = diffDays(due, today); score += 3 + Math.min(days, 10) * 0.2; reasons.push(`逾期 ${days} 天`); }
    else if (due === today) { score += 2; reasons.push('今天到期'); }
    else if (due && diffDays(today, due) <= 2) { score += 1; reasons.push('两天内到期'); }
    const pw = PRIORITY_WEIGHT[t.priority || ''] ?? 0;
    score += pw;
    if (t.priority === 'urgent' && due !== today) reasons.push('紧急');
    if (t.blocked) { score += 1; reasons.push('被阻塞'); }
    if (t.isMain) { score += 2; reasons.push('属于团队主业务'); }
    if (!reasons.length) reasons.push('重要不紧急');
    return { id: t.id, title: t.title, kind: t.kind, score, reasons, isMain: !!t.isMain };
  });
  return scored.sort((a, b) => b.score - a.score);
}

/** 把 store 里的任务转换成优先级输入（只取未完成的） */
export function tasksToPriorities(tasks: AssistantTask[], mainCats: string[] = getMainCategories()): PriorityInput[] {
  return tasks.filter(t => t.status !== 'done' && t.status !== 'cancelled').map(t => ({
    id: t.id, title: t.title, kind: 'task', dueDate: t.dueDate, priority: t.priority, status: t.status, category: t.category,
    blocked: t.status === 'blocked' || (t.blockedBy?.length ?? 0) > 0, isMain: isMainCategory(t.category, mainCats),
  }));
}

function diffDays(from: string, to: string): number {
  const a = new Date(from + 'T00:00:00').getTime(); const b = new Date(to + 'T00:00:00').getTime();
  return Math.max(0, Math.round((b - a) / 86400000));
}

/* ================= 主业务贴合度 ================= */
export interface Alignment { pct: number; main: number; total: number; byCategory: Record<string, number> }

/**
 * 本周的工作里，有多少落在团队主业务上。
 * 统计范围：未完成的任务 + 最近 7 天完成的任务。
 */
export function computeAlignment(tasks: AssistantTask[], mainCats: string[] = getMainCategories(), today: string = todayISO()): Alignment {
  const since = new Date(today + 'T00:00:00').getTime() - 7 * 86400000;
  const inScope = tasks.filter(t => {
    if (t.status === 'cancelled') return false;
    if (t.status === 'done') { const ts = new Date((t.completedAt || t.updatedAt || '').replace(' ', 'T')).getTime(); return Number.isFinite(ts) && ts >= since; }
    return true;
  });
  const byCategory: Record<string, number> = {};
  let main = 0;
  for (const t of inScope) {
    const key = normalizeCategory(t.category) || '未分类';
    byCategory[key] = (byCategory[key] || 0) + 1;
    if (isMainCategory(t.category, mainCats)) main++;
  }
  return { pct: inScope.length ? Math.round(main / inScope.length * 100) : 0, main, total: inScope.length, byCategory };
}

/* ================= 最近做成的事 ================= */
export interface WinItem { id: string; title: string; when: string; goalId: string | null; kind: 'task' | 'goal' | 'inbox' | 'loop' }

/** 从任务完成记录里取出最近几天做成的事 */
export function computeWins(tasks: AssistantTask[], withinDays = 3, today: string = todayISO()): WinItem[] {
  const since = new Date(today + 'T00:00:00').getTime() - withinDays * 86400000;
  return tasks.filter(t => t.status === 'done').map(t => ({ t, ts: new Date((t.completedAt || t.updatedAt || '').replace(' ', 'T')).getTime() }))
    .filter(x => Number.isFinite(x.ts) && x.ts >= since)
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 8)
    .map(x => ({ id: x.t.id, title: x.t.title, when: relativeWhen(x.ts, today), goalId: x.t.goalId ?? null, kind: 'task' as const }));
}

function relativeWhen(ts: number, today: string): string {
  const dayStart = new Date(today + 'T00:00:00').getTime();
  const diff = Math.round((dayStart - ts) / 86400000);
  if (diff < 1) { const d = new Date(ts); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
  if (diff < 2) return '昨天';
  return `${diff} 天前`;
}

/* ================= 本周进步（与自己的上周比） ================= */
export interface WeeklyProgress { completedThisWeek: number; completedLastWeek: number; avgProgressThisWeek: number; avgProgressLastWeek: number; overdueNow: number; overdueLastWeek: number }

/**
 * 用任务的完成时间计算本周与上周的完成数。
 * 目标平均进度与逾期数的周比较需要上周的快照（见 progressSnap），本函数只负责完成数。
 */
export function computeWeeklyProgress(tasks: AssistantTask[], today: string = todayISO()): Pick<WeeklyProgress, 'completedThisWeek' | 'completedLastWeek'> {
  const dayStart = new Date(today + 'T00:00:00').getTime();
  const weekStart = startOfWeek(dayStart); const lastWeekStart = weekStart - 7 * 86400000;
  let thisW = 0, lastW = 0;
  for (const t of tasks) {
    if (t.status !== 'done') continue;
    const ts = new Date((t.completedAt || '').replace(' ', 'T')).getTime();
    if (!Number.isFinite(ts)) continue;
    if (ts >= weekStart && ts < weekStart + 7 * 86400000) thisW++;
    else if (ts >= lastWeekStart && ts < weekStart) lastW++;
  }
  return { completedThisWeek: thisW, completedLastWeek: lastW };
}

/** 周一 00:00 作为一周的起点 */
export function startOfWeek(ts: number): number {
  const d = new Date(ts); const dow = (d.getDay() + 6) % 7; // 周一=0
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow).getTime();
}
