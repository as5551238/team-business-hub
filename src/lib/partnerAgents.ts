/**
 * 伙伴（个人伙伴 / 团队伙伴）的计算逻辑 — 纯函数
 *
 * - 只读取传入的数据，不修改任何事项；不读写存储；不依赖 React
 * - 「自己的事」= 我负责（leaderId）或参与（supporterIds）的任务 / 目标 / 项目
 * - 「未完成」= 未删除、未完成、未取消（与回顾面板的统计口径一致）
 * - 「高优先级」= 优先级为 high 或 urgent（与详情面板、项目页的口径一致）
 * - 一周从周一到周日
 * - 日期、优先级等字段缺失或无法解析时，不参与对应的判断，也不会抛错
 * - 伙伴没有耗时数据：这里不估算、不输出任何「节省了多少分钟」之类的数字
 */
import type { Task, Goal, Project, Member, Comment } from '@/types';
import { METHODS } from '@/lib/methods';
import { isManagerRole } from '@/lib/roleUtils';

/** 事项类型 */
export type PartnerItemKind = 'task' | 'goal' | 'project';

export interface PartnerData {
  tasks: Task[];
  goals: Goal[];
  projects: Project[];
  members: Member[];
  comments?: Comment[];
}

// ── 容错的基础工具 ──

const DAY_MS = 86400000;

/** 数组字段缺失或不是数组时返回空数组，并过滤掉空值 */
function rows<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value.filter((x): x is T => x != null) : [];
}

function two(n: number): string {
  return String(n).padStart(2, '0');
}

/** 本地日历日的序号，相邻两天相差 1 */
function dayNumberOf(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
}

/**
 * 某个日期所在「本地日历日」的序号。
 * 纯日期（YYYY-MM-DD）直接按年月日取值：new Date('2026-12-06') 会按 UTC 零点解析，在西时区会落到前一天。
 * 无法解析时返回 null。
 */
function dayIndex(value: unknown): number | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : dayNumberOf(value);
  }
  if (typeof value !== 'string') return null;
  const plain = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value.trim());
  if (plain) {
    const ms = Date.UTC(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3]));
    // 2 月 30 日这类不存在的日期不算有效日期
    const date = new Date(ms);
    const normalized = `${date.getUTCFullYear()}-${two(date.getUTCMonth() + 1)}-${two(date.getUTCDate())}`;
    return normalized === `${plain[1]}-${two(Number(plain[2]))}-${two(Number(plain[3]))}` ? ms / DAY_MS : null;
  }
  return timeDay(value);
}

/** 时间戳字符串对应的毫秒数；无法解析时返回 null */
function timeMs(value: unknown): number | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value !== 'string' || !value.trim()) return null;
  // 兼容「2026-12-08 10:00:00」这种用空格分隔的写法
  const time = new Date(value.trim().replace(' ', 'T')).getTime();
  return Number.isFinite(time) ? time : null;
}

/** 毫秒时间戳对应的日序号；无法解析时返回 null */
function timeDay(value: unknown): number | null {
  const ms = timeMs(value);
  return ms === null ? null : dayNumberOf(new Date(ms));
}

/** 日序号的展示文字，统一成 YYYY-MM-DD */
function dayText(index: number): string {
  const d = new Date(index * DAY_MS);
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
}

function titleOf(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value.trim() : '（未命名）';
}

function isOpen(item: { status?: string; deletedAt?: string } | null | undefined): boolean {
  return !!item && !item.deletedAt && item.status !== 'done' && item.status !== 'cancelled';
}

function isDone(item: { status?: string; deletedAt?: string } | null | undefined): boolean {
  return !!item && !item.deletedAt && item.status === 'done';
}

/** 这件事是否由我负责或参与 */
export function involves(item: { leaderId?: string; supporterIds?: string[] } | null | undefined, userId: string): boolean {
  if (!item || !userId) return false;
  return item.leaderId === userId || rows(item.supporterIds).includes(userId);
}

/** 高优先级 = high 或 urgent */
export function isHighPriority(priority: unknown): boolean {
  return priority === 'high' || priority === 'urgent';
}

const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

const STATUS_LABELS: Record<string, string> = {
  todo: '未开始',
  in_progress: '进行中',
  done: '已完成',
  blocked: '受阻',
  cancelled: '已取消',
};

const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'];

function nameOfMember(members: Member[] | undefined, id: unknown): string {
  if (typeof id !== 'string' || !id) return '未指定';
  const name = rows(members).find(m => m.id === id)?.name;
  return typeof name === 'string' && name.trim() ? name.trim() : '未知';
}

function activeMembers(members: Member[] | undefined): Member[] {
  return rows(members).filter(m => typeof m.id === 'string' && m.id && m.status === 'active');
}

/** 我负责或参与的未完成任务 */
function openTasksOf(tasks: Task[] | undefined, userId: string): Task[] {
  return rows(tasks).filter(t => isOpen(t) && involves(t, userId));
}

