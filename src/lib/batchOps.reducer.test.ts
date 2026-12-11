/**
 * 撤销与状态管理配合是否正确：这里使用真实的 reducer（只替换掉联网写入等外部副作用），
 * 检查批量操作执行后，撤销能把事项恢复到操作前的状态，包括状态管理连带做出的改动。
 * 删除的撤销还包括：删除时被解除的归属、上级、依赖关系。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AppState, Goal, Member, Project, StatusFlowRule, Task } from '@/types';
import type { Action } from '@/store/types';

vi.mock('@/store/supabase', () => ({
  supabaseInsert: vi.fn(),
  supabaseUpdate: vi.fn(),
  supabaseDelete: vi.fn(),
  supabaseUpsert: vi.fn(),
  logActivity: vi.fn(),
}));
vi.mock('@/lib/delayPrediction', () => ({ learnFromCompletedTask: vi.fn() }));
vi.mock('@/supabase/client', () => ({ isSupabaseConfigured: vi.fn(() => false) }));

import { reducer } from '@/store/reducer';
import { ensureAppStateDefaults } from '@/store/types';
import {
  applyActions,
  batchItems,
  captureBatchSnapshot,
  captureDeleteLinks,
  checkUndo,
  deleteActions,
  diffBatchSnapshot,
  finalizeBatch,
  undoActions,
  undoDoneMessage,
  type BatchKind,
  type BatchOp,
  type BatchUpdates,
} from './batchOps';

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const LI: Member = { ...ADMIN, id: 'li', name: '李聪', avatar: '李', role: 'member' };
/** 小组负责人：能删除任务，但不是管理员 */
const LEADER: Member = { ...ADMIN, id: 'wang', name: '王五', avatar: '王', role: 'leader' };

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `任务${id}`, description: '', projectId: null, goalId: null, parentId: null, status: 'in_progress', priority: 'medium',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: null, reminderDate: null,
  completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  discussionThreadId: null, summary: '', teamId: '__default__', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', ...extra,
});
const goal = (id: string, extra: Partial<Goal> = {}): Goal => ({
  id, title: `目标${id}`, description: '', type: 'okr', status: 'in_progress', priority: 'medium', parentId: null, level: 0,
  category: '', appType: 'personal', startDate: '2026-12-01', endDate: '2026-12-31', leaderId: 'boss', supporterIds: [], tags: [], keyResults: [],
  selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', progress: 0, discussionThreadId: null, summary: '',
  teamId: '__default__', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', ...extra,
});
const project = (id: string, extra: Partial<Project> = {}): Project => ({
  id, title: `项目${id}`, description: '', goalId: null, parentId: null, status: 'in_progress', priority: 'medium', startDate: '2026-12-01', endDate: '2026-12-31',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', attachments: [], trackingRecords: [],
  repeatCycle: 'none', taskCount: 0, progress: 0, discussionThreadId: null, summary: '', teamId: '__default__', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', ...extra,
});

function buildState(extra: Partial<AppState> & { members: Member[] }): AppState {
  return ensureAppStateDefaults({ currentUser: ADMIN, viewingMemberId: null, ...extra });
}

const runReducer = (state: AppState, actions: Action[]) => actions.reduce((s, action) => reducer(s, action), state);

/**
 * 对某一类事项执行一次批量操作并撤销，返回操作前、操作后、撤销后的状态。
 * only 用来指定这次操作直接作用的事项（默认是这一类事项的全部）；statusLabel 是「改状态」改成的状态名称。
 * 撤销的做法与页面里相同：先发出恢复的动作；核对时如果发现撤销动作自身带来了连带改动，再改回原值；最后再核对一次。
 */
function runAndUndo(op: BatchOp, kind: BatchKind, updates: BatchUpdates | null, state: AppState, only?: string[], statusLabel?: string) {
  const targets = batchItems(kind, state).filter(t => !only || only.includes(t.id));
  const directIds = targets.map(t => t.id);
  const before = captureBatchSnapshot(state);
  // 删除之前，先记下会被连带改动的关系字段
  const links = op === 'delete' ? captureDeleteLinks(kind, directIds, state) : [];
  const actions: Action[] = updates ? applyActions(kind, targets, updates) : deleteActions(kind, targets);
  const after = runReducer(state, actions);
  const result = finalizeBatch({ op, kind, before, directIds, statusLabel, links }, captureBatchSnapshot(after));
  let restored = result.undo ? runReducer(after, undoActions(result.undo)) : after;
  // 撤销的动作生效后的第一次核对
  const firstCheck = result.undo ? checkUndo(result.undo, captureBatchSnapshot(restored)) : null;
  if (firstCheck && firstCheck.repairs.length > 0) restored = runReducer(restored, firstCheck.repairs);
  const finalCheck = result.undo ? checkUndo(result.undo, captureBatchSnapshot(restored)) : null;
  return { after, result, restored, before, firstCheck, undoMessage: finalCheck ? undoDoneMessage(finalCheck.unrestored) : '' };
}

