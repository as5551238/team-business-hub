/**
 * 伙伴建议（纯逻辑，不依赖 React，不调用大模型）
 *
 * 三类建议，按「对别人有没有影响」分档：
 * - 低风险 · 可撤销：我负责的任务已经逾期或今天到期，挂在目标或项目上，却不在今日焦点里 → 建议加入今日焦点。
 *   「加入」只是把任务 id 记进本机的补充清单（localStorage，key 以 `tbh-focus-extra-` 开头），
 *   由今日看板合并显示（见 todayBoard.ts 的 mergeFocusExtra）；撤销就是从清单里去掉，不改任何团队数据。
 * - 先做后报 · 可撤销：本周周报初稿。按本周我完成的任务、进行中的目标进度拼出一段纯文本，
 *   只在弹层里显示，不保存到云端。
 * - 需你确认 · 影响他人：某位成员名下未完成任务数超过全组平均的 1.5 倍且不少于 8 项 →
 *   建议把他最近创建、可以转出的一条任务转给任务最少的其他成员。
 *   这里只负责算出建议；界面必须先让用户确认，确认后才用 reassignTaskAction 修改负责人。
 *
 * 另有「伙伴做过什么」本机清单（key 以 `tbh-partner-log-` 开头），记下伙伴替用户做过的事，只存在本人设备上。
 *
 * 口径：未完成 = 未删除，且状态不是 done / cancelled；一周从周一到周日；
 * 日期按 YYYY-MM-DD 比较，时间戳按本地日历日判断属于哪一天；无法解析的时间不参与判断，也不会抛错。
 */
import type { Goal, Member, Project, Task } from '@/types';
import { FOCUS_LIMIT, focusCandidates, homeNames, isOpenTask, type FocusItem } from './todayBoard';
import { isHelpRequest, type UpdateTaskPayload } from './interactions';

export type SuggestionTier = 'low' | 'report' | 'confirm';

/** 三个档位在界面上的名称 */
export const TIER_LABELS: Record<SuggestionTier, string> = {
  low: '低风险 · 可撤销',
  report: '先做后报 · 可撤销',
  confirm: '需你确认 · 影响他人',
};

/** 界面上注明：建议来自固定规则 */
export const SUGGESTION_NOTE = '按规则生成的建议，做不做由你决定';

/** 建议转派的门槛：未完成任务数超过全组平均的这么多倍，并且不少于这么多项 */
export const REASSIGN_RATIO = 1.5;
export const REASSIGN_MIN_TASKS = 8;
/** 「需你确认」的建议一次最多列几条（未完成任务最多的排在前面） */
export const REASSIGN_MAX_SUGGESTIONS = 3;

export interface SuggestionData {
  tasks?: Task[] | null;
  goals?: Goal[] | null;
  projects?: Project[] | null;
  members?: Member[] | null;
  /** 已经通过「加入今日焦点」补进焦点的任务 id（本机的补充清单） */
  extraFocusIds?: readonly string[] | null;
}

interface SuggestionBase {
  /** 稳定的标识：同一条建议在数据小幅变化后仍然是同一个 id，界面用它记住「暂不」 */
  id: string;
  tier: SuggestionTier;
  /** 建议的文字 */
  text: string;
  /** 依据：为什么给出这条建议 */
  basis: string;
  /** 操作按钮上的文字；为空表示这条建议只作说明、没有可做的操作 */
  actionLabel: string;
}

export interface FocusSuggestion extends SuggestionBase {
  kind: 'focus';
  tier: 'low';
  taskId: string;
}

export interface WeeklySuggestion extends SuggestionBase {
  kind: 'weekly';
  tier: 'report';
}

export interface ReassignSuggestion extends SuggestionBase {
  kind: 'reassign';
  tier: 'confirm';
  /** 任务从谁那里转出 */
  fromId: string;
  fromName: string;
  /** 转给谁 */
  toId: string;
  toName: string;
  taskId: string;
  taskTitle: string;
  /** 转出的人名下的未完成任务数 */
  fromCount: number;
  /** 接手的人名下的未完成任务数（转入之前） */
  toCount: number;
  /** 全组平均每人的未完成任务数 */
  average: number;
}

export type Suggestion = FocusSuggestion | WeeklySuggestion | ReassignSuggestion;

// ── 容错的基础工具 ──

const DAY_MS = 86400000;

function rows<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value.filter((x): x is T => x != null) : [];
}

