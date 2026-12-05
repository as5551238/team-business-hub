/**
 * 回顾节奏（纯逻辑，不依赖 React）
 *
 * 用户确定的节奏：每天回顾任务情况；每周回顾重点推进事项；每月回顾指标达成情况；
 * 每季度做一次回顾；每年做复盘与计划。发现的风险要同时通知当事人和经理。
 *
 * 统计口径：
 * - 已删除（deletedAt 有值）的事项不参与任何统计；「已完成」= status 为 done；
 *   已取消（cancelled）的事项既不算完成，也不算未完成。
 * - 「进行中」= status 为 in_progress，与工作台现有统计（useDashboardStats）一致。
 * - 日期、进度等字段缺失或无法解析时，不参与判断，也不会抛错。
 * - 每条风险都对应一个具体事项（任务 / 目标 / 项目），带 relatedType / relatedId 和
 *   notifyType，发站内通知时可以直接关联到该事项，且取值都在数据库允许的范围内。
 * - 风险等级：已经逾期或已过截止日的为 high；尚未到期的提前预警为 medium。
 */
import type { Task, Goal, Project, Member } from '@/types';
import { isManagerRole } from '@/lib/roleUtils';

export type Cadence = 'day' | 'week' | 'month' | 'quarter' | 'year';

/** 节奏的展示顺序 */
export const CADENCE_ORDER: readonly Cadence[] = ['day', 'week', 'month', 'quarter', 'year'];

/** 节奏切换按钮上的文字 */
export const CADENCE_LABELS: Record<Cadence, string> = {
  day: '每日',
  week: '每周',
  month: '每月',
  quarter: '每季度',
  year: '每年度',
};

export interface ReviewItem {
  text: string;
  /** ok = 正常（绿色）；warn = 需要留意（黄色） */
  status: 'ok' | 'warn';
}

export interface Risk {
  level: 'high' | 'medium';
  /** 风险描述 */
  text: string;
  /** 判断依据（日期、天数、进度等事实） */
  evidence: string;
  /** 当事人（事项负责人）的成员 id */
  ownerIds: string[];
  /** 建议做法 */
  action: string;
  /** 风险关联的事项。发站内通知时写入 relatedType / relatedId，数据库只允许 task / goal / project */
  relatedType?: 'task' | 'goal' | 'project';
  relatedId?: string;
  /** 发站内通知用的类型：overdue = 已逾期 / 已过截止日；reminder = 尚未到期的预警 */
  notifyType?: 'overdue' | 'reminder';
}

export interface ReviewData {
  tasks: Task[];
  goals: Goal[];
  projects: Project[];
  members: Member[];
}

export interface Review {
  cadence: Cadence;
  title: string;
  summary: string;
  items: ReviewItem[];
  risks: Risk[];
}

/** 风险的收件人：owners = 当事人；managers = 经理。同一个人只会出现在其中一组里 */
export interface RiskRecipients {
  owners: Member[];
  managers: Member[];
}

const TITLES: Record<Cadence, string> = {
  day: '今日任务回顾',
  week: '本周重点推进回顾',
  month: '本月指标达成回顾',
  quarter: '本季度回顾',
  year: '年度复盘与计划',
};

/** 周回顾：进行中的项目超过这么多天没有更新，算风险 */
const PROJECT_STALE_DAYS = 7;
/** 周回顾：目标剩余时间不足计划时长的三分之一，且进度低于这个百分比，算风险 */
const GOAL_LOW_PROGRESS = 60;
/** 月回顾：进度落后时间进度达到这么多个百分点，算风险 */
const GOAL_LAG_POINTS = 15;

const DAY_MS = 86400000;

const STATUS_LABELS: Record<string, string> = {
  todo: '未开始',
  in_progress: '进行中',
  done: '已完成',
  blocked: '受阻',
  cancelled: '已取消',
};

// ── 容错的基础工具 ──

/** 数组字段缺失或不是数组时返回空数组，并过滤掉空值 */
function rows<T>(value: T[] | undefined): T[] {
  return Array.isArray(value) ? value.filter((x): x is T => x != null) : [];
}

