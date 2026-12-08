/**
 * 每个项目用了什么方法、做到哪一步（纯逻辑 + 本设备存储）
 *
 * - 只保存在本设备的 localStorage，不进全局 store、不上云
 * - 方法进度的 key 以 `tbh-project-method-` 开头并带项目 id，不同项目互不影响
 * - 所有读写都对损坏数据容错：读不出来或方法已不存在时，当作「没有使用方法」；
 *   进度里有问题的值一律按「未完成」处理
 *
 * 伙伴（复核助手、SPC 跟踪、横向展开）只提示、不自己行动。这里记下本人对提示的处理结果，
 * 以免重复提示、重复生成任务；伙伴生成的任务只负责拼出内容，由界面在本人确认后用 ADD_TASK 加入。
 */

import { getMethod, isClosed, type Method, type MethodState } from './methods';
import type { Task } from '@/types';

export const PROJECT_METHOD_PREFIX = 'tbh-project-method-';

/** 某个项目的方法进度存储 key：`tbh-project-method-{项目 id}` */
export function projectMethodKey(projectId: string): string {
  return `${PROJECT_METHOD_PREFIX}${projectId}`;
}

/** 某个项目的方法进度 */
export interface ProjectMethodState extends MethodState {
  methodId: string;
  /**
   * 是否标记过闭环。真正算不算「已闭环」还要看闭环条件是否仍然满足，
   * 判断请用 isProjectClosed / isClosedState，不要直接读这个字段
   */
  closed: boolean;
  /** 复核助手：对「根因分析」补充的说明。没有补充过（或已清空）时没有这个字段 */
  reviewNote?: string;
  /** 复核助手：点过「保持现状」后为 true，之后不再提示 */
  reviewDismissed?: boolean;
  /** 横向展开：已经生成过预防任务的项目 id */
  spreadGenerated?: string[];
}

/** 读出某个项目的方法进度；没有使用方法（或数据已损坏、无法读取）时返回 null */
export function getMethodState(projectId: string): ProjectMethodState | null {
  if (!projectId) return null;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(projectMethodKey(projectId));
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  // 方法不存在（数据损坏，或这个方法已经下线）：当作没有使用方法
  const method = typeof record.methodId === 'string' ? getMethod(record.methodId) : undefined;
  if (!method) return null;
  return revive(method, record);
}

/** 按方法的步骤数整理进度：多出来的丢掉，缺少的和非 true 的值都按未完成处理 */
function revive(method: Method, record: Record<string, unknown>): ProjectMethodState {
  const stored = Array.isArray(record.done) ? record.done : [];
  const reviewNote = typeof record.reviewNote === 'string' && record.reviewNote.trim() ? record.reviewNote : undefined;
  const spreadGenerated = Array.from(new Set(readIds(record.spreadGenerated)));
  return {
    methodId: method.id,
    done: method.steps.map((_, index) => stored[index] === true),
    shared: record.shared === true,
    closed: record.closed === true,
    // 伙伴相关的字段只在有内容时才带上，存储里的进度与原来保持一致
    ...(reviewNote !== undefined && { reviewNote }),
    ...(record.reviewDismissed === true && { reviewDismissed: true }),
    ...(spreadGenerated.length > 0 && { spreadGenerated }),
  };
}

/** 数组里的字符串保留，其余丢掉；不是数组时返回空数组 */
function readIds(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
}

/** 写入失败（存储已满、隐私模式）时静默：调用方拿到的返回值在本次会话内仍然可用 */
function save(projectId: string, state: ProjectMethodState): void {
  try {
    localStorage.setItem(projectMethodKey(projectId), JSON.stringify(state));
  } catch {
    /* 忽略：本次会话内返回值仍然可用 */
  }
}

/** 读出当前进度并修改后保存。项目没有使用方法时什么都不做，返回 null */
function update(projectId: string, change: (state: ProjectMethodState) => ProjectMethodState): ProjectMethodState | null {
  const current = getMethodState(projectId);
  if (!current) return null;
  const next = change(current);
  save(projectId, next);
  return next;
}

