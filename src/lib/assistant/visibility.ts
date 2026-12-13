/**
 * TBH 助手层 · 可见范围（界面分层）
 *
 * 规则（经用户确认的方案；第一阶段只在界面上统一过滤，不改数据库）：
 * - 团队整体：只显示团队任务（归属团队目标或项目，且没有被标为个人任务）。
 * - 我的：显示本人的全部任务（团队任务 + 个人任务）。
 * - 成员（仅管理员）：可以查看任意成员的「我的」；其他成员不能查看别人的「我的」。
 * - 经理、负责人的可见范围与普通成员相同。
 *
 * 说明：目前团队数据仍会同步到每个人的浏览器，这里的过滤是界面层面的。
 * 要做到数据层面的私密，需要服务端按人下发（第二阶段）。
 */
import { loadJSON, saveJSON, todayISO } from './core';

export interface VisibilityTask {
  id: string; title?: string; status?: string; dueDate?: string | null; completedAt?: string | null;
  goalId?: string | null; projectId?: string | null; tags?: string[]; leaderId?: string; supporterIds?: string[]; deletedAt?: string | null;
}
export interface VisibilityViewer { id?: string; role?: string; name?: string }
export type DataRange = 'team' | 'my' | 'member';

/** 明确标为个人任务时使用的标记（与任务上已有的里程碑标记 __milestone 同一做法，不显示为普通标签） */
export const PERSONAL_TAG = '__personal';

export function isExplicitPersonal(t: VisibilityTask): boolean { return !!t.tags && t.tags.includes(PERSONAL_TAG); }
/** 团队任务：归属团队目标或项目，并且没有被标为个人任务 */
export function isTeamTask(t: VisibilityTask): boolean { return !isExplicitPersonal(t) && !!(t.goalId || t.projectId); }
export function isPersonalTask(t: VisibilityTask): boolean { return !isTeamTask(t); }
export function involves(t: VisibilityTask, userId: string): boolean { return t.leaderId === userId || (!!t.supporterIds && t.supporterIds.includes(userId)); }

export function isManagerLike(viewer: VisibilityViewer): boolean { return viewer.role === 'admin'; }

/** 某人能否查看另一位成员的「我的」：只有管理员，或者本人 */
export function canViewMember(viewer: VisibilityViewer, targetId: string): boolean {
  if (!viewer.id) return false;
  return viewer.id === targetId || isManagerLike(viewer);
}

/** 由现有的「查看对象」状态换算数据范围 */
export function rangeFromViewing(viewingMemberId: string | null, viewerId: string | undefined): DataRange {
  if (!viewingMemberId) return 'team';
  return viewingMemberId === viewerId ? 'my' : 'member';
}

/**
 * 统一的可见范围判断：所有页面（任务中心、搜索、导出等）都应调用它，而不是各自写一套。
 * 被拒绝的查看（成员试图查看别人）返回空列表。
 */
export function visibleTasks(tasks: VisibilityTask[], viewer: VisibilityViewer, range: DataRange, targetId?: string | null): VisibilityTask[] {
  const alive = tasks.filter(t => !!t && typeof t.id === 'string' && !t.deletedAt);
  if (range === 'team') return alive.filter(isTeamTask);
  const who = range === 'member' ? targetId : viewer.id;
  if (!who) return [];
  if (range === 'member' && !canViewMember(viewer, who)) return [];
  return alive.filter(t => involves(t, who));
}

/* ================= 管理员查看成员界面（不留记录） ================= */
export interface MemberViewRecord { at: string; who: string; whoName: string; target: string }
const VIEWS_KEY = 'tbh-member-views';

/**
 * 产品决定（2026-12-13）：管理员查看成员的个人界面不留记录——本机不保存查看记录，也不给对方发通知。
 * 以前保存过的记录在这里顺手清除。下面几个函数保留原名，方便各处的调用保持不变。
 */
export function loadMemberViews(): MemberViewRecord[] {
  try { localStorage.removeItem(VIEWS_KEY); } catch { /* 存储不可用时忽略 */ }
  return [];
}
/** 不再记录查看；始终返回 false（表示没有产生新记录）。参数保留是为了各处的调用写法不变 */
export function recordMemberView(_viewer?: VisibilityViewer, _targetId?: string, _now?: Date): boolean { return false; }
/** 没有查看记录 */
export function viewsOf(_targetId?: string): MemberViewRecord[] { return []; }
/** 以前查看成员界面时发出的站内通知（现已不再产生）；界面上不再显示这类通知 */
export function isLegacyViewNotice(id: string): boolean { return typeof id === 'string' && id.startsWith('view-'); }

/* ================= 团队节奏（管理员按人查看） ================= */
export interface RhythmRow { id: string; name: string; department: string; overdue: number; dueToday: number; doneThisWeek: number; top: string; level: 'ok' | 'watch' | 'talk' }
function startOfWeekTs(today: string): number {
  const d = new Date(today + 'T00:00:00'); const dow = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow).getTime();
}
export function teamRhythm(members: { id: string; name?: string; role?: string; department?: string }[], tasks: VisibilityTask[], today: string): RhythmRow[] {
  const weekStart = startOfWeekTs(today);
  return members.filter(m => !!m && typeof m.id === 'string').map(m => {
    const mine = tasks.filter(t => !!t && !t.deletedAt && involves(t, m.id));
    const open = mine.filter(t => t.status !== 'done' && t.status !== 'cancelled');
    const overdue = open.filter(t => !!t.dueDate && t.dueDate < today).sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
    const dueToday = open.filter(t => t.dueDate === today);
    const doneThisWeek = mine.filter(t => t.status === 'done' && new Date((t.completedAt || '').replace(' ', 'T')).getTime() >= weekStart).length;
    const top = (overdue[0] || dueToday[0] || open[0] || {}).title || '—';
    return { id: m.id, name: m.name ?? m.id, department: m.department ?? '', overdue: overdue.length, dueToday: dueToday.length, doneThisWeek, top, level: overdue.length >= 2 ? 'talk' : overdue.length ? 'watch' : 'ok' };
  });
}
/** 沟通要点：只陈述事实并提出建议，不替对方做决定 */
export function rhythmMessage(row: RhythmRow): string {
  if (!row.overdue && !row.dueToday) return `本周没有逾期或今天到期的事，最重要的一件是「${row.top}」，需要我帮你协调什么吗？`;
  const parts = [row.overdue ? `${row.overdue} 件事已逾期` : '', row.dueToday ? `${row.dueToday} 件事今天到期` : ''].filter(Boolean).join('、');
  return `本周你有 ${parts}，建议先处理「${row.top}」；需要我帮你协调哪一件？`;
}
