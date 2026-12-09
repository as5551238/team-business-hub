/**
 * 详情里「脉络图 › 添加关联」的「选择...」下拉框遵守可见范围：
 * 非管理员只列本人负责或参与的目标、项目、任务；管理员和开关关闭时与原来相同。知识条目不在这条规则里，保持不变。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AppState, Goal, Knowledge, Member, Project, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';

const mocks = vi.hoisted(() => ({ mockState: {} as AppState, dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.mockState, dispatch: mocks.dispatch }) }));

import { DetailLinks } from './DetailLinks';

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const MEMBER: Member = { ...ADMIN, id: 'li', name: '李聪', avatar: '李', role: 'member' };

const goal = (id: string, extra: Partial<Goal> = {}): Goal => ({
  id: `goal-${id}`, title: `目标${id}`, description: '', type: 'okr', status: 'in_progress', priority: 'medium', parentId: null, level: 0,
  category: '', appType: 'personal', startDate: '', endDate: '', leaderId: 'boss', supporterIds: [], tags: [], keyResults: [],
  selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', progress: 0, discussionThreadId: null, summary: '',
  teamId: '__default__', createdAt: '', updatedAt: '', ...extra,
});
const project = (id: string, extra: Partial<Project> = {}): Project => ({
  id: `project-${id}`, title: `项目${id}`, description: '', goalId: null, parentId: null, status: 'todo', priority: 'medium', startDate: '', endDate: '',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', attachments: [], trackingRecords: [],
  repeatCycle: 'none', taskCount: 0, progress: 0, discussionThreadId: null, summary: '', teamId: '__default__', createdAt: '', updatedAt: '', ...extra,
});
const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id: `task-${id}`, title: `任务${id}`, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: null, reminderDate: null,
  completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  discussionThreadId: null, summary: '', teamId: '__default__', createdAt: '', updatedAt: '', ...extra,
});
const entry = (id: string): Knowledge => ({
  id, teamId: '__default__', title: `条目${id}`, content: '', tags: [], memberId: 'boss', relatedItems: [], createdAt: '', updatedAt: '',
});

function setState(currentUser: Member | null) {
  mocks.mockState = ensureAppStateDefaults({
    members: [ADMIN, MEMBER], currentUser, viewingMemberId: currentUser?.id ?? null,
    // mine：本人负责；joined：本人参与；others：别人的
    goals: [goal('mine', { leaderId: 'li' }), goal('joined', { supporterIds: ['li'] }), goal('others')],
    projects: [project('mine', { leaderId: 'li' }), project('others')],
    tasks: [task('mine', { leaderId: 'li' }), task('joined', { supporterIds: ['li'] }), task('others')],
    knowledge: [entry('k1'), entry('k2')],
  } as Partial<AppState> & { members: Member[] });
}

/** 打开「任务mine」的详情，点「添加关联」，返回关联事项下拉框 */
function openAddLink() {
  render(<DetailLinks itemId="task-mine" itemType="task" canEdit />);
  fireEvent.click(screen.getByRole('button', { name: '添加关联' }));
  return screen.getByText('选择...').closest('select') as HTMLSelectElement;
}
/** 选好关联的类型后，关联事项下拉框里的选项 */
function targetOptions(type: 'goal' | 'project' | 'task' | 'knowledge'): string[] {
  const target = openAddLink();
  fireEvent.change(target.previousElementSibling as HTMLSelectElement, { target: { value: type } });
  return Array.from(target.querySelectorAll('option')).map(o => o.textContent ?? '');
}

beforeEach(() => { localStorage.clear(); setMaster(true); setFeature('focus', true); });
afterEach(() => { cleanup(); localStorage.clear(); setFeature('focus', true); });

describe('添加关联：选择关联事项', () => {
  it('员工：只列本人负责或参与的目标、项目、任务，本条不列，别人的名称不出现', () => {
    setState(MEMBER);
    expect(targetOptions('goal')).toEqual(['选择...', '目标mine', '目标joined']);
    cleanup();
    expect(targetOptions('project')).toEqual(['选择...', '项目mine']);
    cleanup();
    expect(targetOptions('task')).toEqual(['选择...', '任务joined']);
  });

  it('知识条目不在这条规则里：照常全部列出', () => {
    setState(MEMBER);
    expect(targetOptions('knowledge')).toEqual(['选择...', '条目k1', '条目k2']);
  });

  it('管理员：列出全部', () => {
    setState(ADMIN);
    expect(targetOptions('goal')).toEqual(['选择...', '目标mine', '目标joined', '目标others']);
    cleanup();
    expect(targetOptions('project')).toEqual(['选择...', '项目mine', '项目others']);
    cleanup();
    expect(targetOptions('task')).toEqual(['选择...', '任务joined', '任务others']);
  });

  it('开关关闭时与原来相同：员工也列出全部', () => {
    setFeature('focus', false);
    setState(MEMBER);
    expect(targetOptions('goal')).toEqual(['选择...', '目标mine', '目标joined', '目标others']);
    cleanup();
    expect(targetOptions('task')).toEqual(['选择...', '任务joined', '任务others']);
  });
});
