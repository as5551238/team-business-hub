/**
 * 手机端壳层在「四象限新样式与手机端四象限首页」「手机端快捷操作与任务数量」打开时的变化：
 * 打开后直接进入「任务」；底部中间的「＋」移到右下角成为悬浮的新建按钮，底部是四个入口；
 * 「任务」上的数字是今天到期和已逾期的待办任务数量。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppState, Member, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { setBatchModeActive } from '@/lib/mobileUiState';

Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

let mockState: AppState;
const mocks = vi.hoisted(() => ({ dispatch: vi.fn(), quick: vi.fn() }));
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mocks.dispatch }),
}));
vi.mock('@/components/QuickCreateModal', () => ({
  QuickCreateModal: ({ open, initialType }: { open: boolean; initialType?: string }) => (open ? <div data-testid="quick-create" data-type={initialType} /> : null),
}));

import { MobileShell } from './MobileShell';

const MEMBER: Member = {
  id: 'li', name: '李聪', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '李',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const task = (id: string, extra: Partial<Task>): Task => ({
  id, title: id, description: '', status: 'todo', priority: 'medium', leaderId: 'li', supporterIds: [],
  startDate: null, completedAt: null, subtasks: [], tags: [], category: '', blockedBy: [], sprintId: null,
  summary: '', teamId: '__default__', discussionThreadId: null, ...extra,
} as Task);

beforeEach(() => {
  vi.useFakeTimers();
  mocks.dispatch.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  setMaster(true);
  setFeature('qHome', true);
  setFeature('mGest', true);
  setBatchModeActive(false);
  mockState = ensureAppStateDefaults({
    members: [MEMBER], currentUser: MEMBER, viewingMemberId: 'li', currentTeamId: '__default__',
    tasks: [task('a', { dueDate: new Date().toLocaleDateString('sv-SE') }), task('b', { dueDate: null }), task('c', { dueDate: null })],
  } as AppState);
});
afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); setBatchModeActive(false); vi.useRealTimers(); });

describe('手机端壳层：默认进入任务', () => {
  it('两个开关都打开时，打开应用后直接进入「任务」；每次打开只跳转一次', () => {
    const onPageChange = vi.fn();
    sessionStorage.setItem('tbh-mobile-landing-done', '1');
    render(<MobileShell currentPage="dashboard" onPageChange={onPageChange}>内容</MobileShell>);
    expect(onPageChange).not.toHaveBeenCalled();
    cleanup();
    sessionStorage.clear();
    render(<MobileShell currentPage="dashboard" onPageChange={onPageChange}>内容</MobileShell>);
    expect(onPageChange).toHaveBeenCalledWith('tasks');
    expect(onPageChange).toHaveBeenCalledTimes(1);
  });

  it('「四象限新样式与手机端四象限首页」关闭时，打开后停在「今日」，与原来一致', () => {
    setFeature('qHome', false);
    const onPageChange = vi.fn();
    render(<MobileShell currentPage="dashboard" onPageChange={onPageChange}>内容</MobileShell>);
    expect(onPageChange).not.toHaveBeenCalled();
  });
});

describe('手机端壳层：悬浮的新建按钮与四个入口', () => {
  it('底部是今日、任务、助手、我的四个入口，没有中间的「＋」；右下角有悬浮的新建按钮', () => {
    render(<MobileShell currentPage="tasks" onPageChange={vi.fn()}>任务页</MobileShell>);
    const nav = screen.getByRole('navigation', { name: '主导航' });
    const labels = Array.from(nav.querySelectorAll('button')).map(b => b.getAttribute('aria-label') || b.textContent);
    expect(labels).toEqual(['今日', '任务', '助手', '我的']);
    expect(screen.getByTestId('mobile-fab')).toBeTruthy();
    // 「任务」上的数字：今天到期和已逾期的待办任务数量（没有截止日期的不算）
    expect(screen.getByTestId('tab-badge-tasks').textContent).toBe('1');
  });

  it('点悬浮按钮先选择新建类型；长按直接新建任务', () => {
    render(<MobileShell currentPage="tasks" onPageChange={vi.fn()}>任务页</MobileShell>);
    const fab = screen.getByTestId('mobile-fab');
    fireEvent.click(fab);
    const chooser = screen.getByTestId('mobile-fab-chooser');
    for (const name of ['新建任务', '新建目标', '新建项目', '新建笔记']) expect(within(chooser).getByText(name)).toBeTruthy();
    fireEvent.click(within(chooser).getByText('新建项目'));
    expect(screen.queryByTestId('mobile-fab-chooser')).toBeNull();
    expect(screen.getByTestId('quick-create').getAttribute('data-type')).toBe('project');
  });

  it('列表处在批量模式时，悬浮按钮暂时隐藏', () => {
    render(<MobileShell currentPage="tasks" onPageChange={vi.fn()}>任务页</MobileShell>);
    expect(screen.getByTestId('mobile-fab')).toBeTruthy();
    act_setBatch(true);
    expect(screen.queryByTestId('mobile-fab')).toBeNull();
    act_setBatch(false);
    expect(screen.getByTestId('mobile-fab')).toBeTruthy();
  });

  it('「手机端快捷操作与任务数量」关闭时，底部回到五个触控位（中间是「＋」），没有悬浮按钮；数字恢复为逾期提醒的数量', () => {
    setFeature('mGest', false);
    render(<MobileShell currentPage="tasks" onPageChange={vi.fn()}>任务页</MobileShell>);
    const nav = screen.getByRole('navigation', { name: '主导航' });
    const labels = Array.from(nav.querySelectorAll('button')).map(b => b.getAttribute('aria-label') || b.textContent);
    expect(labels).toEqual(['今日', '任务', '快速创建', '助手', '我的']);
    expect(screen.queryByTestId('mobile-fab')).toBeNull();
    // 开关关闭时数字是未处理的逾期提醒数量；这里的数据没有产生逾期提醒，所以不显示角标
    expect(screen.queryByTestId('tab-badge-tasks')).toBeNull();
  });

  it('长按悬浮按钮直接新建任务', () => {
    render(<MobileShell currentPage='tasks' onPageChange={vi.fn()}>任务页</MobileShell>);
    const fab = screen.getByTestId('mobile-fab');
    fireEvent.pointerDown(fab, { pointerType: 'touch', clientX: 10, clientY: 10 });
    act(() => { vi.advanceTimersByTime(600); });
    fireEvent.pointerUp(fab, { pointerType: 'touch', clientX: 10, clientY: 10 });
    expect(screen.queryByTestId('mobile-fab-chooser')).toBeNull();
    expect(screen.getByTestId('quick-create').getAttribute('data-type')).toBe('task');
  });
});

function act_setBatch(active: boolean) { act(() => setBatchModeActive(active)); }
