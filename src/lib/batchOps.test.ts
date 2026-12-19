/**
 * 列表批量操作（新）的纯逻辑：显示已完成、操作计划、撤销。
 * 这里不渲染界面，也不经过状态管理。
 */
import { describe, it, expect } from 'vitest';
import type { Category, Goal, Project, Task } from '@/types';
import type { Action } from '@/store/types';
import {
  BATCH_DELETE_HINT,
  BATCH_EDIT_EMPTY_NOTICE,
  BATCH_LIMIT_NOTICE,
  BATCH_CHUNK_SIZE,
  BATCH_MAX_ITEMS,
  BATCH_RESTORE_EMPTY_NOTICE,
  BATCH_STATUS_EMPTY_NOTICE,
  BATCH_STATUS_OPTIONS,
  SHOW_DONE_PREF_KEY,
  applyActions,
  applyShowDoneFilter,
  batchDoneMessage,
  batchItems,
  batchLimitNotice,
  captureBatchSnapshot,
  captureDeleteLinks,
  checkUndo,
  decodeMoveTarget,
  deleteActions,
  diffBatchSnapshot,
  encodeMoveTarget,
  finalizeBatch,
  goalCategoryOptions,
  loadShowDonePref,
  moveDestinations,
  planComplete,
  planDelete,
  planEdit,
  planMove,
  planRestore,
  planStatus,
  resolveSelection,
  saveShowDonePref,
  undoActions,
  undoDoneMessage,
  type BatchStateSlice,
  type BatchUndoRecord,
} from './batchOps';

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `任务${id}`, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: null, reminderDate: null,
  completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  discussionThreadId: null, summary: '', teamId: '__default__', createdAt: '', updatedAt: '', ...extra,
});
const goal = (id: string, extra: Partial<Goal> = {}): Goal => ({
  id, title: `目标${id}`, description: '', type: 'okr', status: 'in_progress', priority: 'medium', parentId: null, level: 0,
  category: '', appType: 'personal', startDate: '', endDate: '2026-12-31', leaderId: 'boss', supporterIds: [], tags: [], keyResults: [],
  selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', progress: 0, discussionThreadId: null, summary: '',
  teamId: '__default__', createdAt: '', updatedAt: '', ...extra,
});
const project = (id: string, extra: Partial<Project> = {}): Project => ({
  id, title: `项目${id}`, description: '', goalId: null, parentId: null, status: 'todo', priority: 'medium', startDate: '', endDate: '2026-12-31',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', attachments: [], trackingRecords: [],
  repeatCycle: 'none', taskCount: 0, progress: 0, discussionThreadId: null, summary: '', teamId: '__default__', createdAt: '', updatedAt: '', ...extra,
});
const category = (name: string, appliesTo: Category['appliesTo']): Category => ({
  id: `c-${name}`, teamId: '__default__', name, color: '#6366f1', icon: 'tag', appliesTo, createdAt: '',
});

function slice(extra: Partial<BatchStateSlice> = {}): BatchStateSlice {
  return { tasks: [], goals: [], projects: [], ...extra };
}

/** 在测试里模拟状态管理：把动作逐条应用到事项上 */
function applyToSlice(source: BatchStateSlice, actions: Action[]): BatchStateSlice {
  const next: BatchStateSlice = {
    tasks: source.tasks.map(t => ({ ...t })), goals: source.goals.map(g => ({ ...g })), projects: source.projects.map(p => ({ ...p })),
    categories: source.categories,
  };
  for (const action of actions) {
    if (action.type === 'UPDATE_TASK') Object.assign(next.tasks.find(t => t.id === action.payload.id) ?? {}, action.payload.updates);
    else if (action.type === 'UPDATE_GOAL') Object.assign(next.goals.find(g => g.id === action.payload.id) ?? {}, action.payload.updates);
    else if (action.type === 'UPDATE_PROJECT') Object.assign(next.projects.find(p => p.id === action.payload.id) ?? {}, action.payload.updates);
    else if (action.type === 'DELETE_TASK') Object.assign(next.tasks.find(t => t.id === action.payload) ?? {}, { deletedAt: '2026-12-11T00:00:00.000Z' });
    else if (action.type === 'DELETE_GOAL') Object.assign(next.goals.find(g => g.id === action.payload) ?? {}, { deletedAt: '2026-12-11T00:00:00.000Z' });
    else if (action.type === 'DELETE_PROJECT') Object.assign(next.projects.find(p => p.id === action.payload) ?? {}, { deletedAt: '2026-12-11T00:00:00.000Z' });
    else if (action.type === 'RESTORE_TASK') Object.assign(next.tasks.find(t => t.id === action.payload) ?? {}, { deletedAt: undefined });
    else if (action.type === 'RESTORE_GOAL') Object.assign(next.goals.find(g => g.id === action.payload) ?? {}, { deletedAt: undefined });
    else if (action.type === 'RESTORE_PROJECT') Object.assign(next.projects.find(p => p.id === action.payload) ?? {}, { deletedAt: undefined });
  }
  return next;
}

const memoryStorage = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, data };
};

describe('显示已完成', () => {
  const tasks = [task('a'), task('b', { status: 'done' }), task('c'), task('d', { status: 'done' })];

  it('没有勾选时，列表里不显示已完成的事项，并给出被隐藏的数量', () => {
    const result = applyShowDoneFilter(tasks, { enabled: true, showDone: false, doneInStatusFilter: false });
    expect(result.visible.map(t => t.id)).toEqual(['a', 'c']);
    expect(result.hiddenDone).toBe(2);
  });

  it('勾选后显示已完成的事项', () => {
    const result = applyShowDoneFilter(tasks, { enabled: true, showDone: true, doneInStatusFilter: false });
    expect(result.visible).toBe(tasks);
    expect(result.hiddenDone).toBe(0);
  });

  it('状态筛选里明确勾选了「已完成」时，照常显示已完成的事项', () => {
    const result = applyShowDoneFilter(tasks, { enabled: true, showDone: false, doneInStatusFilter: true });
    expect(result.visible).toBe(tasks);
    expect(result.hiddenDone).toBe(0);
  });

  it('功能开关关闭时原样返回列表，不做任何过滤', () => {
    const result = applyShowDoneFilter(tasks, { enabled: false, showDone: false, doneInStatusFilter: false });
    expect(result.visible).toBe(tasks);
    expect(result.hiddenDone).toBe(0);
  });

  it('记住每个人的选择：保存后能读到，三个列表分别保存', () => {
    const storage = memoryStorage();
    expect(loadShowDonePref('task', storage)).toBe(false);
    saveShowDonePref('task', true, storage);
    saveShowDonePref('goal', false, storage);
    expect(loadShowDonePref('task', storage)).toBe(true);
    expect(loadShowDonePref('goal', storage)).toBe(false);
    expect(loadShowDonePref('project', storage)).toBe(false);
    saveShowDonePref('task', false, storage);
    expect(loadShowDonePref('task', storage)).toBe(false);
  });

  it('本地存储里的数据损坏时按「不显示」处理，不抛出错误', () => {
    for (const raw of ['', 'yes', '{"a":1', 'null', '{"showDone":true}', '0', '2']) {
      const storage = memoryStorage();
      storage.setItem(SHOW_DONE_PREF_KEY.goal, raw);
      expect(loadShowDonePref('goal', storage)).toBe(false);
    }
  });

  it('浏览器不允许读写本地存储时按「不显示」处理，不抛出错误', () => {
    const broken = { getItem: () => { throw new Error('不允许读取'); }, setItem: () => { throw new Error('不允许写入'); } };
    expect(loadShowDonePref('task', broken)).toBe(false);
    expect(() => saveShowDonePref('task', true, broken)).not.toThrow();
  });
});

