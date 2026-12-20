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
import { setBatchModeActive, setChromeCollapsed } from '@/lib/mobileUiState';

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

import { MobileShell, resetLandingForTest } from './MobileShell';
import { isNotifyLandingPage, rememberNotifyLanding, resetNotifyLandingForTest, shouldLandOnTasks } from '@/lib/landing';

const MEMBER: Member = {
  id: 'li', name: '李聪', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '李',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const task = (id: string, extra: Partial<Task>): Task => ({
  id, title: id, description: '', status: 'todo', priority: 'medium', leaderId: 'li', supporterIds: [],
  startDate: null, completedAt: null, subtasks: [], tags: [], category: '', blockedBy: [], sprintId: null,
  summary: '', teamId: '__default__', discussionThreadId: null, ...extra,
} as Task);

function setWidth(width: number) { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width }); }

beforeEach(() => {
  vi.useFakeTimers();
  // 手机端壳层只在手机宽度下使用：任务页的专注样式也按宽度判断
  setWidth(375);
  mocks.dispatch.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  setMaster(true);
  setFeature('qHome', true);
  setFeature('mGest', true);
  setBatchModeActive(false);
  resetLandingForTest();
  resetNotifyLandingForTest();
  mockState = ensureAppStateDefaults({
    members: [MEMBER], currentUser: MEMBER, viewingMemberId: 'li', currentTeamId: '__default__',
    tasks: [task('a', { dueDate: new Date().toLocaleDateString('sv-SE') }), task('b', { dueDate: null }), task('c', { dueDate: null })],
  } as AppState);
});
afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); setBatchModeActive(false); setWidth(1024); vi.useRealTimers(); });

