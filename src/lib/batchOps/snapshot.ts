/**
 * 操作前后的记录：操作前记下事项的相关字段，操作后对比出实际改动的事项；
 * 删除之前记下会被连带改动的关系。
 */
import type { BatchChange, BatchKind, BatchOp, BatchSnapshot, BatchStateSlice, TrackedGoal, TrackedProject, TrackedTask } from './types';

/** 记下操作前所有事项的相关字段，用来和操作后对比 */
export function captureBatchSnapshot(slice: BatchStateSlice): BatchSnapshot {
  return {
    tasks: slice.tasks.map(t => ({
      id: t.id, status: t.status, completedAt: t.completedAt ?? null, leaderId: t.leaderId,
      dueDate: t.dueDate ?? null, goalId: t.goalId ?? null, projectId: t.projectId ?? null, priority: t.priority ?? 'medium', krId: t.krId,
      blockedBy: [...(t.blockedBy ?? [])], deletedAt: t.deletedAt,
    })),
    goals: slice.goals.map(g => ({
      id: g.id, status: g.status, leaderId: g.leaderId, endDate: g.endDate ?? '',
      category: g.category ?? '', priority: g.priority ?? 'medium', keyResults: g.keyResults ?? [],
      parentId: g.parentId ?? null, level: g.level ?? 0, deletedAt: g.deletedAt,
    })),
    projects: slice.projects.map(p => ({
      id: p.id, status: p.status, leaderId: p.leaderId, endDate: p.endDate ?? '',
      goalId: p.goalId ?? null, priority: p.priority ?? 'medium', taskCount: p.taskCount ?? 0, deletedAt: p.deletedAt,
    })),
  };
}

const TRACKED_TASK_FIELDS: Record<BatchOp, readonly (keyof TrackedTask)[]> = {
  complete: ['status', 'completedAt'],
  restore: ['status', 'completedAt'],
  // 改状态可能与已完成互相转换，完成时间也一并记下
  status: ['status', 'completedAt'],
  edit: ['leaderId', 'dueDate'],
  // 归属变化时，状态管理会按新的上级重新推导重要程度，所以重要程度也一并记下
  move: ['goalId', 'projectId', 'priority'],
  delete: [],
};
const TRACKED_GOAL_FIELDS: Record<BatchOp, readonly (keyof TrackedGoal)[]> = {
  // 任务完成时状态管理会调整关键结果的当前值，所以关键结果也一并记下
  complete: ['status', 'keyResults'],
  restore: ['status', 'keyResults'],
  // 目标改为已阻塞时会连带改动关联的项目和任务，撤销时一起恢复
  status: ['status', 'keyResults'],
  edit: ['leaderId', 'endDate'],
  move: ['category'],
  delete: [],
};
const TRACKED_PROJECT_FIELDS: Record<BatchOp, readonly (keyof TrackedProject)[]> = {
  complete: ['status'],
  restore: ['status'],
  status: ['status'],
  edit: ['leaderId', 'endDate'],
  move: ['goalId', 'priority'],
  delete: [],
};

function diffList<T extends { id: string }>(
  before: readonly T[],
  after: readonly T[],
  fields: readonly (keyof T & string)[],
  // 这些字段的值是数组或对象，每次状态更新都会换成新的引用，所以要比较内容而不是引用
  deepFields: readonly (keyof T & string)[] = [],
): Array<{ id: string; before: Partial<T> }> {
  const previous = new Map(before.map(item => [item.id, item] as const));
  const changes: Array<{ id: string; before: Partial<T> }> = [];
  for (const item of after) {
    const old = previous.get(item.id);
    if (!old) continue;
    const restored: Partial<T> = {};
    let changed = false;
    for (const field of fields) {
      const differs = deepFields.includes(field)
        ? JSON.stringify(item[field]) !== JSON.stringify(old[field])
        : item[field] !== old[field];
      if (differs) {
        Object.assign(restored, { [field]: old[field] });
        changed = true;
      }
    }
    if (changed) changes.push({ id: item.id, before: restored });
  }
  return changes;
}

