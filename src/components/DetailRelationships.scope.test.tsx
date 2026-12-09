/**
 * 详情里的「归属关系」遵守可见范围：父目标、父项目、父任务、关联目标、所属项目这几个下拉框，
 * 非管理员只列本人负责或参与的目标、项目、任务；管理员和开关关闭时与原来相同。
 * 已经选中的那一项即使不在本人范围内，也照常显示（否则下拉框会显示成「无」，看起来像没有设置）。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { AppState, Goal, Member, Project, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';

const mocks = vi.hoisted(() => ({ mockState: {} as AppState, dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.mockState, dispatch: mocks.dispatch }) }));

import { DetailRelationships } from './DetailRelationships';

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

function setState(currentUser: Member | null) {
  mocks.mockState = ensureAppStateDefaults({
    members: [ADMIN, MEMBER], currentUser, viewingMemberId: currentUser?.id ?? null,
    // mine：本人负责；joined：本人参与；child：本条的下级；others：别人的
    goals: [goal('mine', { leaderId: 'li' }), goal('joined', { supporterIds: ['li'] }), goal('child', { parentId: 'goal-mine', leaderId: 'li' }), goal('others')],
    projects: [project('mine', { leaderId: 'li' }), project('joined', { supporterIds: ['li'] }), project('child', { parentId: 'project-mine', leaderId: 'li' }), project('others')],
    tasks: [task('mine', { leaderId: 'li' }), task('joined', { supporterIds: ['li'] }), task('child', { parentId: 'task-mine', leaderId: 'li' }), task('others')],
  } as Partial<AppState> & { members: Member[] });
}

const noop = () => {};
/** 打开一条任务的「归属关系」 */
function openTask(item: Task) {
  return render(<DetailRelationships itemType="task" itemId={item.id} goal={null} project={null} task={item} canEdit updateItem={noop} />);
}
/** 某个下拉框（按它上方的说明文字找）里的选项文字 */
function optionsOf(label: string): string[] {
  return Array.from(selectOf(label).querySelectorAll('option')).map(o => o.textContent ?? '');
}
function selectOf(label: string): HTMLSelectElement {
  return screen.getByText(label).parentElement?.querySelector('select') as HTMLSelectElement;
}

beforeEach(() => { localStorage.clear(); setMaster(true); setFeature('focus', true); });
afterEach(() => { cleanup(); localStorage.clear(); setFeature('focus', true); });

describe('归属关系：下拉框遵守可见范围', () => {
  it('员工打开自己的任务：只列本人负责或参与的任务、项目、目标；本条和下级不列', () => {
    setState(MEMBER);
    openTask(mocks.mockState.tasks[0]);
    expect(optionsOf('父任务')).toEqual(['无', '任务joined']);
    expect(optionsOf('所属项目')).toEqual(['无', '项目mine', '项目joined', '项目child']);
    expect(optionsOf('关联目标')).toEqual(['无', '目标mine', '目标joined', '目标child']);
    for (const name of ['任务others', '项目others', '目标others']) expect(screen.queryByText(name)).toBeNull();
  });

  it('已经选中的是别人的任务、项目、目标：选中项照常显示，其他人的仍不列出', () => {
    setState(MEMBER);
    openTask(task('mine', { leaderId: 'li', parentId: 'task-others', projectId: 'project-others', goalId: 'goal-others' }));
    expect(optionsOf('父任务')).toEqual(['无', '任务joined', '任务others']);
    expect(optionsOf('所属项目')).toEqual(['无', '项目mine', '项目joined', '项目child', '项目others']);
    expect(optionsOf('关联目标')).toEqual(['无', '目标mine', '目标joined', '目标child', '目标others']);
    expect(selectOf('父任务').value).toBe('task-others');
    expect(selectOf('父任务').selectedOptions[0]?.textContent).toBe('任务others');
    expect(selectOf('所属项目').value).toBe('project-others');
    expect(selectOf('关联目标').value).toBe('goal-others');
  });

  it('管理员：列出全部（本条和下级除外）', () => {
    setState(ADMIN);
    openTask(mocks.mockState.tasks[0]);
    expect(optionsOf('父任务')).toEqual(['无', '任务joined', '任务others']);
    expect(optionsOf('所属项目')).toEqual(['无', '项目mine', '项目joined', '项目child', '项目others']);
    expect(optionsOf('关联目标')).toEqual(['无', '目标mine', '目标joined', '目标child', '目标others']);
  });

  it('开关关闭时与原来相同：员工也列出全部', () => {
    setFeature('focus', false);
    setState(MEMBER);
    openTask(mocks.mockState.tasks[0]);
    expect(optionsOf('父任务')).toEqual(['无', '任务joined', '任务others']);
    expect(optionsOf('所属项目')).toEqual(['无', '项目mine', '项目joined', '项目child', '项目others']);
    expect(optionsOf('关联目标')).toEqual(['无', '目标mine', '目标joined', '目标child', '目标others']);
  });

  it('目标的父目标、项目的父项目和关联目标：同样按可见范围过滤', () => {
    setState(MEMBER);
    const first = render(<DetailRelationships itemType="goal" itemId="goal-mine" goal={mocks.mockState.goals[0]} project={null} task={null} canEdit updateItem={noop} />);
    expect(optionsOf('父目标')).toEqual(['无', '目标joined']);
    first.unmount();
    render(<DetailRelationships itemType="project" itemId="project-mine" goal={null} project={mocks.mockState.projects[0]} task={null} canEdit updateItem={noop} />);
    expect(optionsOf('父项目')).toEqual(['无', '项目joined']);
    expect(optionsOf('关联目标')).toEqual(['无', '目标mine', '目标joined', '目标child']);
  });

  it('项目已经关联了别人的目标：员工照常看到这个目标被选中', () => {
    setState(MEMBER);
    render(<DetailRelationships itemType="project" itemId="project-mine" goal={null} project={project('mine', { leaderId: 'li', goalId: 'goal-others' })} task={null} canEdit updateItem={noop} />);
    expect(optionsOf('关联目标')).toEqual(['无', '目标mine', '目标joined', '目标child', '目标others']);
    expect(selectOf('关联目标').value).toBe('goal-others');
  });
});