describe('勾选的事项', () => {
  it('只保留现在仍在列表里的事项，顺序跟随列表；已删除的不算', () => {
    const items = batchItems('task', slice({ tasks: [task('a'), task('gone', { deletedAt: '2026-12-11T00:00:00.000Z' }), task('b')] }));
    expect(resolveSelection(new Set(['b', 'gone', 'unknown', 'a']), items).map(i => i.id)).toEqual(['a', 'b']);
  });
});

describe('操作的确认文字', () => {
  const two = batchItems('task', slice({ tasks: [task('a'), task('b')] }));

  it('完成：数量是全部勾选的事项', () => {
    expect(planComplete(two, 'task')).toMatchObject({ ok: true, op: 'complete', confirmText: '将把 2 项任务标记为已完成，操作后可以撤销。', updates: { status: 'done' } });
    expect(planComplete(two, 'goal').confirmText).toBe('将把 2 项目标标记为已完成，操作后可以撤销。');
    expect(planComplete(two, 'project').confirmText).toBe('将把 2 项项目标记为已完成，操作后可以撤销。');
  });

  it('恢复：只影响勾选中已完成的事项，数量只按这部分计算', () => {
    const items = batchItems('task', slice({ tasks: [task('a'), task('b', { status: 'done' }), task('c', { status: 'done' }), task('d')] }));
    const plan = planRestore(items, 'task');
    expect(plan).toMatchObject({ ok: true, op: 'restore', confirmText: '将把 2 项已完成的任务恢复为进行中，操作后可以撤销。', updates: { status: 'in_progress' } });
    expect(plan.ok && plan.targets.map(t => t.id)).toEqual(['b', 'c']);
    expect(planRestore(items, 'goal')).toMatchObject({ ok: true, confirmText: '将把 2 项已完成的目标恢复为进行中，操作后可以撤销。' });
  });

  it('恢复：勾选的事项里没有已完成的，不能执行，只提示一句', () => {
    expect(planRestore(two, 'project')).toEqual({ ok: false, notice: BATCH_RESTORE_EMPTY_NOTICE });
    expect(BATCH_RESTORE_EMPTY_NOTICE).toBe('勾选的事项里没有已完成的，不需要恢复');
  });

  it('删除', () => {
    expect(planDelete(two, 'task').confirmText).toBe('将删除 2 项任务，删除后进入回收站，操作后可以撤销。');
    expect(planDelete(two, 'goal').confirmText).toBe('将删除 2 项目标，删除后进入回收站，操作后可以撤销。');
    expect(planDelete(two, 'project').confirmText).toBe('将删除 2 项项目，删除后进入回收站，操作后可以撤销。');
  });

  it('删除：确认框里补充一句，写明撤销会恢复什么、不恢复什么', () => {
    for (const kind of ['task', 'goal', 'project'] as const) {
      expect(planDelete(two, kind).hint).toBe(BATCH_DELETE_HINT);
    }
    // 与事项相关的通知在删除时被移除，撤销不恢复，这一点要如实写明
    expect(BATCH_DELETE_HINT).toContain('通知会随删除一并移除，撤销时不恢复');
    // 其他操作没有需要补充的说明
    expect(planComplete(two, 'task').hint).toBeUndefined();
  });

  it('改负责人和截止日期：两项都不改时提示至少修改一项', () => {
    for (const input of [{ leaderId: '', endDate: '' }, { leaderId: '  ', endDate: ' ' }]) {
      expect(planEdit(two, 'task', input)).toEqual({ ok: false, notice: BATCH_EDIT_EMPTY_NOTICE });
    }
    expect(BATCH_EDIT_EMPTY_NOTICE).toBe('请至少修改一项，负责人或截止日期');
  });

  it('改负责人和截止日期：只改其中一项时，另一项保持原样', () => {
    const onlyLeader = planEdit(two, 'task', { leaderId: 'li', endDate: '' });
    expect(onlyLeader).toMatchObject({ ok: true, op: 'edit', updates: { leaderId: 'li' }, confirmText: '将修改 2 项，修改后可以撤销。' });
    expect(onlyLeader.ok && 'dueDate' in (onlyLeader.updates ?? {})).toBe(false);

    expect(planEdit(two, 'task', { leaderId: '', endDate: '2026-12-31' })).toMatchObject({ ok: true, updates: { dueDate: '2026-12-31' } });
    expect(planEdit(two, 'goal', { leaderId: '', endDate: '2026-12-31' })).toMatchObject({ ok: true, updates: { endDate: '2026-12-31' } });
    expect(planEdit(two, 'project', { leaderId: '', endDate: '2026-12-31' })).toMatchObject({ ok: true, updates: { endDate: '2026-12-31' } });
    expect(planEdit(two, 'goal', { leaderId: 'li', endDate: '2026-12-31' })).toMatchObject({ ok: true, updates: { leaderId: 'li', endDate: '2026-12-31' } });
  });
});