/**
 * 某个日期所在「本地日历日」的序号，相邻两天相差 1。
 * 纯日期（YYYY-MM-DD）直接按年月日取值：new Date('2026-12-06') 会按 UTC 零点解析，在西时区会落到前一天。
 * 无法解析时返回 null。
 */
function dayIndex(value: unknown): number | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : dayNumberOf(value);
  }
  if (typeof value !== 'string') return null;
  const plain = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value.trim());
  if (plain) return Date.UTC(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3])) / DAY_MS;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? dayNumberOf(new Date(time)) : null;
}

function dayNumberOf(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
}

/** 日期的展示文字，统一成 YYYY-MM-DD；缺失或无法解析时显示「未填写」 */
function dayText(value: unknown): string {
  const index = dayIndex(value);
  if (index === null) return '未填写';
  const d = new Date(index * DAY_MS);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
}

/** 进度百分比（0–100）；缺失或不是有效数字时按 0 处理 */
function progressOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function percent(value: number): string {
  return `${Math.round(value)}%`;
}

/** 百分点的差值：不带 % 号，后面跟「个百分点」 */
function points(value: number): string {
  return String(Math.round(value));
}

function average(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, v) => sum + v, 0) / values.length;
}

function nameOf(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value.trim() : '（未命名）';
}

function statusLabel(status: unknown): string {
  return typeof status === 'string' && STATUS_LABELS[status] ? STATUS_LABELS[status] : '未知';
}

function indexMembers(members: Member[] | undefined): Map<string, Member> {
  const byId = new Map<string, Member>();
  for (const m of rows(members)) {
    if (typeof m.id === 'string' && m.id) byId.set(m.id, m);
  }
  return byId;
}

/** 负责人 id：没有负责人（空字符串或缺失）时返回空数组，表示这条风险没有当事人 */
function leaderIds(leaderId: unknown): string[] {
  return typeof leaderId === 'string' && leaderId.trim() ? [leaderId] : [];
}

function ownerText(leaderId: unknown, byId: Map<string, Member>): string {
  const ids = leaderIds(leaderId);
  if (ids.length === 0) return '未指定';
  return ids
    .map(id => {
      const name = byId.get(id)?.name;
      return typeof name === 'string' && name.trim() ? name.trim() : '未知';
    })
    .join('、');
}

/** 风险里与负责人、关联事项有关的公共部分 */
function riskSource(kind: 'task' | 'goal' | 'project', row: { id: string; leaderId: string }, byId: Map<string, Member>) {
  return {
    ownerIds: leaderIds(row.leaderId),
    ownerText: ownerText(row.leaderId, byId),
    relatedType: kind,
    relatedId: typeof row.id === 'string' ? row.id : '',
  };
}

/**
 * 计划周期的起止日序号和总天数。
 * 周期不完整（缺日期、结束日不晚于开始日）时返回 null，表示无法判断时间进度。
 */
function planSpan(startDate: unknown, endDate: unknown): { start: number; end: number; total: number } | null {
  const start = dayIndex(startDate);
  const end = dayIndex(endDate);
  if (start === null || end === null || end <= start) return null;
  return { start, end, total: end - start };
}

/** 时间进度：计划周期里已经过去的天数占比（0–100） */
function timeProgress(span: { start: number; total: number }, today: number): number {
  return Math.min(100, Math.max(0, ((today - span.start) / span.total) * 100));
}

interface ReviewPart {
  /** 概述的前半句：这一节奏的关键数字 */
  headline: string;
  items: ReviewItem[];
  risks: Risk[];
}

// ── 每日：今日任务回顾 ──