// ── 一周的范围 ──

export interface WeekRange {
  /** 周一的日序号 */
  start: number;
  /** 周日的日序号 */
  end: number;
}

/** 某个时刻所在那一周（周一到周日） */
export function weekRangeOf(now: Date): WeekRange {
  const today = dayNumberOf(now);
  const weekday = new Date(today * DAY_MS).getUTCDay(); // 0 = 周日
  const start = today - ((weekday + 6) % 7);
  return { start, end: start + 6 };
}

function inWeek(day: number | null, week: WeekRange): boolean {
  return day !== null && day >= week.start && day <= week.end;
}

// ── 今日简报 ──

export interface BriefItem {
  id: string;
  kind: PartnerItemKind;
  title: string;
  /** 出现在这里的原因，例如「已逾期 2 天」「今天到期」「张三 @了你」 */
  reason: string;
}

export interface TodayBrief {
  /** 今天日期，例如「2026年12月8日 周二」 */
  dateText: string;
  /** 今天最重要的 3 件事：逾期或今天到期的优先 */
  top: BriefItem[];
  /** 等你回应的事：别人在我负责或参与的事项下 @ 了我，我还没有回复 */
  waiting: BriefItem[];
  /** 明天到期的事 */
  tomorrow: BriefItem[];
}

/** 今天最重要的几件事 */
export const TODAY_TOP_SIZE = 3;

export function todayDateText(now: Date): string {
  return `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 周${WEEKDAY_NAMES[now.getDay()] ?? ''}`;
}

function dueReason(due: number | null, today: number, kind: PartnerItemKind): string {
  if (due === null) return '未设截止日期';
  const verb = kind === 'task' ? '到期' : '截止';
  if (due < today) return kind === 'task' ? `已逾期 ${today - due} 天` : `已过截止日 ${today - due} 天`;
  if (due === today) return `今天${verb}`;
  return `${due - today} 天后${verb}`;
}

interface TopCandidate {
  item: BriefItem;
  /** 0 已逾期 / 今天截止的目标和项目；1 今天到期；2 以后到期；3 没有截止日期 */
  tier: number;
  priority: number;
  due: number | null;
}

function buildTop(data: PartnerData, userId: string, today: number): BriefItem[] {
  const candidates: TopCandidate[] = [];

  for (const task of openTasksOf(data.tasks, userId)) {
    const due = dayIndex(task.dueDate);
    const tier = due === null ? 3 : due < today ? 0 : due === today ? 1 : 2;
    candidates.push({
      item: { id: task.id, kind: 'task', title: titleOf(task.title), reason: dueReason(due, today, 'task') },
      tier,
      priority: PRIORITY_RANK[task.priority] ?? PRIORITY_RANK.medium,
      due,
    });
  }

  // 已经过了截止日、或今天截止的目标和项目，同样算今天要面对的事
  const addEnding = (list: Project[] | Goal[] | undefined, kind: PartnerItemKind) => {
    for (const row of rows<Project | Goal>(list)) {
      if (!isOpen(row) || !involves(row, userId)) continue;
      const end = dayIndex(row.endDate);
      if (end === null || end > today) continue;
      candidates.push({
        item: { id: row.id, kind, title: titleOf(row.title), reason: dueReason(end, today, kind) },
        tier: end < today ? 0 : 1,
        priority: PRIORITY_RANK[row.priority] ?? PRIORITY_RANK.medium,
        due: end,
      });
    }
  };
  addEnding(data.projects, 'project');
  addEnding(data.goals, 'goal');

  candidates.sort((a, b) =>
    a.tier - b.tier
    || a.priority - b.priority
    || (a.due ?? Number.POSITIVE_INFINITY) - (b.due ?? Number.POSITIVE_INFINITY)
    || (a.item.kind === 'task' ? 0 : 1) - (b.item.kind === 'task' ? 0 : 1)
    || a.item.title.localeCompare(b.item.title, 'zh-CN'),
  );
  return candidates.slice(0, TODAY_TOP_SIZE).map(c => c.item);
}