describe('改状态', () => {
  const two = batchItems('task', slice({ tasks: [task('a'), task('b')] }));

  it('可以改成哪些状态：不含已完成（已完成由「完成」操作承担）', () => {
    expect(BATCH_STATUS_OPTIONS.task.map(o => o.label)).toEqual(['待处理', '进行中', '已阻塞', '已取消']);
    expect(BATCH_STATUS_OPTIONS.goal.map(o => o.label)).toEqual(['待办', '进行中', '已阻塞']);
    expect(BATCH_STATUS_OPTIONS.project.map(o => o.label)).toEqual(['待办', '进行中', '已阻塞', '已取消']);
  });

  it('确认文字：数量是全部勾选的事项，状态名称按实际替换', () => {
    expect(planStatus(two, 'task', 'blocked')).toMatchObject({
      ok: true, op: 'status', updates: { status: 'blocked' }, confirmText: '将把 2 项任务改为已阻塞，操作后可以撤销。', statusLabel: '已阻塞',
    });
    expect(planStatus(two, 'goal', 'todo')).toMatchObject({ ok: true, confirmText: '将把 2 项目标改为待办，操作后可以撤销。' });
    expect(planStatus(two, 'project', 'cancelled')).toMatchObject({ ok: true, confirmText: '将把 2 项项目改为已取消，操作后可以撤销。' });
  });

  it('没有选状态，或选的不是这类事项可以改成的状态时，不能执行', () => {
    expect(planStatus(two, 'task', '')).toEqual({ ok: false, notice: BATCH_STATUS_EMPTY_NOTICE });
    expect(BATCH_STATUS_EMPTY_NOTICE).toBe('请选择要改成的状态');
    // 已完成由「完成」操作承担
    expect(planStatus(two, 'task', 'done').ok).toBe(false);
    // 目标不能改为已取消
    expect(planStatus(two, 'goal', 'cancelled').ok).toBe(false);
    expect(planStatus(two, 'project', 'unknown').ok).toBe(false);
  });
});

describe('归类移动', () => {
  const world = slice({
    goals: [goal('g1'), goal('g2', { status: 'done' }), goal('g3', { status: 'cancelled' }), goal('g4', { deletedAt: '2026-12-11T00:00:00.000Z' })],
    projects: [project('p1', { goalId: 'g1' }), project('p2', { status: 'done' }), project('p3', { deletedAt: '2026-12-11T00:00:00.000Z' })],
  });
  const one = batchItems('task', slice({ tasks: [task('a')] }));

  it('可以移动到的位置只有未完成、未删除的目标和项目', () => {
    expect(moveDestinations('task', world)).toEqual({ goals: [expect.objectContaining({ id: 'g1' })], projects: [expect.objectContaining({ id: 'p1' })] });
    expect(moveDestinations('project', world)).toEqual({ goals: [expect.objectContaining({ id: 'g1' })], projects: [] });
    expect(moveDestinations('goal', world)).toEqual({ goals: [], projects: [] });
  });

  it('任务移到其他目标下：直接挂在这个目标下，不再属于原来的项目', () => {
    expect(planMove('task', one, { type: 'goal', id: 'g1' }, world)).toMatchObject({ ok: true, op: 'move', updates: { goalId: 'g1', projectId: null }, confirmText: '将移动 1 项，操作后可以撤销。' });
  });

  it('任务移到其他项目下：同时设为这个项目所属的目标', () => {
    expect(planMove('task', one, { type: 'project', id: 'p1' }, world)).toMatchObject({ ok: true, updates: { projectId: 'p1', goalId: 'g1' } });
  });

  it('项目移到其他目标下', () => {
    const items = batchItems('project', slice({ projects: [project('x')] }));
    expect(planMove('project', items, { type: 'goal', id: 'g1' }, world)).toMatchObject({ ok: true, updates: { goalId: 'g1' }, confirmText: '将移动 1 项，操作后可以撤销。' });
  });

  it('目标可以改成现有的类别，也可以输入新类别', () => {
    const items = batchItems('goal', slice({ goals: [goal('g1')] }));
    expect(planMove('goal', items, { type: 'category', name: ' 质量 ' }, world)).toMatchObject({ ok: true, updates: { category: '质量' } });
    expect(planMove('goal', items, { type: 'category', name: '全新的类别' }, world)).toMatchObject({ ok: true, updates: { category: '全新的类别' } });
    expect(planMove('goal', items, { type: 'category', name: '  ' }, world)).toEqual({ ok: false, notice: '请选择或输入类别' });
  });

  it('没有选择位置，或选择的位置已完成、已删除时，不能移动', () => {
    expect(planMove('task', one, null, world)).toEqual({ ok: false, notice: '请选择移动到的位置' });
    expect(planMove('task', one, { type: 'goal', id: 'g2' }, world).ok).toBe(false);
    expect(planMove('task', one, { type: 'project', id: 'p2' }, world).ok).toBe(false);
    expect(planMove('task', one, { type: 'category', name: 'x' }, world).ok).toBe(false);
    expect(planMove('project', batchItems('project', slice({ projects: [project('x')] })), null, world)).toEqual({ ok: false, notice: '请选择移动到的目标' });
    expect(planMove('project', batchItems('project', slice({ projects: [project('x')] })), { type: 'goal', id: 'g4' }, world).ok).toBe(false);
  });

  it('目标的类别选项：类别设置里适用于目标的，加上目标们正在使用的', () => {
    const options = goalCategoryOptions(slice({
      goals: [goal('g1', { category: '销售' }), goal('g2', { category: '生产' }), goal('g3', { category: '已删除目标的类别', deletedAt: '2026-12-11T00:00:00.000Z' })],
      categories: [category('质量', ['goal']), category('采购', ['task', 'project']), category('销售', ['goal'])],
    }));
    expect(options).toEqual(['生产', '质量', '销售']);
  });

  it('下拉框选项的值可以编码，也可以还原', () => {
    expect(encodeMoveTarget({ type: 'goal', id: 'g:1' })).toBe('goal:g:1');
    expect(decodeMoveTarget('goal:g:1')).toEqual({ type: 'goal', id: 'g:1' });
    expect(decodeMoveTarget('project:p1')).toEqual({ type: 'project', id: 'p1' });
    expect(decodeMoveTarget('')).toBeNull();
    expect(decodeMoveTarget('goal:')).toBeNull();
    expect(decodeMoveTarget('other:x')).toBeNull();
  });
});