function buildDay(data: ReviewData, at: Date): ReviewPart {
  const byId = indexMembers(data.members);
  const today = dayNumberOf(at);
  let dueToday = 0;
  let doneYesterday = 0;
  let doneToday = 0;
  const overdue: { task: Task; days: number }[] = [];

  for (const task of rows(data.tasks)) {
    if (task.deletedAt) continue;
    if (task.status === 'done') {
      // 完成时间缺失时退回到最后更新时间
      const finished = dayIndex(task.completedAt) ?? dayIndex(task.updatedAt);
      if (finished === today) doneToday += 1;
      else if (finished === today - 1) doneYesterday += 1;
      continue;
    }
    if (task.status === 'cancelled') continue;
    const due = dayIndex(task.dueDate);
    if (due === null) continue;
    if (due < today) overdue.push({ task, days: today - due });
    else if (due === today) dueToday += 1;
  }
  // 逾期越久的排在越前面
  overdue.sort((a, b) => b.days - a.days || String(a.task.id).localeCompare(String(b.task.id)));

  const items: ReviewItem[] = [
    {
      text: overdue.length > 0 ? `逾期任务 ${overdue.length} 项，需要负责人确认完成时间` : '没有逾期任务',
      status: overdue.length > 0 ? 'warn' : 'ok',
    },
    { text: `今天到期 ${dueToday} 项`, status: 'ok' },
    { text: `昨天和今天共完成 ${doneYesterday + doneToday} 项（昨天 ${doneYesterday} 项、今天 ${doneToday} 项）`, status: 'ok' },
    ...overdue.map(({ task, days }): ReviewItem => ({
      text: `任务「${nameOf(task.title)}」已逾期 ${days} 天，负责人：${ownerText(task.leaderId, byId)}`,
      status: 'warn',
    })),
  ];

  const risks: Risk[] = overdue.map(({ task, days }): Risk => ({
    level: 'high',
    text: `任务「${nameOf(task.title)}」已逾期 ${days} 天`,
    evidence: `负责人：${ownerText(task.leaderId, byId)}；截止日期：${dayText(task.dueDate)}；当前状态：${statusLabel(task.status)}`,
    ownerIds: leaderIds(task.leaderId),
    action: '请负责人确认完成时间',
    relatedType: 'task',
    relatedId: task.id,
    notifyType: 'overdue',
  }));

  return {
    headline: `逾期任务 ${overdue.length} 项，今天到期 ${dueToday} 项，昨天和今天共完成 ${doneYesterday + doneToday} 项`,
    items,
    risks,
  };
}

// ── 每周：本周重点推进回顾 ──

/** 快到截止日但进度明显偏低：剩余时间不足计划时长的三分之一，且进度低于 60% */
function goalDeadlineRisk(goal: Goal, progress: number, today: number, byId: Map<string, Member>): Risk | null {
  const span = planSpan(goal.startDate, goal.endDate);
  if (!span) return null;
  const remaining = span.end - today;
  // 用整数比较，避免 1/3 这类除不尽的分数带来误差
  if (remaining * 3 >= span.total || progress >= GOAL_LOW_PROGRESS) return null;

  const name = nameOf(goal.title);
  const source = riskSource('goal', goal, byId);
  const evidence = `负责人：${source.ownerText}；计划周期 ${dayText(goal.startDate)} 至 ${dayText(goal.endDate)}，共 ${span.total} 天；当前进度 ${percent(progress)}`;
  if (remaining < 0) {
    return {
      level: 'high',
      text: `目标「${name}」已过截止日 ${-remaining} 天，进度仅 ${percent(progress)}（低于 ${GOAL_LOW_PROGRESS}%）`,
      evidence,
      ownerIds: source.ownerIds,
      action: '请负责人确认新的完成时间',
      relatedType: source.relatedType,
      relatedId: source.relatedId,
      notifyType: 'overdue',
    };
  }
  return {
    level: 'medium',
    text: `目标「${name}」临近截止日（剩余 ${remaining} 天，不足计划时长的三分之一），进度仅 ${percent(progress)}（低于 ${GOAL_LOW_PROGRESS}%）`,
    evidence,
    ownerIds: source.ownerIds,
    action: '请负责人确认能否按期完成，并更新最新进度',
    relatedType: source.relatedType,
    relatedId: source.relatedId,
    notifyType: 'reminder',
  };
}