function buildWaiting(data: PartnerData, userId: string): BriefItem[] {
  const targets = new Map<string, { id: string; kind: PartnerItemKind; title: string; owner: { leaderId?: string; supporterIds?: string[] } }>();
  const addTargets = (list: Project[] | Goal[] | Task[] | undefined, kind: PartnerItemKind) => {
    for (const row of rows<Project | Goal | Task>(list)) targets.set(`${kind}:${row.id}`, { id: row.id, kind, title: titleOf(row.title), owner: row });
  };
  addTargets(data.tasks, 'task');
  addTargets(data.goals, 'goal');
  addTargets(data.projects, 'project');

  // 我在每个事项下最后一次回复的时间
  const lastReplyOfMine = new Map<string, number>();
  // 别人 @ 我、且时间最早的评论：事项 id → { 时间, 说明 }
  const earliestMention = new Map<string, { at: number; reason: string }>();

  for (const comment of rows(data.comments)) {
    const key = `${comment.itemType}:${comment.itemId}`;
    const at = timeMs(comment.createdAt);
    if (at === null) continue;
    if (comment.memberId === userId) {
      if (at > (lastReplyOfMine.get(key) ?? Number.NEGATIVE_INFINITY)) lastReplyOfMine.set(key, at);
      continue;
    }
    const target = targets.get(key);
    if (!target || !involves(target.owner, userId)) continue;
    if (!rows(comment.mentionedMemberIds).includes(userId)) continue;
    const current = earliestMention.get(key);
    if (current && current.at <= at) continue;
    const author = (typeof comment.memberName === 'string' && comment.memberName.trim()) || nameOfMember(data.members, comment.memberId);
    earliestMention.set(key, { at, reason: `${author} @了你` });
  }

  const waiting: BriefItem[] = [];
  for (const [key, mention] of earliestMention) {
    // 我在这条评论之后已经回复过，就不算等我回应
    if (mention.at <= (lastReplyOfMine.get(key) ?? Number.NEGATIVE_INFINITY)) continue;
    const target = targets.get(key);
    if (target) waiting.push({ id: target.id, kind: target.kind, title: target.title, reason: mention.reason });
  }
  return waiting.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
}

function buildTomorrow(data: PartnerData, userId: string, tomorrow: number): BriefItem[] {
  const list: BriefItem[] = [];
  for (const task of openTasksOf(data.tasks, userId)) {
    if (dayIndex(task.dueDate) === tomorrow) list.push({ id: task.id, kind: 'task', title: titleOf(task.title), reason: '明天到期' });
  }
  const addEnding = (items: Project[] | Goal[] | undefined, kind: PartnerItemKind) => {
    for (const row of rows<Project | Goal>(items)) {
      if (isOpen(row) && involves(row, userId) && dayIndex(row.endDate) === tomorrow) {
        list.push({ id: row.id, kind, title: titleOf(row.title), reason: '明天截止' });
      }
    }
  };
  addEnding(data.projects, 'project');
  addEnding(data.goals, 'goal');
  return list.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
}

/** 今日简报：只根据当前用户自己的任务、目标、项目计算 */
export function buildTodayBrief(data: PartnerData, userId: string, now: Date): TodayBrief {
  const today = dayNumberOf(now);
  return {
    dateText: todayDateText(now),
    top: buildTop(data, userId, today),
    waiting: buildWaiting(data, userId),
    tomorrow: buildTomorrow(data, userId, today + 1),
  };
}

// ── 替你跟踪 ──

export interface TrackingItem {
  id: string;
  kind: PartnerItemKind;
  title: string;
  /** 状态，例如「已逾期 3 天」「8 天没有更新」 */
  status: string;
  /** 补充说明 */
  detail: string;
}

export interface TrackingList {
  /** 我负责且已逾期的任务 */
  overdue: TrackingItem[];
  /** 有参与人且今天到期的任务 */
  dueToday: TrackingItem[];
  /** 我负责且超过 7 天没有更新的项目 */
  staleProjects: TrackingItem[];
}

/** 项目超过这么多天没有更新，算需要留意 */
export const PROJECT_STALE_DAYS = 7;

/** 「有参与人」= 负责人之外还有参与人，或我之外还有别人（负责人 + 参与人不少于 2 人） */
function participantsOf(task: Task): string[] {
  const ids = [task.leaderId, ...rows(task.supporterIds)].filter((id, index, all): id is string => typeof id === 'string' && !!id && all.indexOf(id) === index);
  return ids;
}

function buildOverdue(tasks: Task[] | undefined, userId: string, today: number): TrackingItem[] {
  const list: { item: TrackingItem; days: number }[] = [];
  for (const task of rows(tasks)) {
    if (!isOpen(task) || task.leaderId !== userId) continue;
    const due = dayIndex(task.dueDate);
    if (due === null || due >= today) continue;
    const days = today - due;
    list.push({
      item: {
        id: task.id,
        kind: 'task',
        title: titleOf(task.title),
        status: `已逾期 ${days} 天`,
        detail: `${STATUS_LABELS[task.status] ?? '未知'} · 截止 ${dayText(due)}`,
      },
      days,
    });
  }
  // 逾期越久的排在越前面
  list.sort((a, b) => b.days - a.days || a.item.title.localeCompare(b.item.title, 'zh-CN'));
  return list.map(x => x.item);
}

function buildDueToday(tasks: Task[] | undefined, members: Member[] | undefined, userId: string, today: number): TrackingItem[] {
  const list: TrackingItem[] = [];
  for (const task of openTasksOf(tasks, userId)) {
    if (dayIndex(task.dueDate) !== today) continue;
    const participants = participantsOf(task);
    if (participants.length < 2) continue;
    list.push({
      id: task.id,
      kind: 'task',
      title: titleOf(task.title),
      status: '今天到期',
      detail: `参与：${participants.map(id => nameOfMember(members, id)).join('、')}`,
    });
  }
  return list.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
}

