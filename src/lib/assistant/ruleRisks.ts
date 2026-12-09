/**
 * TBH 助手层 · 风险分析（按规则判断，不依赖 AI 服务）
 *
 * 四类风险：
 * - 逾期：未完成，截止日期已经过了
 * - 长期没有进展：未完成，距离上一次更新已经超过设定的天数
 * - 被阻塞：状态是阻塞，或者设有前置任务
 * - 负责人任务过多：某位负责人手上的未完成任务明显多于团队平均
 *
 * 只做判断，不改动任何任务。只对管理员显示（见 lib/assistant/scope.ts 的 canUseTeamFeatures）。
 */

export interface RuleRiskTask {
  id: string;
  title: string;
  status: string;
  priority?: string;
  dueDate?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  blockedBy?: string[] | null;
  leaderId?: string;
  deletedAt?: string | null;
}

export type RuleRiskKind = 'overdue' | 'blocked' | 'stalled' | 'overload';
export type RuleRiskSeverity = 'high' | 'medium' | 'low';

export interface RuleRisk {
  id: string;
  kind: RuleRiskKind;
  severity: RuleRiskSeverity;
  /** 可以点开的那条任务；「负责人任务过多」没有对应的任务，为 null */
  itemId: string | null;
  title: string;
  /** 界面上直接显示的一句话 */
  text: string;
  /** 逾期或没有进展的天数；其余为 0 */
  days: number;
}

export interface RuleRiskInput {
  tasks: readonly RuleRiskTask[];
  /** 由成员编号得到姓名；没有提供时显示编号 */
  memberName?: (id: string) => string;
  /** 本地日期 YYYY-MM-DD */
  today?: string;
  /** 超过多少天没有更新算「长期没有进展」，默认 14 天 */
  stalledAfterDays?: number;
  /** 负责人的未完成任务数至少达到多少，才可能算「任务过多」，默认 6 项 */
  overloadThreshold?: number;
}

/** 默认的「长期没有进展」天数 */
export const DEFAULT_STALLED_AFTER_DAYS = 14;
/** 默认的「任务过多」起点 */
export const DEFAULT_OVERLOAD_THRESHOLD = 6;

const KIND_ORDER: Record<RuleRiskKind, number> = { overdue: 0, blocked: 1, stalled: 2, overload: 3 };
const SEVERITY_ORDER: Record<RuleRiskSeverity, number> = { high: 0, medium: 1, low: 2 };

function isOpen(t: RuleRiskTask): boolean {
  return !!t && typeof t.id === 'string' && !t.deletedAt && t.status !== 'done' && t.status !== 'cancelled';
}

/** 日期（YYYY-MM-DD 按 0 点算）对应的时间戳；无法识别时返回 NaN */
function timestamp(value: string | null | undefined): number {
  if (!value) return NaN;
  const text = value.trim();
  // 只有日期的写法按当天 0 点算，避免被当成 UTC 时间而在东八区差出一天
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(text + 'T00:00:00').getTime() : new Date(text.replace(' ', 'T')).getTime();
}

/** 某个时间所在的那一天到「今天」相隔几天（按日历日期算，不看时刻）；无法识别的时间按 0 天算 */
function daysSince(ts: number, todayStart: number): number {
  if (!Number.isFinite(ts)) return 0;
  const d = new Date(ts);
  const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.max(0, Math.round((todayStart - dayStart) / 86400000));
}

/** 负责人的未完成任务数超过多少算「任务过多」：不低于起点，也不低于团队平均的 1.5 倍 */
export function overloadLimit(counts: readonly number[], threshold = DEFAULT_OVERLOAD_THRESHOLD): number {
  if (counts.length === 0) return threshold;
  const avg = counts.reduce((sum, n) => sum + n, 0) / counts.length;
  return Math.max(threshold, Math.ceil(avg * 1.5));
}

/** 按规则找出风险，按严重程度、类别、天数排列 */
export function detectRuleRisks(input: RuleRiskInput): RuleRisk[] {
  const today = input.today ?? new Date();
  const todayText = typeof today === 'string' ? today : `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const todayStart = new Date(todayText + 'T00:00:00').getTime();
  const stalledAfterDays = input.stalledAfterDays ?? DEFAULT_STALLED_AFTER_DAYS;
  const nameOf = input.memberName ?? ((id: string) => id);

  const open = input.tasks.filter(isOpen);
  const risks: RuleRisk[] = [];
  const overdueIds = new Set<string>();

  for (const t of open) {
    const due = timestamp(t.dueDate);
    const overdueDays = Number.isFinite(due) ? daysSince(due, todayStart) : 0;
    // 只有截止日期早于今天才算逾期：截止日期是今天的不算
    const isOverdue = Number.isFinite(due) && due < todayStart;
    if (isOverdue) {
      overdueIds.add(t.id);
      risks.push({
        id: `overdue:${t.id}`, kind: 'overdue', severity: overdueDays >= 7 || t.priority === 'urgent' ? 'high' : 'medium',
        itemId: t.id, title: t.title, text: `「${t.title}」已逾期 ${overdueDays} 天`, days: overdueDays,
      });
    }
    const blockers = t.blockedBy?.length ?? 0;
    if (t.status === 'blocked' || blockers > 0) {
      risks.push({
        id: `blocked:${t.id}`, kind: 'blocked', severity: isOverdue ? 'high' : 'medium',
        itemId: t.id, title: t.title,
        text: blockers > 0 ? `「${t.title}」被 ${blockers} 个任务阻塞` : `「${t.title}」处于阻塞状态`, days: 0,
      });
    }
    // 已经按「逾期」列出的任务不再重复列为「没有进展」
    if (!isOverdue) {
      const touched = timestamp(t.updatedAt) || timestamp(t.createdAt);
      const idleDays = daysSince(touched, todayStart);
      if (Number.isFinite(touched) && idleDays >= stalledAfterDays) {
        risks.push({
          id: `stalled:${t.id}`, kind: 'stalled', severity: idleDays >= stalledAfterDays * 2 ? 'high' : 'medium',
          itemId: t.id, title: t.title, text: `「${t.title}」已 ${idleDays} 天没有进展`, days: idleDays,
        });
      }
    }
  }

  // 负责人任务过多：只统计有负责人的未完成任务
  const counts = new Map<string, number>();
  for (const t of open) {
    if (!t.leaderId) continue;
    counts.set(t.leaderId, (counts.get(t.leaderId) ?? 0) + 1);
  }
  const limit = overloadLimit([...counts.values()], input.overloadThreshold);
  for (const [leaderId, count] of counts) {
    if (count < limit) continue;
    const name = nameOf(leaderId);
    risks.push({ id: `overload:${leaderId}`, kind: 'overload', severity: 'medium', itemId: null, title: name, text: `${name}有 ${count} 项未完成的任务，任务过多`, days: 0 });
  }

  return risks.sort((a, b) =>
    SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
    || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
    || b.days - a.days
    || a.id.localeCompare(b.id));
}
