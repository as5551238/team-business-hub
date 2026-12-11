/**
 * 删除任务、目标、项目时，与这条事项相关的通知一并移除
 * - 通知列表里不再有这条事项的通知，其他通知保留
 * - 数据服务里对应的通知记录也删除（这样刷新或同步之后不会回来）
 * - 撤销删除（恢复事项）时不需要恢复通知，也不会出错
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/store/supabase', () => ({
  supabaseInsert: vi.fn(),
  supabaseUpdate: vi.fn(),
  supabaseDelete: vi.fn(),
  supabaseUpsert: vi.fn(),
  supabaseInsertSilent: vi.fn(),
  logActivity: vi.fn(),
}));
vi.mock('@/lib/delayPrediction', () => ({ learnFromCompletedTask: vi.fn() }));
vi.mock('@/supabase/client', () => ({ isSupabaseConfigured: vi.fn(() => false) }));

import { supabaseDelete } from './supabase';
import { reducer } from './reducer';
import { ensureAppStateDefaults } from './types';
import { isNotificationRelatedTo, removeNotificationsForItem } from './notificationSlice';
import type { AppState, Goal, Project, Task, Notification, Member, ItemType } from '@/types';

const ADMIN: Member = {
  id: 'm1', name: '负责人', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const AT = '2026-12-01T00:00:00.000Z';
const task = (id: string): Task => ({
  id, title: `任务${id}`, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium',
  leaderId: 'm1', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: null, reminderDate: null,
  completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  discussionThreadId: null, summary: '', teamId: '__default__', createdAt: AT, updatedAt: AT,
});
const goal = (id: string): Goal => ({
  id, title: `目标${id}`, description: '', type: 'okr', status: 'in_progress', priority: 'medium', parentId: null, level: 0,
  category: '', appType: 'personal', startDate: '', endDate: '', leaderId: 'm1', supporterIds: [], tags: [], keyResults: [],
  selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', progress: 0, discussionThreadId: null,
  summary: '', teamId: '__default__', createdAt: AT, updatedAt: AT,
});
const project = (id: string): Project => ({
  id, title: `项目${id}`, description: '', goalId: null, parentId: null, status: 'in_progress', priority: 'medium',
  startDate: '', endDate: '', leaderId: 'm1', supporterIds: [], tags: [], category: '', appType: 'personal', attachments: [],
  trackingRecords: [], repeatCycle: 'none', taskCount: 0, progress: 0, discussionThreadId: null, summary: '',
  teamId: '__default__', createdAt: AT, updatedAt: AT,
});
const notification = (id: string, relatedId: string, relatedType: Notification['relatedType'], memberId = 'm1'): Notification => ({
  id, type: 'overdue', title: '任务已逾期', message: '', relatedId, relatedType, memberId, read: false, createdAt: AT,
});

function makeState(notifications: Notification[], extra: Partial<AppState> = {}): AppState {
  return ensureAppStateDefaults({
    members: [ADMIN], currentUser: ADMIN, tasks: [task('t1'), task('t2')], goals: [goal('g1')], projects: [project('p1')],
    notifications, ...extra,
  });
}

/** 通知列表里，与某条事项相关的通知 */
function related(state: AppState, itemId: string, itemType: ItemType) {
  return state.notifications.filter(n => isNotificationRelatedTo(n, itemId, itemType));
}

beforeEach(() => { vi.clearAllMocks(); });