function two(n: number): string {
  return String(n).padStart(2, '0');
}

function titleOf(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value.trim() : '（未命名）';
}

function timeOf(value: unknown): number {
  const t = typeof value === 'string' || typeof value === 'number' ? new Date(value).getTime() : NaN;
  return Number.isFinite(t) ? t : 0;
}

/** 某个时间戳所在的本地日历日 YYYY-MM-DD */
function localDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** 日期（YYYY-MM-DD，或带时间的字符串取日期部分）的日历日序号，相邻两天相差 1；无法解析或日期不存在时为 NaN */
export function dayNumberOf(value: unknown): number {
  const text = typeof value === 'string' ? value.trim().slice(0, 10) : '';
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (!m) return NaN;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(ms);
  return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? ms / DAY_MS : NaN;
}

function dayText(day: number): string {
  const d = new Date(day * DAY_MS);
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
}

/** 「12月7日 – 12月13日」这样的写法 */
function dayLabel(day: string): string {
  return `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`;
}

/** 某一天所在那一周（周一到周日）的日期范围，以及「12月7日 – 12月13日」这样的文字；日期无法识别时为 null */
export interface WeekRange {
  start: string;
  end: string;
  label: string;
}

export function weekRangeOf(today: string): WeekRange | null {
  const day = dayNumberOf(today);
  if (Number.isNaN(day)) return null;
  const weekday = new Date(day * DAY_MS).getUTCDay(); // 0 = 周日
  const monday = day - ((weekday + 6) % 7);
  const start = dayText(monday);
  const end = dayText(monday + 6);
  return { start, end, label: `${dayLabel(start)} – ${dayLabel(end)}` };
}

/** 这件事是否由我负责或参与 */
function involves(item: { leaderId?: string | null; supporterIds?: string[] | null } | null | undefined, userId: string): boolean {
  return !!item && !!userId && (item.leaderId === userId || rows(item.supporterIds).includes(userId));
}

// ── 本周周报初稿 ──

export interface WeeklyDraft {
  /** 周报文字；本周没有可写的内容时为空字符串 */
  text: string;
  /** 本周没有可写的内容时的原因；有内容时为 null */
  emptyReason: string | null;
  /** 本周标记为已完成的任务数 */
  completedCount: number;
  /** 进行中的目标数 */
  goalCount: number;
}

/** 完成时间；没有记录完成时间时退回到最后更新时间 */
function completedTimeOf(task: Task): number {
  return timeOf(task.completedAt) || timeOf(task.updatedAt);
}

function clampProgress(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 0;
}

/**
 * 本周周报初稿：本周（周一到今天所在的那一周）我负责或参与、已完成的任务，加上我负责或参与的进行中目标及进度。
 * 本周既没有完成的任务、也没有进行中的目标时，text 为空，emptyReason 写明原因。
 */