function buildStaleProjects(projects: Project[] | undefined, userId: string, today: number): TrackingItem[] {
  const list: { item: TrackingItem; days: number }[] = [];
  for (const project of rows(projects)) {
    if (!isOpen(project) || project.leaderId !== userId) continue;
    const last = dayIndex(project.updatedAt) ?? dayIndex(project.createdAt);
    // 两个时间都没有时无法判断，不列入
    if (last === null) continue;
    const days = today - last;
    if (days <= PROJECT_STALE_DAYS) continue;
    list.push({
      item: {
        id: project.id,
        kind: 'project',
        title: titleOf(project.title),
        status: `${days} 天没有更新`,
        detail: `进度 ${Math.round(typeof project.progress === 'number' && Number.isFinite(project.progress) ? Math.min(100, Math.max(0, project.progress)) : 0)}%`,
      },
      days,
    });
  }
  list.sort((a, b) => b.days - a.days || a.item.title.localeCompare(b.item.title, 'zh-CN'));
  return list.map(x => x.item);
}

/** 替你跟踪：用现有数据推导出来的三张清单 */
export function buildTracking(data: PartnerData, userId: string, now: Date): TrackingList {
  const today = dayNumberOf(now);
  return {
    overdue: buildOverdue(data.tasks, userId, today),
    dueToday: buildDueToday(data.tasks, data.members, userId, today),
    staleProjects: buildStaleProjects(data.projects, userId, today),
  };
}

// ── 本周替你处理的事 ──

/** 伙伴没有耗时数据时显示的说明 */
export const NO_TIME_LOG_TEXT = '暂无耗时记录，上线后按实际耗时统计';

export interface WeekStats {
  /** 本周我完成的任务数 */
  completedTasks: number;
  /** 本周我参与的评论数：我发表的、@ 我的，或所在事项由我负责或参与 */
  commentsInvolved: number;
  /** 本周完成的目标数 */
  goalsDone: number;
  /** 本周完成的项目数 */
  projectsDone: number;
  /** 关于耗时的说明 */
  timeNote: string;
}

function completedDayOf(task: Task): number | null {
  // 完成时间缺失时退回到最后更新时间
  return timeDay(task.completedAt) ?? timeDay(task.updatedAt);
}

function commentsOf(data: PartnerData, week: WeekRange): Comment[] {
  return rows(data.comments).filter(c => inWeek(dayIndex(c.createdAt), week));
}

function commentInvolves(data: PartnerData, comment: Comment, userId: string): boolean {
  if (!userId) return false;
  if (comment.memberId === userId || rows(comment.mentionedMemberIds).includes(userId)) return true;
  const item = comment.itemType === 'task'
    ? rows(data.tasks).find(t => t.id === comment.itemId)
    : comment.itemType === 'goal'
      ? rows(data.goals).find(g => g.id === comment.itemId)
      : comment.itemType === 'project'
        ? rows(data.projects).find(p => p.id === comment.itemId)
        : undefined;
  return involves(item, userId);
}

export function buildWeekStats(data: PartnerData, userId: string, now: Date): WeekStats {
  const week = weekRangeOf(now);
  const completedTasks = rows(data.tasks).filter(t => isDone(t) && involves(t, userId) && inWeek(completedDayOf(t), week)).length;
  const commentsInvolved = commentsOf(data, week).filter(c => commentInvolves(data, c, userId)).length;
  const doneInWeek = (list: Project[] | Goal[] | undefined) => rows<Project | Goal>(list).filter(row => isDone(row) && involves(row, userId) && inWeek(timeDay(row.updatedAt), week)).length;
  return {
    completedTasks,
    commentsInvolved,
    goalsDone: doneInWeek(data.goals),
    projectsDone: doneInWeek(data.projects),
    timeNote: NO_TIME_LOG_TEXT,
  };
}

// ── 老师 ──

export interface TutorPoint {
  /** 步骤代号，例如 D2 */
  code: string;
  title: string;
  /** 完成条件 */
  criteria: string;
}

const TUTOR_METHOD_NAME = '8D 问题解决';
/** 取第 2、4、6 步（下标从 0 开始） */
const TUTOR_STEP_INDEXES = [1, 3, 5];

/** 老师给出的方法要点：「8D 问题解决」的第 2、4、6 步 */
export function tutorPoints(): TutorPoint[] {
  const method = METHODS.find(m => m?.name === TUTOR_METHOD_NAME);
  if (!method || !Array.isArray(method.steps)) return [];
  const points: TutorPoint[] = [];
  for (const index of TUTOR_STEP_INDEXES) {
    const step = method.steps[index];
    if (!step) continue;
    points.push({ code: step.code, title: step.title, criteria: step.criteria });
  }
  return points;
}