function methodOf(state: ProjectMethodState): Method | undefined {
  return getMethod(state.methodId);
}

/**
 * 给项目指定一种方法：所有步骤为未完成，经验未沉淀，未闭环。
 * 重新指定（换一种方法，或同一种方法再来一轮）会从头开始。
 * 方法不存在或项目 id 为空时什么都不做，返回 null。
 */
export function applyMethod(projectId: string, methodId: string): ProjectMethodState | null {
  const method = getMethod(methodId);
  if (!projectId || !method) return null;
  const state: ProjectMethodState = {
    methodId: method.id,
    done: method.steps.map(() => false),
    shared: false,
    closed: false,
  };
  save(projectId, state);
  return state;
}

/** 勾选或取消勾选某一步（按步骤序号，从 0 开始），返回更新后的进度。序号无效时不改变进度 */
export function toggleStep(projectId: string, index: number): ProjectMethodState | null {
  return update(projectId, state => {
    if (!Number.isInteger(index) || index < 0 || index >= state.done.length) return state;
    const done = [...state.done];
    done[index] = !done[index];
    return { ...state, done };
  });
}

/** 把经验标记为已沉淀（目前只有 8D 的闭环需要），返回更新后的进度 */
export function markShared(projectId: string): ProjectMethodState | null {
  return update(projectId, state => (state.shared ? state : { ...state, shared: true }));
}

/**
 * 复核助手：保存本人对「根因分析」的补充说明（去掉首尾空白），返回更新后的进度。
 * 内容为空时不保存；如果之前补充过，就清除原来的说明，回到提示状态。
 */
export function setReviewNote(projectId: string, text: string): ProjectMethodState | null {
  const note = typeof text === 'string' ? text.trim() : '';
  return update(projectId, state => {
    if (note) return state.reviewNote === note ? state : { ...state, reviewNote: note };
    if (state.reviewNote === undefined) return state;
    const cleared: ProjectMethodState = { ...state };
    delete cleared.reviewNote;
    return cleared;
  });
}

/** 复核助手：本人选择「保持现状」，之后不再提示。返回更新后的进度 */
export function markReviewDismissed(projectId: string): ProjectMethodState | null {
  return update(projectId, state => (state.reviewDismissed ? state : { ...state, reviewDismissed: true }));
}

/**
 * 横向展开：记下已经生成过预防任务的项目（重复的只记一次），返回更新后的进度。
 * 没有传入任何项目 id 时不改变进度。
 */
export function markSpreadGenerated(projectId: string, targetIds: readonly string[]): ProjectMethodState | null {
  const ids = readIds(targetIds);
  if (ids.length === 0) return getMethodState(projectId);
  return update(projectId, state => {
    const merged = Array.from(new Set([...readIds(state.spreadGenerated), ...ids]));
    return merged.length === readIds(state.spreadGenerated).length ? state : { ...state, spreadGenerated: merged };
  });
}

/** 某份进度是否处于「已闭环」：标记过闭环，并且闭环条件现在仍然全部满足 */
export function isClosedState(method: Method | undefined, state: ProjectMethodState | null): boolean {
  return !!method && !!state && state.closed === true && isClosed(method, state);
}

/** 某个项目的方法是否已闭环。没有使用方法的项目不算已闭环 */
export function isProjectClosed(projectId: string): boolean {
  const state = getMethodState(projectId);
  return isClosedState(state ? methodOf(state) : undefined, state);
}

/**
 * 把项目标记为已闭环：只有闭环条件全部满足时才生效。
 * 返回操作之后项目是否处于已闭环。
 */
export function closeProject(projectId: string): boolean {
  const updated = update(projectId, state => {
    const method = methodOf(state);
    return method && isClosed(method, state) ? { ...state, closed: true } : state;
  });
  return isClosedState(updated ? methodOf(updated) : undefined, updated);
}