function buildWeek(data: ReviewData, at: Date): ReviewPart {
  const byId = indexMembers(data.members);
  const today = dayNumberOf(at);
  const items: ReviewItem[] = [];
  const risks: Risk[] = [];
  const goalProgress: number[] = [];
  const projectProgress: number[] = [];

  for (const goal of rows(data.goals)) {
    if (goal.deletedAt || goal.status !== 'in_progress') continue;
    const progress = progressOf(goal.progress);
    goalProgress.push(progress);
    const risk = goalDeadlineRisk(goal, progress, today, byId);
    items.push({
      text: `目标「${nameOf(goal.title)}」：进度 ${percent(progress)}${risk ? '（有风险，见下方）' : ''}`,
      status: risk ? 'warn' : 'ok',
    });
    if (risk) risks.push(risk);
  }

  for (const project of rows(data.projects)) {
    if (project.deletedAt || project.status !== 'in_progress') continue;
    const progress = progressOf(project.progress);
    projectProgress.push(progress);
    // 最后更新时间缺失时退回到创建时间；两者都没有就无法判断
    const updatedDay = dayIndex(project.updatedAt);
    const last = updatedDay ?? dayIndex(project.createdAt);
    const lastSource = updatedDay !== null ? project.updatedAt : project.createdAt;
    const silentDays = last === null ? 0 : today - last;
    const stale = last !== null && silentDays > PROJECT_STALE_DAYS;
    items.push({
      text: `项目「${nameOf(project.title)}」：进度 ${percent(progress)}${stale ? '（有风险，见下方）' : ''}`,
      status: stale ? 'warn' : 'ok',
    });
    if (stale) {
      const source = riskSource('project', project, byId);
      risks.push({
        level: 'medium',
        text: `项目「${nameOf(project.title)}」已有 ${silentDays} 天没有更新`,
        evidence: `负责人：${source.ownerText}；最后更新：${dayText(lastSource)}；当前进度 ${percent(progress)}`,
        ownerIds: source.ownerIds,
        action: '请负责人更新项目进展',
        relatedType: source.relatedType,
        relatedId: source.relatedId,
        notifyType: 'reminder',
      });
    }
  }

  const hasAny = goalProgress.length + projectProgress.length > 0;
  const headline = hasAny
    ? `进行中的目标 ${goalProgress.length} 个（平均进度 ${percent(average(goalProgress))}）、项目 ${projectProgress.length} 个（平均进度 ${percent(average(projectProgress))}）`
    : '暂无进行中的目标和项目';
  return { headline, items, risks };
}

// ── 每月：本月指标达成回顾 ──

function buildMonth(data: ReviewData, at: Date): ReviewPart {
  const byId = indexMembers(data.members);
  const today = dayNumberOf(at);
  const items: ReviewItem[] = [];
  const risks: Risk[] = [];
  let behind = 0;
  let finished = 0;

  for (const goal of rows(data.goals)) {
    if (goal.deletedAt || goal.status === 'cancelled') continue;
    const name = nameOf(goal.title);
    const progress = progressOf(goal.progress);
    if (goal.status === 'done') {
      finished += 1;
      items.push({ text: `目标「${name}」：已完成`, status: 'ok' });
      continue;
    }
    const span = planSpan(goal.startDate, goal.endDate);
    if (!span) {
      items.push({ text: `目标「${name}」：进度 ${percent(progress)}（计划周期不完整，无法对比时间进度）`, status: 'ok' });
      continue;
    }
    const timePct = timeProgress(span, today);
    const gap = timePct - progress;
    if (gap < GOAL_LAG_POINTS) {
      items.push({ text: `目标「${name}」：进度 ${percent(progress)}，时间进度 ${percent(timePct)}，持平或领先`, status: 'ok' });
      continue;
    }
    behind += 1;
    items.push({
      text: `目标「${name}」：进度 ${percent(progress)}，时间进度 ${percent(timePct)}，落后 ${points(gap)} 个百分点`,
      status: 'warn',
    });
    const pastDue = today > span.end;
    const source = riskSource('goal', goal, byId);
    risks.push({
      level: pastDue ? 'high' : 'medium',
      text: `目标「${name}」进度落后：实际进度 ${percent(progress)}，时间进度已到 ${percent(timePct)}，落后 ${points(gap)} 个百分点`,
      evidence: `负责人：${source.ownerText}；计划周期 ${dayText(goal.startDate)} 至 ${dayText(goal.endDate)}；当前状态：${statusLabel(goal.status)}`,
      ownerIds: source.ownerIds,
      action: '请负责人说明落后原因，并确认追赶计划',
      relatedType: source.relatedType,
      relatedId: source.relatedId,
      notifyType: pastDue ? 'overdue' : 'reminder',
    });
  }

  const headline = items.length === 0
    ? '暂无可回顾的目标'
    : `回顾了 ${items.length} 个目标：${behind} 个进度落后，${items.length - behind} 个持平或领先（其中已完成 ${finished} 个）`;
  return { headline, items, risks };
}