describe('执行与撤销', () => {
  const before = slice({
    tasks: [
      task('a', { status: 'in_progress', leaderId: 'boss', dueDate: '2026-12-20', goalId: 'g1', projectId: 'p1', priority: 'high' }),
      task('b', { status: 'done', leaderId: 'li', dueDate: null, completedAt: '2026-12-01T00:00:00.000Z' }),
    ],
    goals: [goal('g1', { status: 'in_progress', leaderId: 'boss', category: '质量', priority: 'urgent' })],
    projects: [project('p1', { status: 'in_progress', leaderId: 'li', goalId: 'g1', endDate: '' })],
  });

  /** 执行一次操作：记下操作前的值，应用动作，再对比操作前后 */
  function execute(
    op: 'complete' | 'restore' | 'edit' | 'move' | 'status',
    kind: 'task' | 'goal' | 'project',
    updates: Record<string, unknown>,
    source = before,
    statusLabel?: string,
  ) {
    const targets = batchItems(kind, source);
    const snapshot = captureBatchSnapshot(source);
    const after = applyToSlice(source, applyActions(kind, targets, updates));
    return { after, result: finalizeBatch({ op, kind, before: snapshot, directIds: targets.map(t => t.id), statusLabel }, captureBatchSnapshot(after)) };
  }

  it('撤销能恢复状态：把任务标记为已完成后撤销，回到原来的状态和完成时间', () => {
    const { after, result } = execute('complete', 'task', { status: 'done' });
    expect(after.tasks.map(t => t.status)).toEqual(['done', 'done']);
    // 任务 b 本来就是已完成，没有被改动：提示里如实说明
    expect(result.message).toBe('已将 1 项任务标记为已完成，另有 1 项没有改动，可以撤销');
    // 只有被改动的任务进入撤销记录
    expect(result.undo!.changes.map(c => c.id)).toEqual(['a']);
    expect(result.undo).not.toBeNull();
    const restored = applyToSlice(after, undoActions(result.undo!));
    expect(restored.tasks.map(t => [t.id, t.status, t.completedAt])).toEqual([
      ['a', 'in_progress', null], ['b', 'done', '2026-12-01T00:00:00.000Z'],
    ]);
  });

  it('撤销能恢复负责人和截止日期（包括原来的空值）', () => {
    const { after, result } = execute('edit', 'task', { leaderId: 'wang', dueDate: '2027-01-01' });
    expect(after.tasks.every(t => t.leaderId === 'wang' && t.dueDate === '2027-01-01')).toBe(true);
    expect(result.message).toBe('已修改 2 项任务，可以撤销');
    const restored = applyToSlice(after, undoActions(result.undo!));
    expect(restored.tasks.map(t => [t.id, t.leaderId, t.dueDate])).toEqual([['a', 'boss', '2026-12-20'], ['b', 'li', null]]);
  });

  it('撤销能恢复归属：任务移到别的目标下之后撤销，回到原来的目标和项目', () => {
    const source = slice({ ...before, goals: [...before.goals, goal('g2', { priority: 'low' })] });
    const { after, result } = execute('move', 'task', { goalId: 'g2', projectId: null }, source);
    expect(after.tasks.every(t => t.goalId === 'g2' && t.projectId === null)).toBe(true);
    expect(result.message).toBe('已移动 2 项任务，可以撤销');
    const actions = undoActions(result.undo!);
    const restored = applyToSlice(after, actions);
    expect(restored.tasks.map(t => [t.id, t.goalId, t.projectId, t.priority])).toEqual([['a', 'g1', 'p1', 'high'], ['b', null, null, 'medium']]);
  });

  it('归属变化时重要程度也一起记录；恢复时重要程度单独一条动作，不会被重新推导覆盖', () => {
    // 模拟状态管理的做法：归属变化时按新的上级推导重要程度
    const source = slice({ tasks: [task('a', { goalId: 'g1', priority: 'high' })], goals: [goal('g1', { priority: 'medium' }), goal('g2', { priority: 'urgent' })] });
    const snapshot = captureBatchSnapshot(source);
    const after = applyToSlice(source, [{ type: 'UPDATE_TASK', payload: { id: 'a', updates: { goalId: 'g2', priority: 'urgent' } } }]);
    const result = finalizeBatch({ op: 'move', kind: 'task', before: snapshot, directIds: ['a'] }, captureBatchSnapshot(after));
    const actions = undoActions(result.undo!);
    expect(actions).toEqual([
      { type: 'UPDATE_TASK', payload: { id: 'a', updates: { goalId: 'g1' } } },
      { type: 'UPDATE_TASK', payload: { id: 'a', updates: { priority: 'high' } } },
    ]);
  });

  it('撤销能恢复类别、目标的负责人和结束日期、项目的归属', () => {
    const goalBefore = slice({ goals: [goal('g1', { category: '质量', leaderId: 'boss', endDate: '2026-12-31' })] });
    const goalAfter = applyToSlice(goalBefore, [{ type: 'UPDATE_GOAL', payload: { id: 'g1', updates: { category: '新类别', leaderId: 'li', endDate: '2027-01-31' } } }]);
    const goalSnapshot = captureBatchSnapshot(goalBefore);
    const moved = finalizeBatch({ op: 'move', kind: 'goal', before: goalSnapshot, directIds: ['g1'] }, captureBatchSnapshot(goalAfter));
    expect(applyToSlice(goalAfter, undoActions(moved.undo!)).goals[0]).toMatchObject({ category: '质量' });
    const edited = finalizeBatch({ op: 'edit', kind: 'goal', before: goalSnapshot, directIds: ['g1'] }, captureBatchSnapshot(goalAfter));
    expect(applyToSlice(goalAfter, undoActions(edited.undo!)).goals[0]).toMatchObject({ leaderId: 'boss', endDate: '2026-12-31' });

    const projectBefore = slice({ projects: [project('p1', { leaderId: 'boss', goalId: 'g1', endDate: '' })], goals: [goal('g1')] });
    const projectAfter = applyToSlice(projectBefore, [{ type: 'UPDATE_PROJECT', payload: { id: 'p1', updates: { goalId: 'g9', leaderId: 'li', endDate: '2027-01-31' } } }]);
    const projectSnapshot = captureBatchSnapshot(projectBefore);
    const projectMoved = finalizeBatch({ op: 'move', kind: 'project', before: projectSnapshot, directIds: ['p1'] }, captureBatchSnapshot(projectAfter));
    expect(applyToSlice(projectAfter, undoActions(projectMoved.undo!)).projects[0]).toMatchObject({ goalId: 'g1' });
    const projectEdited = finalizeBatch({ op: 'edit', kind: 'project', before: projectSnapshot, directIds: ['p1'] }, captureBatchSnapshot(projectAfter));
    expect(applyToSlice(projectAfter, undoActions(projectEdited.undo!)).projects[0]).toMatchObject({ leaderId: 'boss', endDate: '' });
  });

  it('完成目标时被连带标记为完成的项目和任务，撤销时一起恢复；动作顺序是先任务、再项目、最后目标', () => {
    const source = slice({
      goals: [goal('g1', { status: 'in_progress' })],
      projects: [project('p1', { goalId: 'g1', status: 'in_progress' })],
      tasks: [task('t1', { projectId: 'p1', status: 'in_progress' }), task('t2', { goalId: 'g1', status: 'in_progress' }), task('other', { status: 'in_progress' })],
    });
    const snapshot = captureBatchSnapshot(source);
    const after = applyToSlice(source, [
      { type: 'UPDATE_GOAL', payload: { id: 'g1', updates: { status: 'done' } } },
      { type: 'UPDATE_PROJECT', payload: { id: 'p1', updates: { status: 'done' } } },
      { type: 'UPDATE_TASK', payload: { id: 't1', updates: { status: 'done' } } },
      { type: 'UPDATE_TASK', payload: { id: 't2', updates: { status: 'done' } } },
    ]);
    const result = finalizeBatch({ op: 'complete', kind: 'goal', before: snapshot, directIds: ['g1'] }, captureBatchSnapshot(after));
    // 提示里的数量只算这次操作直接作用的目标
    expect(result.message).toBe('已将 1 项目标标记为已完成，可以撤销');
    expect(result.undo!.changes.map(c => c.kind)).toEqual(['task', 'task', 'project', 'goal']);
    const restored = applyToSlice(after, undoActions(result.undo!));
    expect(restored.goals[0].status).toBe('in_progress');
    expect(restored.projects[0].status).toBe('in_progress');
    expect(restored.tasks.map(t => t.status)).toEqual(['in_progress', 'in_progress', 'in_progress']);
    expect(diffBatchSnapshot(snapshot, captureBatchSnapshot(restored), 'complete')).toEqual([]);
  });

  it('关键结果：内容相同但换了引用不算改动；当前值变了才算改动，撤销时恢复', () => {
    const kr = (currentValue: number) => [{ id: 'kr1', title: '关键结果', targetValue: 5, currentValue, unit: '%', selected: true }];
    // 每次状态更新都会给关键结果换成新的数组引用
    const same = diffBatchSnapshot(
      captureBatchSnapshot(slice({ goals: [goal('g1', { keyResults: kr(2) })] })),
      captureBatchSnapshot(slice({ goals: [goal('g1', { keyResults: kr(2) })] })),
      'complete',
    );
    expect(same).toEqual([]);

    const source = slice({ goals: [goal('g1', { keyResults: kr(2) })], tasks: [task('t1', { goalId: 'g1' })] });
    const after = applyToSlice(source, [{ type: 'UPDATE_TASK', payload: { id: 't1', updates: { status: 'done' } } }, { type: 'UPDATE_GOAL', payload: { id: 'g1', updates: { keyResults: kr(3) } } }]);
    const changes = diffBatchSnapshot(captureBatchSnapshot(source), captureBatchSnapshot(after), 'complete');
    expect(changes).toEqual([{ kind: 'task', id: 't1', before: { status: 'todo' } }, { kind: 'goal', id: 'g1', before: { keyResults: kr(2) } }]);
    expect(applyToSlice(after, undoActions({ op: 'complete', kind: 'task', message: '', changes })).goals[0].keyResults[0].currentValue).toBe(2);
  });

  it('撤销「完成」时，被改动的目标连同关键结果一起恢复，即使关键结果在操作中没有变化', () => {
    const kr = { id: 'kr1', title: '关键结果', targetValue: 5, currentValue: 2, unit: '%', selected: true };
    const source = slice({ goals: [goal('g1', { keyResults: [kr] })], tasks: [task('t1', { goalId: 'g1', krId: 'kr1' })] });
    const after = applyToSlice(source, [
      { type: 'UPDATE_GOAL', payload: { id: 'g1', updates: { status: 'done' } } },
      { type: 'UPDATE_TASK', payload: { id: 't1', updates: { status: 'done' } } },
    ]);
    const result = finalizeBatch({ op: 'complete', kind: 'goal', before: captureBatchSnapshot(source), directIds: ['g1'] }, captureBatchSnapshot(after));
    const actions = undoActions(result.undo!);
    expect(actions).toEqual([
      { type: 'UPDATE_TASK', payload: { id: 't1', updates: { status: 'todo' } } },
      { type: 'UPDATE_GOAL', payload: { id: 'g1', updates: { status: 'in_progress', keyResults: [kr] } } },
    ]);
  });

  it('删除：用的是现有的删除动作；撤销后事项恢复为未删除', () => {
    const targets = batchItems('task', before);
    expect(deleteActions('task', targets)).toEqual([{ type: 'DELETE_TASK', payload: 'a' }, { type: 'DELETE_TASK', payload: 'b' }]);
    expect(deleteActions('goal', batchItems('goal', before))).toEqual([{ type: 'DELETE_GOAL', payload: 'g1' }]);
    expect(deleteActions('project', batchItems('project', before))).toEqual([{ type: 'DELETE_PROJECT', payload: 'p1' }]);

    const after = applyToSlice(before, deleteActions('task', targets));
    expect(after.tasks.every(t => t.deletedAt)).toBe(true);
    const result = finalizeBatch({ op: 'delete', kind: 'task', before: captureBatchSnapshot(before), directIds: ['a', 'b'] }, captureBatchSnapshot(after));
    expect(result.message).toBe('已删除 2 项任务，可以撤销');
    expect(undoActions(result.undo!)).toEqual([{ type: 'RESTORE_TASK', payload: 'a' }, { type: 'RESTORE_TASK', payload: 'b' }]);
    const restored = applyToSlice(after, undoActions(result.undo!));
    expect(restored.tasks.every(t => t.deletedAt === undefined)).toBe(true);
    expect(restored.tasks.map(t => t.status)).toEqual(['in_progress', 'done']);
  });

  it('改状态后撤销：任务从待处理改为已阻塞，撤销后回到原来的状态；本来就是这个状态的不算进数量', () => {
    const source = slice({ tasks: [task('a', { status: 'todo' }), task('b', { status: 'in_progress' }), task('c', { status: 'blocked' })] });
    const { after, result } = execute('status', 'task', { status: 'blocked' }, source, '已阻塞');
    expect(after.tasks.every(t => t.status === 'blocked')).toBe(true);
    expect(result.message).toBe('已将 2 项任务改为已阻塞，另有 1 项没有改动，可以撤销');
    const restored = applyToSlice(after, undoActions(result.undo!));
    expect(restored.tasks.map(t => t.status)).toEqual(['todo', 'in_progress', 'blocked']);
  });

  it('改状态后撤销：已完成的任务改为待处理，撤销后完成时间也一起恢复', () => {
    const source = slice({ tasks: [task('a', { status: 'done', completedAt: '2026-12-01T00:00:00.000Z' })] });
    const snapshot = captureBatchSnapshot(source);
    // 与状态管理的做法一致：任务从已完成改为其他状态时清除完成时间
    const after = applyToSlice(source, [{ type: 'UPDATE_TASK', payload: { id: 'a', updates: { status: 'todo', completedAt: null } } }]);
    const result = finalizeBatch({ op: 'status', kind: 'task', before: snapshot, directIds: ['a'], statusLabel: '待处理' }, captureBatchSnapshot(after));
    expect(result.message).toBe('已将 1 项任务改为待处理，可以撤销');
    expect(applyToSlice(after, undoActions(result.undo!)).tasks[0]).toMatchObject({ status: 'done', completedAt: '2026-12-01T00:00:00.000Z' });
  });

  it('勾选的事项实际上没有被改动时，不提供撤销，并如实提示', () => {
    const source = slice({ tasks: [task('a', { status: 'done' }), task('b', { status: 'done' })] });
    const targets = batchItems('task', source);
    const snapshot = captureBatchSnapshot(source);
    const after = applyToSlice(source, applyActions('task', targets, { status: 'done' }));
    const result = finalizeBatch({ op: 'complete', kind: 'task', before: snapshot, directIds: ['a', 'b'] }, captureBatchSnapshot(after));
    expect(result).toEqual({ undo: null, message: '没有任务被修改' });
  });

  it('本来就是这个状态的事项没有改动，不算进提示的数量，但如实说明还有几项没有改动', () => {
    const source = slice({ tasks: [task('a'), task('b')] });
    const snapshot = captureBatchSnapshot(source);
    // 只有 a 被改成已完成，b 没有改动
    const after = applyToSlice(source, [{ type: 'UPDATE_TASK', payload: { id: 'a', updates: { status: 'done' } } }]);
    const result = finalizeBatch({ op: 'complete', kind: 'task', before: snapshot, directIds: ['a', 'b'] }, captureBatchSnapshot(after));
    expect(result.message).toBe('已将 1 项任务标记为已完成，另有 1 项没有改动，可以撤销');
  });

  it('每种操作完成后的提示', () => {
    expect(batchDoneMessage('complete', 3, 'project')).toBe('已将 3 项项目标记为已完成，可以撤销');
    expect(batchDoneMessage('restore', 3, 'goal')).toBe('已将 3 项已完成的目标恢复为进行中，可以撤销');
    expect(batchDoneMessage('delete', 3, 'task')).toBe('已删除 3 项任务，可以撤销');
    expect(batchDoneMessage('edit', 3, 'task')).toBe('已修改 3 项任务，可以撤销');
    expect(batchDoneMessage('move', 3, 'task')).toBe('已移动 3 项任务，可以撤销');
    expect(batchDoneMessage('status', 3, 'task', 0, '已阻塞')).toBe('已将 3 项任务改为已阻塞，可以撤销');
    expect(batchDoneMessage('status', 1, 'goal', 1, '待办')).toBe('已将 1 项目标改为待办，另有 1 项没有改动，可以撤销');
  });
});

