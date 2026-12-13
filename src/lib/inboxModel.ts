/**
 * 收件箱模型（纯逻辑）
 *
 * 对标 Linear Inbox："只呈现需要我处理的"。
 * 把分散在各处、需要"我"处理的事项统一成一种条目：
 *   逾期任务 / 今日到期 / 被阻塞 / @我未读 / 待我审批目标 / AI 风险信号
 * 每种条目都有明确的"处理"与"稍后"两个动作。
 * "稍后"对任务是真实改期（UPDATE_TASK），对其他类型记录在本地 snooze 表。
 * 已删除的任务、目标不再出现在清单里（删除后它们仍留在列表中，带有 deletedAt）。
 */

import type { Task, Goal, Comment } from '@/types';
import type { RiskAlert } from '@/lib/ai/aiMorningBriefing';
import { isItemDeleted } from '@/lib/deletedItems';

export type InboxKind = 'overdue' | 'dueToday' | 'blocked' | 'mention' | 'approval' | 'risk';

export interface InboxItem {
  id: string;
  kind: InboxKind;
  title: string;
  sub?: string;
  /** 点击打开详情时的类型 */
  detailType: 'task' | 'goal' | 'project';
  detailId: string;
  /** 对应的任务 id（完成 / 改期用），非任务类为 null */
  taskId: string | null;
  /** 评论 id（标记已读用） */
  commentId: string | null;
  priority: 1 | 2 | 3; // 1 最高
  /** 目标锚点：该条目关联的目标（阶段 3「目标锚定的今日」） */
  goalId: string | null;
  goalTitle: string | null;
  goalProgress: number | null;
}

export const SNOOZE_KEY = 'tbh-inbox-snooze';
export const DISMISS_KEY = 'tbh-inbox-dismiss';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function readMap(key: string, storage?: StorageLike): Record<string, number> {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    const raw = s?.getItem(key);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

function writeMap(key: string, map: Record<string, number>, storage?: StorageLike): void {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    s?.setItem(key, JSON.stringify(map));
  } catch { /* ignore */ }
}

export function getSnoozeMap(storage?: StorageLike): Record<string, number> { return readMap(SNOOZE_KEY, storage); }
export function getDismissMap(storage?: StorageLike): Record<string, number> { return readMap(DISMISS_KEY, storage); }

/** 「条目 → 时间」的两份记录合成一份（以新的为准）；旧的那份读不出来时只用新的 */
function mergeMaps(legacy: string, next: string): string {
  try {
    const older: unknown = JSON.parse(legacy);
    if (!older || typeof older !== 'object' || Array.isArray(older)) return next;
    return JSON.stringify({ ...(older as Record<string, unknown>), ...JSON.parse(next) });
  } catch { return next; }
}

/** 某个账号专用的存储键名：同一个键名，不同账号各存一份 */
export function accountStorageKey(key: string, userId?: string): string {
  return userId ? `${key}:u:${userId}` : key;
}

/**
 * 按账号分开的存储：「稍后提醒」「忽略」的记录属于各个账号，共用一台电脑时互不影响
 * （同一条提醒对不同的人可以有不同的处理）。
 * 以前按浏览器保存的记录（没有账号后缀）仍然有效：这个账号还没有自己的记录时沿用旧的；
 * 这个账号第一次写入时以旧记录为基础，所以以前「忽略」过的条目不会重新出现。
 */
export function inboxStorage(userId?: string): StorageLike {
  const scoped = (key: string) => accountStorageKey(key, userId);
  if (!userId) return localStorage;
  return {
    getItem: (key: string) => localStorage.getItem(scoped(key)) ?? localStorage.getItem(key),
    setItem: (key: string, value: string) => {
      const legacy = localStorage.getItem(key);
      const first = !!legacy && localStorage.getItem(scoped(key)) === null;
      localStorage.setItem(scoped(key), first ? mergeMaps(legacy, value) : value);
    },
    removeItem: (key: string) => localStorage.removeItem(scoped(key)),
  };
}

/** 稍后选项 → 目标时间戳 */
export const SNOOZE_OPTIONS: { key: string; label: string; hours: number }[] = [
  { key: '3h', label: '3 小时后', hours: 3 },
  { key: 'tonight', label: '今晚 20:00', hours: -1 },
  { key: 'tomorrow', label: '明天上午', hours: -2 },
  { key: 'nextweek', label: '下周一', hours: -3 },
];

export function snoozeTargetTs(key: string, now: Date = new Date()): number {
  const opt = SNOOZE_OPTIONS.find(o => o.key === key);
  if (!opt) return now.getTime();
  const d = new Date(now);
  if (opt.hours > 0) { d.setHours(d.getHours() + opt.hours); return d.getTime(); }
  if (opt.hours === -1) { d.setHours(20, 0, 0, 0); if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1); return d.getTime(); }
  if (opt.hours === -2) { d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d.getTime(); }
  // 下周一 09:00
  const add = ((8 - d.getDay()) % 7) || 7;
  d.setDate(d.getDate() + add); d.setHours(9, 0, 0, 0);
  return d.getTime();
}

export function snoozeItem(item: InboxItem, key: string, storage?: StorageLike, now: Date = new Date()): void {
  const map = getSnoozeMap(storage);
  map[item.id] = snoozeTargetTs(key, now);
  writeMap(SNOOZE_KEY, map, storage);
}

export function dismissItem(item: InboxItem, storage?: StorageLike): void {
  const map = getDismissMap(storage);
  map[`${item.kind}:${item.id}`] = Date.now();
  writeMap(DISMISS_KEY, map, storage);
}

