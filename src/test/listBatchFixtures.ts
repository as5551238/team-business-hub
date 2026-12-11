/**
 * 列表批量操作测试共用的数据，以及一个简易版的状态管理。
 * applyFakeListAction 只实现批量操作会用到的动作，在这几个动作上与真实的状态管理做法一致，
 * 但不包含状态管理的连带改动（例如完成目标时连带完成关联的项目和任务）。
 */
import type { Action, AppState } from '@/store/types';
import type { Goal, Member, Project, Task } from '@/types';

export const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
/** 普通成员：有编辑权限，没有删除权限 */
export const MEMBER: Member = { ...ADMIN, id: 'li', name: '李聪', avatar: '李', role: 'member' };

export const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `任务${id}`, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: null, reminderDate: null,
  completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  discussionThreadId: null, summary: '', teamId: '__default__', createdAt: '', updatedAt: '', ...extra,
});
export const goal = (id: string, extra: Partial<Goal> = {}): Goal => ({
  id, title: `目标${id}`, description: '', type: 'okr', status: 'in_progress', priority: 'medium', parentId: null, level: 0,
  category: '', appType: 'personal', startDate: '', endDate: '2026-12-31', leaderId: 'boss', supporterIds: [], tags: [], keyResults: [],
  selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', progress: 0, discussionThreadId: null, summary: '',
  teamId: '__default__', createdAt: '', updatedAt: '', ...extra,
});
export const project = (id: string, extra: Partial<Project> = {}): Project => ({
  id, title: `项目${id}`, description: '', goalId: null, parentId: null, status: 'in_progress', priority: 'medium', startDate: '', endDate: '2026-12-31',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', attachments: [], trackingRecords: [],
  repeatCycle: 'none', taskCount: 0, progress: 0, discussionThreadId: null, summary: '', teamId: '__default__', createdAt: '', updatedAt: '', ...extra,
});

const DELETED_AT = '2026-12-11T08:00:00.000Z';

export function applyFakeListAction(state: AppState, action: Action): AppState {
  const update = <T extends { id: string }>(items: T[], id: string, updates: Partial<T>): T[] =>
    items.map(item => (item.id === id ? { ...item, ...updates } : item));
  const erase = <T extends { id: string; deletedAt?: string }>(items: T[], id: string): T[] =>
    items.map(item => {
      if (item.id !== id) return item;
      const { deletedAt: _removed, ...rest } = item;
      return rest as T;
    });
  const remove = <T extends { id: string }>(items: T[], id: string): T[] =>
    items.map(item => (item.id === id ? { ...item, deletedAt: DELETED_AT } : item));
  switch (action.type) {
    case 'UPDATE_TASK': return { ...state, tasks: update(state.tasks, action.payload.id, action.payload.updates) };
    case 'UPDATE_GOAL': return { ...state, goals: update(state.goals, action.payload.id, action.payload.updates) };
    case 'UPDATE_PROJECT': return { ...state, projects: update(state.projects, action.payload.id, action.payload.updates) };
    case 'DELETE_TASK': return { ...state, tasks: remove(state.tasks, action.payload) };
    case 'DELETE_GOAL': return { ...state, goals: remove(state.goals, action.payload) };
    case 'DELETE_PROJECT': return { ...state, projects: remove(state.projects, action.payload) };
    case 'RESTORE_TASK': return { ...state, tasks: erase(state.tasks, action.payload) };
    case 'RESTORE_GOAL': return { ...state, goals: erase(state.goals, action.payload) };
    case 'RESTORE_PROJECT': return { ...state, projects: erase(state.projects, action.payload) };
    default: return state;
  }
}
