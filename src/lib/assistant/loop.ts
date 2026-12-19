/**
 * TBH 助手层 · 整体业务闭环
 *
 * 每个被纳入跟踪的目标是一个「业务子模块」，沿六个阶段前进：
 *   计划 → 跟踪 → 确认有效性 → 改进 → 跟踪 → 关闭
 * 阶段能否前进由放行条件决定，而不是由人随意点击决定。
 * 状态保存在本机，不改动现有目标的数据结构。
 */
import { loadJSON, saveJSON, todayISO } from './core';
import { pushTeamData, markLocalSaved } from './teamCloud';

export type LoopStage = 'plan' | 'track' | 'verify' | 'improve' | 'retrack' | 'close' | 'done';
export const LOOP_STAGES: { k: LoopStage; n: string }[] = [
  { k: 'plan', n: '计划' }, { k: 'track', n: '跟踪' }, { k: 'verify', n: '确认有效性' },
  { k: 'improve', n: '改进' }, { k: 'retrack', n: '跟踪' }, { k: 'close', n: '关闭' },
];
export interface LoopMetric { name: string; unit: string; target: number; dir: 'up' | 'down'; cadence: string; sustain: number }
export type LoopHistoryKind = 'start' | 'metric' | 'reading' | 'advance' | 'verify.pass' | 'verify.fail' | 'improve' | 'close';
export interface LoopHistory { at: string; who: 'system' | 'agent' | 'user'; kind: LoopHistoryKind; text: string }
export interface LoopState {
  goalId: string; stage: LoopStage; enteredAt: string; rounds: number;
  metric: LoopMetric | null;
  readings: { date: string; value: number; at?: string }[];
  verifications: { date: string; passed: boolean; text: string }[];
  improvements: { what: string; status: '未开始' | '进行中' | '已完成' }[];
  standardized: boolean; ownerOk: boolean; closedAt?: string; mark?: number;
  /** 最近一轮改进开始跟踪的时间；此后录入的数据才算「改进后的新数据」 */
  roundSince?: string;
  history: LoopHistory[];
}
export type LoopStore = Record<string, LoopState>;

const KEY = 'tbh-loop-state';
const STAGES: LoopStage[] = ['plan', 'track', 'verify', 'improve', 'retrack', 'close', 'done'];
const IMPROVE_STATUS = ['未开始', '进行中', '已完成'];
/** 校验并整理一条闭环记录；结构不对时返回 null（调用方忽略这条记录） */
export function sanitizeLoopState(raw: unknown): LoopState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const s = raw as Partial<LoopState>;
  if (typeof s.goalId !== 'string' || !STAGES.includes(s.stage as LoopStage)) return null;
  const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return {
    goalId: s.goalId, stage: s.stage as LoopStage,
    enteredAt: typeof s.enteredAt === 'string' ? s.enteredAt : new Date().toISOString(),
    rounds: typeof s.rounds === 'number' && s.rounds >= 0 ? s.rounds : 0,
    metric: s.metric && typeof s.metric === 'object' && typeof (s.metric as LoopMetric).target === 'number' ? s.metric : null,
    readings: arr<LoopState['readings'][number]>(s.readings).filter(r => r && typeof r.date === 'string' && typeof r.value === 'number'),
    verifications: arr<LoopState['verifications'][number]>(s.verifications).filter(v => v && typeof v.passed === 'boolean'),
    improvements: arr<LoopState['improvements'][number]>(s.improvements).filter(i => i && typeof i.what === 'string').map(i => ({ what: i.what, status: IMPROVE_STATUS.includes(i.status) ? i.status : '未开始' })),
    standardized: s.standardized === true, ownerOk: s.ownerOk === true, closedAt: s.closedAt, mark: s.mark,
    roundSince: typeof s.roundSince === 'string' ? s.roundSince : undefined,
    history: arr<LoopHistory>(s.history).filter(h => h && typeof h.at === 'string' && typeof h.text === 'string'),
  };
}
export function loadLoopStore(): LoopStore {
  const v = loadJSON<LoopStore>(KEY, {});
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: LoopStore = {};
  for (const [k, raw] of Object.entries(v)) { const st = sanitizeLoopState(raw); if (st) out[k] = st; }
  return out;
}
export function saveLoopStore(s: LoopStore): void {
  saveJSON(KEY, s);
  markLocalSaved('loop');
  void pushTeamData('loop', s);
}
export function getLoop(store: LoopStore, goalId: string): LoopState | undefined { return store[goalId]; }
export function isTracked(store: LoopStore, goalId: string): boolean { return !!store[goalId]; }

