/**
 * TBH 助手层 · 进度快照
 *
 * 目标页只显示当前的进度数字。为了显示「本周变化」，每周第一次打开时记录一次进度，
 * 用本周与上周的快照相减得到变化。不改动目标本身的数据。
 */
import { loadJSON, saveJSON } from './core';
import { startOfWeek } from './priorities';
import { getMainCategories, isMainCategory } from './priorities';

export interface ProgressSnap { weekKey: string; prev: Record<string, number>; cur: Record<string, number> }
const KEY = 'tbh-progress-snap';

/** 一周的标识，例如 2026-W49（周一为起点） */
export function weekKey(ts: number = Date.now()): string {
  const start = startOfWeek(ts);
  const d = new Date(start);
  const jan1 = new Date(d.getFullYear(), 0, 1);
  const week = Math.floor(((start - jan1.getTime()) / 86400000 + ((jan1.getDay() + 6) % 7)) / 7) + 1;
  return `${d.getFullYear()}-W${week}`;
}

function isNumMap(v: unknown): v is Record<string, number> { return !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(x => typeof x === 'number'); }

/**
 * 确保本周有快照.进入新的一周时，把上周的当前值变成「上周」，再记录本周的值。
 * 返回值里的 prev 可能为空（刚开始记录的第一周），此时界面显示「开始记录」。
 */
export function ensureSnapshot(goals: { id: string; progress: number }[], now: number = Date.now()): ProgressSnap {
  const key = weekKey(now);
  const raw = loadJSON<ProgressSnap | null>(KEY, null);
  // 存储内容结构不对时当作没有记录，重新开始
  const stored = raw && typeof raw === 'object' && typeof raw.weekKey === 'string' && isNumMap(raw.prev) && isNumMap(raw.cur) ? raw : null;
  const cur: Record<string, number> = {}; for (const g of goals) cur[g.id] = Math.round(g.progress || 0);
  if (!stored || stored.weekKey !== key) {
    const next: ProgressSnap = { weekKey: key, prev: stored && stored.weekKey !== key ? stored.cur : {}, cur };
    saveJSON(KEY, next); return next;
  }
  // 同一周内：只更新当前值，保留上周值
  const next: ProgressSnap = { ...stored, cur };
  saveJSON(KEY, next); return next;
}

/** 某个目标的本周变化；没有上周数据时返回 null */
export function progressDelta(snap: ProgressSnap | null, goalId: string): number | null {
  if (!snap || typeof snap.prev !== 'object' || snap.prev[goalId] === undefined || typeof snap.prev[goalId] !== 'number') return null;
  return (typeof snap.cur?.[goalId] === 'number' ? snap.cur[goalId] : 0) - snap.prev[goalId];
}

export interface MainBusinessRow { name: string; progress: number; goalCount: number; members: number }
/** 入参只需要这些字段；目标对象（字段名为 title）可以直接传入 */
export interface BoardGoal { id: string; title?: string; progress: number; category?: string; leaderId?: string; supporterIds?: string[] }
export interface MainBusinessRow {
  name: string; progress: number; goalCount: number; members: number;
  /** 与上一次记录相比的平均进度变化；没有可比较的记录时为 null */
  delta: number | null;
}
/**
 * 团队主业务看板：把属于主业务的目标按分类汇总。只显示团队汇总，不显示个人数字。
 * 传入进度快照时，同时给出每项主业务「较上次记录」的平均变化。
 */
export function mainBusinessBoard(goals: BoardGoal[], snap?: ProgressSnap | null): MainBusinessRow[] {
  const main = getMainCategories();
  const groups = new Map<string, { progress: number; count: number; members: Set<string>; deltas: number[] }>();
  for (const g of goals) {
    if (!isMainCategory(g.category, main)) continue;
    const key = (g.category || '').replace(/^[\d\s.、]+/, '').trim() || '团队主业务';
    const cur = groups.get(key) ?? { progress: 0, count: 0, members: new Set<string>(), deltas: [] };
    cur.progress += g.progress || 0; cur.count += 1;
    if (g.leaderId) cur.members.add(g.leaderId);
    (g.supporterIds || []).forEach(id => cur.members.add(id));
    if (snap) { const d = progressDelta(snap, g.id); if (d !== null) cur.deltas.push(d); }
    groups.set(key, cur);
  }
  return Array.from(groups.entries()).map(([name, v]) => ({
    name, progress: Math.round(v.progress / v.count), goalCount: v.count, members: v.members.size,
    delta: v.deltas.length ? Math.round(v.deltas.reduce((a, b) => a + b, 0) / v.deltas.length) : null,
  }));
}
