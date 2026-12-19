/**
 * 各类操作的计划：这次操作影响哪些事项、确认文字怎么写、写给事项哪些字段，
 * 以及执行时派发的动作。
 */
import type { TaskStatus } from '@/types';
import type { Action } from '@/store/types';
import type { BatchItem, BatchKind, BatchOp, BatchStateSlice } from './types';
import { BATCH_KIND_LABEL } from './types';
import { batchItems, isDoneItem, isOpen } from './items';

/** 一次批量操作写给每项事项的字段 */
export interface BatchUpdates {
  status?: TaskStatus;
  completedAt?: string | null;
  leaderId?: string;
  /** 任务的截止日期 */
  dueDate?: string | null;
  /** 目标和项目的结束日期（这两类事项的结束日期不能为空，所以只在有值时才修改） */
  endDate?: string;
  goalId?: string | null;
  projectId?: string | null;
  category?: string;
}

/** 可以执行的操作计划：影响哪些事项、确认文字、写给事项的字段 */
export interface BatchPlanOk {
  ok: true;
  op: BatchOp;
  targets: BatchItem[];
  confirmText: string;
  /** 确认框里补充的一句说明（例如撤销会恢复什么、不恢复什么）；没有时不显示 */
  hint?: string;
  updates?: BatchUpdates;
  /** 「改状态」改成的状态名称，操作完成后写进提示里 */
  statusLabel?: string;
}

/** 不能执行：notice 是给使用者看的说明 */
export interface BatchPlanBlocked {
  ok: false;
  notice: string;
}

export type BatchPlan = BatchPlanOk | BatchPlanBlocked;

export const BATCH_RESTORE_EMPTY_NOTICE = '勾选的事项里没有已完成的，不需要恢复';
export const BATCH_EDIT_EMPTY_NOTICE = '请至少修改一项，负责人或截止日期';
export const BATCH_STATUS_EMPTY_NOTICE = '请选择要改成的状态';

/**
 * 一次批量操作最多涉及的事项数量。事项很多时分几批执行（见 BATCH_CHUNK_SIZE），每批之间让页面先刷新一次，
 * 所以数量上限比以前高得多（2026-12-19 之前是 100 项，超过时要分几次操作）。
 */
export const BATCH_MAX_ITEMS = 2000;
/** 每一批处理多少项：一批之内连续执行，批与批之间稍停一下，显示进度 */
export const BATCH_CHUNK_SIZE = 100;
export const BATCH_LIMIT_NOTICE = `一次最多操作 ${BATCH_MAX_ITEMS} 项，请分批操作`;
/** 上一次操作还有几批没有执行完时，再次点操作的提示 */
export const BATCH_BUSY_NOTICE = '上一次操作还在执行，请等它完成后再操作';

/** 勾选的事项超过一次能处理的数量时，返回给使用者的提示；没有超过时返回 null */
export function batchLimitNotice(count: number): string | null {
  return count > BATCH_MAX_ITEMS ? BATCH_LIMIT_NOTICE : null;
}

/** 完成：勾选的事项全部标记为已完成 */
export function planComplete(items: readonly BatchItem[], kind: BatchKind): BatchPlanOk {
  return {
    ok: true,
    op: 'complete',
    targets: [...items],
    updates: { status: 'done' },
    confirmText: `将把 ${items.length} 项${BATCH_KIND_LABEL[kind]}标记为已完成，操作后可以撤销。`,
  };
}

/** 恢复：只影响勾选中已完成的事项，数量也只按这部分计算 */
export function planRestore(items: readonly BatchItem[], kind: BatchKind): BatchPlan {
  const targets = items.filter(isDoneItem);
  if (targets.length === 0) return { ok: false, notice: BATCH_RESTORE_EMPTY_NOTICE };
  return {
    ok: true,
    op: 'restore',
    targets,
    updates: { status: 'in_progress' },
    confirmText: `将把 ${targets.length} 项已完成的${BATCH_KIND_LABEL[kind]}恢复为进行中，操作后可以撤销。`,
  };
}

/** 删除时与被删除事项相关的通知会被移除，撤销时不恢复。确认框里如实说明 */
export const BATCH_DELETE_HINT = '撤销会恢复这些事项，以及它们与其他事项的归属、上级、依赖关系。与它们相关的通知会随删除一并移除，撤销时不恢复。';

