/**
 * 列表批量操作在页面里要用到的状态（useBatchOps）：
 * - 一次操作的事项很多时（例如 361 项）分几批执行并显示进度；超过数量上限时不执行，只给出提示
 * - 撤销后逐项核对：全部恢复时提示「已撤销」；有没有恢复的（例如被状态流转规则拦下）时如实说明数量
 * - 撤销删除时会恢复关系；撤销动作自身带来的连带改动（项目上的任务数）先改回原值，再核对
 *
 * 状态管理替换成简易版：默认用 test/listBatchFixtures 里的 applyFakeListAction，个别测试按需要换成带连带改动的版本。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useCallback, useState } from 'react';
import type { Action } from '@/store/types';
import type { AppState, Member, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { ADMIN, applyFakeListAction, project, task } from '@/test/listBatchFixtures';
import { BATCH_BUSY_NOTICE, BATCH_LIMIT_NOTICE, batchItems, planComplete, planDelete, planStatus, type BatchKind } from '@/lib/batchOps';
import { RESUME_TTL_MS, useBatchOps } from './useBatchOps';

const ADMIN_USER: Member = { ...ADMIN, id: 'boss', name: '张明', avatar: '张' };

function stateWith(extra: Partial<AppState>): AppState {
  return ensureAppStateDefaults({ members: [ADMIN_USER], currentUser: ADMIN_USER, ...extra } as Partial<AppState> & { members: Member[] });
}

/** 若干条任务，编号是 t0、t1… */
const many = (count: number): Task[] => Array.from({ length: count }, (_, index) => task(`t${index}`));

type Reduce = (state: AppState, action: Action) => AppState;

/**
 * 挂载 useBatchOps，状态管理换成 reduce（默认是简易版）。
 * 返回页面里拿到的结果、派发出去的动作，以及当前的状态。
 */
/** access：功能开关、权限，以及是否处于批量模式（回到页面时的真实情况是不在批量模式） */
function setup(initial: AppState, kind: BatchKind, reduce: Reduce = applyFakeListAction, access: { enabled?: boolean; canEdit?: boolean; canDelete?: boolean; batchMode?: boolean } = {}) {
  const dispatched: Action[] = [];
  const { result, unmount } = renderHook(() => {
    const [state, setState] = useState(initial);
    const dispatch = useCallback((action: Action) => {
      dispatched.push(action);
      setState(current => reduce(current, action));
    }, [reduce]);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
    const ops = useBatchOps({
      enabled: access.enabled ?? true, kind, slice: state, dispatch, canEdit: access.canEdit ?? true, canDelete: access.canDelete ?? true, batchMode: access.batchMode ?? true, ownerId: 'boss', teamId: '__default__',
      selectedIds, setSelectedIds, visibleItems: state.tasks,
    });
    return { ops, state };
  });
  return { result, dispatched, unmount };
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); localStorage.clear(); });