export function startLoop(store: LoopStore, goalId: string, goalTitle: string, now: Date = new Date()): LoopStore {
  const at = now.toISOString();
  return { ...store, [goalId]: { goalId, stage: 'plan', enteredAt: at, rounds: 0, metric: null, readings: [], verifications: [], improvements: [], standardized: false, ownerOk: false,
    history: [{ at, who: 'system', kind: 'start', text: `「${goalTitle}」纳入整体业务闭环跟踪` }] } };
}
export function stopLoop(store: LoopStore, goalId: string): LoopStore { const n = { ...store }; delete n[goalId]; return n; }

/* ================= 判断 ================= */
export function meets(m: LoopMetric, v: number): boolean { return m.dir === 'down' ? v <= m.target : v >= m.target; }
export function latestReading(s: LoopState): number | null { return s.readings.length ? s.readings[s.readings.length - 1].value : null; }
/** 当前这一轮要考察的数据：第一轮是全部数据；改进之后的轮次只算改进开始跟踪后新录入的数据 */
export function roundReadings(s: LoopState): { date: string; value: number; at?: string }[] {
  if (s.rounds === 0 || !s.roundSince) return s.readings;
  const day = s.roundSince.slice(0, 10);
  // 没有记录精确时间的旧数据，只认「晚于本轮开始日期」的，同一天的旧数据不算新数据
  return s.readings.filter(r => (r.at ? r.at >= s.roundSince! : r.date > day));
}
/** 在当前这一轮的数据里，从最新一条向前数，连续达标的周期数 */
export function sustainedRound(s: LoopState): number {
  if (!s.metric) return 0; let n = 0;
  const rs = roundReadings(s);
  for (let i = rs.length - 1; i >= 0; i--) { if (meets(s.metric, rs[i].value)) n++; else break; }
  return n;
}
/** 从最新一条向前数，连续达标的周期数（全部数据） */
export function sustained(s: LoopState): number {
  if (!s.metric) return 0; let n = 0;
  for (let i = s.readings.length - 1; i >= 0; i--) { if (meets(s.metric, s.readings[i].value)) n++; else break; }
  return n;
}
export function closureGates(s: LoopState): { ok: boolean; t: string }[] {
  const last = s.verifications[s.verifications.length - 1];
  return [
    { ok: !!(last && last.passed), t: '最近一次有效性验证通过' },
    { ok: !!s.metric && sustained(s) >= s.metric.sustain, t: s.metric ? `指标连续 ${s.metric.sustain} 个周期达标（当前 ${sustained(s)}）` : '尚未定义度量' },
    { ok: s.standardized, t: '有效做法已标准化（写入规范或模板）' },
    { ok: s.ownerOk, t: '负责人确认' },
  ];
}
export interface AdvanceInfo { ok: boolean; label: string; why: string[] }
export function nextInfo(s: LoopState): AdvanceInfo {
  switch (s.stage) {
    case 'plan': return s.metric ? { ok: true, label: '进入跟踪', why: [] } : { ok: false, label: '进入跟踪', why: ['尚未定义有效性度量——没有度量就无法确认业务是否真的有效'] };
    case 'track': return s.readings.length ? { ok: true, label: '进入有效性验证', why: [] } : { ok: false, label: '进入有效性验证', why: ['至少需要一个周期的跟踪数据'] };
    case 'verify': {
      if (!s.metric) return { ok: false, label: '确认有效性', why: ['尚未定义度量'] };
      const rs = roundReadings(s); const n = sustainedRound(s);
      if (n >= s.metric.sustain) return { ok: true, label: s.rounds ? '本轮验证有效，进入关闭' : '验证有效，进入关闭', why: [] };
      const last = rs[rs.length - 1];
      if (rs.length >= s.metric.sustain && last && !meets(s.metric, last.value)) return { ok: true, label: '判定无效，进入改进', why: [] };
      return { ok: false, label: '确认有效性', why: [s.rounds
        ? `改进后的数据还不够：已有 ${rs.length} 个周期的新数据，需要连续 ${s.metric.sustain} 个周期达标，或累计 ${s.metric.sustain} 个周期不达标才能下结论`
        : `现在还不能下结论：需要连续 ${s.metric.sustain} 个周期达标（当前 ${n} 个）`] };
    }
    case 'improve': return s.improvements.some(i => i.status !== '未开始') ? { ok: true, label: '改进后进入跟踪', why: [] } : { ok: false, label: '改进后进入跟踪', why: ['至少要有一项改进措施已经启动'] };
    case 'retrack': return roundReadings(s).length ? { ok: true, label: '再次确认有效性', why: [] } : { ok: false, label: '再次确认有效性', why: ['改进后还需要新的指标数据（改进开始跟踪之前录入的不算）'] };
    case 'close': { const g = closureGates(s); return { ok: g.every(x => x.ok), label: '关闭业务', why: g.filter(x => !x.ok).map(x => x.t) }; }
    default: return { ok: false, label: '', why: ['这个业务已经关闭'] };
  }
}