const statuses = (s: AppState) => ({
  goals: s.goals.map(g => g.status), projects: s.projects.map(p => p.status), tasks: s.tasks.map(t => t.status),
});

beforeEach(() => { localStorage.clear(); });

describe('撤销与状态管理配合', () => {
  it('完成任务后撤销：状态和完成时间回到操作前', () => {
    const state = buildState({ members: [ADMIN], tasks: [task('t1'), task('t2')] });
    const { after, result, restored } = runAndUndo('complete', 'task', { status: 'done' }, state);
    expect(statuses(after).tasks).toEqual(['done', 'done']);
    expect(after.tasks.every(t => t.completedAt)).toBe(true);
    expect(result.message).toBe('已将 2 项任务标记为已完成，可以撤销');
    expect(statuses(restored).tasks).toEqual(['in_progress', 'in_progress']);
    expect(restored.tasks.every(t => t.completedAt === null)).toBe(true);
  });

  it('完成目标后撤销：关联了关键结果的任务恢复时，关键结果的当前值不会被多减', () => {
    const kr = { id: 'kr1', title: '关键结果', targetValue: 5, currentValue: 2, unit: '%', selected: true };
    const state = buildState({
      members: [ADMIN],
      goals: [goal('g1', { keyResults: [kr] })],
      tasks: [task('t1', { goalId: 'g1', krId: 'kr1' }), task('t2', { goalId: 'g1' })],
    });
    const { after, restored } = runAndUndo('complete', 'goal', { status: 'done' }, state);
    // 完成目标时，状态管理把关联的任务一并标为已完成，但没有增加关键结果的当前值
    expect(statuses(after).tasks).toEqual(['done', 'done']);
    expect(after.goals[0].keyResults[0].currentValue).toBe(2);
    expect(statuses(restored).tasks).toEqual(['in_progress', 'in_progress']);
    expect(restored.goals[0].status).toBe('in_progress');
    expect(restored.goals[0].keyResults[0].currentValue).toBe(2);
  });

  it('完成目标后撤销：被连带完成的任务如果关联着别的目标的关键结果，那个关键结果的当前值也不变', () => {
    const kr = { id: 'kr2', title: '关键结果', targetValue: 5, currentValue: 3, unit: '%', selected: true };
    const state = buildState({
      members: [ADMIN],
      goals: [goal('g1'), goal('g2', { keyResults: [kr] })],
      projects: [project('p1', { goalId: 'g1' })],
      // 任务在 g1 的项目下，但关联的是 g2 的关键结果
      tasks: [task('t1', { projectId: 'p1', goalId: 'g2', krId: 'kr2' })],
    });
    // 只完成 g1
    const { after, restored } = runAndUndo('complete', 'goal', { status: 'done' }, state, ['g1']);
    // 任务跟着 g1 的项目被连带完成；g2 本身没有被操作
    expect(statuses(after)).toEqual({ goals: ['done', 'in_progress'], projects: ['done'], tasks: ['done'] });
    expect(after.goals[1].keyResults[0].currentValue).toBe(3);
    expect(statuses(restored)).toEqual({ goals: ['in_progress', 'in_progress'], projects: ['in_progress'], tasks: ['in_progress'] });
    expect(restored.goals[1].keyResults[0].currentValue).toBe(3);
  });

  it('完成目标后撤销：被连带标记为完成的项目和任务一起恢复', () => {
    const state = buildState({
      members: [ADMIN],
      goals: [goal('g1')],
      projects: [project('p1', { goalId: 'g1' }), project('other')],
      tasks: [task('inProject', { projectId: 'p1', goalId: 'g1' }), task('underGoal', { goalId: 'g1' }), task('other')],
    });
    const { after, result, restored, before } = runAndUndo('complete', 'goal', { status: 'done' }, state);
    // 状态管理把目标下所有的项目和任务都标成了已完成，与它无关的不受影响
    expect(statuses(after)).toEqual({ goals: ['done'], projects: ['done', 'in_progress'], tasks: ['done', 'done', 'in_progress'] });
    expect(result.message).toBe('已将 1 项目标标记为已完成，可以撤销');
    expect(result.undo!.changes.map(c => `${c.kind}:${c.id}`)).toEqual(['task:inProject', 'task:underGoal', 'project:p1', 'goal:g1']);
    expect(statuses(restored)).toEqual({ goals: ['in_progress'], projects: ['in_progress', 'in_progress'], tasks: ['in_progress', 'in_progress', 'in_progress'] });
    expect(restored.tasks.every(t => t.completedAt === null)).toBe(true);
    // 撤销后，操作前后对比不再有任何差别
    expect(diffBatchSnapshot(before, captureBatchSnapshot(restored), 'complete')).toEqual([]);
  });

  it('完成子任务时被自动完成的父任务，撤销时一起恢复', () => {
    const state = buildState({
      members: [ADMIN],
      tasks: [task('parent'), task('child1', { parentId: 'parent', status: 'done' }), task('child2', { parentId: 'parent', status: 'todo' })],
    });
    // 只勾选 child2
    const { after, result, restored } = runAndUndo('complete', 'task', { status: 'done' }, state, ['child2']);
    // 状态管理发现父任务下的子任务全部完成，把父任务也标成了已完成
    expect(statuses(after).tasks).toEqual(['done', 'done', 'done']);
    expect(result.message).toBe('已将 1 项任务标记为已完成，可以撤销');
    expect(result.undo!.changes.map(c => c.id).sort()).toEqual(['child2', 'parent']);
    expect(statuses(restored).tasks).toEqual(['in_progress', 'done', 'todo']);
  });

  it('完成项目后撤销', () => {
    const state = buildState({ members: [ADMIN], projects: [project('p1')], tasks: [task('t1', { projectId: 'p1' })] });
    const { after, restored } = runAndUndo('complete', 'project', { status: 'done' }, state);
    expect(statuses(after).projects).toEqual(['done']);
    expect(statuses(after).tasks).toEqual(['in_progress']);
    expect(statuses(restored).projects).toEqual(['in_progress']);
  });

  it('把已完成的目标恢复为进行中后撤销', () => {
    const state = buildState({ members: [ADMIN], goals: [goal('g1', { status: 'done' })] });
    const { after, result, restored } = runAndUndo('restore', 'goal', { status: 'in_progress' }, state);
    expect(statuses(after).goals).toEqual(['in_progress']);
    expect(result.message).toBe('已将 1 项已完成的目标恢复为进行中，可以撤销');
    expect(statuses(restored).goals).toEqual(['done']);
  });

  it('改负责人后撤销：负责人回到原来的人', () => {
    const state = buildState({ members: [ADMIN, LI], tasks: [task('t1', { leaderId: 'boss' })] });
    const { after, restored } = runAndUndo('edit', 'task', { leaderId: 'li' }, state);
    expect(after.tasks[0].leaderId).toBe('li');
    expect(restored.tasks[0].leaderId).toBe('boss');
  });

  it('任务移到别的项目下后撤销：归属、重要程度和两个项目的任务数都回到操作前', () => {
    const state = buildState({
      members: [ADMIN],
      goals: [goal('g2', { priority: 'urgent' })],
      projects: [project('p1', { taskCount: 1 }), project('p2', { priority: 'urgent', goalId: 'g2' })],
      tasks: [task('t1', { projectId: 'p1', priority: 'high' })],
    });
    const { after, restored } = runAndUndo('move', 'task', { projectId: 'p2', goalId: 'g2' }, state);
    // 移动后任务跟着新项目的重要程度
    expect(after.tasks[0]).toMatchObject({ projectId: 'p2', goalId: 'g2', priority: 'urgent' });
    expect(after.projects.find(p => p.id === 'p1')?.taskCount).toBe(0);
    expect(after.projects.find(p => p.id === 'p2')?.taskCount).toBe(1);
    expect(restored.tasks[0]).toMatchObject({ projectId: 'p1', goalId: null, priority: 'high' });
    expect(restored.projects.find(p => p.id === 'p1')?.taskCount).toBe(1);
    expect(restored.projects.find(p => p.id === 'p2')?.taskCount).toBe(0);
  });

  it('删除后撤销：事项恢复为未删除，重新出现在列表里', () => {
    const state = buildState({ members: [ADMIN], tasks: [task('t1'), task('t2')] });
    const { after, result, restored } = runAndUndo('delete', 'task', null, state);
    expect(after.tasks.every(t => !!t.deletedAt)).toBe(true);
    expect(batchItems('task', after)).toEqual([]);
    expect(result.message).toBe('已删除 2 项任务，可以撤销');
    expect(batchItems('task', restored).map(t => t.id)).toEqual(['t1', 't2']);
    expect(statuses(restored).tasks).toEqual(['in_progress', 'in_progress']);
  });

  /* ================= 删除的撤销：恢复被解除的关系 ================= */

  it('删除目标后撤销：它下面的项目和任务重新属于这个目标，子目标重新有上级', () => {
    const state = buildState({
      members: [ADMIN],
      goals: [goal('g1'), goal('g1-child', { parentId: 'g1', level: 1 }), goal('g2')],
      projects: [project('p1', { goalId: 'g1' }), project('p2', { goalId: 'g2' })],
      tasks: [task('inProject', { projectId: 'p1', goalId: 'g1' }), task('underGoal', { goalId: 'g1' }), task('other', { goalId: 'g2', projectId: 'p2' })],
    });
    const { after, result, restored, undoMessage } = runAndUndo('delete', 'goal', null, state, ['g1']);
    // 删除时：g1 下面的项目和任务不再属于任何目标，子目标不再有上级；与 g1 无关的不受影响
    expect(after.projects.map(p => p.goalId)).toEqual([null, 'g2']);
    expect(after.tasks.map(t => t.goalId)).toEqual([null, null, 'g2']);
    expect(after.goals.find(g => g.id === 'g1-child')).toMatchObject({ parentId: null, level: 0 });
    expect(result.message).toBe('已删除 1 项目标，可以撤销');

    // 撤销后：目标本身恢复，关系也回到操作前
    expect(restored.goals.find(g => g.id === 'g1')!.deletedAt).toBeUndefined();
    expect(restored.projects.map(p => p.goalId)).toEqual(['g1', 'g2']);
    expect(restored.tasks.map(t => t.goalId)).toEqual(['g1', 'g1', 'g2']);
    expect(restored.tasks[0].projectId).toBe('p1');
    expect(restored.goals.find(g => g.id === 'g1-child')).toMatchObject({ parentId: 'g1', level: 1 });
    expect(undoMessage).toBe('已撤销');
  });

  it('同时删除父目标和子目标后撤销：两个都恢复，子目标仍然挂在父目标下', () => {
    const state = buildState({
      members: [ADMIN],
      goals: [goal('g1'), goal('g1-child', { parentId: 'g1', level: 1 }), goal('g2')],
    });
    const { restored } = runAndUndo('delete', 'goal', null, state, ['g1', 'g1-child']);
    expect(restored.goals.every(g => g.deletedAt === undefined)).toBe(true);
    expect(restored.goals.map(g => [g.id, g.parentId, g.level])).toEqual([['g1', null, 0], ['g1-child', 'g1', 1], ['g2', null, 0]]);
  });

  it('删除项目后撤销：项目下的任务重新属于这个项目，项目上的任务数也回到操作前', () => {
    const state = buildState({
      members: [ADMIN],
      projects: [project('p1', { taskCount: 2 }), project('p2')],
      tasks: [
        task('t1', { projectId: 'p1' }),
        task('t2', { projectId: 'p1', status: 'done', completedAt: '2026-12-01T00:00:00.000Z' }),
        task('other', { projectId: 'p2' }),
      ],
    });
    const { after, result, restored, undoMessage } = runAndUndo('delete', 'project', null, state, ['p1']);
    // 删除时：p1 下的任务不再属于任何项目
    expect(after.tasks.map(t => t.projectId)).toEqual([null, null, 'p2']);
    expect(result.message).toBe('已删除 1 项项目，可以撤销');

    expect(restored.projects[0].deletedAt).toBeUndefined();
    expect(restored.tasks.map(t => t.projectId)).toEqual(['p1', 'p1', 'p2']);
    expect(restored.tasks[1]).toMatchObject({ status: 'done', completedAt: '2026-12-01T00:00:00.000Z' });
    // 恢复归属时状态管理会给项目重新累计任务数（删除时并没有减去），核对后改回原来的数量
    expect(restored.projects[0].taskCount).toBe(2);
    expect(undoMessage).toBe('已撤销');
  });

  it('删除被其他任务依赖的任务后撤销：依赖列表恢复，原来被阻塞的任务重新变成「已阻塞」', () => {
    const state = buildState({
      members: [ADMIN],
      tasks: [
        task('blocker', { status: 'in_progress' }),
        task('blocked', { status: 'blocked', blockedBy: ['blocker'] }),
        task('partly', { status: 'blocked', blockedBy: ['blocker', 'another'] }),
        task('another', { status: 'todo' }),
      ],
    });
    const { after, result, restored, undoMessage } = runAndUndo('delete', 'task', null, state, ['blocker']);
    // 删除时：其他任务对它的依赖被清掉；依赖因此清空的那条，从「已阻塞」变成「待处理」
    expect(after.tasks.find(t => t.id === 'blocked')).toMatchObject({ blockedBy: [], status: 'todo' });
    expect(after.tasks.find(t => t.id === 'partly')).toMatchObject({ blockedBy: ['another'], status: 'blocked' });
    expect(result.message).toBe('已删除 1 项任务，可以撤销');

    // 撤销后：依赖列表和状态都回到操作前
    expect(restored.tasks.find(t => t.id === 'blocker')!.deletedAt).toBeUndefined();
    expect(restored.tasks.find(t => t.id === 'blocked')).toMatchObject({ blockedBy: ['blocker'], status: 'blocked' });
    expect(restored.tasks.find(t => t.id === 'partly')).toMatchObject({ blockedBy: ['blocker', 'another'], status: 'blocked' });
    expect(undoMessage).toBe('已撤销');
  });

  it('删除目标后撤销：恢复归属时状态管理会按目标重新推导重要程度，撤销后任务的重要程度仍是操作前的值', () => {
    const state = buildState({
      members: [ADMIN],
      // 目标是「紧急」，任务的重要程度是自己改过的「一般」
      goals: [goal('g1', { priority: 'urgent' })],
      tasks: [task('t1', { goalId: 'g1', priority: 'medium' })],
    });
    const { restored, firstCheck, undoMessage } = runAndUndo('delete', 'goal', null, state, ['g1']);
    // 第一次核对发现重要程度被改成「紧急」，于是再发一条动作改回去
    expect(firstCheck!.repairs).toEqual([{ type: 'UPDATE_TASK', payload: { id: 't1', updates: { priority: 'medium' } } }]);
    expect(firstCheck!.unrestored).toBe(0);
    expect(restored.tasks[0]).toMatchObject({ goalId: 'g1', priority: 'medium' });
    expect(undoMessage).toBe('已撤销');
  });

  /* ================= 撤销没有完全生效时的提示 ================= */

  const onlyAdminCanReopen: StatusFlowRule = {
    id: 'rule-reopen', itemType: 'task', fromStatus: 'done', toStatus: 'in_progress', allowedRoles: ['admin'], autoActions: [], enabled: true, name: '只有管理员能把已完成的任务改回进行中',
  };

  it('撤销「完成」时被状态流转规则拦下的任务仍是已完成，提示里如实说明有几项没有恢复', () => {
    const state = buildState({
      members: [ADMIN, LI],
      currentUser: LI,
      statusFlowRules: [onlyAdminCanReopen],
      tasks: [task('t1'), task('t2', { status: 'done', completedAt: '2026-12-01T00:00:00.000Z' })],
    });
    // 李聪是普通成员：把 t1 改为已完成不受这条规则限制
    const { result, restored, undoMessage } = runAndUndo('complete', 'task', { status: 'done' }, state, ['t1']);
    expect(result.message).toBe('已将 1 项任务标记为已完成，可以撤销');
    // 撤销：从已完成改回进行中被规则拦下，t1 仍是已完成
    expect(statuses(restored).tasks).toEqual(['done', 'done']);
    expect(undoMessage).toBe('已撤销，另有 1 项受规则限制没有恢复');
  });

  it('撤销删除时，被规则拦下而没有恢复「已阻塞」的任务算作没有恢复', () => {
    // 普通成员没有删除权限，这里用小组负责人的身份操作
    const state = buildState({
      members: [ADMIN, LEADER],
      currentUser: LEADER,
      statusFlowRules: [{ ...onlyAdminCanReopen, id: 'rule-block', fromStatus: 'todo', toStatus: 'blocked', name: '只有管理员能把任务改为已阻塞' }],
      tasks: [task('blocker', { status: 'in_progress' }), task('blocked', { status: 'blocked', blockedBy: ['blocker'] }), task('other')],
    });
    const { restored, undoMessage } = runAndUndo('delete', 'task', null, state, ['blocker']);
    // 依赖列表恢复了，但从「待处理」改回「已阻塞」被规则拦下
    expect(restored.tasks.find(t => t.id === 'blocked')).toMatchObject({ blockedBy: ['blocker'], status: 'todo' });
    expect(restored.tasks[0].deletedAt).toBeUndefined();
    expect(undoMessage).toBe('已撤销，另有 1 项受规则限制没有恢复');
  });

  /* ================= 按实际状态统计 ================= */

  it('完成被前置任务阻塞的任务：它仍然是「已阻塞」，按实际状态算作没有改动', () => {
    const state = buildState({
      members: [ADMIN],
      tasks: [task('pre', { status: 'in_progress' }), task('blocked', { status: 'blocked', blockedBy: ['pre'] }), task('free')],
    });
    const { after, result, restored, undoMessage } = runAndUndo('complete', 'task', { status: 'done' }, state, ['blocked', 'free']);
    // 前置任务 pre 没有完成，状态管理让 blocked 保持「已阻塞」
    expect(statuses(after).tasks).toEqual(['in_progress', 'blocked', 'done']);
    expect(result.message).toBe('已将 1 项任务标记为已完成，另有 1 项没有改动，可以撤销');
    // 状态管理在处理这条任务时顺手写上了完成时间，它仍然记在撤销记录里
    expect(after.tasks.find(t => t.id === 'blocked')!.completedAt).toBeTruthy();
    // 撤销后 free 回到进行中，blocked 没有变化，完成时间也清掉了
    expect(statuses(restored).tasks).toEqual(['in_progress', 'blocked', 'in_progress']);
    expect(restored.tasks.find(t => t.id === 'blocked')!.completedAt).toBeNull();
    expect(undoMessage).toBe('已撤销');
  });

  it('任务改为已阻塞后撤销：回到原来的状态，本来就已阻塞的不算进提示的数量', () => {
    const state = buildState({ members: [ADMIN], tasks: [task('t1', { status: 'todo' }), task('t2', { status: 'blocked' })] });
    const { after, result, restored } = runAndUndo('status', 'task', { status: 'blocked' }, state, undefined, '已阻塞');
    expect(statuses(after).tasks).toEqual(['blocked', 'blocked']);
    expect(result.message).toBe('已将 1 项任务改为已阻塞，另有 1 项没有改动，可以撤销');
    expect(statuses(restored).tasks).toEqual(['todo', 'blocked']);
  });

  it('已完成的任务改为待处理后撤销：状态、完成时间和关键结果的当前值都回到操作前', () => {
    const kr = { id: 'kr1', title: '关键结果', targetValue: 5, currentValue: 2, unit: '%', selected: true };
    const completedAt = '2026-12-01T00:00:00.000Z';
    const state = buildState({
      members: [ADMIN],
      goals: [goal('g1', { keyResults: [kr] })],
      tasks: [task('t1', { goalId: 'g1', krId: 'kr1', status: 'done', completedAt })],
    });
    const { after, result, restored } = runAndUndo('status', 'task', { status: 'todo' }, state, undefined, '待处理');
    // 状态管理在任务离开已完成时清除完成时间，并把关键结果的当前值减一
    expect(after.tasks[0]).toMatchObject({ status: 'todo', completedAt: null });
    expect(after.goals[0].keyResults[0].currentValue).toBe(1);
    expect(result.message).toBe('已将 1 项任务改为待处理，可以撤销');
    expect(restored.tasks[0]).toMatchObject({ status: 'done', completedAt });
    expect(restored.goals[0].keyResults[0].currentValue).toBe(2);
  });

  it('目标改为已阻塞后撤销：被连带改为已阻塞的项目和任务一起恢复', () => {
    const state = buildState({
      members: [ADMIN],
      goals: [goal('g1', { status: 'in_progress' })],
      projects: [project('p1', { goalId: 'g1', status: 'in_progress' })],
      tasks: [task('underGoal', { projectId: 'p1', goalId: 'g1', status: 'in_progress' }), task('other', { status: 'in_progress' })],
    });
    const { after, result, restored } = runAndUndo('status', 'goal', { status: 'blocked' }, state, undefined, '已阻塞');
    // 状态管理把目标下的项目和任务一并改为已阻塞，与它无关的不受影响
    expect(statuses(after)).toEqual({ goals: ['blocked'], projects: ['blocked'], tasks: ['blocked', 'in_progress'] });
    expect(result.message).toBe('已将 1 项目标改为已阻塞，可以撤销');
    expect(statuses(restored)).toEqual({ goals: ['in_progress'], projects: ['in_progress'], tasks: ['in_progress', 'in_progress'] });
  });
});