/** 练习提交后给出的反馈（固定文字，由上面的完成条件拼出来，不是 AI 生成的） */
export function tutorFeedback(points: TutorPoint[] = tutorPoints()): string {
  if (points.length === 0) return '练习已收到。';
  const lines = points.map(point => `${point.code} ${point.title}：${point.criteria}`);
  return `练习已收到。请对照完成条件逐条自查：\n${lines.join('\n')}\n每一条都能打勾，这几步就算完成；有一条打不上勾，就回到那一步补充。`;
}

// ── 本周个人复盘 ──

export interface PersonalReview {
  /** 本周完成数（任务） */
  completed: number;
  /** 本周完成的任务里高优先级的件数 */
  highPriorityCount: number;
  /** 高优先级任务占本周完成数的百分比（0–100 的整数）；本周没有完成记录时为 0 */
  highPriorityRate: number;
  /** 当前已逾期的任务数 */
  overdue: number;
  /** 未完成的高优先级任务数 */
  openHighPriority: number;
  /** 一条建议 */
  suggestion: string;
}

function percent(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

export function buildPersonalReview(data: PartnerData, userId: string, now: Date): PersonalReview {
  const week = weekRangeOf(now);
  const today = dayNumberOf(now);

  const doneThisWeek = rows(data.tasks).filter(t => isDone(t) && involves(t, userId) && inWeek(completedDayOf(t), week));
  const open = openTasksOf(data.tasks, userId);
  const overdue = open.filter(t => {
    const due = dayIndex(t.dueDate);
    return due !== null && due < today;
  }).length;
  const openHighPriority = open.filter(t => isHighPriority(t.priority)).length;

  const completed = doneThisWeek.length;
  const highPriorityCount = doneThisWeek.filter(t => isHighPriority(t.priority)).length;
  const highPriorityRate = percent(highPriorityCount, completed);

  let suggestion: string;
  if (overdue > 0) {
    suggestion = `先处理 ${overdue} 件已逾期的任务，再开始新的事；完成后记得更新状态。`;
  } else if (completed === 0) {
    suggestion = openHighPriority > 0
      ? `本周还没有完成记录，下周从 ${openHighPriority} 件高优先级的任务里挑一件先完成。`
      : '本周还没有完成记录。如果有做完的事，记得把状态改成已完成，伙伴才能统计到。';
  } else if (highPriorityRate < 50) {
    suggestion = openHighPriority > 0
      ? '本周完成的事里，高优先级的不到一半。下周先把高优先级的任务排在前面。'
      : '本周完成的事以常规事项为主。下周开始前先想一想：哪件事最重要，把它标成高优先级。';
  } else {
    suggestion = '本周完成的事大多（或全部）是高优先级的，保持这个节奏，下周继续先做重要的事。';
  }

  return { completed, highPriorityCount, highPriorityRate, overdue, openHighPriority, suggestion };
}

// ── 精力分布 ──

export interface FocusRow {
  memberId: string;
  name: string;
  /** 未完成任务数 */
  open: number;
  /** 其中高优先级的任务数 */
  high: number;
  /** 高优先级占未完成任务的比例（0–100 的整数）；没有未完成任务时为 null */
  rate: number | null;
}

/** 每位成员名下高优先级任务占其未完成任务的比例。只用于帮助调整，不用于评价 */
export function buildFocus(data: PartnerData): FocusRow[] {
  const list = activeMembers(data.members).map((member): FocusRow => {
    const open = rows(data.tasks).filter(t => isOpen(t) && involves(t, member.id));
    const high = open.filter(t => isHighPriority(t.priority)).length;
    return { memberId: member.id, name: titleOf(member.name), open: open.length, high, rate: open.length > 0 ? percent(high, open.length) : null };
  });
  // 比例高的排在前面，没有未完成任务的排在最后
  return list.sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || a.name.localeCompare(b.name, 'zh-CN'));
}

// ── 跨目标、跨项目的发现 ──

export type CrossFindingKind = 'duplicate' | 'bottleneck';

export interface CrossFinding {
  kind: CrossFindingKind;
  title: string;
  detail: string;
  /** 相关事项的 id */
  ids: string[];
}

/** 同一个人参与这么多项及以上未完成任务，提示可能成为瓶颈 */
export const BOTTLENECK_MIN = 3;

/** 名称或描述相似到这个程度（0–1），视为明显相似 */
export const DUPLICATE_SIMILARITY = 0.7;
/** 太短的文字不做相似判断 */
const DUPLICATE_MIN_LENGTH = 4;

/** 去掉空白和标点符号，统一成小写 */
function normalizeText(value: unknown): string {
  return typeof value === 'string' ? value.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '') : '';
}

function bigrams(text: string): Set<string> {
  const set = new Set<string>();
  for (let i = 0; i + 1 < text.length; i += 1) set.add(text.slice(i, i + 2));
  return set;
}