export function buildWeeklyDraft(data: SuggestionData, userId: string, today: string): WeeklyDraft {
  const empty = (reason: string): WeeklyDraft => ({ text: '', emptyReason: reason, completedCount: 0, goalCount: 0 });
  if (!userId) return empty('还没有登录用户，暂时无法统计本周的内容。');
  const week = weekRangeOf(today);
  if (!week) return empty('今天的日期无法识别，暂时无法统计本周的内容。');

  const inWeek = (ms: number) => ms > 0 && localDay(ms) >= week.start && localDay(ms) <= week.end;
  // 完成得晚的排在前面
  const done = rows(data.tasks)
    .filter(task => !task.deletedAt && task.status === 'done' && involves(task, userId) && inWeek(completedTimeOf(task)))
    .sort((a, b) => completedTimeOf(b) - completedTimeOf(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const goals = rows(data.goals).filter(goal => !goal.deletedAt && goal.status === 'in_progress' && involves(goal, userId));

  if (done.length === 0 && goals.length === 0) {
    return empty(`本周（${week.label}）还没有标记为已完成的任务，也没有进行中的目标，所以暂时没有可以写进周报的内容。做完一件事后把状态改成已完成，再来看看。`);
  }

  const lines: string[] = [`本周周报初稿（${week.label}）`, ''];
  lines.push(`一、本周完成（${done.length} 件）`);
  if (done.length === 0) lines.push('本周还没有标记为已完成的任务。');
  done.forEach((task, index) => {
    const homes = homeNames(task, rows(data.goals), rows(data.projects));
    lines.push(`${index + 1}. ${titleOf(task.title)}${homes.length > 0 ? `（属于：${homes.join(' · ')}）` : ''}`);
  });
  lines.push('', `二、进行中的目标（${goals.length} 个）`);
  if (goals.length === 0) lines.push('目前没有进行中的目标。');
  goals.forEach((goal, index) => lines.push(`${index + 1}. ${titleOf(goal.title)}：进度 ${clampProgress(goal.progress)}%`));
  lines.push('', '三、下周计划', '（请你补充）', '', '（伙伴按本周的任务和目标记录拼出的初稿，没有保存；请修改后再使用）');

  return { text: lines.join('\n'), emptyReason: null, completedCount: done.length, goalCount: goals.length };
}

// ── 加入今日焦点 ──

/** 「已经拖了 N 天」或「今天到期」 */
function dueText(due: FocusItem['due'], task: Task, today: string): string {
  if (due === 'today') return '今天到期';
  const days = dayNumberOf(today) - dayNumberOf(task.dueDate);
  return Number.isFinite(days) && days > 0 ? `已经拖了 ${days} 天` : '已经逾期';
}

/**
 * 加入今日焦点的建议：我负责、已逾期或今天到期、挂在（还没有删除的）目标或项目上，却不在今日焦点里的任务，
 * 取排在前面的那一条（今日焦点的排序规则见 todayBoard.ts）。
 * 已经在今日焦点里、或者已经在补充清单里的任务不再建议。
 */
function buildFocusSuggestion(data: SuggestionData, userId: string, today: string): FocusSuggestion | null {
  const goals = rows(data.goals);
  const projects = rows(data.projects);
  const candidates = focusCandidates(rows(data.tasks), goals, projects, userId, today);
  const taken = new Set<string>([
    ...candidates.slice(0, FOCUS_LIMIT).map(item => item.task.id),
    ...(data.extraFocusIds ?? []).filter(Boolean),
  ]);
  const qualifies = (item: FocusItem) => !taken.has(item.task.id)
    && item.task.leaderId === userId
    && (item.due === 'overdue' || item.due === 'today')
    && homeNames(item.task, goals, projects).length > 0;
  const first = candidates.find(qualifies);
  if (!first) return null;

  const others = candidates.filter(item => item !== first && qualifies(item)).length;
  const names = homeNames(first.task, goals, projects).map(name => `「${name}」`).join('、');
  return {
    id: `focus:${first.task.id}`,
    kind: 'focus',
    tier: 'low',
    taskId: first.task.id,
    text: `「${titleOf(first.task.title)}」${dueText(first.due, first.task, today)}，它连着${names}，但不在今天的焦点里。建议今天排进焦点。`,
    basis: `你负责的这条任务${dueText(first.due, first.task, today)}，挂在${names}上；今天的焦点里还没有它。`
      + (others > 0 ? `另外还有 ${others} 条类似的任务排在后面。` : '')
      + '加入后只显示在你的今日焦点里，可以随时撤销。',
    actionLabel: '加入今日焦点',
  };
}

// ── 转派任务 ──

/** 某位成员可以转出的任务：他负责、未完成、不是子任务、不是求助、也没有受阻。最近创建的排在前面 */
export function transferableTasks(tasks: Task[] | null | undefined, memberId: string): Task[] {
  if (!memberId) return [];
  return rows(tasks)
    .filter(task => isOpenTask(task) && task.leaderId === memberId && !task.parentId && !isHelpRequest(task) && task.status !== 'blocked')
    .sort((a, b) => timeOf(b.createdAt) - timeOf(a.createdAt)
      || timeOf(b.updatedAt) - timeOf(a.updatedAt)
      || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
}

/** 确认转派后要执行的更新：只改负责人 */
export function reassignTaskAction(taskId: string, newLeaderId: string): UpdateTaskPayload {
  return { id: taskId, updates: { leaderId: newLeaderId } };
}

/**
 * 转派建议：在职成员里，有人负责的未完成任务数超过全组平均的 1.5 倍、并且不少于 8 项时，
 * 建议把他最近创建、可以转出的一条任务转给「除他之外任务最少的那位成员」。
 * 全组 = 全部在职成员；平均值 = 这些成员负责的未完成任务总数 ÷ 在职成员数。
 * 接手的人不包括当前用户自己（这条建议是帮当前用户调整别人的分工），也不包括任务最多的那位本人。
 * 最多列出 REASSIGN_MAX_SUGGESTIONS 条，未完成任务多的排在前面。
 */
function buildReassignSuggestions(data: SuggestionData, userId: string): ReassignSuggestion[] {
  const nameOf = (member: Member) => (typeof member.name === 'string' && member.name.trim() ? member.name.trim() : '未命名成员');
  const group = rows(data.members).filter(member => member.id && member.status === 'active');
  if (group.length < 2 || !userId) return [];

  const countOf = new Map<string, number>();
  for (const member of group) countOf.set(member.id, 0);
  let total = 0;
  for (const task of rows(data.tasks)) {
    // 负责人不是在职成员的任务不参与统计
    if (!isOpenTask(task) || !task.leaderId || !countOf.has(task.leaderId)) continue;
    countOf.set(task.leaderId, (countOf.get(task.leaderId) ?? 0) + 1);
    total += 1;
  }
  const average = total / group.length;
  const count = (member: Member) => countOf.get(member.id) ?? 0;

  const suggestions: ReassignSuggestion[] = [];
  for (const from of group) {
    const fromCount = count(from);
    if (!(fromCount > average * REASSIGN_RATIO && fromCount >= REASSIGN_MIN_TASKS)) continue;
    const to = group
      .filter(member => member.id !== from.id && member.id !== userId)
      .sort((a, b) => count(a) - count(b)
        || nameOf(a).localeCompare(nameOf(b), 'zh-CN')
        || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
    // 除了他只剩当前用户自己时，没有可以接手的人
    if (!to) continue;
    const task = transferableTasks(data.tasks, from.id)[0];
    if (!task) continue;
    suggestions.push({
      id: `reassign:${from.id}`,
      kind: 'reassign',
      tier: 'confirm',
      fromId: from.id,
      fromName: nameOf(from),
      toId: to.id,
      toName: nameOf(to),
      taskId: task.id,
      taskTitle: titleOf(task.title),
      fromCount,
      toCount: count(to),
      average,
      text: `${nameOf(from)} 名下有 ${fromCount} 项未完成任务。建议把最近的「${titleOf(task.title)}」转给任务最少的 ${nameOf(to)}（目前 ${count(to)} 项）。`,
      basis: `${nameOf(from)} 负责且未完成的任务 ${fromCount} 项，超过全组平均（每人 ${Math.round(average * 10) / 10} 项）的 1.5 倍，并且不少于 8 项；`
        + `${nameOf(to)} 是除他之外任务最少的成员（不含你自己）。转派会改变两个人的任务，所以先请你确认。`,
      actionLabel: '转派任务',
    });
  }
  return suggestions
    .sort((a, b) => b.fromCount - a.fromCount || a.fromName.localeCompare(b.fromName, 'zh-CN'))
    .slice(0, REASSIGN_MAX_SUGGESTIONS);
}

/**
 * 伙伴建议：按档位从低到高排列——加入今日焦点（最多 1 条）、本周周报初稿（1 条）、转派任务（最多 3 条）。
 * 某一类没有符合条件的内容时，这一类不出现。
 */
export function buildSuggestions(data: SuggestionData, userId: string, today: string): Suggestion[] {
  if (!userId) return [];
  const focus = buildFocusSuggestion(data, userId, today);
  const draft = buildWeeklyDraft(data, userId, today);
  const weekly: WeeklySuggestion = draft.emptyReason
    ? { id: 'weekly', kind: 'weekly', tier: 'report', text: '本周周报暂时没有可以写的内容。', basis: draft.emptyReason, actionLabel: '' }
    : {
      id: 'weekly',
      kind: 'weekly',
      tier: 'report',
      text: `本周你完成了 ${draft.completedCount} 件任务，有 ${draft.goalCount} 个目标在进行中。可以先把周报初稿拼出来，再由你来改。`,
      basis: `本周标记为已完成、由你负责或参与的任务 ${draft.completedCount} 件；你负责或参与的进行中目标 ${draft.goalCount} 个。`
        + '初稿只在弹层里显示，不保存到云端。',
      actionLabel: '生成周报初稿',
    };
  return [
    ...(focus ? [focus] : []),
    weekly,
    ...buildReassignSuggestions(data, userId),
  ];
}

// ── 本机的两个清单：今日焦点补充清单、伙伴做过什么 ──

/** 今日焦点补充清单的存储键以此开头，后面跟用户 id：`tbh-focus-extra-{uid}` */
export const FOCUS_EXTRA_PREFIX = 'tbh-focus-extra-';
/** 「伙伴做过什么」的存储键以此开头，后面跟用户 id：`tbh-partner-log-{uid}` */
export const PARTNER_LOG_PREFIX = 'tbh-partner-log-';
/** 「伙伴做过什么」最多保留这么多条 */
export const PARTNER_LOG_KEEP = 50;
/** 伙伴页一次显示最近几条 */
export const PARTNER_LOG_SHOW = 6;

export function focusExtraKey(userId: string): string {
  return `${FOCUS_EXTRA_PREFIX}${userId}`;
}

export function partnerLogKey(userId: string): string {
  return `${PARTNER_LOG_PREFIX}${userId}`;
}

function read(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 写入失败（存储已满、隐私模式）时静默：调用方拿到的返回值在本次会话内仍然可用 */
function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 忽略 */
  }
}

/** 解析存起来的任务 id 清单：内容损坏或不是数组时返回空；去掉空值和重复的 */
export function parseIdList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: string[] = [];
  for (const item of parsed) {
    if (typeof item === 'string' && item && !out.includes(item)) out.push(item);
  }
  return out;
}

/** 本机的今日焦点补充清单（加入的先后顺序） */
export function loadFocusExtra(userId: string): string[] {
  return userId ? parseIdList(read(focusExtraKey(userId))) : [];
}

/** 把一条任务加入补充清单；已经在清单里的不重复添加。返回更新后的清单 */
export function addFocusExtra(userId: string, taskId: string): string[] {
  const list = loadFocusExtra(userId);
  if (!userId || !taskId || list.includes(taskId)) return list;
  const next = [...list, taskId];
  write(focusExtraKey(userId), JSON.stringify(next));
  return next;
}

/** 撤销：把一条任务从补充清单里去掉。返回更新后的清单 */
export function removeFocusExtra(userId: string, taskId: string): string[] {
  const list = loadFocusExtra(userId);
  const next = list.filter(id => id !== taskId);
  if (next.length !== list.length) write(focusExtraKey(userId), JSON.stringify(next));
  return next;
}

export type PartnerLogKind = 'focus-add' | 'focus-undo' | 'weekly-draft' | 'reassign' | 'flow-tasks';

export interface PartnerLogEntry {
  id: string;
  /** 做的是哪一类事（PartnerLogKind 之一；读到不认识的值时原样保留） */
  kind: string;
  /** 伙伴做了什么，例如「把「核对报价单」加入了今日焦点」 */
  text: string;
  /** 做这件事的时间 */
  at: string;
}

/** 解析「伙伴做过什么」清单：内容损坏或不是数组时返回空；无法识别的条目丢弃。旧的在前、新的在后 */
export function parsePartnerLog(raw: string | null | undefined): PartnerLogEntry[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: PartnerLogEntry[] = [];
  parsed.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const record = item as Record<string, unknown>;
    const text = typeof record.text === 'string' ? record.text.trim() : '';
    if (!text) return;
    out.push({
      id: typeof record.id === 'string' && record.id ? record.id : `pl-${index}`,
      kind: typeof record.kind === 'string' && record.kind ? record.kind : 'other',
      text,
      at: typeof record.at === 'string' ? record.at : '',
    });
  });
  return out;
}

/** 完整的「伙伴做过什么」清单，旧的在前、新的在后 */
export function loadPartnerLog(userId: string): PartnerLogEntry[] {
  return userId ? parsePartnerLog(read(partnerLogKey(userId))) : [];
}

/** 最近几条，新的在前（界面用） */
export function recentPartnerLog(userId: string, limit: number = PARTNER_LOG_SHOW): PartnerLogEntry[] {
  return loadPartnerLog(userId).slice(-limit).reverse();
}

/** 记下伙伴做的一件事，返回更新后的完整清单（旧的在前） */
export function appendPartnerLog(
  userId: string,
  entry: { kind: PartnerLogKind; text: string },
  now: Date = new Date(),
): PartnerLogEntry[] {
  const list = loadPartnerLog(userId);
  const text = (entry?.text ?? '').trim();
  if (!userId || !text) return list;
  const at = Number.isNaN(now.getTime()) ? new Date().toISOString() : now.toISOString();
  const next = [...list, { id: `pl-${now.getTime()}-${list.length}`, kind: entry.kind, text, at }].slice(-PARTNER_LOG_KEEP);
  write(partnerLogKey(userId), JSON.stringify(next));
  return next;
}