/* ================= 动作 ================= */
function push(s: LoopState, h: LoopHistory): LoopHistory[] { return [h, ...s.history].slice(0, 100); }

export function setMetric(store: LoopStore, goalId: string, metric: LoopMetric, now: Date = new Date()): LoopStore {
  const s = store[goalId]; if (!s) return store;
  return { ...store, [goalId]: { ...s, metric, history: push(s, { at: now.toISOString(), who: 'user', kind: 'metric', text: `设定有效性度量：${metric.name} ${metric.dir === 'down' ? '≤' : '≥'} ${metric.target} ${metric.unit}` }) } };
}
export function addReading(store: LoopStore, goalId: string, value: number, now: Date = new Date()): LoopStore {
  const s = store[goalId]; if (!s || !Number.isFinite(value)) return store;
  const date = todayISO(now);
  const others = s.readings.filter(r => r.date !== date);
  return { ...store, [goalId]: { ...s, readings: [...others, { date, value, at: now.toISOString() }].sort((a, b) => a.date.localeCompare(b.date)), history: push(s, { at: now.toISOString(), who: 'user', kind: 'reading', text: `录入本周数据：${value} ${s.metric?.unit || ''}` }) } };
}
export function setImprovements(store: LoopStore, goalId: string, list: { what: string; status: '未开始' | '进行中' | '已完成' }[], now: Date = new Date()): LoopStore {
  const s = store[goalId]; if (!s) return store;
  return { ...store, [goalId]: { ...s, improvements: list, history: push(s, { at: now.toISOString(), who: 'user', kind: 'improve', text: `更新改进措施（${list.length} 项）` }) } };
}
export function setFlags(store: LoopStore, goalId: string, patch: Partial<Pick<LoopState, 'standardized' | 'ownerOk'>>): LoopStore {
  const s = store[goalId]; if (!s) return store;
  return { ...store, [goalId]: { ...s, ...patch } };
}

