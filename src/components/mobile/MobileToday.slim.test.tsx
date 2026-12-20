/**
 * 手机宽度下的「今日」页减负（2026-12-19）
 * - 开场问候、外部信息、贴合度、做成的事、我的隐私这些次要卡片默认不显示
 * - 「我的业务优先级」和今天要做的事排在最前面
 * - 点右上角的「更多面板」展开次要卡片，再点收起；展开 / 收起的状态与其他页面共用
 * - 电脑宽度下与原来一样：所有卡片直接显示，没有「更多面板」按钮
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppState, Member, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { setChromeCollapsed } from '@/lib/mobileUiState';

// jsdom 没有 matchMedia：「是否手机宽度」和主题的检测会用到，这里替换成空实现
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

let mockState: AppState;
const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mocks.dispatch }),
}));

import { MobileToday } from './MobileToday';
import { setPersonalDataOwner } from '@/lib/assistant/personal';

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};

const iso = (offsetDays: number) => {
  const d = new Date(); d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `任务${id}`, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: iso(3), reminderDate: null,
  completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  discussionThreadId: null, summary: '', teamId: '__default__', createdAt: iso(-20), updatedAt: iso(-1), ...extra,
});

/** 把窗口宽度设成手机（390 像素）或电脑（1024 像素） */
function setWidth(width: number) { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width }); }

beforeEach(() => {
  localStorage.clear();
  setWidth(390);
  setMaster(true);
  for (const key of ['greet', 'prio', 'ext', 'align', 'succ', 'rhythm'] as const) setFeature(key, true);
  setChromeCollapsed(true);
  setPersonalDataOwner('boss');
  mockState = ensureAppStateDefaults({
    members: [ADMIN], currentUser: ADMIN, viewingMemberId: null,
    tasks: [task('逾期任务', { dueDate: iso(-2) }), task('今日任务', { dueDate: iso(0) })],
  } as AppState);
});
afterEach(() => { cleanup(); localStorage.clear(); setWidth(1024); setChromeCollapsed(true); });

describe('手机宽度下的「今日」页', () => {
  it('默认只显示「我的业务优先级」和今天要做的事，次要卡片不显示', () => {
    render(<MobileToday onOpenDetail={vi.fn()} />);
    // 主要信息在最前面：问候与完成情况、业务优先级、逾期
    expect(screen.getByRole('region', { name: '今日概览' })).toBeTruthy();
    const panels = screen.getByTestId('assistant-today-panels');
    expect(panels.textContent).toContain('我的业务优先级');
    expect(panels.textContent).not.toContain('我的工作与团队主业务的贴合度');
    expect(screen.getByRole('region', { name: '逾期' }).textContent).toContain('逾期任务');
    // 次要卡片默认不显示
    expect(screen.queryByTestId('greeting-card')).toBeNull();
    expect(screen.queryByTestId('my-privacy-card')).toBeNull();
    const more = screen.getByTestId('today-more-panels');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(more.textContent).toContain('更多面板');
  });

  it('点「更多面板」展开次要卡片，再点收起', () => {
    render(<MobileToday onOpenDetail={vi.fn()} />);
    fireEvent.click(screen.getByTestId('today-more-panels'));
    expect(screen.getByTestId('greeting-card')).toBeTruthy();
    expect(screen.getByTestId('assistant-today-panels').textContent).toContain('我的工作与团队主业务的贴合度');
    const more = screen.getByTestId('today-more-panels');
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(more.textContent).toContain('收起面板');
    // 今天要做的事仍然在
    expect(screen.getByRole('region', { name: '逾期' }).textContent).toContain('逾期任务');
    fireEvent.click(more);
    expect(screen.queryByTestId('greeting-card')).toBeNull();
    expect(screen.queryByText('我的工作与团队主业务的贴合度')).toBeNull();
  });

  it('在其他页面展开过工具栏时，这里也直接显示全部卡片（展开 / 收起的状态共用）', () => {
    act(() => { setChromeCollapsed(false); });
    render(<MobileToday onOpenDetail={vi.fn()} />);
    expect(screen.getByTestId('greeting-card')).toBeTruthy();
    expect(screen.getByTestId('assistant-today-panels').textContent).toContain('我的工作与团队主业务的贴合度');
  });

  it('次要卡片的开关都关着时，不显示「更多面板」按钮', () => {
    for (const key of ['greet', 'prio', 'ext', 'align', 'succ', 'biz', 'rhythm'] as const) setFeature(key, false);
    render(<MobileToday onOpenDetail={vi.fn()} />);
    expect(screen.queryByTestId('today-more-panels')).toBeNull();
    expect(screen.getByRole('region', { name: '今日概览' }).textContent).toContain('张明');
  });

  it('条目上的文字不小于 12 像素', () => {
    render(<MobileToday onOpenDetail={vi.fn()} />);
    const overdue = screen.getByRole('region', { name: '逾期' });
    const sub = within(overdue).getByText(/逾期 \d+-\d+/);
    expect(sub.className).toContain('text-xs');
  });
});

describe('电脑宽度下的「今日」页与原来一样', () => {
  it('所有卡片直接显示，没有「更多面板」按钮', () => {
    setWidth(1024);
    render(<MobileToday onOpenDetail={vi.fn()} />);
    expect(screen.queryByTestId('today-more-panels')).toBeNull();
    expect(screen.getByTestId('greeting-card')).toBeTruthy();
    expect(screen.getByTestId('assistant-today-panels').textContent).toContain('我的工作与团队主业务的贴合度');
    expect(screen.getByRole('region', { name: '逾期' }).textContent).toContain('逾期任务');
  });
});