describe('一次操作的数量上限', () => {
  it('一次最多操作 2000 项（2026-12-19 起不再要求 100 项以上分几次操作），超过时提示分批操作', () => {
    expect(BATCH_MAX_ITEMS).toBe(2000);
    expect(BATCH_CHUNK_SIZE).toBe(100);
    expect(BATCH_LIMIT_NOTICE).toBe('一次最多操作 2000 项，请分批操作');
    expect(batchLimitNotice(0)).toBeNull();
    expect(batchLimitNotice(1)).toBeNull();
    expect(batchLimitNotice(100)).toBeNull();
    expect(batchLimitNotice(101)).toBeNull();
    expect(batchLimitNotice(361)).toBeNull();
    expect(batchLimitNotice(2000)).toBeNull();
    expect(batchLimitNotice(2001)).toBe(BATCH_LIMIT_NOTICE);
  });
});

describe('已取消的事项默认不显示（2026-12-19）', () => {
  const tasks = [task('a'), task('b', { status: 'done' }), task('c', { status: 'cancelled' }), task('d')];

  it('没有勾选「显示已完成」时，已完成和已取消的都不显示，并分别给出数量', () => {
    const result = applyShowDoneFilter(tasks, { enabled: true, showDone: false, doneInStatusFilter: false });
    expect(result.visible.map(t => t.id)).toEqual(['a', 'd']);
    expect(result.hiddenDone).toBe(1);
    expect(result.hiddenCancelled).toBe(1);
  });

  it('勾选「显示已完成」后，已完成和已取消的都显示', () => {
    const result = applyShowDoneFilter(tasks, { enabled: true, showDone: true, doneInStatusFilter: false });
    expect(result.visible).toBe(tasks);
    expect(result.hiddenCancelled).toBe(0);
  });

  it('状态筛选里明确勾选了「已取消」时，已取消的照常显示；已完成的仍不显示', () => {
    const result = applyShowDoneFilter(tasks, { enabled: true, showDone: false, doneInStatusFilter: false, cancelledInStatusFilter: true });
    expect(result.visible.map(t => t.id)).toEqual(['a', 'c', 'd']);
    expect(result.hiddenDone).toBe(1);
    expect(result.hiddenCancelled).toBe(0);
  });

  it('功能开关关闭时，已取消的和已完成的一样照常显示', () => {
    const result = applyShowDoneFilter(tasks, { enabled: false, showDone: false, doneInStatusFilter: false });
    expect(result.visible).toBe(tasks);
  });
});