/**
 * 对比操作前后，找出这次操作实际改动的事项。
 * 完成目标时状态管理会把关联的项目和任务一并标记为完成，这些连带改动也会被找出来，
 * 撤销时一起恢复。结果的顺序固定为任务、项目、目标（原因见 undoActions）。
 */
export function diffBatchSnapshot(before: BatchSnapshot, after: BatchSnapshot, op: BatchOp): BatchChange[] {
  const changes: BatchChange[] = [];
  for (const c of diffList(before.tasks, after.tasks, TRACKED_TASK_FIELDS[op])) changes.push({ kind: 'task', id: c.id, before: c.before });
  for (const c of diffList(before.projects, after.projects, TRACKED_PROJECT_FIELDS[op])) changes.push({ kind: 'project', id: c.id, before: c.before });
  for (const c of diffList(before.goals, after.goals, TRACKED_GOAL_FIELDS[op], ['keyResults'])) changes.push({ kind: 'goal', id: c.id, before: c.before });
  return changes;
}

export type TrackedItem = TrackedTask | TrackedGoal | TrackedProject;

/** 在记录里找出某一类事项中的一个；找不到时（例如后来被彻底删除）返回 undefined */
export function trackedIn(snapshot: BatchSnapshot, kind: BatchChange['kind'], id: string): TrackedItem | undefined {
  if (kind === 'task') return snapshot.tasks.find(item => item.id === id);
  if (kind === 'goal') return snapshot.goals.find(item => item.id === id);
  return snapshot.projects.find(item => item.id === id);
}

/**
 * 删除之前，记下这次删除会连带改动的关系字段：哪类事项、哪个编号、哪个字段、原来的值。
 * 与状态管理里删除时的做法一一对应：
 * - 删除目标：它下面的项目、任务不再属于任何目标，它的子目标不再有上级（层级也归为零）；
 * - 删除项目：项目下的任务不再属于任何项目；
 * - 删除任务：其他任务对它的依赖被去掉；依赖因此全部去掉时，原本「已阻塞」的任务改为「待处理」。
 * 已经在回收站里的事项不受删除影响，不记。
 * 与这些事项相关的通知也会被移除，但撤销不恢复通知，所以不在这里。
 */
export function captureDeleteLinks(kind: BatchKind, targetIds: readonly string[], slice: BatchStateSlice): BatchChange[] {
  const targets = new Set(targetIds);
  const links: BatchChange[] = [];
  if (kind === 'goal') {
    for (const p of slice.projects) {
      if (p.goalId && targets.has(p.goalId) && !p.deletedAt) links.push({ kind: 'project', id: p.id, before: { goalId: p.goalId } });
    }
    for (const t of slice.tasks) {
      if (t.goalId && targets.has(t.goalId) && !t.deletedAt) links.push({ kind: 'task', id: t.id, before: { goalId: t.goalId } });
    }
    for (const g of slice.goals) {
      if (g.parentId && targets.has(g.parentId) && !g.deletedAt) links.push({ kind: 'goal', id: g.id, before: { parentId: g.parentId, level: g.level ?? 0 } });
    }
  } else if (kind === 'project') {
    for (const t of slice.tasks) {
      if (t.projectId && targets.has(t.projectId) && !t.deletedAt) links.push({ kind: 'task', id: t.id, before: { projectId: t.projectId } });
    }
  } else {
    for (const t of slice.tasks) {
      if (t.deletedAt) continue;
      const blockedBy = t.blockedBy ?? [];
      if (!blockedBy.some(id => targets.has(id))) continue;
      const before: Partial<TrackedTask> = { blockedBy: [...blockedBy] };
      // 依赖全部去掉后，状态管理会把「已阻塞」的任务改为「待处理」，这时状态也记下
      if (t.status === 'blocked' && blockedBy.every(id => targets.has(id))) before.status = t.status;
      links.push({ kind: 'task', id: t.id, before });
    }
  }
  return links;
}