describe('删除任务时移除相关通知', () => {
  it('删除一条有逾期通知的任务后，通知列表里不再有它的通知，其他通知保留', () => {
    const state = makeState([
      notification('novd_t1_2026-12-01', 't1', 'task'),
      notification('nrem_t1_2026-12-01', 't1', 'task'),
      notification('n_other_task', 't2', 'task'),
      notification('n_goal', 'g1', 'goal'),
      notification('n_other_member', 't1', 'task', 'm2'),
    ]);
    const next = reducer(state, { type: 'DELETE_TASK', payload: 't1' });
    expect(next.tasks.find(t => t.id === 't1')?.deletedAt).toBeTruthy();
    expect(related(next, 't1', 'task')).toEqual([]);
    expect(next.notifications.map(n => n.id)).toEqual(['n_other_task', 'n_goal']);
    // 原来的状态对象没有被改动
    expect(related(state, 't1', 'task')).toHaveLength(3);
  });

  it('数据服务里对应的通知记录一并删除（其他成员的也删除），不相关的不动', () => {
    const state = makeState([
      notification('novd_t1_2026-12-01', 't1', 'task'),
      notification('n_other_member', 't1', 'task', 'm2'),
      notification('n_other_task', 't2', 'task'),
    ]);
    reducer(state, { type: 'DELETE_TASK', payload: 't1' });
    expect(vi.mocked(supabaseDelete).mock.calls).toEqual([['notifications', 'novd_t1_2026-12-01'], ['notifications', 'n_other_member']]);
  });

  it('编号相同但类型不同的通知（例如某个目标）不会被误删', () => {
    const state = makeState([notification('n_goal', 't1', 'goal'), notification('n_task', 't1', 'task')]);
    const next = reducer(state, { type: 'DELETE_TASK', payload: 't1' });
    expect(next.notifications.map(n => n.id)).toEqual(['n_goal']);
  });

  it('没有相关通知时，不改动通知列表，也不向数据服务发请求', () => {
    const state = makeState([notification('n_other_task', 't2', 'task')]);
    const next = reducer(state, { type: 'DELETE_TASK', payload: 't1' });
    expect(next.notifications).toBe(state.notifications);
    expect(vi.mocked(supabaseDelete).mock.calls.some(([table]) => table === 'notifications')).toBe(false);
  });

  it('没有删除权限时任务和通知都不变', () => {
    const state = makeState([notification('novd_t1_2026-12-01', 't1', 'task')], { currentUser: null });
    const next = reducer(state, { type: 'DELETE_TASK', payload: 't1' });
    expect(next).toBe(state);
    expect(related(next, 't1', 'task')).toHaveLength(1);
  });
});

describe('删除目标、项目时移除相关通知', () => {
  it('删除目标：这个目标的通知移除，别的通知保留', () => {
    const state = makeState([notification('n_goal', 'g1', 'goal'), notification('n_task', 't1', 'task'), notification('n_project', 'p1', 'project')]);
    const next = reducer(state, { type: 'DELETE_GOAL', payload: 'g1' });
    expect(related(next, 'g1', 'goal')).toEqual([]);
    expect(next.notifications.map(n => n.id)).toEqual(['n_task', 'n_project']);
    expect(vi.mocked(supabaseDelete).mock.calls).toEqual([['notifications', 'n_goal']]);
  });

  it('删除项目：这个项目的通知移除，别的通知保留', () => {
    const state = makeState([notification('n_project', 'p1', 'project'), notification('n_task', 't1', 'task')]);
    const next = reducer(state, { type: 'DELETE_PROJECT', payload: 'p1' });
    expect(related(next, 'p1', 'project')).toEqual([]);
    expect(next.notifications.map(n => n.id)).toEqual(['n_task']);
    expect(vi.mocked(supabaseDelete).mock.calls).toEqual([['notifications', 'n_project']]);
  });
});

describe('撤销删除（恢复事项）', () => {
  it('恢复任务时不需要恢复通知，也不会出错：通知不会回来，任务恢复为未删除', () => {
    const state = makeState([notification('novd_t1_2026-12-01', 't1', 'task')]);
    const deleted = reducer(state, { type: 'DELETE_TASK', payload: 't1' });
    expect(deleted.notifications).toEqual([]);
    const restored = reducer(deleted, { type: 'RESTORE_TASK', payload: 't1' });
    expect(restored.tasks.find(t => t.id === 't1')?.deletedAt).toBeUndefined();
    expect(restored.notifications).toEqual([]);
    // 再删除一次同样不出错
    const deletedAgain = reducer(restored, { type: 'DELETE_TASK', payload: 't1' });
    expect(deletedAgain.notifications).toEqual([]);
  });

  it('恢复目标和项目时同样不出错', () => {
    const state = makeState([]);
    const restoredGoal = reducer(reducer(state, { type: 'DELETE_GOAL', payload: 'g1' }), { type: 'RESTORE_GOAL', payload: 'g1' });
    expect(restoredGoal.goals[0].deletedAt).toBeUndefined();
    const restoredProject = reducer(reducer(state, { type: 'DELETE_PROJECT', payload: 'p1' }), { type: 'RESTORE_PROJECT', payload: 'p1' });
    expect(restoredProject.projects[0].deletedAt).toBeUndefined();
  });
});

describe('removeNotificationsForItem', () => {
  it('返回移除的条数；没有相关通知时返回 0', () => {
    const none = makeState([]);
    expect(removeNotificationsForItem(none, 't1', 'task')).toBe(0);
    const some = makeState([notification('a', 't1', 'task'), notification('b', 't1', 'task')]);
    expect(removeNotificationsForItem(some, 't1', 'task')).toBe(2);
    expect(some.notifications).toEqual([]);
  });
});