/** 清除项目使用的方法和全部进度 */
export function clearMethod(projectId: string): void {
  if (!projectId) return;
  try {
    localStorage.removeItem(projectMethodKey(projectId));
  } catch {
    /* 忽略：读的时候同样会容错 */
  }
}

// ==================== SPC 跟踪：对「超出控制限」提示的处理记录 ====================
// 单独用一个 key 保存：SPC 跟踪不依赖项目是否使用了方法，没有方法的记录里放不下这些内容

export const PROJECT_SPC_PREFIX = 'tbh-project-spc-';

/** 某个项目的 SPC 提示处理记录的存储 key：`tbh-project-spc-{项目 id}` */
export function projectSpcKey(projectId: string): string {
  return `${PROJECT_SPC_PREFIX}${projectId}`;
}

/** 已经处理过的 SPC 提示，按任务 id 分组，记下的是跟踪记录 id */
export interface SpcHints {
  /** 已经生成过调查任务的记录 */
  generated: Record<string, string[]>;
  /** 点过「先观察」的记录 */
  observed: Record<string, string[]>;
}

const NO_HINTS = (): SpcHints => ({ generated: {}, observed: {} });

/** 「任务 id → 跟踪记录 id 列表」；数据有问题时返回空对象 */
function toIdMap(value: unknown): Record<string, string[]> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const map: Record<string, string[]> = {};
  for (const [taskId, ids] of Object.entries(value as Record<string, unknown>)) {
    const list = readIds(ids);
    if (list.length > 0) map[taskId] = list;
  }
  return map;
}

/** 读出某个项目已经处理过的 SPC 提示；没有记录（或数据已损坏）时两项都是空对象 */
export function getSpcHints(projectId: string): SpcHints {
  try {
    const raw = projectId ? localStorage.getItem(projectSpcKey(projectId)) : null;
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return NO_HINTS();
    const record = parsed as Record<string, unknown>;
    return { generated: toIdMap(record.generated), observed: toIdMap(record.observed) };
  } catch {
    return NO_HINTS();
  }
}

/** 在某一类处理记录里加上一条（已经有了就不重复），保存后返回最新的记录 */
function markSpcHint(projectId: string, field: 'generated' | 'observed', taskId: string, recordId: string): SpcHints {
  const hints = getSpcHints(projectId);
  if (!projectId || !taskId || !recordId) return hints;
  const list = hints[field][taskId] ?? [];
  if (list.includes(recordId)) return hints;
  const next: SpcHints = { ...hints, [field]: { ...hints[field], [taskId]: [...list, recordId] } };
  try {
    localStorage.setItem(projectSpcKey(projectId), JSON.stringify(next));
  } catch {
    /* 写入失败（存储已满、隐私模式）时忽略：本次会话内返回值仍然可用 */
  }
  return next;
}

/** SPC 跟踪：已经为某条记录生成过调查任务。返回更新后的处理记录 */
export function markSpcTaskGenerated(projectId: string, taskId: string, recordId: string): SpcHints {
  return markSpcHint(projectId, 'generated', taskId, recordId);
}

/** SPC 跟踪：本人对某条记录点了「先观察」。返回更新后的处理记录 */
export function markSpcObserved(projectId: string, taskId: string, recordId: string): SpcHints {
  return markSpcHint(projectId, 'observed', taskId, recordId);
}

// ==================== 伙伴生成的任务 ====================

/** 新增任务 action 需要的内容（id 和时间由 store 补上） */
export type PartnerTaskPayload = Omit<Task, 'id' | 'createdAt' | 'updatedAt'>;

/** 调查任务几天后截止：当天 */
export const INVESTIGATION_DUE_DAYS = 0;

/** 预防任务几天后截止 */
export const PREVENTION_DUE_DAYS = 7;

/** 描述的第一行：说明这条任务来自伙伴的提示，并且经过本人确认 */
export const PARTNER_CONFIRMED = '伙伴提示生成，经本人确认。';

