/**
 * 撤销与核对：操作执行后得出可以撤销的记录和提示，把记录变成撤销的动作，
 * 撤销的动作生效后核对有没有完全恢复。
 */
import type { TaskPriority } from '@/types';
import type { Action } from '@/store/types';
import type { BatchChange, BatchKind, BatchOp, BatchSnapshot } from './types';
import { BATCH_KIND_LABEL } from './types';
import { diffBatchSnapshot, trackedIn, type TrackedItem } from './snapshot';

/**
 * 撤销「完成」「恢复」时，把相关目标的关键结果一律恢复为操作前的值。
 * 任务从已完成恢复为未完成时，状态管理会把该任务关联的关键结果的当前值减一；
 * 而完成目标时被连带完成的任务当初并没有加一，不处理的话撤销后当前值会偏小。
 * 相关目标：这次操作改动的目标，以及被改动的任务所关联的目标。
 */
function withKeyResultRestore(changes: BatchChange[], before: BatchSnapshot): BatchChange[] {
  const goalIds = new Set<string>();
  for (const change of changes) {
    if (change.kind === 'goal') goalIds.add(change.id);
    // 只有「从已完成恢复为未完成」的任务会让关键结果的当前值减一
    if (change.kind !== 'task' || change.before.status === 'done') continue;
    const task = before.tasks.find(t => t.id === change.id);
    if (task?.krId && task.goalId) goalIds.add(task.goalId);
  }
  const result = changes.map(change => (
    change.kind === 'goal' && !('keyResults' in change.before)
      ? { ...change, before: { ...change.before, keyResults: before.goals.find(g => g.id === change.id)?.keyResults ?? [] } }
      : change
  ));
  for (const id of goalIds) {
    if (changes.some(change => change.kind === 'goal' && change.id === id)) continue;
    const goal = before.goals.find(g => g.id === id);
    if (goal) result.push({ kind: 'goal', id, before: { keyResults: goal.keyResults } });
  }
  return result;
}

/** 已经执行、还没对比操作前后的操作 */
export interface BatchPending {
  op: BatchOp;
  kind: BatchKind;
  before: BatchSnapshot;
  /** 这次操作直接作用的事项编号 */
  directIds: string[];
  /** 「改状态」改成的状态名称 */
  statusLabel?: string;
  /** 只有删除操作有：删除之前记下的、会被连带改动的关系字段 */
  links?: BatchChange[];
}

/** 可以撤销的一次操作 */
export interface BatchUndoRecord {
  op: BatchOp;
  kind: BatchKind;
  /** 操作完成后给使用者看的提示 */
  message: string;
  /** 操作前被改动的事项及字段原值。删除操作里这里只有被删除的事项本身（before 为空） */
  changes: BatchChange[];
  /** 只有删除操作有：删除时被连带改动的关系字段（归属、上级、依赖、状态），撤销时一并恢复 */
  links?: BatchChange[];
  /** 只有删除操作有：操作前的完整记录。撤销后用它核对重要程度、任务数有没有被撤销动作自身改动 */
  before?: BatchSnapshot;
}

export interface BatchResult {
  undo: BatchUndoRecord | null;
  message: string;
}

/**
 * 操作完成后的提示。count 是实际改动的事项数量；
 * skipped 是勾选了但没有改动的事项数量（本来就是这个状态，或被状态流转规则拦下），大于 0 时在提示里补充说明。
 */
export function batchDoneMessage(op: BatchOp, count: number, kind: BatchKind, skipped = 0, statusLabel = ''): string {
  const label = BATCH_KIND_LABEL[kind];
  const skippedText = skipped > 0 ? `，另有 ${skipped} 项没有改动` : '';
  switch (op) {
    case 'complete': return `已将 ${count} 项${label}标记为已完成${skippedText}，可以撤销`;
    case 'restore': return `已将 ${count} 项已完成的${label}恢复为进行中${skippedText}，可以撤销`;
    case 'delete': return `已删除 ${count} 项${label}，可以撤销`;
    case 'edit': return `已修改 ${count} 项${label}${skippedText}，可以撤销`;
    case 'status': return `已将 ${count} 项${label}改为${statusLabel}${skippedText}，可以撤销`;
    default: return `已移动 ${count} 项${label}${skippedText}，可以撤销`;
  }
}

/** 被删除的事项本身：撤销时只需要让它重新出现 */
function deletedChange(kind: BatchKind, id: string): BatchChange {
  if (kind === 'task') return { kind: 'task', id, before: {} };
  if (kind === 'goal') return { kind: 'goal', id, before: {} };
  return { kind: 'project', id, before: {} };
}

/**
 * 操作执行后调用：对比操作前后，得出可以撤销的记录和提示。
 * 删除的撤销分两部分：让被删除的事项重新出现，并把删除前记下的关系字段（归属、上级、依赖、状态）恢复原值。
 * 与事项相关的通知在删除时已被移除，撤销不恢复通知。
 */
