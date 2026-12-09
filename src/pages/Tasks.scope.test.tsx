/**
 * 任务中心：通过事件（tbh-open-detail，例如通知、别人发来的链接）打开一条与自己无关的任务时，
 * 非管理员只看到一句说明，看不到任务的内容；管理员照常打开。
 * 任务页本身不另写判断：任务、目标、项目页和工作台打开详情用的都是同一个详情面板，拦截在面板里（见 ItemDetailPanel.scope.test.tsx）。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import type { AppState, Member, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';

// jsdom 没有 matchMedia：任务页判断手机宽度时会用到，这里替换成空实现
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

const mocks = vi.hoisted(() => ({ mockState: {} as AppState, dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.mockState, dispatch: mocks.dispatch }) }));
// 在线协作需要网络通道，这里替换成空实现；AI 对话区只在用户发送消息时才调用 AI 服务
vi.mock('@/lib/collab', () => ({ useCollabPresence: () => ({ onlineUsers: [] }), useCollabBroadcast: () => ({ broadcastOp: () => {} }) }));
vi.mock('@/components/AiChatPanel', () => ({ AiChatPanel: () => null }));

import Tasks from './Tasks';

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

function setState(currentUser: Member | null) {
  mocks.mockState = ensureAppStateDefaults({
    members: [ADMIN, MEMBER], currentUser, viewingMemberId: currentUser?.id ?? null,
    tasks: [task('others'), task('mine', { leaderId: 'li' })],
  } as Partial<AppState> & { members: Member[] });
}

/** 别处请求在当前页面打开某条任务的详情（通知、链接等都走这个事件） */
function requestOpen(itemId: string) {
  act(() => { window.dispatchEvent(new CustomEvent('tbh-open-detail', { detail: { itemId, itemType: 'task' } })); });
}

const detailPanel = () => screen.getByRole('dialog', { name: '详情面板' });

beforeEach(() => { localStorage.clear(); setMaster(true); setFeature('focus', true); });
afterEach(() => { cleanup(); localStorage.clear(); setFeature('focus', true); });

describe('任务中心：通过事件打开任务详情', () => {
  it('非管理员打开一条与自己无关的任务：只显示一句说明，不显示任务的内容', () => {
    setState(MEMBER);
    render(<Tasks />);
    expect(screen.getByText('任务mine')).toBeTruthy();
    requestOpen('others');
    expect(within(detailPanel()).getByRole('status').textContent).toBe('这条任务与你不相关，无法查看');
    expect(within(detailPanel()).queryByRole('heading', { name: '任务others' })).toBeNull();
  });

  it('打开本人负责的任务：照常显示详情', () => {
    setState(MEMBER);
    render(<Tasks />);
    requestOpen('mine');
    expect(within(detailPanel()).getByRole('heading', { name: '任务mine' })).toBeTruthy();
  });

  it('管理员打开任何人的任务：照常显示详情', () => {
    setState(ADMIN);
    render(<Tasks />);
    requestOpen('others');
    expect(within(detailPanel()).getByRole('heading', { name: '任务others' })).toBeTruthy();
  });

  it('开关关闭时与原来相同：非管理员也能打开别人的任务', () => {
    setFeature('focus', false);
    setState(MEMBER);
    render(<Tasks />);
    requestOpen('others');
    expect(within(detailPanel()).getByRole('heading', { name: '任务others' })).toBeTruthy();
  });
});