describe('删除之前记下会被连带改动的关系', () => {
  const GONE = '2026-12-11T00:00:00.000Z';

  it('删除目标：记下它下面的项目、任务的归属，以及子目标的上级和层级；已经在回收站里的不记', () => {
    const world = slice({
      goals: [goal('g1'), goal('child', { parentId: 'g1', level: 1 }), goal('otherChild', { parentId: 'g2' }), goal('goneChild', { parentId: 'g1', level: 1, deletedAt: GONE })],
      projects: [project('p1', { goalId: 'g1' }), project('gone', { goalId: 'g1', deletedAt: GONE }), project('p2', { goalId: 'g2' })],
      tasks: [task('t1', { goalId: 'g1' }), task('gone', { goalId: 'g1', deletedAt: GONE }), task('t2')],
    });
    expect(captureDeleteLinks('goal', ['g1'], world)).toEqual([
      { kind: 'project', id: 'p1', before: { goalId: 'g1' } },
      { kind: 'task', id: 't1', before: { goalId: 'g1' } },
      { kind: 'goal', id: 'child', before: { parentId: 'g1', level: 1 } },
    ]);
  });

  it('删除项目：记下项目下任务的归属', () => {
    const world = slice({
      projects: [project('p1'), project('p2')],
      tasks: [task('t1', { projectId: 'p1' }), task('t2', { projectId: 'p2' }), task('gone', { projectId: 'p1', deletedAt: GONE }), task('none')],
    });
    expect(captureDeleteLinks('project', ['p1'], world)).toEqual([{ kind: 'task', id: 't1', before: { projectId: 'p1' } }]);
  });

  it('删除任务：记下其他任务对它的依赖；依赖因此全部去掉、原本「已阻塞」的任务，状态也记下', () => {
    const world = slice({
      tasks: [
        task('blocker', { status: 'in_progress' }),
        task('blocked', { status: 'blocked', blockedBy: ['blocker'] }),
        task('partly', { status: 'blocked', blockedBy: ['blocker', 'other'] }),
        task('started', { status: 'in_progress', blockedBy: ['blocker'] }),
        task('gone', { status: 'blocked', blockedBy: ['blocker'], deletedAt: GONE }),
        task('other'),
      ],
    });
    expect(captureDeleteLinks('task', ['blocker'], world)).toEqual([
      { kind: 'task', id: 'blocked', before: { blockedBy: ['blocker'], status: 'blocked' } },
      // 还有别的依赖没有去掉，状态不会变，不记状态
      { kind: 'task', id: 'partly', before: { blockedBy: ['blocker', 'other'] } },
      // 本来不是「已阻塞」，状态不会变，不记状态
      { kind: 'task', id: 'started', before: { blockedBy: ['blocker'] } },
    ]);
  });

  it('与其他事项没有关系时，不需要恢复任何关系', () => {
    const world = slice({ goals: [goal('g1')], projects: [project('p1')], tasks: [task('t1')] });
    expect(captureDeleteLinks('goal', ['g1'], world)).toEqual([]);
    expect(captureDeleteLinks('project', ['p1'], world)).toEqual([]);
    expect(captureDeleteLinks('task', ['t1'], world)).toEqual([]);
  });

  it('记下的是原值的副本：之后事项变了，记录不变', () => {
    const blocker = task('blocker');
    const dependent = task('dependent', { status: 'blocked', blockedBy: ['blocker'] });
    const links = captureDeleteLinks('task', ['blocker'], slice({ tasks: [blocker, dependent] }));
    dependent.blockedBy.push('someone');
    // 记录里仍然是删除之前的样子
    expect(links[0].before).toEqual({ blockedBy: ['blocker'], status: 'blocked' });
  });
});