// ── 每季度：本季度回顾 ──

/** 统计一类事项（目标或项目）的已完成、进行中、有风险数量；有风险 = 已过截止日仍未完成 */
function tallyKind(
  list: Array<Goal | Project>,
  kind: '目标' | '项目',
  relatedType: 'goal' | 'project',
  today: number,
  byId: Map<string, Member>,
): { items: ReviewItem[]; risks: Risk[] } {
  let done = 0;
  let progressing = 0;
  const late: { row: Goal | Project; days: number }[] = [];

  for (const row of list) {
    if (row.deletedAt || row.status === 'cancelled') continue;
    if (row.status === 'done') {
      done += 1;
      continue;
    }
    if (row.status === 'in_progress') progressing += 1;
    const end = dayIndex(row.endDate);
    if (end !== null && end < today) late.push({ row, days: today - end });
  }
  late.sort((a, b) => b.days - a.days || String(a.row.id).localeCompare(String(b.row.id)));

  const risks: Risk[] = late.map(({ row, days }): Risk => {
    const source = riskSource(relatedType, row, byId);
    return {
      level: 'high',
      text: `${kind}「${nameOf(row.title)}」已过截止日 ${days} 天，仍未完成`,
      evidence: `负责人：${source.ownerText}；截止日期：${dayText(row.endDate)}；当前状态：${statusLabel(row.status)}；进度 ${percent(progressOf(row.progress))}`,
      ownerIds: source.ownerIds,
      action: '请负责人说明原因，并确认新的完成时间',
      relatedType: source.relatedType,
      relatedId: source.relatedId,
      notifyType: 'overdue',
    };
  });

  return {
    items: [
      {
        text: `${kind}：已完成 ${done} 个，进行中 ${progressing} 个，有风险 ${late.length} 个（已过截止日仍未完成）`,
        status: late.length > 0 ? 'warn' : 'ok',
      },
    ],
    risks,
  };
}

function buildQuarter(data: ReviewData, at: Date): ReviewPart {
  const byId = indexMembers(data.members);
  const today = dayNumberOf(at);
  const goals = tallyKind(rows(data.goals), '目标', 'goal', today, byId);
  const projects = tallyKind(rows(data.projects), '项目', 'project', today, byId);
  const items = [...goals.items, ...projects.items];
  return {
    headline: `${goals.items[0].text}；${projects.items[0].text}`,
    items,
    risks: [...goals.risks, ...projects.risks],
  };
}

// ── 每年度：年度复盘与计划 ──

/** 完成年份：目标 / 项目没有完成时间字段，用最后更新时间所在年份近似，缺失时退回创建时间 */
function completedYear(row: Goal | Project): number | null {
  const index = dayIndex(row.updatedAt) ?? dayIndex(row.createdAt);
  return index === null ? null : new Date(index * DAY_MS).getUTCFullYear();
}

interface Unfinished {
  row: Goal | Project;
  kind: '目标' | '项目';
}

/** 今年完成的数量和未完成清单。完成率 = 今年完成 ÷（今年完成 + 未完成） */
function tallyYear(list: Array<Goal | Project>, kind: '目标' | '项目', year: number): { done: number; open: Unfinished[] } {
  let done = 0;
  const open: Unfinished[] = [];
  for (const row of list) {
    if (row.deletedAt || row.status === 'cancelled') continue;
    if (row.status === 'done') {
      if (completedYear(row) === year) done += 1;
      continue;
    }
    open.push({ row, kind });
  }
  return { done, open };
}

