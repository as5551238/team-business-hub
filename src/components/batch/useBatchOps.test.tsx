/**
 * 列表批量操作在页面里要用到的状态（useBatchOps）：
 * - 一次操作的事项超过数量上限时不执行，只给出提示
 * - 撤销后逐项核对：全部恢复时提示「已撤销」；有没有恢复的（例如被状态流转规则拦下）时如实说明数量
 * - 撤销删除时会恢复关系；撤销动作自身带来的连带改动（项目上的任务数）先改回原值，再核对
 *
 * 状态管理替换成简易版：默认用 test/listBatchFixtures 里的 applyFakeListAction，个别测试按需要换成带连带改动的版本。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useCallback, useState } from 'react';
import type { Action } from '@/store/types';
import type { AppState, Member, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { ADMIN, applyFakeListAction, project, task } from '@/test/listBatchFixtures';
import { BATCH_LIMIT_NOTICE, batchItems, planComplete, planDelete, type BatchKind } from '@/lib/batchOps';
import { useBatchOps } from './useBatchOps';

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
function setup(initial: AppState, kind: BatchKind, reduce: Reduce = applyFakeListAction) {
  const dispatched: Action[] = [];
  const { result } = renderHook(() => {
    const [state, setState] = useState(initial);
    const dispatch = useCallback((action: Action) => {
      dispatched.push(action);
      setState(current => reduce(current, action));
    }, [reduce]);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
    const ops = useBatchOps({
      enabled: true, kind, slice: state, dispatch, canEdit: true, canDelete: true, batchMode: true,
      selectedIds, setSelectedIds, visibleItems: state.tasks,
    });
    return { ops, state };
  });
  return { result, dispatched };
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); localStorage.clear(); });

describe('一次操作的数量上限', () => {
  it('超过 100 项时不执行，也不提供撤销，只提示分批操作', () => {
    const initial = stateWith({ tasks: many(101) });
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
