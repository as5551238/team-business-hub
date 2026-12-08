/**
 * 演示界面用到的纯计算（不依赖 React）：把应用里的真实数据换算成演示各处要显示的数字和文字。
 * 只做统计和格式化，不编造任何数字；没有数据时返回空结果，由界面显示一句说明。
 */
import type { Goal, Project, ScheduleEvent, Task } from '@/types';
import { buildReview, type ReviewData, type Risk } from '@/lib/reviewCadence';
import { dayNumberOf } from '@/lib/suggestions';

const DAY_MS = 86400000;
/** 周日到周六 */
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

/** 日期时间取日期部分 YYYY-MM-DD；没有日期时为空字符串 */
function dayOf(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, 10) : '';
}

/** 两个日期相差的天数（前一个减后一个）；日期无法识别时为 null */
export function dayDiff(day: unknown, today: unknown): number | null {
  const a = dayNumberOf(day);
  const b = dayNumberOf(today);
  return Number.isFinite(a) && Number.isFinite(b) ? a - b : null;
}

/** 进度百分比（0–100 的整数）；缺失或不是有效数字时按 0 处理 */
export function clampPercent(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 0;
}

/** 还没有完成、也没有删除的任务 */
export function isOpenTask(task: Pick<Task, 'status' | 'deletedAt'>): boolean {
  return !task.deletedAt && task.status !== 'done' && task.status !== 'cancelled';
}

export interface KpiCounts {
  overdue: number;
  dueToday: number;
  inProgress: number;
  done: number;
}

/** 演示顶部四个数字：逾期 / 今日到期 / 进行中 / 已完成。已删除的任务不参与 */
export function countKpis(tasks: Task[] | null | undefined, today: string): KpiCounts {
  const counts: KpiCounts = { overdue: 0, dueToday: 0, inProgress: 0, done: 0 };
  for (const task of tasks ?? []) {
    if (!task || task.deletedAt) continue;
    if (task.status === 'done') {
      counts.done += 1;
      continue;
    }
    if (task.status === 'cancelled') continue;
    if (task.status === 'in_progress') counts.inProgress += 1;
    const due = dayOf(task.dueDate);
    if (!due) continue;
    if (due < today) counts.overdue += 1;
    else if (due === today) counts.dueToday += 1;
  }
  return counts;
}

/** 某一天是星期几 */
export function weekdayOf(day: string): string {
  const index = dayNumberOf(day);
  return Number.isFinite(index) ? WEEKDAYS[new Date(index * DAY_MS).getUTCDay()] : '';
}

/** 截止日期的简短说法：今天 / 明天 / 周几 / 几月几日；已经逾期的写明天数。没有截止日期时为 null */
export function dueLabel(dueDate: string | null | undefined, today: string): string | null {
  const due = dayOf(dueDate);
  const diff = dayDiff(due, today);
  if (!due || diff === null) return null;
  if (diff < 0) return `已逾期 ${-diff} 天`;
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  if (diff <= 6) return `周${weekdayOf(due)}`;
  return `${Number(due.slice(5, 7))}月${Number(due.slice(8, 10))}日`;
}