export function isSnoozed(item: InboxItem, snooze: Record<string, number>, now = Date.now()): boolean {
  const until = snooze[item.id];
  return typeof until === 'number' && until > now;
}

export function isDismissed(item: InboxItem, dismiss: Record<string, number>): boolean {
  return typeof dismiss[`${item.kind}:${item.id}`] === 'number';
}

export interface InboxSource {
  tasks: Task[];
  goals: Goal[];
  comments: Comment[];
  risks: RiskAlert[];
  userId: string | undefined;
  isAdmin: boolean;
  today: string;
}

const NO_GOAL = { goalId: null, goalTitle: null, goalProgress: null } as const;

/**
 * 构建收件箱条目（已按优先级排序，已过滤 snooze / dismiss 的非任务项）。
 * 任务类条目即使被 snooze（改期）也会按新的截止日自然重新归类，因此不在此过滤。
 * 已删除的任务和目标不参与：既不生成条目，也不作为其他条目关联的目标。
 */
export function buildInboxItems(src: InboxSource, snooze: Record<string, number> = {}, dismiss: Record<string, number> = {}, now = Date.now()): InboxItem[] {
  const { comments, risks, userId, isAdmin, today } = src;
  if (!userId) return [];
  const mine = (t: Task) => t.leaderId === userId || (t.supporterIds ?? []).includes(userId);
  const open = (t: Task) => t.status !== 'done' && t.status !== 'cancelled';
  // 已删除的事项不再出现（删除后它们仍留在列表里，带有 deletedAt）
  const liveTasks = src.tasks.filter(t => !isItemDeleted(t));
  const liveGoals = src.goals.filter(g => !isItemDeleted(g));
  // 评论所评论的任务或目标已删除时，这条 @我 也不再显示（项目不在输入数据里，无法判断，保持原样）
  const parentDeleted = (c: Comment) => {
    const parent = c.itemType === 'task' ? src.tasks.find(t => t.id === c.itemId)
      : c.itemType === 'goal' ? src.goals.find(g => g.id === c.itemId) : undefined;
    return parent ? isItemDeleted(parent) : false;
  };
  const goalById = new Map(liveGoals.map(g => [g.id, g]));
  const anchor = (t: Task) => {
    const g = t.goalId ? goalById.get(t.goalId) : undefined;
    return g ? { goalId: g.id, goalTitle: g.title, goalProgress: Math.round(g.progress || 0) } : NO_GOAL;
  };
  const out: InboxItem[] = [];

  for (const t of liveTasks) {
    if (!mine(t) || !open(t)) continue;
    const a = anchor(t);
    if (t.dueDate && t.dueDate < today) out.push({ id: t.id, kind: 'overdue', title: t.title, sub: `逾期 ${t.dueDate.slice(5)}`, detailType: 'task', detailId: t.id, taskId: t.id, commentId: null, priority: 1, ...a });
    else if (t.dueDate === today) out.push({ id: t.id, kind: 'dueToday', title: t.title, sub: '今天到期', detailType: 'task', detailId: t.id, taskId: t.id, commentId: null, priority: 1, ...a });
    else if (t.status === 'blocked') out.push({ id: t.id, kind: 'blocked', title: t.title, sub: `被 ${t.blockedBy?.length ?? 0} 个任务阻塞`, detailType: 'task', detailId: t.id, taskId: t.id, commentId: null, priority: 2, ...a });
  }

  for (const c of comments) {
    if (!(c.mentionedMemberIds ?? []).includes(userId) || c.isRead) continue;
    if (parentDeleted(c)) continue;
    const it: InboxItem = { id: c.id, kind: 'mention', title: c.content?.slice(0, 80) || '(无内容)', sub: `${c.memberName} · @了我`, detailType: c.itemType === 'goal' || c.itemType === 'project' ? c.itemType : 'task', detailId: c.itemId, taskId: null, commentId: c.id, priority: 1, ...NO_GOAL };
    if (!isDismissed(it, dismiss) && !isSnoozed(it, snooze, now)) out.push(it);
  }

  if (isAdmin) {
    for (const g of liveGoals) {
      if (g.approvalStatus !== 'pending') continue;
      const it: InboxItem = { id: g.id, kind: 'approval', title: g.title, sub: '目标待审批', detailType: 'goal', detailId: g.id, taskId: null, commentId: null, priority: 2, ...NO_GOAL };
      if (!isDismissed(it, dismiss) && !isSnoozed(it, snooze, now)) out.push(it);
    }
  }

  for (const r of risks) {
    if (!r.itemId) continue;
    const t = src.tasks.find(x => x.id === r.itemId);
    if (t && (isItemDeleted(t) || !mine(t))) continue; // 已删除的任务、与我无关的风险都不收
    const it: InboxItem = { id: r.itemId, kind: 'risk', title: r.itemTitle, sub: r.description.slice(0, 60), detailType: 'task', detailId: r.itemId, taskId: null, commentId: null, priority: r.severity === 'critical' ? 1 : 2, ...NO_GOAL };
    if (!isDismissed(it, dismiss) && !isSnoozed(it, snooze, now)) out.push(it);
  }

  return out.sort((a, b) => a.priority - b.priority);
}

export const INBOX_KIND_LABEL: Record<InboxKind, string> = {
  overdue: '逾期', dueToday: '今日', blocked: '阻塞', mention: '@我', approval: '审批', risk: '风险',
};