/** 两个文字的相似程度（0–1）：其中一个包含另一个，或相邻两个字的重合度足够高 */
export function textSimilarity(a: unknown, b: unknown): number {
  const left = normalizeText(a);
  const right = normalizeText(b);
  if (left.length < DUPLICATE_MIN_LENGTH || right.length < DUPLICATE_MIN_LENGTH) return 0;
  if (left === right) return 1;
  if (left.includes(right) || right.includes(left)) return 1;
  const leftGrams = bigrams(left);
  const rightGrams = bigrams(right);
  if (leftGrams.size === 0 || rightGrams.size === 0) return 0;
  let common = 0;
  for (const gram of leftGrams) if (rightGrams.has(gram)) common += 1;
  return (2 * common) / (leftGrams.size + rightGrams.size);
}

function isSimilarPair(a: { title: unknown; description: unknown }, b: { title: unknown; description: unknown }): boolean {
  return textSimilarity(a.title, b.title) >= DUPLICATE_SIMILARITY
    || textSimilarity(a.description, b.description) >= DUPLICATE_SIMILARITY;
}

function findDuplicates(projects: Project[] | undefined): CrossFinding[] {
  const list = rows(projects).filter(p => !p.deletedAt && p.status !== 'cancelled' && p.status !== 'done');
  const findings: CrossFinding[] = [];
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i];
      const b = list[j];
      if (!isSimilarPair(a, b)) continue;
      findings.push({
        kind: 'duplicate',
        title: `「${titleOf(a.title)}」和「${titleOf(b.title)}」很相似`,
        detail: '两个项目的名称或描述高度相似，可能是重复建立的项目。建议确认一下是否需要合并。',
        ids: [a.id, b.id],
      });
    }
  }
  return findings;
}

function findBottlenecks(tasks: Task[] | undefined, members: Member[] | undefined): CrossFinding[] {
  const byMember = new Map<string, Task[]>();
  for (const task of rows(tasks)) {
    if (!isOpen(task)) continue;
    for (const id of new Set(rows(task.supporterIds))) {
      if (!id || id === task.leaderId) continue;
      const list = byMember.get(id) ?? [];
      list.push(task);
      byMember.set(id, list);
    }
  }
  const findings: CrossFinding[] = [];
  for (const [memberId, list] of byMember) {
    if (list.length < BOTTLENECK_MIN) continue;
    const titles = list.map(t => titleOf(t.title)).sort((x, y) => x.localeCompare(y, 'zh-CN'));
    findings.push({
      kind: 'bottleneck',
      title: `${nameOfMember(members, memberId)} 同时参与 ${list.length} 项未完成任务`,
      detail: `任务：${titles.slice(0, 3).join('、')}${titles.length > 3 ? ' 等' : ''}。多件事都依赖同一个人，可能成为瓶颈，建议看看能不能分给其他人。`,
      ids: list.map(t => t.id).sort(),
    });
  }
  return findings.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
}

/** 跨目标、跨项目的发现：可能重复的项目、可能成为瓶颈的参与人 */
export function buildCrossFindings(data: PartnerData): CrossFinding[] {
  return [...findDuplicates(data.projects), ...findBottlenecks(data.tasks, data.members)];
}

// ── 每位成员的情况 ──

export interface MemberSignals {
  memberId: string;
  name: string;
  /** 他负责且已逾期的任务数 */
  overdue: number;
  /** 他负责且今天到期的任务数 */
  dueToday: number;
  /** 和他有关、还没有人接的求助数 */
  unclaimedHelp: number;
  /** 本周他完成的任务数 */
  doneThisWeek: number;
  /** 他负责且处于受阻状态的任务 */
  blockedTitles: string[];
  /** 他作为参与人的未完成任务数 */
  supportingOpen: number;
}

/** 求助任务：标题以「求助：」开头 */
export function isHelpRequest(task: Pick<Task, 'title'>): boolean {
  return typeof task?.title === 'string' && /^求助[：:]/.test(task.title.trim());
}

/**
 * 还没有人接的求助：没有负责人；或者有负责人（提出求助的人）但没有任何参与人。
 * 已完成、已取消的不算。
 */
export function isUnclaimedHelp(task: Task): boolean {
  return !!task && isOpen(task) && isHelpRequest(task) && rows(task.supporterIds).every(id => !id || id === task.leaderId);
}

/** 这条求助和某位成员有关：是他提出的，或点名了他 */
function helpConcerns(task: Task, memberId: string): boolean {
  return task.leaderId === memberId || rows(task.supporterIds).includes(memberId);
}

