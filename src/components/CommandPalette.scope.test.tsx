/**
 * 命令面板的搜索结果遵守可见范围：
 * 非管理员只搜到本人负责或参与的任务；管理员和开关关闭时与原来相同。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AppState, Member, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';

const mocks = vi.hoisted(() => ({ mockState: {} as AppState }));
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mocks.mockState, dispatch: vi.fn() }),
}));

import { CommandPalette } from './CommandPalette';

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const MEMBER: Member = { ...ADMIN, id: 'li', name: '李聪', avatar: '李', role: 'member' };

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `任务${id}`, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: null, reminderDate: null,
  completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  discussionThreadId: null, summary: '', teamId: '__default__', createdAt: '', updatedAt: '', ...extra,
});

const TASKS: Task[] = [
  task('mine', { leaderId: 'li' }),
  task('joined', { supporterIds: ['li'] }),
  task('others'),
  task('removed', { leaderId: 'li', deletedAt: '2026-12-01T00:00:00.000Z' }),
];
const IDS = ['mine', 'joined', 'others', 'removed'];

function setState(currentUser: Member | null) {
  mocks.mockState = ensureAppStateDefaults({
    members: [ADMIN, MEMBER], currentUser, viewingMemberId: currentUser?.id ?? null, tasks: TASKS,
  } as Partial<AppState> & { members: Member[] });
}

const palette = () => <CommandPalette open onClose={() => {}} />;
const search = (text: string) => fireEvent.change(screen.getByPlaceholderText(/搜索任务\/笔记\/成员|输入命令/), { target: { value: text } });
/** 搜索「任务」后，结果区里出现了哪些任务 */
const shownTasks = () => IDS.filter(id => screen.queryByText(`任务${id}`));

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  localStorage.clear();
  setMaster(true);
  setFeature('focus', true);
});
afterEach(() => { cleanup(); localStorage.clear(); setFeature('focus', true); });

describe('命令面板：搜索任务时的可见范围', () => {
  it('非管理员只搜到本人负责或参与的任务，搜不到别人的', () => {
    setState(MEMBER);
    render(palette());
    search('任务');
    expect(shownTasks()).toEqual(['mine', 'joined']);
  });

  it('管理员能搜到所有人的任务', () => {
    setState(ADMIN);
    render(palette());
    search('任务');
    expect(shownTasks()).toEqual(['mine', 'joined', 'others']);
  });

  it('开关关闭时与原来相同：非管理员也能搜到别人的任务', () => {
    setFeature('focus', false);
    setState(MEMBER);
    render(palette());
    search('任务');
    expect(shownTasks()).toEqual(['mine', 'joined', 'others']);
  });

  it('正在使用时切换到管理员的账号，搜索结果立即跟着变化', () => {
    setState(MEMBER);
    const view = render(palette());
    search('任务');
    expect(shownTasks()).toEqual(['mine', 'joined']);
    act(() => { setState(ADMIN); view.rerender(palette()); });
    expect(shownTasks()).toEqual(['mine', 'joined', 'others']);
  });

  it('已删除的任务不出现在搜索结果里', () => {
    setState(ADMIN);
    render(palette());
    search('任务');
    expect(screen.queryByText('任务removed')).toBeNull();
  });
});