describe('删除的撤销', () => {
  it('没有生效时（例如状态管理按权限拦下），不提供撤销，并如实提示', () => {
    const source = slice({ tasks: [task('a')] });
    const snapshot = captureBatchSnapshot(source);
    expect(finalizeBatch({ op: 'delete', kind: 'task', before: snapshot, directIds: ['a'] }, snapshot)).toEqual({ undo: null, message: '没有任务被删除' });
  });

  it('先让被删除的事项恢复，再恢复删除前记下的关系', () => {
    const source = slice({ projects: [project('p1', { taskCount: 1 })], tasks: [task('t1', { projectId: 'p1' }), task('other')] });
    const links = captureDeleteLinks('project', ['p1'], source);
    // 与状态管理的做法一致：删除项目后，项目下的任务不再属于任何项目
    const after = applyToSlice(source, [
      { type: 'DELETE_PROJECT', payload: 'p1' },
      { type: 'UPDATE_TASK', payload: { id: 't1', updates: { projectId: null } } },
    ]);
    const result = finalizeBatch({ op: 'delete', kind: 'project', before: captureBatchSnapshot(source), directIds: ['p1'], links }, captureBatchSnapshot(after));
    expect(result.message).toBe('已删除 1 项项目，可以撤销');
    expect(undoActions(result.undo!)).toEqual([
      { type: 'RESTORE_PROJECT', payload: 'p1' },
      { type: 'UPDATE_TASK', payload: { id: 't1', updates: { projectId: 'p1' } } },
    ]);
    const restored = applyToSlice(after, undoActions(result.undo!));
    expect(restored.projects[0].deletedAt).toBeUndefined();
    expect(restored.tasks[0].projectId).toBe('p1');
  });

  it('被删除的事项本身同时也是关系的一端时（例如子目标和父目标一起删除），两步都执行', () => {
    const source = slice({ goals: [goal('g1'), goal('child', { parentId: 'g1', level: 1 })] });
    const links = captureDeleteLinks('goal', ['g1', 'child'], source);
    const after = applyToSlice(source, deleteActions('goal', batchItems('goal', source)));
    const result = finalizeBatch({ op: 'delete', kind: 'goal', before: captureBatchSnapshot(source), directIds: ['g1', 'child'], links }, captureBatchSnapshot(after));
    expect(undoActions(result.undo!)).toEqual([
      { type: 'RESTORE_GOAL', payload: 'g1' },
      { type: 'RESTORE_GOAL', payload: 'child' },
      { type: 'UPDATE_GOAL', payload: { id: 'child', updates: { parentId: 'g1', level: 1 } } },
    ]);
  });
});