/** 甘特图里一条横向条的位置：在全部项目的计划周期里，从计划开始的地方起，长度是进度 */
export interface GanttBar {
  /** 距离左端的百分比 */
  offset: number;
  /** 条的长度（百分比） */
  width: number;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function ganttBars(projects: Project[]): GanttBar[] {
  interface Span { start: number; end: number }
  const spans = projects.map((project): Span | null => {
    const start = dayNumberOf(project.startDate);
    const end = dayNumberOf(project.endDate);
    return Number.isFinite(start) && Number.isFinite(end) && end >= start ? { start, end } : null;
  });
  const valid = spans.filter((span): span is Span => span !== null);
  if (valid.length === 0) return projects.map(project => ({ offset: 0, width: clampPercent(project.progress) }));
  const first = Math.min(...valid.map(span => span.start));
  const last = Math.max(...valid.map(span => span.end));
  const total = last - first;
  return projects.map((project, index) => {
    const width = clampPercent(project.progress);
    const span = spans[index];
    if (!span || total <= 0) return { offset: 0, width };
    const offset = Math.min(100, Math.max(0, ((span.start - first) / total) * 100));
    return { offset: round1(offset), width: Math.min(width, round1(100 - offset)) };
  });
}

/** 风险列表：每日回顾里已经逾期的任务，加上每周回顾里临近截止的目标和久未更新的项目；重复的只留一条 */
export function collectRisks(data: ReviewData, now: Date): Risk[] {
  const seen = new Set<string>();
  const risks: Risk[] = [];
  for (const risk of [...buildReview('day', data, now).risks, ...buildReview('week', data, now).risks]) {
    const key = `${risk.relatedType ?? ''}:${risk.relatedId ?? ''}:${risk.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    risks.push(risk);
  }
  return risks;
}

// ── 认可 ──

/** 认可通知的内容格式见 interactions.ts 的 recognitionMessage */
const RECOGNITION_MESSAGE = /^认可 · (.+?)：(.+?) —— ([^：（]+)(?:（关于(.+?)）)?(?:：([\s\S]*))?$/;

export interface RecognitionParts {
  /** 认可的类型：帮了大忙 / 很专业 / 谢谢 */
  type: string;
  recipientName: string;
  senderName: string;
  /** 关于哪个目标或项目 */
  contextTitle: string;
  /** 一句话说明 */
  note: string;
}

/** 从认可通知的内容里取出各类文字；内容不是这个格式时返回 null */
export function parseRecognition(message: string | null | undefined): RecognitionParts | null {
  const match = RECOGNITION_MESSAGE.exec(message ?? '');
  if (!match) return null;
  return {
    type: match[1].trim(),
    recipientName: match[2].trim(),
    senderName: match[3].trim(),
    contextTitle: (match[4] ?? '').trim(),
    note: (match[5] ?? '').trim(),
  };
}

// ── 收进任何东西 ──

/** 演示里「与我相关」每一行前面的字和标签，按内容来自哪里决定 */
const CAPTURE_KINDS: Record<string, { icon: string; tag: string }> = {
  微信: { icon: '讯', tag: 't-msg' },
  邮件: { icon: '讯', tag: 't-msg' },
  图片: { icon: '图', tag: 't-img' },
  文档: { icon: '文', tag: 't-doc' },
};

export function captureKind(source: string | null | undefined): { icon: string; tag: string } {
  return CAPTURE_KINDS[source ?? ''] ?? { icon: '记', tag: 't-note' };
}

// ── 日程 ──

/** 一条日程在「日程与协作」里的写法，例如「周三 10:00 · 质量周会」；已经开始或结束的日程、日期无法识别的日程不显示 */
export function scheduleLine(event: ScheduleEvent, today: string): string | null {
  const day = dayOf(event.startDate);
  const diff = dayDiff(day, today);
  if (!day || diff === null || diff < 0) return null;
  const time = event.allDay ? '' : event.startDate.slice(11, 16);
  const clock = /^\d{2}:\d{2}$/.test(time) ? ` ${time}` : '';
  const dayText = diff <= 6 ? `周${weekdayOf(day)}` : `${Number(day.slice(5, 7))}月${Number(day.slice(8, 10))}日`;
  return `${dayText}${clock} · ${event.title}`;
}

/** 最近的几条日程：今天及以后，按开始时间从近到远 */
export function upcomingSchedule(events: ScheduleEvent[] | null | undefined, today: string, limit = 3): string[] {
  const lines = (events ?? [])
    .filter(event => event && typeof event.startDate === 'string')
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .map(event => scheduleLine(event, today))
    .filter((line): line is string => line !== null);
  return lines.slice(0, limit);
}

// ── 目标 ──

/** 目标下的关键结果名称（没有填写名称的不列） */
export function krTitles(goal: Goal): string[] {
  return (goal.keyResults ?? [])
    .map(kr => (typeof kr?.title === 'string' ? kr.title.trim() : ''))
    .filter(title => title !== '');
}

/** 「指标」里每个目标下面的一行：关键结果的名称和目标值；没有关键结果时说明还没有填写 */
export function goalKpiLine(goal: Goal): string {
  const lines = (goal.keyResults ?? [])
    .filter(kr => kr && typeof kr.title === 'string' && kr.title.trim() !== '')
    .map(kr => `${kr.title.trim()} 目标 ${kr.targetValue}${kr.unit ?? ''}`);
  return lines.length > 0 ? lines.join('；') : '还没有填写关键结果';
}

/** 成员名称：本人显示成「名字（我）」，与演示里的写法一致 */
export function nameWithMe(name: string | undefined, isMe: boolean): string {
  const text = typeof name === 'string' && name.trim() ? name.trim() : '未知';
  return isMe ? `${text}（我）` : text;
}