describe('一次操作的数量上限与分批执行', () => {
  it('事项很多时（361 项）分几批执行、显示进度：每批 100 项，全部执行完，并且可以整次撤销', () => {
    vi.useFakeTimers();
    try {
      const initial = stateWith({ tasks: many(361) });
      const { result, dispatched } = setup(initial, 'task');

      act(() => result.current.ops.run(planComplete(batchItems('task', initial), 'task')));

      // 第一批 100 项立即执行，其余的在后面排队，操作栏显示进度
      expect(dispatched).toHaveLength(100);
      expect(result.current.ops.progress).toEqual({ done: 100, total: 361 });
      expect(result.current.state.tasks.filter(t => t.status === 'done')).toHaveLength(100);
      expect(result.current.ops.undo).toBeNull();

      for (const done of [200, 300]) {
        act(() => vi.advanceTimersByTime(250));
        expect(result.current.state.tasks.filter(t => t.status === 'done')).toHaveLength(done);
        expect(result.current.ops.progress).toEqual({ done, total: 361 });
      }
      act(() => vi.advanceTimersByTime(250));
      expect(dispatched).toHaveLength(361);
      expect(result.current.state.tasks.every(t => t.status === 'done')).toBe(true);
      expect(result.current.ops.progress).toBeNull();
      expect(result.current.ops.notice).toBe('已将 361 项任务标记为已完成，可以撤销');

      // 撤销：整次操作一起恢复
      act(() => result.current.ops.undoLast());
      expect(result.current.state.tasks.every(t => t.status === 'todo')).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('删除 361 项：分批执行并显示进度，全部删除后可以整次撤销', () => {
    vi.useFakeTimers();
    try {
      const initial = stateWith({ tasks: many(361) });
      const { result, dispatched } = setup(initial, 'task');
      // 删除是软删除：被删除的任务带着删除时间留在数据里，在回收站里可以看到
      const alive = () => result.current.state.tasks.filter(t => !t.deletedAt).length;
      act(() => result.current.ops.run(planDelete(batchItems('task', initial), 'task')));
      expect(alive()).toBe(261);
      expect(result.current.ops.progress).toEqual({ done: 100, total: 361 });
      for (let i = 0; i < 3; i++) act(() => vi.advanceTimersByTime(250));
      expect(dispatched).toHaveLength(361);
      expect(alive()).toBe(0);
      expect(result.current.ops.progress).toBeNull();
      expect(result.current.ops.notice).toBe('已删除 361 项任务，可以撤销');
      act(() => result.current.ops.undoLast());
      expect(alive()).toBe(361);
    } finally { vi.useRealTimers(); }
  });

  it('分批执行到一半时页面被刷新或关闭：下次打开这个页面时继续执行完，并且可以整次撤销', () => {
    vi.useFakeTimers();
    try {
      const initial = stateWith({ tasks: many(250) });
      const first = setup(initial, 'task');
      act(() => first.result.current.ops.run(planComplete(batchItems('task', first.result.current.state), 'task')));
      expect(first.dispatched).toHaveLength(100);
      // 没执行完的部分已经记在本机
      const saved = JSON.parse(localStorage.getItem('tbh-batch-resume:__default__|boss:task') || 'null');
      expect(saved.remaining).toHaveLength(150);
      // 页面在这里被刷新或关闭：再次打开时，状态是关闭时保存下来的（只执行了第一批）
      const closed = first.result.current.state;
      expect(closed.tasks.filter(t => t.status === 'done')).toHaveLength(100);
      first.unmount();
      localStorage.setItem('tbh-batch-resume:__default__|boss:task', JSON.stringify(saved));
      const second = setup(closed, 'task');
      expect(second.result.current.ops.progress).toEqual({ done: 100, total: 250 });
      act(() => vi.advanceTimersByTime(250));
      act(() => vi.advanceTimersByTime(250));
      expect(second.result.current.state.tasks.every(t => t.status === 'done')).toBe(true);
      expect(second.result.current.ops.undo).not.toBeNull();
      expect(second.result.current.ops.notice).toBe('已将 250 项任务标记为已完成，可以撤销');
      expect(localStorage.getItem('tbh-batch-resume:__default__|boss:task')).toBeNull();
      act(() => second.result.current.ops.undoLast());
      expect(second.result.current.state.tasks.every(t => t.status === 'todo')).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('恢复记录超过 24 小时：不再执行，并清除记录', () => {
    vi.useFakeTimers();
    try {
      const initial = stateWith({ tasks: many(250) });
      const first = setup(initial, 'task');
      act(() => first.result.current.ops.run(planComplete(batchItems('task', initial), 'task')));
      const key = 'tbh-batch-resume:__default__|boss:task';
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      const closed = first.result.current.state;
      first.unmount();
      localStorage.setItem(key, JSON.stringify({ ...saved, at: Date.now() - RESUME_TTL_MS - 1000 }));
      const second = setup(closed, 'task');
      expect(second.result.current.ops.progress).toBeNull();
      act(() => vi.advanceTimersByTime(1000));
      expect(second.result.current.state.tasks.filter(t => t.status === 'done')).toHaveLength(100);
      expect(localStorage.getItem(key)).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('恢复执行前重新检查权限：没有删除权限时不继续执行；回到页面时不在批量模式，也能看到说明', () => {
    vi.useFakeTimers();
    try {
      const initial = stateWith({ tasks: many(250) });
      const first = setup(initial, 'task');
      act(() => first.result.current.ops.run(planDelete(batchItems('task', initial), 'task')));
      const key = 'tbh-batch-resume:__default__|boss:task';
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      expect(saved.remaining).toHaveLength(150);
      const closed = first.result.current.state;
      first.unmount();
      localStorage.setItem(key, JSON.stringify(saved));
      // 再次打开时已经没有删除权限，并且不在批量模式：不继续删除，操作栏为了这条说明显示出来
      const second = setup(closed, 'task', applyFakeListAction, { canDelete: false, batchMode: false });
      expect(second.result.current.ops.progress).toBeNull();
      expect(second.result.current.state.tasks.filter(t => !t.deletedAt)).toHaveLength(150);
      expect(second.result.current.ops.notice).toBe('上次有 150 项没有执行完，这次没有继续（功能已关闭或没有相应权限）');
      expect(second.result.current.ops.toolbarVisible).toBe(true);
      act(() => vi.advanceTimersByTime(1000));
      expect(second.result.current.state.tasks.filter(t => !t.deletedAt)).toHaveLength(150);
      expect(localStorage.getItem(key)).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('恢复执行前重新检查功能开关：功能已经关闭时不继续执行，并用通知告诉本人', () => {
    vi.useFakeTimers();
    try {
      const initial = stateWith({ tasks: many(250) });
      const first = setup(initial, 'task');
      act(() => first.result.current.ops.run(planComplete(batchItems('task', initial), 'task')));
      const key = 'tbh-batch-resume:__default__|boss:task';
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      const closed = first.result.current.state;
      first.unmount();
      localStorage.setItem(key, JSON.stringify(saved));
      // 功能已经关闭：批量操作栏不显示，改用通知
      const second = setup(closed, 'task', (state, action) => (action.type === 'ADD_NOTIFICATION' ? state : applyFakeListAction(state, action)), { enabled: false, batchMode: false });
      expect(second.result.current.ops.progress).toBeNull();
      expect(second.result.current.ops.toolbarVisible).toBe(false);
      const notification = second.dispatched.find(a => a.type === 'ADD_NOTIFICATION') as { payload: { message: string } } | undefined;
      expect(notification?.payload.message).toBe('上次有 150 项没有执行完，这次没有继续（功能已关闭或没有相应权限）');
      expect(localStorage.getItem(key)).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('上一次操作还有几批没有执行完时，再次操作只提示一句，不会丢掉剩下的批次', () => {
    vi.useFakeTimers();
    try {
      const initial = stateWith({ tasks: many(250) });
      const { result, dispatched } = setup(initial, 'task');
      act(() => result.current.ops.run(planComplete(batchItems('task', initial), 'task')));
      expect(dispatched).toHaveLength(100);
      // 执行期间再点一次「改状态」：不执行，只提示
      const again = planStatus(batchItems('task', initial).slice(0, 5), 'task', 'blocked');
      act(() => { if (again.ok) result.current.ops.run(again); });
      expect(result.current.ops.notice).toBe(BATCH_BUSY_NOTICE);
      expect(dispatched).toHaveLength(100);
      // 剩下的批次照常执行完
      act(() => vi.advanceTimersByTime(250));
      act(() => vi.advanceTimersByTime(250));
      expect(dispatched).toHaveLength(250);
      expect(result.current.state.tasks.every(t => t.status === 'done')).toBe(true);
      expect(result.current.ops.notice).toBe('已将 250 项任务标记为已完成，可以撤销');
    } finally { vi.useRealTimers(); }
  });

  it('超过一次能处理的数量（2000 项）时不执行，也不提供撤销，只提示分批操作', () => {
    const initial = stateWith({ tasks: many(2001) });
    const { result, dispatched } = setup(initial, 'task');
    expect(result.current.state.tasks.every(t => t.status === 'todo')).toBe(true);

    act(() => result.current.ops.run(planComplete(batchItems('task', initial), 'task')));

    expect(dispatched).toEqual([]);
    expect(result.current.ops.notice).toBe(BATCH_LIMIT_NOTICE);
    expect(result.current.ops.undo).toBeNull();
    expect(result.current.state.tasks.every(t => t.status === 'todo')).toBe(true);
  });

  it('正好 100 项时照常执行，每项派发一条动作', () => {
    const initial = stateWith({ tasks: many(100) });
    const { result, dispatched } = setup(initial, 'task');

    act(() => result.current.ops.run(planComplete(batchItems('task', initial), 'task')));

    expect(dispatched).toHaveLength(100);
    expect(result.current.state.tasks.every(t => t.status === 'done')).toBe(true);
    expect(result.current.ops.notice).toBe('已将 100 项任务标记为已完成，可以撤销');
  });
});

describe('撤销后的核对', () => {
  it('全部恢复时提示「已撤销」，撤销机会用掉', () => {
    const initial = stateWith({ tasks: many(2) });
    const { result } = setup(initial, 'task');
    act(() => result.current.ops.run(planComplete(batchItems('task', initial), 'task')));
    expect(result.current.state.tasks.every(t => t.status === 'done')).toBe(true);

    act(() => result.current.ops.undoLast());

    expect(result.current.state.tasks.map(t => t.status)).toEqual(['todo', 'todo']);
    expect(result.current.ops.notice).toBe('已撤销');
    expect(result.current.ops.undo).toBeNull();
  });

  it('有事项没有恢复时（例如被状态流转规则拦下），如实说明有几项没有恢复', () => {
    const initial = stateWith({ tasks: many(2) });
    // 与状态管理的做法一致：被规则拦下时状态不变，只是多发一条通知（这里拦下的是把 t1 从已完成改回待处理）
    const ruleBlocksT1: Reduce = (state, action) => {
      if (action.type === 'UPDATE_TASK' && action.payload.id === 't1' && action.payload.updates.status === 'todo') {
        return { ...state, notifications: [...state.notifications, { id: 'n1', type: 'sync', title: '状态变更被拒绝', message: '流程规则限制', relatedId: 't1', relatedType: 'task', memberId: 'boss', read: false, createdAt: '' }] };
      }
      return applyFakeListAction(state, action);
    };
    const { result } = setup(initial, 'task', ruleBlocksT1);
    act(() => result.current.ops.run(planComplete(batchItems('task', initial), 'task')));

    act(() => result.current.ops.undoLast());

    // t1 改回待处理被拦下，仍然是已完成；t0 恢复了
    expect(result.current.state.tasks.map(t => t.status)).toEqual(['todo', 'done']);
    expect(result.current.ops.notice).toBe('已撤销，另有 1 项受规则限制没有恢复');
    expect(result.current.ops.undo).toBeNull();
  });

  it('撤销删除：删除时被解除的归属会恢复；恢复归属时被重新累计的任务数也改回原值', () => {
    const initial = stateWith({ projects: [{ ...project('p0'), taskCount: 2 }], tasks: [task('t0', { projectId: 'p0' }), task('t1', { projectId: 'p0' })] });
    // 与状态管理的做法一致：删除项目时，项目下的任务不再属于任何项目；任务重新挂到项目下时，项目的任务数加一
    const withCascade: Reduce = (state, action) => {
      if (action.type === 'DELETE_PROJECT') {
        const detached = state.tasks.map(t => (t.projectId === action.payload ? { ...t, projectId: null } : t));
        return applyFakeListAction({ ...state, tasks: detached }, action);
      }
      if (action.type === 'UPDATE_TASK' && action.payload.updates.projectId) {
        const projectId = action.payload.updates.projectId;
        const counted = state.projects.map(p => (p.id === projectId ? { ...p, taskCount: p.taskCount + 1 } : p));
        return applyFakeListAction({ ...state, projects: counted }, action);
      }
      return applyFakeListAction(state, action);
    };
    const { result, dispatched } = setup(initial, 'project', withCascade);
    act(() => result.current.ops.run(planDelete(batchItems('project', initial), 'project')));
    expect(result.current.state.projects[0].deletedAt).toBeTruthy();
    expect(result.current.state.tasks.map(t => t.projectId)).toEqual([null, null]);

    act(() => result.current.ops.undoLast());

    // 项目恢复，两条任务重新属于它，项目上的任务数仍然是 2
    expect(result.current.state.projects[0]).toMatchObject({ id: 'p0', taskCount: 2 });
    expect(result.current.state.projects[0].deletedAt).toBeUndefined();
    expect(result.current.state.tasks.map(t => t.projectId)).toEqual(['p0', 'p0']);
    expect(result.current.ops.notice).toBe('已撤销');
    // 撤销的动作：恢复项目 1 条、恢复两条任务的归属 2 条；核对后补 1 条，把任务数改回去
    expect(dispatched.slice(1).map(action => action.type)).toEqual(['RESTORE_PROJECT', 'UPDATE_TASK', 'UPDATE_TASK', 'UPDATE_PROJECT']);
  });

  it('发出新的操作后，上一次的撤销不再出现', () => {
    const initial = stateWith({ tasks: many(2) });
    const { result } = setup(initial, 'task');
    act(() => result.current.ops.run(planComplete(batchItems('task', initial), 'task')));
    expect(result.current.ops.undo).not.toBeNull();

    act(() => result.current.ops.run(planComplete(batchItems('task', result.current.state), 'task')));

    // 两条任务本来就是已完成，这次没有改动：没有新的撤销机会，上一次的也已经被取代
    expect(result.current.ops.undo).toBeNull();
    expect(result.current.ops.notice).toBe('没有任务被修改');
  });
});