export function finalizeBatch(pending: BatchPending, after: BatchSnapshot): BatchResult {
  if (pending.op === 'delete') {
    const kind = pending.kind;
    // 只统计确实被删除的：状态管理会按权限再检查一次
    const changes: BatchChange[] = pending.directIds
      .filter(id => trackedIn(after, kind, id)?.deletedAt)
      .map(id => deletedChange(kind, id));
    if (changes.length === 0) return { undo: null, message: `没有${BATCH_KIND_LABEL[kind]}被删除` };
    const message = batchDoneMessage('delete', changes.length, kind);
    return { undo: { op: 'delete', kind, message, changes, links: pending.links ?? [], before: pending.before }, message };
  }
  const changes = diffBatchSnapshot(pending.before, after, pending.op);
  if (changes.length === 0) return { undo: null, message: `没有${BATCH_KIND_LABEL[pending.kind]}被修改` };
  // 提示里的数量只算这次操作直接作用、并且确实被改动的事项；本来就是这个状态、或被状态流转规则拦下而没有改动的，单独说明
  const directChanged = pending.directIds.filter(id => {
    // 「完成」按实际状态统计：被前置任务阻塞的任务，状态管理会让它保持「已阻塞」，不算完成，归入「没有改动」；
    // 它被顺手写上的完成时间等字段仍然记在撤销记录里
    if (pending.op === 'complete') {
      const was = trackedIn(pending.before, pending.kind, id);
      const now = trackedIn(after, pending.kind, id);
      return !!was && !!now && was.status !== 'done' && now.status === 'done';
    }
    return changes.some(c => c.kind === pending.kind && c.id === id && Object.keys(c.before).some(field => field !== 'keyResults'));
  }).length;
  const message = batchDoneMessage(pending.op, directChanged, pending.kind, pending.directIds.length - directChanged, pending.statusLabel ?? '');
  // 改状态也会让任务在已完成和未完成之间切换，所以与完成、恢复一样，撤销时把相关目标的关键结果恢复为操作前的值
  const undoChanges = pending.op === 'complete' || pending.op === 'restore' || pending.op === 'status' ? withKeyResultRestore(changes, pending.before) : changes;
  return { undo: { op: pending.op, kind: pending.kind, message, changes: undoChanges }, message };
}

function restoreAction(kind: BatchChange['kind'], id: string): Action {
  if (kind === 'task') return { type: 'RESTORE_TASK', payload: id };
  if (kind === 'goal') return { type: 'RESTORE_GOAL', payload: id };
  return { type: 'RESTORE_PROJECT', payload: id };
}

/**
 * 把一项事项恢复为操作前的字段值。
 * 重要程度单独一条动作：归属、上级变化时状态管理会按新的上级重新推导重要程度，单独发一条才不会被覆盖。
 */
function updateActions(change: BatchChange): Action[] {
  const actions: Action[] = [];
  if (change.kind === 'goal') {
    const { priority, ...rest } = change.before;
    if (Object.keys(rest).length > 0) actions.push({ type: 'UPDATE_GOAL', payload: { id: change.id, updates: rest } });
    if (priority) actions.push({ type: 'UPDATE_GOAL', payload: { id: change.id, updates: { priority } } });
  } else if (change.kind === 'project') {
    const { priority, ...rest } = change.before;
    if (Object.keys(rest).length > 0) actions.push({ type: 'UPDATE_PROJECT', payload: { id: change.id, updates: rest } });
    if (priority) actions.push({ type: 'UPDATE_PROJECT', payload: { id: change.id, updates: { priority } } });
  } else {
    const { priority, ...rest } = change.before;
    if (Object.keys(rest).length > 0) actions.push({ type: 'UPDATE_TASK', payload: { id: change.id, updates: rest } });
    if (priority) actions.push({ type: 'UPDATE_TASK', payload: { id: change.id, updates: { priority } } });
  }
  return actions;
}

/**
 * 把撤销记录变成一组动作。
 * 删除的撤销先让被删除的事项本身恢复，再恢复它们与其他事项的关系（归属、上级、依赖）。
 * 其他操作的顺序固定为先任务、再项目、最后目标：
 * 任务从已完成恢复时，状态管理会调低关键结果的当前值；之后再恢复目标，
 * 关键结果的当前值和各项进度才会以最终状态为准。
 */
export function undoActions(record: BatchUndoRecord): Action[] {
  if (record.op !== 'delete') return record.changes.flatMap(updateActions);
  return [
    ...record.changes.map(change => restoreAction(change.kind, change.id)),
    ...(record.links ?? []).flatMap(updateActions),
  ];
}

/** 两个值是否相同。数组、对象每次状态更新都会换成新的引用，所以比较内容而不是引用 */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a instanceof Object || b instanceof Object) return JSON.stringify(a) === JSON.stringify(b);
  return false;
}