const twoDigits = (n: number) => String(n).padStart(2, '0');

/** 本地日历日（YYYY-MM-DD）。按本地时间取值：toISOString() 在北京时间早上 8 点前会算成前一天 */
export function todayKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
}

/** 在 YYYY-MM-DD 上加减天数；格式不是 YYYY-MM-DD 时原样返回 */
export function addDays(day: string, days: number): string {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(day);
  if (!match) return day;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return `${date.getUTCFullYear()}-${twoDigits(date.getUTCMonth() + 1)}-${twoDigits(date.getUTCDate())}`;
}

/**
 * 伙伴生成的任务的公共部分：待办、优先级为高、负责人是本人。
 * 不挂到项目或目标下（来源写在描述里）——挂到项目下时，任务会按现有规则继承项目的优先级，就不能保证是「高」了。
 */
function partnerTask(input: { title: string; description: string; leaderId: string; dueDate: string }): PartnerTaskPayload {
  return {
    title: input.title,
    description: input.description,
    projectId: null,
    goalId: null,
    parentId: null,
    status: 'todo',
    priority: 'high',
    leaderId: input.leaderId,
    supporterIds: [],
    tags: [],
    category: '',
    appType: 'personal',
    startDate: null,
    dueDate: input.dueDate,
    reminderDate: null,
    completedAt: null,
    subtasks: [],
    attachments: [],
    trackingRecords: [],
    repeatCycle: 'none',
    blockedBy: [],
    sprintId: null,
    discussionThreadId: null,
    summary: '',
    teamId: '',
  };
}

/** 序号从 1 开始数：第 1 个记录，而不是第 0 个 */
const ordinal = (index: number) => index + 1;

/** 标题：调查：<任务名> 第 N 个记录超限的原因 */
export function investigationTitle(taskTitle: string, recordIndex: number): string {
  return `调查：${taskTitle} 第 ${ordinal(recordIndex)} 个记录超限的原因`;
}

/** 标题：预防：借鉴「<来源项目名>」的经验 */
export function preventionTitle(sourceTitle: string): string {
  return `预防：借鉴「${sourceTitle}」的经验`;
}

/** SPC 跟踪：为一条超出控制限的记录生成调查任务的内容。负责人是本人，当天截止 */
export function investigationTaskPayload(input: {
  projectTitle: string;
  taskTitle: string;
  /** 这条记录在控制图上的序号（从 0 开始） */
  recordIndex: number;
  value: number;
  leaderId: string;
  today: string;
}): PartnerTaskPayload {
  return partnerTask({
    title: investigationTitle(input.taskTitle, input.recordIndex),
    description: [
      PARTNER_CONFIRMED,
      `来源：项目「${input.projectTitle}」的任务「${input.taskTitle}」第 ${ordinal(input.recordIndex)} 个跟踪记录，数值 ${input.value}，超出了控制限。请查一查过程里是否出现了特殊原因。`,
    ].join('\n'),
    leaderId: input.leaderId,
    dueDate: addDays(input.today, INVESTIGATION_DUE_DAYS),
  });
}

/** 横向展开：为一个相似的项目生成预防任务的内容。负责人是本人，7 天后截止 */
export function preventionTaskPayload(input: {
  sourceTitle: string;
  targetTitle: string;
  leaderId: string;
  today: string;
}): PartnerTaskPayload {
  return partnerTask({
    title: preventionTitle(input.sourceTitle),
    description: [
      PARTNER_CONFIRMED,
      `来源：借鉴项目「${input.sourceTitle}」的经验，横向展开到项目「${input.targetTitle}」。请对照「${input.sourceTitle}」采取的对策，排查「${input.targetTitle}」是否有类似的风险。`,
    ].join('\n'),
    leaderId: input.leaderId,
    dueDate: addDays(input.today, PREVENTION_DUE_DAYS),
  });
}
