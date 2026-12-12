/**
 * TBH 助手层 · 成长值引擎
 *
 * 规则（经用户确认）：成长值同时来自业务结果和工作量。
 * 保护措施：
 * - 业务结果权重更高；
 * - 工作量类成长值每天有上限，防止用大量小额操作刷分；
 * - 成长数据只有本人可见，不做个人排名；并且按账号保存（见 personal.ts），共用一台电脑换账号登录时互相看不到。
 */
import { todayISO, type AssistantEvent } from './core';
import { loadPersonalJSON, savePersonalJSON } from './personal';

export type GrowthKind = 'outcome' | 'workload' | 'learning' | 'rhythm';
export type GrowthType = 'loop.verify' | 'loop.close' | 'coordination.confirmed' | 'task.completed.main' | 'task.completed' | 'inbox.processed' | 'learning' | 'rhythm';

export const XP_RULES: Record<GrowthType, { n: number; kind: GrowthKind; label: string }> = {
  'loop.verify': { n: 30, kind: 'outcome', label: '业务确认有效' },
  'loop.close': { n: 50, kind: 'outcome', label: '业务关闭' },
  'coordination.confirmed': { n: 15, kind: 'outcome', label: '参与协调' },
  'task.completed.main': { n: 10, kind: 'outcome', label: '完成团队主业务上的事' },
  'task.completed': { n: 5, kind: 'workload', label: '完成任务' },
  'inbox.processed': { n: 5, kind: 'workload', label: '把外部信息整理进 TBH' },
  learning: { n: 10, kind: 'learning', label: '完成学习' },
  rhythm: { n: 10, kind: 'rhythm', label: '保持节奏' },
};

/** 工作量类成长值的每日上限（按类型分别计算） */
export const DAILY_CAPS: Partial<Record<GrowthType, number>> = {
  'task.completed': 20,             // 每天最多 4 件普通任务计分
  'task.completed.main': 30,        // 每天最多 3 件主业务任务计分
  'inbox.processed': 15,            // 每天最多 3 条
};

export interface GrowthEvent { ts: number; day: string; type: GrowthType; label: string; refId?: string; n: number; byKind: GrowthKind }
export interface GrowthState { xp: number; events: GrowthEvent[] }

export const LEVELS = [
  { l: 1, n: '新手', need: 0 }, { l: 2, n: '熟练', need: 300 }, { l: 3, n: '骨干', need: 720 },
  { l: 4, n: '专家', need: 1500 }, { l: 5, n: '导师', need: 2600 },
];
export const REWARDS = [
  { lv: 2, n: '伙伴帮你起草周报', d: '每周五自动整理你本周的业务进展，你只需确认。' },
  { lv: 3, n: '自定义伙伴的性格与称呼', d: '让伙伴更符合你的习惯。' },
  { lv: 4, n: '专注守护 2 小时', d: '需要专心时，伙伴替你把非紧急通知留到之后。' },
  { lv: 5, n: '个人模板库扩容', d: '保存更多自己的清单与模板，并分享给团队。' },
];

const KEY = 'tbh-growth';
const MAX_EVENTS = 200;

export function emptyGrowth(): GrowthState { return { xp: 0, events: [] }; }
export function loadGrowth(): GrowthState {
  const g = loadPersonalJSON<GrowthState>(KEY, emptyGrowth());
  if (!g || typeof g !== 'object' || Array.isArray(g) || typeof g.xp !== 'number' || !Array.isArray(g.events)) return emptyGrowth();
  return { xp: g.xp, events: g.events.filter(e => !!e && typeof e.ts === 'number' && typeof e.n === 'number' && typeof e.type === 'string' && typeof e.day === 'string') };
}
export function saveGrowth(g: GrowthState): void { savePersonalJSON(KEY, g); }

export function levelOf(xp: number): { l: number; n: string; need: number } {
  let r = LEVELS[0]; for (const x of LEVELS) if (xp >= x.need) r = x; return r;
}
export function nextLevel(xp: number): { l: number; n: string; need: number } | null {
  const cur = levelOf(xp); return LEVELS.find(x => x.l === cur.l + 1) ?? null;
}
export function unlockedRewards(xp: number): { n: string; d: string; unlocked: boolean; lv: number }[] {
  return REWARDS.map(r => ({ ...r, unlocked: xp >= (LEVELS.find(x => x.l === r.lv)?.need ?? 0) }));
}

/** 某类型在某一天已经获得的成长值 */
export function pointsOfTypeOn(events: GrowthEvent[], type: GrowthType, day: string): number {
  return events.filter(e => e.type === type && e.day === day).reduce((s, e) => s + e.n, 0);
}

/**
 * 记录一次成长事件。
 * 返回 awarded=0 表示因当日上限而未计分（事件仍然记录，标记为 0 分）。
 */
export function recordGrowth(state: GrowthState, type: GrowthType, now: Date = new Date(), refId?: string): { state: GrowthState; awarded: number; capped: boolean; leveledUp: boolean } {
  const rule = XP_RULES[type];
  const day = todayISO(now);
  const cap = DAILY_CAPS[type];
  let awarded = rule.n; let capped = false;
  if (cap !== undefined) {
    const used = pointsOfTypeOn(state.events, type, day);
    if (used >= cap) { awarded = 0; capped = true; }
    else if (used + awarded > cap) { awarded = cap - used; }
  }
  const before = levelOf(state.xp).l;
  const event: GrowthEvent = { ts: now.getTime(), day, type, label: rule.label, refId, n: awarded, byKind: rule.kind };
  const events = [event, ...state.events].slice(0, MAX_EVENTS);
  const next = { xp: state.xp + awarded, events };
  return { state: next, awarded, capped, leveledUp: levelOf(next.xp).l > before };
}

/** 按类别统计成长值 */
export function summarizeByKind(events: GrowthEvent[]): Record<GrowthKind, number> {
  const out: Record<GrowthKind, number> = { outcome: 0, workload: 0, learning: 0, rhythm: 0 };
  for (const e of events) out[e.byKind] += e.n;
  return out;
}

/** 把一次系统事件映射为成长值类型 */
export function growthTypeForEvent(e: AssistantEvent, taskIsMain = false): GrowthType | null {
  switch (e.type) {
    case 'task.completed': return taskIsMain ? 'task.completed.main' : 'task.completed';
    case 'loop.verify': return e.passed ? 'loop.verify' : null;
    case 'loop.close': return 'loop.close';
    case 'coordination.confirmed': return 'coordination.confirmed';
    case 'inbox.processed': return 'inbox.processed';
    default: return null;
  }
}