describe('手机端壳层：默认进入任务', () => {
  it('两个开关都打开时，每次打开应用都直接进入「任务」（不再因为会话存储里留着记录而跳过）', () => {
    const onPageChange = vi.fn();
    // 以前这个记录会让第二次打开不再进入任务页；有的手机从桌面图标打开时会话存储一直不清
    sessionStorage.setItem('tbh-mobile-landing-done', '1');
    render(<MobileShell currentPage="dashboard" onPageChange={onPageChange}>内容</MobileShell>);
    expect(onPageChange).toHaveBeenCalledWith('tasks');
    expect(onPageChange).toHaveBeenCalledTimes(1);
    // 重新打开应用：仍然先进入任务页
    cleanup();
    resetLandingForTest();
    onPageChange.mockClear();
    render(<MobileShell currentPage="dashboard" onPageChange={onPageChange}>内容</MobileShell>);
    expect(onPageChange).toHaveBeenCalledWith('tasks');
    expect(onPageChange).toHaveBeenCalledTimes(1);
    // 打开时地址停在子页面（例如桌面图标记住了知识库页）：同样进入任务页
    cleanup();
    resetLandingForTest();
    onPageChange.mockClear();
    render(<MobileShell currentPage="knowledge" onPageChange={onPageChange}>内容</MobileShell>);
    expect(onPageChange).toHaveBeenCalledWith('tasks');
  });

  it('这次打开应用是由提醒通知带进来的：保留通知指定的页面，不跳转到任务页', () => {
    resetNotifyLandingForTest();
    rememberNotifyLanding('goals');
    const onPageChange = vi.fn();
    const { rerender } = render(<MobileShell currentPage="goals" onPageChange={onPageChange}>内容</MobileShell>);
    expect(onPageChange).not.toHaveBeenCalled();
    // 停在这个页面期间标记保留（从云端恢复设置后重新加载，仍然认得这次是通知带进来的）
    expect(isNotifyLandingPage('goals')).toBe(true);
    // 离开这个页面之后清除
    rerender(<MobileShell currentPage="dashboard" onPageChange={onPageChange}>内容</MobileShell>);
    expect(isNotifyLandingPage('goals')).toBe(false);
  });

  it('同一次打开期间，窗口宽度跨过手机与电脑的分界线让壳层重新挂载时，不再跳转', () => {
    const onPageChange = vi.fn();
    render(<MobileShell currentPage="dashboard" onPageChange={onPageChange}>内容</MobileShell>);
    expect(onPageChange).toHaveBeenCalledTimes(1);
    cleanup();
    onPageChange.mockClear();
    render(<MobileShell currentPage="dashboard" onPageChange={onPageChange}>内容</MobileShell>);
    expect(onPageChange).not.toHaveBeenCalled();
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

describe('任务页的专注样式：范围菜单与更多操作菜单（2026-12-19）', () => {
  const mountTasks = () => render(<MobileShell currentPage="tasks" onPageChange={vi.fn()}>任务页</MobileShell>);

  it('顶部左边是「四象限 · 今天」，点开是范围菜单（今天、近 7 天、全部）、视图切换和其他操作', () => {
    mountTasks();
    const button = screen.getByTestId('quad-range-button');
    expect(button.textContent).toContain('四象限 · 今天');
    expect(screen.queryByTestId('quad-range-menu')).toBeNull();
    fireEvent.click(button);
    expect(screen.getByTestId('quad-range-menu').textContent).toContain('近 7 天');
    // 选一个范围：保存下来，并通知任务页
    const onRange = vi.fn();
    window.addEventListener('tbh-quad-range', onRange);
    fireEvent.click(screen.getByTestId('quad-range-week'));
    expect(onRange.mock.calls[0][0].detail).toBe('week');
    window.removeEventListener('tbh-quad-range', onRange);
    expect(localStorage.getItem('tbh-tasks-quad-range')).toBe('week');
    // 菜单关闭，标题随之变化
    expect(screen.queryByTestId('quad-range-menu')).toBeNull();
    expect(button.textContent).toContain('四象限 · 近 7 天');
    // 视图切换：通知任务页切到清单
    const onView = vi.fn();
    window.addEventListener('tbh-switch-view', onView);
    fireEvent.click(button);
    fireEvent.click(screen.getByTestId('quad-view-list'));
    expect(onView.mock.calls[0][0].detail).toBe('list');
    window.removeEventListener('tbh-switch-view', onView);
  });

  it('按演示：右上角只有铃铛（有未读时带红点），没有「更多操作」按钮；搜索与筛选、智能匹配在标题的菜单里', () => {
    mountTasks();
    expect(screen.queryByTestId('mobile-tasks-menu-button')).toBeNull();
    expect(screen.getByTestId('mobile-tasks-bell')).toBeTruthy();
    const received: { type: string; detail: unknown }[] = [];
    const record = (type: string) => (event: Event) => received.push({ type, detail: (event as CustomEvent).detail });
    const handlers = { 'tbh-open-match': record('tbh-open-match'), 'tbh-switch-view': record('tbh-switch-view') };
    for (const [type, handler] of Object.entries(handlers)) window.addEventListener(type, handler);
    // 没有打开菜单时，这些操作不在页面上
    expect(screen.queryByTestId('quad-range-menu')).toBeNull();
    fireEvent.click(screen.getByTestId('quad-range-button'));
    const menu = screen.getByTestId('quad-range-menu');
    expect(menu.textContent).toContain('搜索与筛选');
    expect(menu.textContent).toContain('智能匹配');
    expect(screen.getByTestId('mobile-tasks-data-range')).toBeTruthy();
    fireEvent.click(screen.getByTestId('mobile-tasks-match'));
    expect(received[0]).toEqual({ type: 'tbh-open-match', detail: null });
    expect(screen.queryByTestId('quad-range-menu')).toBeNull();
    fireEvent.click(screen.getByTestId('quad-range-button'));
    fireEvent.click(screen.getByTestId('mobile-tasks-search'));
    expect(received[1]).toEqual({ type: 'tbh-switch-view', detail: 'list' });
    for (const [type, handler] of Object.entries(handlers)) window.removeEventListener(type, handler);
  });

  it('按 Esc 关闭标题菜单', () => {
    mountTasks();
    fireEvent.click(screen.getByTestId('quad-range-button'));
    expect(screen.getByTestId('quad-range-menu')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('quad-range-menu')).toBeNull();
  });

  it('点菜单以外的位置关闭菜单', () => {
    mountTasks();
    fireEvent.click(screen.getByTestId('quad-range-button'));
    expect(screen.getByTestId('quad-range-menu')).toBeTruthy();
    fireEvent.click(screen.getByTestId('mobile-tasks-menu-overlay'));
    expect(screen.queryByTestId('quad-range-menu')).toBeNull();
  });

  it('手机横屏（宽度超过 768 像素）时不使用专注样式：顶栏是普通标题，与任务页一致', () => {
    setWidth(932);
    mountTasks();
    expect(screen.queryByTestId('quad-range-button')).toBeNull();
    expect(screen.queryByTestId('mobile-tasks-menu-button')).toBeNull();
    expect(screen.getByRole('heading', { name: '我的任务' })).toBeTruthy();
  });

  it('「今日」等其他页面不显示这两个菜单', () => {
    render(<MobileShell currentPage="dashboard" onPageChange={vi.fn()}>今日</MobileShell>);
    expect(screen.queryByTestId('quad-range-button')).toBeNull();
    expect(screen.queryByTestId('mobile-tasks-menu-button')).toBeNull();
  });
});

describe('目标、项目列表页：筛选和工具栏默认收起（2026-12-19）', () => {
  afterEach(() => setChromeCollapsed(true));

  it('顶栏有「更多操作」菜单：可以展开或收起筛选和工具栏，进入批量操作；批量模式下工具栏自动展开', () => {
    // 页面里的工具栏用 .page-chrome 标记，默认收起
    const page = <div><div className="page-chrome">工具栏</div>内容</div>;
    const { rerender } = render(<MobileShell currentPage="goals" onPageChange={vi.fn()}>{page}</MobileShell>);
    expect(document.getElementById('main-content')?.getAttribute('data-mobile-chrome')).toBe('collapsed');
    // 批量模式下强制展开（要能看到「全选」）
    act(() => { setBatchModeActive(true); });
    expect(document.getElementById('main-content')?.getAttribute('data-mobile-chrome')).toBeNull();
    act(() => { setBatchModeActive(false); });
    expect(document.getElementById('main-content')?.getAttribute('data-mobile-chrome')).toBe('collapsed');

    const onBatch = vi.fn();
    window.addEventListener('tbh-toggle-batch', onBatch);
    fireEvent.click(screen.getByTestId('mobile-subpage-menu-button'));
    fireEvent.click(screen.getByTestId('mobile-subpage-batch'));
    expect(onBatch).toHaveBeenCalledTimes(1);
    window.removeEventListener('tbh-toggle-batch', onBatch);
    fireEvent.click(screen.getByTestId('mobile-subpage-menu-button'));
    fireEvent.click(screen.getByTestId('mobile-subpage-chrome'));
    expect(document.getElementById('main-content')?.getAttribute('data-mobile-chrome')).toBeNull();
    fireEvent.click(screen.getByTestId('mobile-subpage-menu-button'));
    fireEvent.click(screen.getByTestId('mobile-subpage-chrome'));
    expect(document.getElementById('main-content')?.getAttribute('data-mobile-chrome')).toBe('collapsed');

    // 项目页同样有这个菜单；其他子页面没有
    rerender(<MobileShell currentPage="projects" onPageChange={vi.fn()}>{page}</MobileShell>);
    expect(screen.getByTestId('mobile-subpage-menu-button')).toBeTruthy();
    rerender(<MobileShell currentPage="help" onPageChange={vi.fn()}>帮助</MobileShell>);
    expect(screen.queryByTestId('mobile-subpage-menu-button')).toBeNull();
  });
});