/**
 * 关键结果只比较编号和当前值。
 * 状态管理每次重算目标进度时，可能给关键结果补写评分等字段；这些字段与撤销无关，不算作「没有恢复」。
 */
function keyResultSummary(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map(kr => {
    if (kr === null || typeof kr !== 'object') return kr;
    const { id, currentValue } = kr as { id?: unknown; currentValue?: unknown };
    return [id, currentValue];
  });
}

/** 核对时用来比较的值：关键结果只看编号和当前值，其余字段原样比较 */
function valueToCompare(field: string, value: unknown): unknown {
  return field === 'keyResults' ? keyResultSummary(value) : value;
}

/** 事项现在的值与操作前记下的值是否不同 */
function differsFrom(item: TrackedItem, before: Readonly<Record<string, unknown>>): boolean {
  const current = item as Readonly<Record<string, unknown>>;
  return Object.keys(before).some(field => !sameValue(valueToCompare(field, current[field]), valueToCompare(field, before[field])));
}

/** 恢复归属、上级的字段 */
const PARENT_FIELDS = ['goalId', 'projectId', 'parentId'];

function repairAction(kind: BatchChange['kind'], id: string, updates: { priority?: TaskPriority; taskCount?: number }): Action {
  if (kind === 'task') return { type: 'UPDATE_TASK', payload: { id, updates } };
  if (kind === 'goal') return { type: 'UPDATE_GOAL', payload: { id, updates } };
  return { type: 'UPDATE_PROJECT', payload: { id, updates } };
}

/** 撤销后的核对结果 */
export interface UndoCheck {
  /** 没有恢复的事项数量：被删除的事项仍在回收站里，或者至少有一个字段与操作前不同（例如被状态流转规则拦下） */
  unrestored: number;
  /**
   * 撤销的动作自身带来的改动，需要再改回原值的动作；没有时为空数组。
   * 恢复归属、上级时，状态管理会按新的上级重新推导重要程度；恢复任务的所属项目时，会给项目重新累计任务数。
   * 删除时这些字段并没有变，所以不在恢复关系的动作里，这里单独改回去。这些不算作「没有恢复」。
   */
  repairs: Action[];
}

/**
 * 撤销的动作生效后调用：把操作前记下的值与现在的实际值逐项对比。
 * 被删除的事项应该已经不在回收站里，其他被改动过的字段应该与操作前相同。
 */
export function checkUndo(record: BatchUndoRecord, current: BatchSnapshot): UndoCheck {
  const unrestored = new Set<string>();
  const mark = (kind: BatchChange['kind'], id: string) => unrestored.add(`${kind}:${id}`);
  const links = record.op === 'delete' ? record.links ?? [] : [];
  if (record.op === 'delete') {
    for (const change of record.changes) {
      // 被删除的事项已经找不到（例如后来被彻底删除），或者仍然在回收站里：都没有恢复
      const item = trackedIn(current, change.kind, change.id);
      if (!item || item.deletedAt) mark(change.kind, change.id);
    }
  }
  for (const change of record.op === 'delete' ? links : record.changes) {
    const item = trackedIn(current, change.kind, change.id);
    if (!item || differsFrom(item, change.before)) mark(change.kind, change.id);
  }

  // 每个事项最多一条补充动作
  const fixes = new Map<string, { kind: BatchChange['kind']; id: string; updates: { priority?: TaskPriority; taskCount?: number } }>();
  const fix = (kind: BatchChange['kind'], id: string, patch: { priority?: TaskPriority; taskCount?: number }) => {
    const entry = fixes.get(`${kind}:${id}`) ?? { kind, id, updates: {} };
    Object.assign(entry.updates, patch);
    fixes.set(`${kind}:${id}`, entry);
  };
  if (record.op !== 'delete' || !record.before) return { unrestored: unrestored.size, repairs: [] };
  for (const link of links) {
    if (!PARENT_FIELDS.some(field => field in link.before)) continue;
    const original = trackedIn(record.before, link.kind, link.id);
    const now = trackedIn(current, link.kind, link.id);
    if (original && now && now.priority !== original.priority) fix(link.kind, link.id, { priority: original.priority });
  }
  const projectIds = new Set(links.flatMap(link => (link.kind === 'task' && link.before.projectId ? [link.before.projectId] : [])));
  for (const projectId of projectIds) {
    const original = record.before.projects.find(item => item.id === projectId);
    const now = current.projects.find(item => item.id === projectId);
    if (original && now && now.taskCount !== original.taskCount) fix('project', projectId, { taskCount: original.taskCount });
  }
  return { unrestored: unrestored.size, repairs: [...fixes.values()].map(entry => repairAction(entry.kind, entry.id, entry.updates)) };
}

/** 撤销后的提示：全部恢复时只说「已撤销」；有事项没有恢复（例如被状态流转规则拦下）时如实说明数量 */
export function undoDoneMessage(unrestored: number): string {
  return unrestored > 0 ? `已撤销，另有 ${unrestored} 项受规则限制没有恢复` : '已撤销';
}