export function memberSignalsOf(data: PartnerData, memberId: string, now: Date): MemberSignals {
  const today = dayNumberOf(now);
  const week = weekRangeOf(now);
  const member = rows(data.members).find(m => m.id === memberId);
  let overdue = 0;
  let dueToday = 0;
  let doneThisWeek = 0;
  let unclaimedHelp = 0;
  let supportingOpen = 0;
  const blockedTitles: string[] = [];

  for (const task of rows(data.tasks)) {
    if (isUnclaimedHelp(task) && helpConcerns(task, memberId)) unclaimedHelp += 1;
    if (task.leaderId === memberId) {
      if (isDone(task)) {
        if (inWeek(completedDayOf(task), week)) doneThisWeek += 1;
        continue;
      }
      if (!isOpen(task)) continue;
      const due = dayIndex(task.dueDate);
      if (due !== null && due < today) overdue += 1;
      else if (due === today) dueToday += 1;
      if (task.status === 'blocked') blockedTitles.push(titleOf(task.title));
    } else if (isOpen(task) && rows(task.supporterIds).includes(memberId)) {
      supportingOpen += 1;
    }
  }

  return {
    memberId,
    name: member ? titleOf(member.name) : nameOfMember(data.members, memberId),
    overdue,
    dueToday,
    unclaimedHelp,
    doneThisWeek,
    blockedTitles: blockedTitles.sort((a, b) => a.localeCompare(b, 'zh-CN')),
    supportingOpen,
  };
}

// ── 给每个人的反馈草稿 ──

export interface FeedbackDraft {
  memberId: string;
  name: string;
  /** 一句观察：只陈述现有数据里的事实 */
  observation: string;
  /** 一条建议话题 */
  topic: string;
}

/** 反馈草稿只有管理者（管理员、经理、负责人）能看到 */
export function canViewFeedbackDrafts(role: string | undefined): boolean {
  return isManagerRole(role);
}

function observationOf(signals: MemberSignals): string {
  const parts = [signals.doneThisWeek > 0 ? `本周完成 ${signals.doneThisWeek} 件任务` : '本周还没有完成的任务'];
  if (signals.overdue > 0) parts.push(`${signals.overdue} 件已逾期`);
  if (signals.dueToday > 0) parts.push(`${signals.dueToday} 件今天到期`);
  if (signals.overdue === 0 && signals.dueToday === 0) parts.push('没有逾期或今天到期的事');
  if (signals.unclaimedHelp > 0) parts.push(`${signals.unclaimedHelp} 条求助还没有人接`);
  return `${parts.join('，')}。`;
}

function topicOf(signals: MemberSignals): string {
  if (signals.unclaimedHelp > 0) return '先确认求助的事由谁来接';
  if (signals.overdue > 0) return `聊聊 ${signals.overdue} 件已逾期的事：调整完成时间，还是减少范围`;
  if (signals.dueToday > 0) return `今天到期的 ${signals.dueToday} 件事需不需要搭把手`;
  return '下一步最想推进的事，以及需要什么支持';
}

