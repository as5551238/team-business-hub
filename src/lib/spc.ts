/**
 * SPC 控制图（纯函数）：用任务「跟踪记录」里的数值看过程是否稳定
 *
 * - 跟踪记录没有单独的数值字段，所以把「结果」里出现的第一个数字当作测量值。
 *   「记录内容」一般是文字说明，里面的数字（例如「第 3 批」）不代表测量结果，不读取
 * - 控制限 = 均值 ± 3 倍样本标准差（除以 n-1）；少于 2 个点算不出来
 * - 至少 8 个点才下结论；点数不够时只显示「数据不足」
 *
 * 本模块不读写存储，方便单独测试。
 */
import type { Task, TrackingRecord } from '@/types';

/** 判断过程是否稳定至少需要的点数 */
export const MIN_SPC_POINTS = 8;

export interface ControlLimits {
  /** 中心线：均值 */
  center: number;
  /** 上控制限 */
  ucl: number;
  /** 下控制限 */
  lcl: number;
}

export type SpcStatus = '数据不足' | '正常' | '有超限点';

/** 控制图上的一个点：按日期排好之后的序号（从 0 开始）、数值，以及它来自哪条跟踪记录 */
export interface SpcPoint {
  index: number;
  value: number;
  recordId: string;
  /** 记录日期（YYYY-MM-DD）；没有填日期时取创建日期 */
  date: string;
}

/** 一次扫描的结果：数值最多的那个任务，以及它的点 */
export interface SpcSource {
  task: Task;
  points: SpcPoint[];
}

/** 只保留能参与计算的数值（NaN、Infinity 之类不算） */
function finiteValues(values: readonly number[]): number[] {
  return values.filter(value => Number.isFinite(value));
}

/** 中心线和上下控制限。少于 2 个有效点时返回 null */
export function controlLimits(values: readonly number[]): ControlLimits | null {
  const finite = finiteValues(values);
  const count = finite.length;
  if (count < 2) return null;
  const center = finite.reduce((sum, value) => sum + value, 0) / count;
  const variance = finite.reduce((sum, value) => sum + (value - center) ** 2, 0) / (count - 1);
  const sigma = Math.sqrt(variance);
  return { center, ucl: center + 3 * sigma, lcl: center - 3 * sigma };
}

/**
 * 超出控制限的点的序号（在 values 里的位置，从 0 开始）。
 * 比较时留出一点余量：一组完全相同的数值，算出来的均值可能因浮点误差比数值本身差一点点，不应因此被判为超限。
 */
export function outOfControlIndices(values: readonly number[], limits: ControlLimits): number[] {
  const tolerance = 1e-9 * Math.max(1, Math.abs(limits.center));
  const result: number[] = [];
  values.forEach((value, index) => {
    if (!Number.isFinite(value)) return;
    if (value > limits.ucl + tolerance || value < limits.lcl - tolerance) result.push(index);
  });
  return result;
}

/** 过程是否稳定：点数不够时不下结论 */
export function spcStatus(values: readonly number[]): SpcStatus {
  if (finiteValues(values).length < MIN_SPC_POINTS) return '数据不足';
  const limits = controlLimits(values);
  if (!limits) return '数据不足';
  return outOfControlIndices(values, limits).length > 0 ? '有超限点' : '正常';
}

/** 日期、时间不是测量值，取数字之前先去掉（支持 2026-01-02、2026/1/2、2026年1月2日、14:30） */
const NOT_A_MEASUREMENT = /\d{4}\s*[-/.年]\s*\d{1,2}\s*[-/.月]\s*\d{1,2}\s*日?|\d{1,2}:\d{2}/g;

/** 数字：可以带负号、千分位、小数和科学计数，例如 -0.5、1,025、10.25、1e3 */
const NUMBER = /-?\d+(?:,\d{3})*(?:\.\d+)?(?:[eE][+-]?\d+)?/;

/** 一段文字里出现的第一个数字；没有数字时返回 null */
function firstNumber(text: unknown): number | null {
  if (typeof text !== 'string' || !text) return null;
  const match = text.replace(NOT_A_MEASUREMENT, ' ').match(NUMBER);
  if (!match) return null;
  const value = Number(match[0].replace(/,/g, ''));
  return Number.isFinite(value) ? value : null;
}

/**
 * 一条跟踪记录里的测量值：「结果」里出现的第一个数字。
 * 「结果」里没有数字（没填，或者只写了「合格」这样的文字）时返回 null，这条记录不画到图上。
 */
export function parseMeasurement(record: Pick<TrackingRecord, 'result'> | null | undefined): number | null {
  return firstNumber(record?.result);
}

/** 记录日期统一成 YYYY-MM-DD，方便按时间先后排序 */
function normalizeDate(date: unknown): string {
  if (typeof date !== 'string') return '';
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(date);
  if (!match) return date;
  return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
}

/** 记录的时间：先看记录日期，没有再看创建日期 */
function dayOf(record: TrackingRecord): string {
  return normalizeDate(record?.date) || normalizeDate(typeof record?.createdAt === 'string' ? record.createdAt.slice(0, 10) : '');
}

function createdAtOf(record: TrackingRecord): string {
  return typeof record?.createdAt === 'string' ? record.createdAt : '';
}

/**
 * 把一条任务的跟踪记录整理成控制图的点：只保留能读出数值的记录，并按记录日期从早到晚排序。
 * 序号是排序之后的位置（从 0 开始），所以「第 N 个记录」指时间上的第 N 个。
 */
export function spcPoints(records: readonly TrackingRecord[] | null | undefined): SpcPoint[] {
  if (!Array.isArray(records)) return [];
  return records
    .map((record, order) => ({ record: record as TrackingRecord, order, value: parseMeasurement(record) }))
    .filter((item): item is { record: TrackingRecord; order: number; value: number } => item.value !== null)
    .sort((a, b) =>
      dayOf(a.record).localeCompare(dayOf(b.record))
      || createdAtOf(a.record).localeCompare(createdAtOf(b.record))
      || a.order - b.order)
    .map((item, index) => ({ index, value: item.value, recordId: item.record.id, date: dayOf(item.record) }));
}

/**
 * 在一个项目的任务里，找出跟踪记录数值最多的那个任务（已删除的任务和其他项目的任务不算）。
 * 数值一样多时取排在前面的。项目下没有任务时返回 null。
 */
export function pickSpcTask(tasks: readonly Task[] | null | undefined, projectId: string): SpcSource | null {
  if (!Array.isArray(tasks) || !projectId) return null;
  let best: SpcSource | null = null;
  for (const task of tasks) {
    if (!task || task.projectId !== projectId || task.deletedAt) continue;
    const points = spcPoints(task.trackingRecords);
    if (!best || points.length > best.points.length) best = { task, points };
  }
  return best;
}

/** 图上显示的数值：最多保留 3 位小数（100 以上保留 1 位），去掉末尾的 0；很小的数改用 3 位有效数字 */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(Math.abs(value) >= 100 ? 1 : 3));
  return String(rounded === 0 && value !== 0 ? Number(value.toPrecision(3)) : rounded);
}