/** 删除：沿用现有的删除动作，删除后进入回收站 */
export function planDelete(items: readonly BatchItem[], kind: BatchKind): BatchPlanOk {
  return {
    ok: true,
    op: 'delete',
    targets: [...items],
    confirmText: `将删除 ${items.length} 项${BATCH_KIND_LABEL[kind]}，删除后进入回收站，操作后可以撤销。`,
    hint: BATCH_DELETE_HINT,
  };
}

/**
 * 「改状态」可以改成哪些状态，名称与列表上显示的状态一致。
 * 「已完成」由「完成」操作承担，这里不重复列出。
 */
export const BATCH_STATUS_OPTIONS: Record<BatchKind, readonly { value: TaskStatus; label: string }[]> = {
  task: [
    { value: 'todo', label: '待处理' },
    { value: 'in_progress', label: '进行中' },
    { value: 'blocked', label: '已阻塞' },
    { value: 'cancelled', label: '已取消' },
  ],
  goal: [
    { value: 'todo', label: '待办' },
    { value: 'in_progress', label: '进行中' },
    { value: 'blocked', label: '已阻塞' },
  ],
  project: [
    { value: 'todo', label: '待办' },
    { value: 'in_progress', label: '进行中' },
    { value: 'blocked', label: '已阻塞' },
    { value: 'cancelled', label: '已取消' },
  ],
};

/** 改状态：勾选的事项全部改为选定的状态；没有选状态，或选的不是这一类事项可选的状态时不能执行 */
export function planStatus(items: readonly BatchItem[], kind: BatchKind, status: string): BatchPlan {
  const option = BATCH_STATUS_OPTIONS[kind].find(o => o.value === status);
  if (!option) return { ok: false, notice: BATCH_STATUS_EMPTY_NOTICE };
  return {
    ok: true,
    op: 'status',
    targets: [...items],
    updates: { status: option.value },
    confirmText: `将把 ${items.length} 项${BATCH_KIND_LABEL[kind]}改为${option.label}，操作后可以撤销。`,
    statusLabel: option.label,
  };
}

export interface BatchEditInput {
  /** 负责人；空表示不改 */
  leaderId: string;
  /** 截止日期；空表示不改 */
  endDate: string;
}

/** 改负责人和截止日期窗口里的说明 */
export function batchEditSummary(count: number): string {
  return `将修改 ${count} 项，修改后可以撤销。`;
}

/** 改负责人和截止日期：两项都不改时不能执行；只改一项时另一项保持原样 */
export function planEdit(items: readonly BatchItem[], kind: BatchKind, input: BatchEditInput): BatchPlan {
  const leaderId = input.leaderId.trim();
  const endDate = input.endDate.trim();
  if (!leaderId && !endDate) return { ok: false, notice: BATCH_EDIT_EMPTY_NOTICE };
  const updates: BatchUpdates = {};
  if (leaderId) updates.leaderId = leaderId;
  if (endDate) {
    if (kind === 'task') updates.dueDate = endDate;
    else updates.endDate = endDate;
  }
  return {
    ok: true,
    op: 'edit',
    targets: [...items],
    updates,
    confirmText: batchEditSummary(items.length),
  };
}

/** 归类移动窗口里的说明 */
export function batchMoveSummary(count: number): string {
  return `将移动 ${count} 项，操作后可以撤销。`;
}

/** 归类移动可以到达的位置 */
export type BatchMoveTarget =
  | { type: 'goal'; id: string }
  | { type: 'project'; id: string }
  | { type: 'category'; name: string };

/** 可以移动到的目标和项目：未完成、未删除 */
export function moveDestinations(kind: BatchKind, slice: BatchStateSlice): { goals: BatchItem[]; projects: BatchItem[] } {
  if (kind === 'goal') return { goals: [], projects: [] };
  const goals = kind === 'task' || kind === 'project' ? batchItems('goal', slice).filter(isOpen) : [];
  const projects = kind === 'task' ? batchItems('project', slice).filter(isOpen) : [];
  return { goals, projects };
}