export type LoopActionResult = { store: LoopStore; event?: { type: 'loop.advance' | 'loop.verify' | 'loop.close'; passed?: boolean }; blocked?: string };
export function advanceLoop(store: LoopStore, goalId: string, goalTitle: string, now: Date = new Date()): LoopActionResult {
  const s = store[goalId]; if (!s) return { store };
  const info = nextInfo(s);
  if (!info.ok) return { store, blocked: info.why[0] };
  const at = now.toISOString();
  if (s.stage === 'verify') {
    // 只根据本轮的数据判断：第一轮看全部数据，改进之后只看改进后新录入的数据
    const passed = sustainedRound(s) >= (s.metric?.sustain ?? 0);
    const n = sustainedRound(s);
    const text = passed ? `${s.rounds ? `第 ${s.rounds + 1} 轮：改进后` : ''}连续 ${n} 个周期达标，验证有效` : `${s.rounds ? `第 ${s.rounds + 1} 轮：改进后` : ''}连续达标 ${n} 个周期，未达到 ${s.metric?.sustain}，验证无效`;
    const next: LoopState = { ...s, stage: passed ? 'close' : 'improve', enteredAt: at, rounds: passed ? s.rounds : s.rounds + 1,
      verifications: [...s.verifications, { date: todayISO(now), passed, text }], history: push(s, { at, who: 'user', kind: passed ? 'verify.pass' : 'verify.fail', text }) };
    return { store: { ...store, [goalId]: next }, event: { type: 'loop.verify', passed } };
  }
  if (s.stage === 'close') {
    const next: LoopState = { ...s, stage: 'done', enteredAt: at, closedAt: at, history: push(s, { at, who: 'user', kind: 'close', text: '负责人确认关闭，复盘归档，做法写入团队模板' }) };
    return { store: { ...store, [goalId]: next }, event: { type: 'loop.close' } };
  }
  // 改进后的跟踪 -> 再次确认有效性（而不是直接关闭）：改进有没有用，必须用改进后的新数据重新验证
  const NEXT: Partial<Record<LoopStage, LoopStage>> = { plan: 'track', track: 'verify', improve: 'retrack', retrack: 'verify' };
  const nextStage = NEXT[s.stage];
  if (!nextStage) return { store, blocked: '这一步不能推进' };
  const extra: Partial<LoopState> = nextStage === 'retrack' ? { roundSince: at } : {};
  const stageName = LOOP_STAGES.find(x => x.k === nextStage)?.n ?? nextStage;
  const next: LoopState = { ...s, ...extra, stage: nextStage, enteredAt: at, history: push(s, { at, who: 'system', kind: 'advance', text: nextStage === 'verify' && s.rounds ? `进入「${stageName}」阶段（第 ${s.rounds + 1} 轮验证）` : `进入「${stageName}」阶段` }) };
  return { store: { ...store, [goalId]: next }, event: { type: 'loop.advance' } };
}

/** 当前阶段已经停留的天数（用于发现停滞） */
export function daysInStage(s: LoopState, today: string = todayISO()): number {
  const start = s.enteredAt.slice(0, 10);
  return Math.max(0, Math.round((new Date(today + 'T00:00:00').getTime() - new Date(start + 'T00:00:00').getTime()) / 86400000));
}

/** 团队花园：本月内团队推进的闭环节点数（进入新阶段、验证有效、关闭各算一个） */
export function gardenLeaves(store: LoopStore, today: string = todayISO()): number {
  const month = today.slice(0, 7);
  let n = 0;
  for (const s of Object.values(store)) for (const h of s.history) if (h.at.slice(0, 7) === month && (h.kind === 'advance' || h.kind === 'verify.pass' || h.kind === 'close')) n++;
  return n;
}
export const GARDEN_GOAL = 12;

/** 闭环事项：整体业务里需要本人处理的关键动作，会出现在「我的业务优先级」最前面 */
export function loopPriorities(store: LoopStore, goalTitle: (id: string) => string, today: string = todayISO()): { id: string; title: string; kind: 'loop'; reasons: string[]; score: number; isMain: boolean }[] {
  const out: { id: string; title: string; kind: 'loop'; reasons: string[]; score: number; isMain: boolean }[] = [];
  for (const s of Object.values(store)) {
    const name = goalTitle(s.goalId); const info = nextInfo(s); const days = daysInStage(s, today);
    if (s.stage === 'verify') out.push({ id: s.goalId, title: `确认「${name}」的有效性`, kind: 'loop', reasons: [`已连续 ${sustained(s)} 个周期达标，需要 ${s.metric?.sustain ?? 0} 个`], score: 30, isMain: true });
    else if (s.stage === 'close' && info.ok) out.push({ id: s.goalId, title: `「${name}」可以关闭，等你确认`, kind: 'loop', reasons: ['闭环条件已全部满足'], score: 30, isMain: true });
    else if (s.stage === 'improve' && days > 30) out.push({ id: s.goalId, title: `「${name}」的改进已停滞 ${days} 天`, kind: 'loop', reasons: ['需要你决定是否调整'], score: 28, isMain: true });
  }
  return out;
}