describe('撤销后的核对', () => {
  const record: BatchUndoRecord = {
    op: 'status', kind: 'task', message: '',
    changes: [{ kind: 'task', id: 'a', before: { status: 'todo', completedAt: null } }, { kind: 'task', id: 'b', before: { status: 'todo' } }],
  };

  it('全部恢复：没有恢复的数量是 0，提示只说「已撤销」', () => {
    const current = captureBatchSnapshot(slice({ tasks: [task('a'), task('b')] }));
    expect(checkUndo(record, current)).toEqual({ unrestored: 0, repairs: [] });
    expect(undoDoneMessage(0)).toBe('已撤销');
  });

  it('有字段没有恢复时按事项计数：同一个事项有多个字段没有恢复，只算一项', () => {
    // a 的状态和完成时间都没有恢复，b 恢复了
    const current = captureBatchSnapshot(slice({ tasks: [task('a', { status: 'done', completedAt: '2026-12-11T00:00:00.000Z' }), task('b')] }));
    expect(checkUndo(record, current)).toEqual({ unrestored: 1, repairs: [] });
    expect(undoDoneMessage(1)).toBe('已撤销，另有 1 项受规则限制没有恢复');
    expect(undoDoneMessage(3)).toBe('已撤销，另有 3 项受规则限制没有恢复');
  });

  it('关键结果只比较当前值：状态管理重算进度时补写的评分字段不算没有恢复', () => {
    const kr = { id: 'kr1', title: '关键结果', targetValue: 5, currentValue: 2, unit: '%', selected: true };
    const completed: BatchUndoRecord = { op: 'complete', kind: 'task', message: '', changes: [{ kind: 'goal', id: 'g1', before: { keyResults: [kr] } }] };
    // 当前值回到了操作前，只是多了一个评分字段
    const restored = captureBatchSnapshot(slice({ goals: [goal('g1', { keyResults: [{ ...kr, kpiScore: 87 }] })] }));
    expect(checkUndo(completed, restored)).toEqual({ unrestored: 0, repairs: [] });
    // 当前值没有回到操作前，才算没有恢复
    const notRestored = captureBatchSnapshot(slice({ goals: [goal('g1', { keyResults: [{ ...kr, currentValue: 3 }] })] }));
    expect(checkUndo(completed, notRestored).unrestored).toBe(1);
  });

  it('删除的撤销：被删除的事项仍在回收站里，或者关系没有恢复，都算作没有恢复', () => {
    const deleted: BatchUndoRecord = {
      op: 'delete', kind: 'task', message: '',
      changes: [{ kind: 'task', id: 'blocker', before: {} }],
      links: [{ kind: 'task', id: 'dependent', before: { blockedBy: ['blocker'], status: 'blocked' } }],
      before: captureBatchSnapshot(slice({ tasks: [task('blocker'), task('dependent', { status: 'blocked', blockedBy: ['blocker'] })] })),
    };
    const allBack = captureBatchSnapshot(slice({ tasks: [task('blocker'), task('dependent', { status: 'blocked', blockedBy: ['blocker'] })] }));
    expect(checkUndo(deleted, allBack)).toEqual({ unrestored: 0, repairs: [] });
    // 依赖列表恢复了，但从「待处理」改回「已阻塞」被规则拦下
    const statusKept = captureBatchSnapshot(slice({ tasks: [task('blocker'), task('dependent', { status: 'todo', blockedBy: ['blocker'] })] }));
    expect(checkUndo(deleted, statusKept).unrestored).toBe(1);
    // 被删除的事项本身没有恢复
    const stillDeleted = captureBatchSnapshot(slice({ tasks: [task('blocker', { deletedAt: '2026-12-11T00:00:00.000Z' }), task('dependent', { status: 'blocked', blockedBy: ['blocker'] })] }));
    expect(checkUndo(deleted, stillDeleted).unrestored).toBe(1);
  });

  it('删除的撤销：恢复归属、上级时被重新推导的重要程度不算作没有恢复，而是给出改回原值的动作', () => {
    const before = captureBatchSnapshot(slice({
      goals: [goal('g1', { priority: 'urgent' })],
      projects: [project('p1', { goalId: 'g1' })],
      tasks: [task('t1', { projectId: 'p1', priority: 'medium' })],
    }));
    // 与状态管理的做法一致：恢复归属时按新的上级重新推导重要程度（目标删除时，项目上仍留着原来的任务数）
    const afterUndo = captureBatchSnapshot(slice({
      goals: [goal('g1', { priority: 'urgent' })],
      projects: [project('p1', { goalId: 'g1', priority: 'urgent' })],
      tasks: [task('t1', { projectId: 'p1', goalId: 'g1', priority: 'urgent' })],
    }));
    const deleted: BatchUndoRecord = {
      op: 'delete', kind: 'goal', message: '', changes: [{ kind: 'goal', id: 'g1', before: {} }],
      links: [{ kind: 'project', id: 'p1', before: { goalId: 'g1' } }, { kind: 'task', id: 't1', before: { goalId: 'g1' } }],
      before,
    };
    expect(checkUndo(deleted, afterUndo)).toEqual({
      unrestored: 0,
      repairs: [
        { type: 'UPDATE_PROJECT', payload: { id: 'p1', updates: { priority: 'medium' } } },
        { type: 'UPDATE_TASK', payload: { id: 't1', updates: { priority: 'medium' } } },
      ],
    });
  });

  it('删除的撤销：恢复任务的所属项目时，项目上被重新累计的任务数改回原值', () => {
    const before = captureBatchSnapshot(slice({
      projects: [project('p1', { priority: 'high', taskCount: 1 })],
      tasks: [task('t1', { projectId: 'p1', priority: 'medium' })],
    }));
    // 与状态管理的做法一致：任务重新挂到项目下时，项目的任务数加一（删除时并没有减），任务跟着项目变成「高」
    const afterUndo = captureBatchSnapshot(slice({
      projects: [project('p1', { priority: 'high', taskCount: 2 })],
      tasks: [task('t1', { projectId: 'p1', priority: 'high' })],
    }));
    const deleted: BatchUndoRecord = {
      op: 'delete', kind: 'project', message: '', changes: [{ kind: 'project', id: 'p1', before: {} }],
      links: [{ kind: 'task', id: 't1', before: { projectId: 'p1' } }],
      before,
    };
    expect(checkUndo(deleted, afterUndo)).toEqual({
      unrestored: 0,
      repairs: [
        { type: 'UPDATE_TASK', payload: { id: 't1', updates: { priority: 'medium' } } },
        { type: 'UPDATE_PROJECT', payload: { id: 'p1', updates: { taskCount: 1 } } },
      ],
    });
  });
});

describe('完成：按实际状态统计', () => {
  it('被前置任务阻塞的任务保持「已阻塞」，算作没有改动', () => {
    const source = slice({ tasks: [task('pre', { status: 'in_progress' }), task('blocked', { status: 'blocked', blockedBy: ['pre'] }), task('free', { status: 'todo' })] });
    const before = captureBatchSnapshot(source);
    // 与状态管理的做法一致：对被阻塞的任务点「完成」，状态仍然是「已阻塞」，只写上了完成时间
    const after = applyToSlice(source, [
      { type: 'UPDATE_TASK', payload: { id: 'blocked', updates: { completedAt: '2026-12-11T00:00:00.000Z' } } },
      { type: 'UPDATE_TASK', payload: { id: 'free', updates: { status: 'done', completedAt: '2026-12-11T00:00:00.000Z' } } },
    ]);
    const result = finalizeBatch({ op: 'complete', kind: 'task', before, directIds: ['blocked', 'free'] }, captureBatchSnapshot(after));
    expect(result.message).toBe('已将 1 项任务标记为已完成，另有 1 项没有改动，可以撤销');
    // 写上的完成时间仍然可以撤销
    expect(undoActions(result.undo!)).toContainEqual({ type: 'UPDATE_TASK', payload: { id: 'blocked', updates: { completedAt: null } } });
  });
});
