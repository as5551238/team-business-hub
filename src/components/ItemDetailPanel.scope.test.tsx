/**
 * 详情面板遵守可见范围：非管理员打开与自己无关的目标、项目、任务时，只看到一句说明，不显示内容；
 * 管理员和开关关闭时与原来相同。
 * 任务、目标、项目页和工作台打开详情用的都是这个面板，所以在面板这里统一拦截。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppState, Goal, Member, Project, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';

const mocks = vi.hoisted(() => ({ mockState: {} as AppState, dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.mockState, dispatch: mocks.dispatch }) }));
// AI 对话区只在用户发送消息时才调用 AI 服务，这里替换成空实现
vi.mock('./AiChatPanel', () => ({ AiChatPanel: () => null }));

import { ItemDetailPanel } from './ItemDetailPanel';

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const MEMBER: Member = { ...ADMIN, id: 'li', name: '李聪', avatar: '李', role: 'member' };

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `任务${id}`, description: '任务里的内容', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: null, reminderDate: null,
  completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  discussionThreadId: null, summary: '', teamId: '__default__', createdAt: '', updatedAt: '', ...extra,
});

const goal = (id: string): Goal => ({
  id, title: `目标${id}`, description: '', type: 'okr', status: 'in_progress', priority: 'medium', parentId: null, level: 0,
  category: '', appType: 'personal', startDate: '', endDate: '', leaderId: 'boss', supporterIds: [], tags: [], keyResults: [],
  selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', progress: 0, discussionThreadId: null, summary: '',
  teamId: '__default__', createdAt: '', updatedAt: '',
});

const project = (id: string): Project => ({
  id, title: `项目${id}`, description: '', goalId: null, parentId: null, status: 'todo', priority: 'medium', startDate: '', endDate: '',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', attachments: [], trackingRecords: [],
  repeatCycle: 'none', taskCount: 0, progress: 0, discussionThreadId: null, summary: '', teamId: '__default__', createdAt: '', updatedAt: '',
});

function setState(currentUser: Member | null) {
  mocks.mockState = ensureAppStateDefaults({
    members: [ADMIN, MEMBER], currentUser, viewingMemberId: currentUser?.id ?? null,
    tasks: [task('others'), task('mine', { leaderId: 'li' }), task('joined', { supporterIds: ['li'] })],
    goals: [goal('others')], projects: [project('others')],
  } as Partial<AppState> & { members: Member[] });
}

type Kind = 'goal' | 'project' | 'task';
const open = (itemType: Kind, itemId: string) => render(<ItemDetailPanel isOpen onClose={() => {}} itemType={itemType} itemId={itemId} />);
const panel = () => screen.getByRole('dialog', { name: '详情面板' });

beforeEach(() => { localStorage.clear(); setMaster(true); setFeature('focus', true); });
afterEach(() => { cleanup(); localStorage.clear(); setFeature('focus', true); });

describe('详情面板：打开与自己无关的事项', () => {
  it('非管理员打开别人的任务：只显示一句说明，不显示任务的内容', () => {
    setState(MEMBER);
    open('task', 'others');
    const notice = within(panel()).getByRole('status');
    expect(notice.textContent).toBe('这条任务与你不相关，无法查看');
    expect(screen.queryByText('任务others')).toBeNull();
    expect(screen.queryByText('任务里的内容')).toBeNull();
  });

  it('本人负责的、本人参与的任务照常显示', () => {
    setState(MEMBER);
    const view = open('task', 'mine');
    expect(screen.getByRole('heading', { name: '任务mine' })).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    view.unmount();
    open('task', 'joined');
    expect(screen.getByRole('heading', { name: '任务joined' })).toBeTruthy();
  });

  it('管理员打开任何人的任务都照常显示', () => {
    setState(ADMIN);
    open('task', 'others');
    expect(screen.getByRole('heading', { name: '任务others' })).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('开关关闭时与原来相同：非管理员也能打开别人的任务', () => {
    setFeature('focus', false);
    setState(MEMBER);
    open('task', 'others');
    expect(screen.getByRole('heading', { name: '任务others' })).toBeTruthy();
  });

  it('目标、项目、任务各用对应的说明，并且不显示名称', () => {
    setState(MEMBER);
    const first = open('goal', 'others');
    expect(within(panel()).getByRole('status').textContent).toBe('这条目标与你不相关，无法查看');
    expect(screen.queryByText('目标others')).toBeNull();
    first.unmount();
    open('project', 'others');
    expect(within(panel()).getByRole('status').textContent).toBe('这个项目与你不相关，无法查看');
    expect(screen.queryByText('项目others')).toBeNull();
  });

  it('点「关闭面板」可以关掉这条说明', () => {
    setState(MEMBER);
    const onClose = vi.fn();
    render(<ItemDetailPanel isOpen onClose={onClose} itemType="task" itemId="others" />);
    fireEvent.click(within(panel()).getByRole('button', { name: '关闭面板' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('事项确实不存在时，仍然提示「该事项已被删除」', () => {
    setState(MEMBER);
    open('task', 'missing');
    expect(within(panel()).getByText('该事项已被删除')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
