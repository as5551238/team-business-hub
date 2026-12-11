/**
 * 新布局（试用）工作台：谁能看到哪些标签
 *
 * 与现有布局用同一套权限规则（lib/assistant/scope.ts）：
 * - 「业务现况」「风险智能」「团队」只有管理员能用；员工和经理的标签栏里没有它们，也不显示它们的内容
 * - 请求打开自己不能使用的标签时（打开页面前保存的请求，或页面打开后收到的事件），显示「我的今日」
 * - 「个人聚焦与可见范围」开关关闭时，所有人都能看到全部标签（与原来一致）
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AppState, Member, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { requestDashboardTab } from '@/lib/dashboardTab';

const mockDispatch = vi.fn();
let mockState: AppState;
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mockDispatch }),
}));
// 应用原有的详情面板很重，本测试不打开详情，换成空实现
vi.mock('@/components/ItemDetailPanel', () => ({ ItemDetailPanel: () => null }));

import DemoTodayPage from './DemoTodayPage';

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const MANAGER: Member = { ...ADMIN, id: 'wang', name: '王芳', avatar: '王', role: 'manager' };
const MEMBER: Member = { ...ADMIN, id: 'zhou', name: '周宁', avatar: '周', role: 'member' };
const AT = '2026-12-01T00:00:00.000Z';

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `任务${id}`, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: '2026-12-18', reminderDate: null,
  completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  discussionThreadId: null, summary: '', teamId: '__default__', createdAt: AT, updatedAt: AT, ...extra,
});
const TASKS: Task[] = [task('overdue', { dueDate: '2026-12-01' }), task('tomorrow', { dueDate: '2026-12-12' })];

/** 以某个人的身份打开工作台。管理员默认处在团队整体视图；其他角色只看本人 */
function setState(user: Member) {
  mockState = ensureAppStateDefaults({
    members: [ADMIN, MANAGER, MEMBER], tasks: TASKS, currentUser: user,
    viewingMemberId: user.role === 'admin' ? null : user.id, currentTeamId: '__default__',
  } as Partial<AppState> & { members: Member[] });
}

const renderPage = () => render(<DemoTodayPage />);

/** 标签栏里的标签，按从左到右的顺序 */
function tabLabels(): string[] {
  const bar = screen.getByText('我的今日 · 主要部分').parentElement as HTMLElement;
  return Array.from(bar.querySelectorAll('button')).map(button => button.textContent ?? '');
}

/** 页面显示的是「我的今日」：有它的内容，没有「业务现况」「风险智能」「团队」的内容 */
function expectMyToday() {
  expect(screen.getByTestId('week-and-beyond-card')).toBeTruthy();
  expect(screen.queryByRole('heading', { name: '业务现况' })).toBeNull();
  expect(screen.queryByRole('heading', { name: '风险智能' })).toBeNull();
  expect(screen.queryByText('团队负载')).toBeNull();
}

beforeEach(() => {
  mockDispatch.mockReset();
  localStorage.clear();
  // 「记一条」等入口会留下一个「打开工作台某个标签」的请求，每项测试从干净的状态开始
  sessionStorage.clear();
  setMaster(true);
  setFeature('focus', true);
  setState(MEMBER);
});
afterEach(() => { cleanup(); sessionStorage.clear(); setFeature('focus', true); });

describe('新布局（试用）工作台：谁能看到哪些标签', () => {
  it('管理员：标签栏里有「业务现况」「风险智能」「团队」，点开能看到内容', () => {
    setState(ADMIN);
    renderPage();
    expect(tabLabels()).toEqual(['我的今日 · 主要部分', '业务现况', '风险智能', '甘特图', '团队']);
    fireEvent.click(screen.getByRole('button', { name: '业务现况' }));
    expect(screen.getByRole('heading', { name: '业务现况' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '团队' }));
    expect(screen.getByText('团队负载')).toBeTruthy();
  });

  it.each([
    ['经理', MANAGER],
    ['员工', MEMBER],
  ] as const)('%s：标签栏里没有「业务现况」「风险智能」「团队」，也不显示它们的内容', (_role, user) => {
    setState(user);
    renderPage();
    expect(tabLabels()).toEqual(['我的今日 · 主要部分', '甘特图']);
    expectMyToday();
  });

  it.each(['business', 'riskAI', 'team'])('员工：打开页面前保存的请求是「%s」时，显示「我的今日」', requested => {
    setState(MEMBER);
    requestDashboardTab(requested);
    renderPage();
    expectMyToday();
    // 请求已被取出，不会留到下一次打开工作台
    expect(sessionStorage.getItem('tbh-dashboard-tab-request')).toBeNull();
  });

  it.each(['business', 'riskAI', 'team'])('员工：页面打开后收到打开「%s」的事件，仍然显示「我的今日」', requested => {
    setState(MEMBER);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '甘特图' }));
    expect(screen.queryByTestId('week-and-beyond-card')).toBeNull();
    act(() => { requestDashboardTab(requested); });
    expectMyToday();
  });

  it('员工：正停在「甘特图」时请求打开的标签仍是「甘特图」，不受影响', () => {
    setState(MEMBER);
    renderPage();
    act(() => { requestDashboardTab('gantt'); });
    expect(screen.getByRole('heading', { name: '甘特图' })).toBeTruthy();
    expect(screen.queryByTestId('week-and-beyond-card')).toBeNull();
  });

  it('管理员：请求打开「业务现况」「风险智能」「团队」时，照常打开', () => {
    setState(ADMIN);
    for (const [requested, heading] of [['business', '业务现况'], ['riskAI', '风险智能']] as const) {
      act(() => { requestDashboardTab(requested); });
      renderPage();
      expect(screen.getByRole('heading', { name: heading })).toBeTruthy();
      cleanup();
    }
    act(() => { requestDashboardTab('team'); });
    renderPage();
    expect(screen.getByText('团队负载')).toBeTruthy();
  });
});

describe('新布局（试用）工作台：当前用户不能使用所停在的标签时', () => {
  it('管理员停在「业务现况」时切换成员工：改为显示「我的今日」，标签栏里也不再有它', () => {
    setState(ADMIN);
    const view = renderPage();
    fireEvent.click(screen.getByRole('button', { name: '业务现况' }));
    expect(screen.getByRole('heading', { name: '业务现况' })).toBeTruthy();

    setState(MEMBER);
    view.rerender(<DemoTodayPage />);
    expectMyToday();
    expect(tabLabels()).toEqual(['我的今日 · 主要部分', '甘特图']);
  });

  it('「个人聚焦与可见范围」开关关闭时，员工也能看到全部标签，请求打开「业务现况」时照常打开', () => {
    setFeature('focus', false);
    setState(MEMBER);
    renderPage();
    expect(tabLabels()).toEqual(['我的今日 · 主要部分', '业务现况', '风险智能', '甘特图', '团队']);
    cleanup();

    requestDashboardTab('business');
    renderPage();
    expect(screen.getByRole('heading', { name: '业务现况' })).toBeTruthy();
  });

  it('员工在开关关闭时停在「团队」，重新打开开关后：改为显示「我的今日」', () => {
    setFeature('focus', false);
    setState(MEMBER);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '团队' }));
    expect(screen.getByText('团队负载')).toBeTruthy();

    act(() => { setFeature('focus', true); });
    expectMyToday();
    expect(tabLabels()).toEqual(['我的今日 · 主要部分', '甘特图']);
  });
});
