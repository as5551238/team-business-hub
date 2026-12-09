/**
 * 知识库的条目页遵守可见范围：图谱、「关联」下拉框、关联事项的名称里，
 * 非管理员只看得到本人范围内的目标、项目、任务；管理员和开关关闭时与原来相同。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AppState, Goal, Knowledge, Member, Project, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';

const mocks = vi.hoisted(() => ({ mockState: {} as AppState, dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.mockState, dispatch: mocks.dispatch }) }));
// 这两个子模块各有单独的测试，这里只需要条目页
vi.mock('@/pages/knowledge/NotesPane', () => ({ NotesPane: () => null }));
vi.mock('@/components/assistant/AssistantPanels', () => ({ ExternalBar: () => null, ReportsAssistantCards: () => null }));

import KnowledgePage from './Knowledge';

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
const entry = (id: string, extra: Partial<Knowledge> = {}): Knowledge => ({
  id, teamId: '__default__', title: `条目${id}`, content: '', tags: [], memberId: 'boss', relatedItems: [], createdAt: '', updatedAt: '', ...extra,
});

const DELETED_AT = '2026-12-01T00:00:00.000Z';

function setState(currentUser: Member | null) {
  mocks.mockState = ensureAppStateDefaults({
    members: [ADMIN, MEMBER], currentUser, viewingMemberId: currentUser?.id ?? null,
    goals: [goal('mine', { leaderId: 'li' }), goal('joined', { supporterIds: ['li'] }), goal('others'), goal('deleted', { deletedAt: DELETED_AT })],
    projects: [project('mine', { leaderId: 'li' }), project('others')],
    tasks: [task('mine', { leaderId: 'li' }), task('others')],
    // 一条团队里所有人都能看到的条目，是别人创建的，关联着别人的目标和任务
    knowledge: [entry('team', { relatedItems: [{ itemId: 'goal-others', itemType: 'goal' }, { itemId: 'task-others', itemType: 'task' }] })],
  } as Partial<AppState> & { members: Member[] });
}

/** 打开「条目」并切到图谱，返回图谱上所有节点的名称 */
async function openGraph(): Promise<string[]> {
  render(<KnowledgePage />);
  fireEvent.click(screen.getByRole('button', { name: '条目' }));
  fireEvent.click(screen.getByRole('button', { name: /图谱/ }));
  await waitFor(() => expect(document.querySelector('svg text')).toBeTruthy());
  return Array.from(document.querySelectorAll('svg text')).map(t => t.textContent ?? '');
}

/** 打开「新建条目」，返回「关联」下拉框里的选项 */
function relateOptions(label: string): string[] {
  fireEvent.click(screen.getByText('新建条目'));
  const select = screen.getByText(label).closest('select');
  return Array.from(select?.querySelectorAll('option') ?? []).map(o => o.textContent ?? '');
}

beforeEach(() => {
  localStorage.clear();
  setMaster(true);
  setFeature('focus', true);
});
afterEach(() => { cleanup(); localStorage.clear(); setFeature('focus', true); });

describe('知识库条目页：图谱', () => {
  it('非管理员的图谱里只有本人范围内的目标、项目、任务，没有别人的名称', async () => {
    setState(MEMBER);
    const labels = await openGraph();
    expect(labels).toEqual(expect.arrayContaining(['目标mine', '目标joined', '项目mine', '任务mine', '条目team']));
    for (const name of ['目标others', '项目others', '任务others']) expect(labels).not.toContain(name);
  });

  it('管理员和开关关闭时：别人的目标和项目、任务照常出现在图谱里', async () => {
    setState(ADMIN);
    expect(await openGraph()).toEqual(expect.arrayContaining(['目标others', '项目others', '任务others']));
    cleanup();
    setFeature('focus', false);
    setState(MEMBER);
    expect(await openGraph()).toEqual(expect.arrayContaining(['目标others', '项目others', '任务others']));
  });

  it('已删除的目标不再出现在图谱里', async () => {
    setState(ADMIN);
    expect(await openGraph()).not.toContain('目标deleted');
  });
});

describe('知识库条目页：关联事项', () => {
  it('非管理员的「关联」下拉框里只有本人范围内的目标、项目、任务', () => {
    setState(MEMBER);
    render(<KnowledgePage />);
    fireEvent.click(screen.getByRole('button', { name: '条目' }));
    expect(relateOptions('+ 关联目标')).toEqual(['+ 关联目标', '目标mine', '目标joined']);
    expect(relateOptions('+ 关联项目')).toEqual(['+ 关联项目', '项目mine']);
    expect(relateOptions('+ 关联任务')).toEqual(['+ 关联任务', '任务mine']);
  });

  it('非管理员看别人的条目时，关联的事项只说明与本人无关，不显示名称', () => {
    setState(MEMBER);
    render(<KnowledgePage />);
    fireEvent.click(screen.getByRole('button', { name: '条目' }));
    expect(screen.getByText('（与你不相关的目标）')).toBeTruthy();
    expect(screen.getByText('（与你不相关的任务）')).toBeTruthy();
    expect(screen.queryByText('目标others')).toBeNull();
    expect(screen.queryByText('任务others')).toBeNull();
  });

  it('管理员看同一条目时，照常显示关联事项的名称', () => {
    setState(ADMIN);
    render(<KnowledgePage />);
    fireEvent.click(screen.getByRole('button', { name: '条目' }));
    expect(screen.getByText('目标others')).toBeTruthy();
    expect(screen.getByText('任务others')).toBeTruthy();
    expect(screen.queryByText('（与你不相关的目标）')).toBeNull();
  });
});