function buildYear(data: ReviewData, at: Date): ReviewPart {
  const year = at.getFullYear();
  const goals = tallyYear(rows(data.goals), '目标', year);
  const projects = tallyYear(rows(data.projects), '项目', year);

  const rate = (done: number, open: number): string => {
    const total = done + open;
    if (total === 0) return '暂无可统计的事项';
    return `${percent((done / total) * 100)}（今年完成 ${done} 个，另有 ${open} 个未完成）`;
  };

  const open = [...goals.open, ...projects.open];
  // 截止日越早的排在越前面，没有截止日的排在最后
  open.sort((a, b) => {
    const ea = dayIndex(a.row.endDate);
    const eb = dayIndex(b.row.endDate);
    if (ea === null && eb === null) return 0;
    if (ea === null) return 1;
    if (eb === null) return -1;
    return ea - eb || String(a.row.id).localeCompare(String(b.row.id));
  });

  const items: ReviewItem[] = [
    { text: `今年完成目标 ${goals.done} 个、项目 ${projects.done} 个`, status: 'ok' },
    { text: `目标完成率：${rate(goals.done, goals.open.length)}`, status: 'ok' },
    { text: `项目完成率：${rate(projects.done, projects.open.length)}`, status: 'ok' },
  ];
  if (open.length > 0) {
    items.push({
      text: `未完成事项 ${open.length} 项（目标 ${goals.open.length} 个、项目 ${projects.open.length} 个），可作为明年计划的输入`,
      status: 'warn',
    });
    for (const { row, kind } of open) {
      items.push({
        text: `${kind}「${nameOf(row.title)}」未完成：进度 ${percent(progressOf(row.progress))}，截止 ${dayText(row.endDate)}`,
        status: 'warn',
      });
    }
  }

  return {
    headline: `今年完成目标 ${goals.done} 个、项目 ${projects.done} 个，未完成事项 ${open.length} 项`,
    items,
    risks: [],
  };
}

// ── 对外接口 ──

const BUILDERS: Record<Cadence, (data: ReviewData, at: Date) => ReviewPart> = {
  day: buildDay,
  week: buildWeek,
  month: buildMonth,
  quarter: buildQuarter,
  year: buildYear,
};

function riskSentence(count: number): string {
  if (count === 0) return '未发现需要处理的风险。';
  return `发现 ${count} 项风险，需通知当事人和经理。`;
}

/**
 * 生成某一节奏的回顾。`now` 用来判断「今天」，测试时可以传入固定的时间。
 * 不会修改传入的 data。
 */
export function buildReview(cadence: Cadence, data: ReviewData, now: Date): Review {
  // 未知的节奏按每日处理；now 无效时退回到当前时间，保证总能给出结果
  const key: Cadence = Object.prototype.hasOwnProperty.call(BUILDERS, cadence) ? cadence : 'day';
  const at = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  // data 整体缺失时按空数据处理，各个字段内部还会各自容错
  const part = BUILDERS[key](data ?? ({} as ReviewData), at);
  return {
    cadence: key,
    title: TITLES[key],
    summary: `${part.headline}。${riskSentence(part.risks.length)}`,
    items: part.items,
    risks: part.risks,
  };
}

/**
 * 风险的收件人：当事人 = ownerIds 对应的成员；经理 = 角色为 admin / manager / leader 的成员。
 * 一个人同时是当事人和经理时只归入 owners，保证每人只收到一条通知。
 * ownerIds 里对不上成员的 id 会被忽略。
 */
export function riskRecipients(risk: Risk, members: Member[]): RiskRecipients {
  const list = rows(members);
  const ownerIds = new Set<string>();
  if (risk && Array.isArray(risk.ownerIds)) {
    for (const id of risk.ownerIds) {
      if (typeof id === 'string' && id) ownerIds.add(id);
    }
  }
  const owners: Member[] = [];
  const managers: Member[] = [];
  const seen = new Set<string>();
  for (const m of list) {
    if (typeof m.id !== 'string' || !m.id || seen.has(m.id) || !ownerIds.has(m.id)) continue;
    seen.add(m.id);
    owners.push(m);
  }
  for (const m of list) {
    if (typeof m.id !== 'string' || !m.id || seen.has(m.id) || !isManagerRole(m.role)) continue;
    seen.add(m.id);
    managers.push(m);
  }
  return { owners, managers };
}