/** 给每个人的反馈草稿（不含当前用户自己） */
export function buildFeedbackDrafts(data: PartnerData, viewerId: string, now: Date): FeedbackDraft[] {
  return activeMembers(data.members)
    .filter(m => m.id !== viewerId)
    .map(member => {
      const signals = memberSignalsOf(data, member.id, now);
      return { memberId: member.id, name: signals.name, observation: observationOf(signals), topic: topicOf(signals) };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

// ── 一对一提纲 ──

export interface OneOnOneOutline {
  memberId: string;
  name: string;
  /** 建议话题 */
  topic: string;
  /** 本周哪件事最花精力：伙伴没有耗时数据，只给出本周讨论最多的事项供参考 */
  focus: string;
  /** 有什么可以帮忙移开 */
  help: string;
}

/** 本周在他负责或参与的事项下，讨论最多的一件 */
function mostDiscussed(data: PartnerData, memberId: string, week: WeekRange): { title: string; count: number } | null {
  const titles = new Map<string, string>();
  const addTitles = (list: Project[] | Goal[] | Task[] | undefined, kind: PartnerItemKind) => {
    for (const row of rows<Project | Goal | Task>(list)) if (involves(row, memberId)) titles.set(`${kind}:${row.id}`, titleOf(row.title));
  };
  addTitles(data.tasks, 'task');
  addTitles(data.goals, 'goal');
  addTitles(data.projects, 'project');

  const counts = new Map<string, number>();
  for (const comment of rows(data.comments)) {
    const key = `${comment.itemType}:${comment.itemId}`;
    if (!titles.has(key)) continue;
    if (inWeek(timeDay(comment.createdAt), week)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best: { title: string; count: number } | null = null;
  for (const [key, count] of counts) {
    if (!best || count > best.count || (count === best.count && titles.get(key)! < best.title)) {
      best = { title: titles.get(key) ?? '', count };
    }
  }
  return best;
}

function focusOf(data: PartnerData, signals: MemberSignals, week: WeekRange): string {
  const discussed = mostDiscussed(data, signals.memberId, week);
  if (discussed) return `本周讨论最多的是「${discussed.title}」（${discussed.count} 条评论），可以请他确认是不是最花精力的一件`;
  const inProgress = rows(data.tasks)
    .filter(t => isOpen(t) && t.leaderId === signals.memberId && t.status === 'in_progress')
    .map(t => titleOf(t.title))
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));
  if (inProgress.length > 0) return `进行中的任务有「${inProgress.slice(0, 2).join('」「')}」，请他说说哪件最花精力`;
  return '暂无进行中的任务，可以直接问他本周的精力主要花在哪里';
}

function helpOf(signals: MemberSignals): string {
  if (signals.blockedTitles.length > 0) return `「${signals.blockedTitles[0]}」处于受阻状态，问问他卡在哪里、需要谁出面`;
  if (signals.overdue > 0) return '已逾期的事，问问他需不需要调整完成时间，或者分一部分出去';
  if (signals.supportingOpen >= BOTTLENECK_MIN) return `他同时参与 ${signals.supportingOpen} 项未完成任务，问问哪一件可以转给别人`;
  return '问问他手上有没有可以推迟、简化或者交给别人的事';
}

/** 一对一提纲：每位成员三条（不含当前用户自己） */
export function buildOneOnOneOutlines(data: PartnerData, viewerId: string, now: Date): OneOnOneOutline[] {
  const week = weekRangeOf(now);
  return activeMembers(data.members)
    .filter(m => m.id !== viewerId)
    .map(member => {
      const signals = memberSignalsOf(data, member.id, now);
      return { memberId: member.id, name: signals.name, topic: topicOf(signals), focus: focusOf(data, signals, week), help: helpOf(signals) };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

/** 复制用的一对一提纲文字 */
export function oneOnOneText(outline: OneOnOneOutline): string {
  return [
    `与 ${outline.name} 的一对一提纲`,
    `建议话题：${outline.topic}`,
    `本周哪件事最花精力：${outline.focus}`,
    `有什么可以帮忙移开：${outline.help}`,
  ].join('\n');
}

// ── 行动效果跟踪（本地清单） ──

export type ReviewActionStatus = 'doing' | 'effective';

export interface ReviewAction {
  id: string;
  /** 行动 */
  title: string;
  /** 负责人 */
  owner: string;
  status: ReviewActionStatus;
  createdAt: string;
  updatedAt: string;
}

/** 本地清单在浏览器存储里的键以此开头 */
export const REVIEW_ACTION_KEY_PREFIX = 'tbh-review-actions-';

export const REVIEW_ACTION_STATUS_LABELS: Record<ReviewActionStatus, string> = {
  doing: '进行中',
  effective: '已见效',
};

/** 一份清单的存储键：scope 用来区分团队和当前用户 */
export function reviewActionKey(scope: string): string {
  return `${REVIEW_ACTION_KEY_PREFIX}${scope.replace(/[^\w-]/g, '_')}`;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 解析存储里的清单；内容损坏或格式不对时返回空清单，不会抛错 */
export function parseReviewActions(raw: string | null | undefined): ReviewAction[] {
  if (!raw) return [];
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const actions: ReviewAction[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const title = textOf(record.title);
    if (!title) continue;
    const createdAt = textOf(record.createdAt);
    actions.push({
      id: textOf(record.id) || `act-${actions.length}`,
      title,
      owner: textOf(record.owner),
      status: record.status === 'effective' ? 'effective' : 'doing',
      createdAt,
      updatedAt: textOf(record.updatedAt) || createdAt,
    });
  }
  return actions;
}

export function serializeReviewActions(actions: ReviewAction[]): string {
  return JSON.stringify(actions);
}

/** 添加一条「行动 + 负责人」；行动为空时不添加 */
export function addReviewAction(actions: ReviewAction[], input: { title: string; owner?: string }, now: Date): ReviewAction[] {
  const title = textOf(input?.title);
  if (!title) return actions;
  const at = now.toISOString();
  return [
    ...actions,
    { id: `act-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`, title, owner: textOf(input.owner), status: 'doing', createdAt: at, updatedAt: at },
  ];
}

/** 标记为「已见效」或「进行中」 */
export function setReviewActionStatus(actions: ReviewAction[], id: string, status: ReviewActionStatus, now: Date): ReviewAction[] {
  return actions.map(action => action.id === id ? { ...action, status, updatedAt: now.toISOString() } : action);
}

export function removeReviewAction(actions: ReviewAction[], id: string): ReviewAction[] {
  return actions.filter(action => action.id !== id);
}

// ── 固定说明 ──

export interface PartnerCardItem {
  title: string;
  text: string;
}

/** 伙伴能自己做多少 */
export const PARTNER_AUTONOMY_ITEMS: PartnerCardItem[] = [
  { title: '只读', text: '看信息、整理、提醒' },
  { title: '低风险', text: '只影响自己的事先做后报、可撤销' },
  { title: '影响他人', text: '先确认' },
];

/** 伙伴对业务的帮助（不引用任何研究数字） */
export const PARTNER_VALUE_ITEMS: PartnerCardItem[] = [
  { title: '多', text: '同样的人手处理更多的项目' },
  { title: '快', text: '找信息、写初稿从小时变成分钟' },
  { title: '好', text: '像多了一位资深同事随时在旁边' },
  { title: '省', text: '减少重复问题和无效会议' },
];