/** 目标现有的类别：类别设置里适用于目标的，加上目标们正在使用的 */
export function goalCategoryOptions(slice: BatchStateSlice): string[] {
  const names = new Set<string>();
  for (const c of slice.categories ?? []) {
    if (c.name && (c.appliesTo ?? []).includes('goal')) names.add(c.name);
  }
  for (const g of slice.goals) {
    if (g.category && !g.deletedAt) names.add(g.category);
  }
  return [...names].sort();
}

function findDestination(id: string, items: readonly BatchItem[]): BatchItem | undefined {
  return items.find(item => item.id === id && isOpen(item));
}

/**
 * 归类移动。
 * 任务移到目标下：直接挂在该目标下，不再属于原来的项目；
 * 任务移到项目下：同时设为这个项目所属的目标（任务跟着项目归属目标，与现有数据的做法一致）；
 * 项目移到其他目标下；目标改类别。
 */
export function planMove(
  kind: BatchKind,
  items: readonly BatchItem[],
  target: BatchMoveTarget | null,
  slice: BatchStateSlice,
): BatchPlan {
  const confirmText = batchMoveSummary(items.length);
  if (kind === 'goal') {
    const name = target?.type === 'category' ? target.name.trim() : '';
    if (!name) return { ok: false, notice: '请选择或输入类别' };
    return { ok: true, op: 'move', targets: [...items], updates: { category: name }, confirmText };
  }
  if (kind === 'project') {
    const goal = target?.type === 'goal' ? findDestination(target.id, batchItems('goal', slice)) : undefined;
    if (!goal) return { ok: false, notice: '请选择移动到的目标' };
    return { ok: true, op: 'move', targets: [...items], updates: { goalId: goal.id }, confirmText };
  }
  if (target?.type === 'goal') {
    const goal = findDestination(target.id, batchItems('goal', slice));
    if (!goal) return { ok: false, notice: '请选择移动到的位置' };
    return { ok: true, op: 'move', targets: [...items], updates: { goalId: goal.id, projectId: null }, confirmText };
  }
  if (target?.type === 'project') {
    const project = slice.projects.find(p => p.id === target.id && !p.deletedAt && isOpen(p));
    if (!project) return { ok: false, notice: '请选择移动到的位置' };
    return { ok: true, op: 'move', targets: [...items], updates: { projectId: project.id, goalId: project.goalId ?? null }, confirmText };
  }
  return { ok: false, notice: '请选择移动到的位置' };
}

/** 下拉框选项的值：目标写成 goal:编号，项目写成 project:编号 */
export function encodeMoveTarget(target: { type: 'goal' | 'project'; id: string }): string {
  return `${target.type}:${target.id}`;
}

/** 从下拉框选项的值还原出位置；没有选择或无法识别时返回 null */
export function decodeMoveTarget(value: string): BatchMoveTarget | null {
  const sep = value.indexOf(':');
  if (sep <= 0) return null;
  const type = value.slice(0, sep);
  const id = value.slice(sep + 1);
  if (!id) return null;
  if (type === 'goal') return { type: 'goal', id };
  if (type === 'project') return { type: 'project', id };
  return null;
}

/* ================= 派发动作 ================= */

/** 把字段写给每一项事项，用的是状态管理里已有的修改动作 */
export function applyActions(kind: BatchKind, targets: readonly BatchItem[], updates: BatchUpdates): Action[] {
  if (kind === 'task') return targets.map(t => ({ type: 'UPDATE_TASK', payload: { id: t.id, updates } }));
  if (kind === 'goal') return targets.map(t => ({ type: 'UPDATE_GOAL', payload: { id: t.id, updates } }));
  return targets.map(t => ({ type: 'UPDATE_PROJECT', payload: { id: t.id, updates } }));
}

/** 删除动作。状态管理里仍然会按权限再检查一次 */
export function deleteActions(kind: BatchKind, targets: readonly BatchItem[]): Action[] {
  if (kind === 'task') return targets.map(t => ({ type: 'DELETE_TASK', payload: t.id }));
  if (kind === 'goal') return targets.map(t => ({ type: 'DELETE_GOAL', payload: t.id }));
  return targets.map(t => ({ type: 'DELETE_PROJECT', payload: t.id }));
}
