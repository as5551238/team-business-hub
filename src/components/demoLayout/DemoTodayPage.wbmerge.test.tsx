/**
 * 新布局（试用）工作台的「工作台合并」（开关 wbmerge）
 *
 * - 打开：标签栏里没有「后续计划」，其余标签和顺序不变；「我的今日」最后追加应用原有的「本周和以后」卡片；
 *   有地方请求打开「后续计划」时（打开页面前保存的请求，或页面打开后收到的事件），改为显示「我的今日」。
 * - 关闭：标签栏、「我的今日」的内容、请求打开的结果，都与改动前一致。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppState, Member, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { requestDashboardTab } from '@/lib/dashboardTab';

const mockDispatch = vi.fn();
let mockState: AppState;
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mockDispatch }),
}));
// 应用原有的详情面板很重（附件、AI 对话等），不在本测试范围内，换成带关闭按钮的占位内容
vi.mock('@/components/ItemDetailPanel', () => ({
  ItemDetailPanel: ({ itemId, onClose }: { itemId: string; onClose: () => void }) => (
    <div data-testid="detail-stub">{itemId}<button type="button" onClick={onClose}>关闭详情</button></div>
  ),
}));

import DemoTodayPage from './DemoTodayPage';

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const OTHER: Member = { ...ADMIN, id: 'zhou', name: '周宁', avatar: '周', role: 'member' };
const AT = '2026-12-01T00:00:00.000Z';

/** 以今天为基准，前后移动几天 */
const iso = (offsetDays: number) => {
  const d = new Date(); d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `任务${id}`, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium',
  leaderId: 'boss', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: iso(3), reminderDate: null,
  completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  discussionThreadId: null, summary: '', teamId: '__default__', createdAt: AT, updatedAt: AT, ...extra,
});

const TASKS: Task[] = [
  task('overdue', { dueDate: iso(-2) }),      // 已经逾期：在「我的今日」里
  task('today', { dueDate: iso(0) }),          // 今天到期：在「我的今日」里
  task('tomorrow', { dueDate: iso(1) }),       // 明天到期：近 7 天
  task('eight-days', { dueDate: iso(8) }),     // 第 8 天：更晚
  task('done', { dueDate: iso(2), status: 'done' }),
  task('others', { dueDate: iso(2), leaderId: 'zhou' }),
];

/** 以管理员身份打开工作台。管理员默认处在团队整体视图；传入 viewingMemberId 可以改成查看某位成员 */
function setState(viewingMemberId: string | null = null) {
  mockState = ensureAppStateDefaults({
    members: [ADMIN, OTHER], tasks: TASKS, currentUser: ADMIN, viewingMemberId, currentTeamId: '__default__',
  } as Partial<AppState> & { members: Member[] });
}

const renderPage = () => render(<DemoTodayPage />);

/** 标签栏里的标签，按从左到右的顺序 */
function tabLabels(): string[] {
  const bar = screen.getByText('我的今日 · 主要部分').parentElement as HTMLElement;
  return Array.from(bar.querySelectorAll('button')).map(button => button.textContent ?? '');
}

/** 「本周和以后」里列出的任务：[属于哪一组, 任务名] */
function upcomingRows(): string[][] {
  return screen.getAllByTestId('week-and-beyond-item').map(row => [row.getAttribute('data-group') ?? '', within(row).getByTestId('week-and-beyond-item-title').textContent ?? '']);
}

beforeEach(() => {
  mockDispatch.mockReset();
  localStorage.clear();
  // 「记一条」等入口会留下一个「打开工作台某个标签」的请求，每项测试从干净的状态开始
  sessionStorage.clear();
  setMaster(true);
  setFeature('wbmerge', true);
  setFeature('focus', true);
  setState();
});
afterEach(() => { cleanup(); sessionStorage.clear(); setFeature('wbmerge', true); });

describe('新布局（试用）工作台：标签栏', () => {
  it('开关打开：没有「后续计划」，其余标签和顺序不变', () => {
    renderPage();
    expect(tabLabels()).toEqual(['我的今日 · 主要部分', '业务现况', '风险智能', '甘特图', '团队']);
  });

  it('开关关闭：有「后续计划」，标签栏与改动前一致', () => {
    setFeature('wbmerge', false);
    renderPage();
    expect(tabLabels()).toEqual(['我的今日 · 主要部分', '业务现况', '风险智能', '后续计划', '甘特图', '团队']);
  });

  it('正在使用时切换开关，标签栏立即变化', () => {
    renderPage();
    act(() => { setFeature('wbmerge', false); });
    expect(tabLabels()).toHaveLength(6);
    act(() => { setFeature('wbmerge', true); });
    expect(tabLabels()).toEqual(['我的今日 · 主要部分', '业务现况', '风险智能', '甘特图', '团队']);
  });
});

describe('新布局（试用）工作台：「我的今日」的内容', () => {
  it('开关打开：「本周和以后」排在「我的今日」原有内容的最后，原有的内容都还在', () => {
    renderPage();
    const card = screen.getByTestId('week-and-beyond-card');
    expect(within(card).getByRole('heading', { name: '本周和以后' })).toBeTruthy();
    // 「我的今日」原有的两栏内容在前面，「本周和以后」在它们后面
    const todayGrid = document.querySelector('.g-today') as HTMLElement;
    expect(todayGrid).toBeTruthy();
    expect(todayGrid.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(todayGrid).queryByTestId('week-and-beyond-card')).toBeNull();
    for (const text of ['今天的焦点', '收进任何东西']) expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByText('任务today')).toBeTruthy();
  });

  it('「本周和以后」里列出了今天以后到期的任务；今天到期、已逾期、已完成的任务不在这里', () => {
    renderPage();
    // 列出谁的任务由卡片自己按查看范围决定（规则见 components/dashboard/WeekAndBeyondCard 的测试），这里只确认卡片接上了数据
    const titles = upcomingRows().map(([, title]) => title);
    expect(titles).toContain('任务tomorrow');
    for (const own of ['任务today', '任务overdue', '任务done']) expect(titles).not.toContain(own);
  });

  it('管理员正在查看某位成员时，「本周和以后」仍然在「我的今日」的最后', () => {
    setState(OTHER.id);
    renderPage();
    expect(screen.getByText('我的今日')).toBeTruthy();
    expect(screen.getByTestId('week-and-beyond-card')).toBeTruthy();
  });

  it('点「本周和以后」里的一条任务，打开它的详情；关闭后详情消失', async () => {
    renderPage();
    fireEvent.click(screen.getAllByTestId('week-and-beyond-item')[0]);
    const detail = await screen.findByTestId('detail-stub');
    expect(detail.textContent).toContain('tomorrow');
    fireEvent.click(within(detail).getByRole('button', { name: '关闭详情' }));
    expect(screen.queryByTestId('detail-stub')).toBeNull();
  });

  it('切到其他标签时不显示「本周和以后」；切回「我的今日」时又出现', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '甘特图' }));
    expect(screen.queryByTestId('week-and-beyond-card')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '我的今日 · 主要部分' }));
    expect(screen.getByTestId('week-and-beyond-card')).toBeTruthy();
  });

  it('开关关闭：「我的今日」里没有「本周和以后」，与改动前一致', () => {
    setFeature('wbmerge', false);
    renderPage();
    expect(screen.queryByTestId('week-and-beyond-card')).toBeNull();
    expect(screen.getByText('今天的焦点')).toBeTruthy();
  });

  it('说明文字里的布局名称是「新布局（试用）」', () => {
    renderPage();
    expect(screen.getByText(/^新布局（试用）：「我的今日」是工作台的主要部分。/)).toBeTruthy();
    expect(screen.queryByText(/优化布局/)).toBeNull();
  });
});

describe('新布局（试用）工作台：请求打开「后续计划」', () => {
  it('开关打开：打开页面前保存的请求是「后续计划」时，显示「我的今日」', () => {
    requestDashboardTab('plans');
    renderPage();
    expect(screen.getByTestId('week-and-beyond-card')).toBeTruthy();
    // 请求已被取出，不会留到下一次打开工作台
    expect(sessionStorage.getItem('tbh-dashboard-tab-request')).toBeNull();
  });

  it('开关打开：页面打开后收到打开「后续计划」的事件，从别的标签回到「我的今日」', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '甘特图' }));
    expect(screen.queryByTestId('week-and-beyond-card')).toBeNull();
    act(() => { requestDashboardTab('plans'); });
    expect(screen.getByTestId('week-and-beyond-card')).toBeTruthy();
    expect(tabLabels()).not.toContain('后续计划');
  });

  it('开关打开：正停在「后续计划」时打开了开关，改为显示「我的今日」', () => {
    setFeature('wbmerge', false);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '后续计划' }));
    expect(screen.getByRole('heading', { name: '后续计划' })).toBeTruthy();
    expect(screen.queryByTestId('week-and-beyond-card')).toBeNull();

    act(() => { setFeature('wbmerge', true); });
    expect(screen.getByTestId('week-and-beyond-card')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: '后续计划' })).toBeNull();
    expect(screen.queryByRole('button', { name: '后续计划' })).toBeNull();
  });

  it('开关关闭：请求打开「后续计划」时，照常打开这个标签', () => {
    setFeature('wbmerge', false);
    requestDashboardTab('plans');
    renderPage();
    expect(screen.getByRole('heading', { name: '后续计划' })).toBeTruthy();
    expect(screen.queryByTestId('week-and-beyond-card')).toBeNull();
  });

  it('其他请求不受影响：请求打开「团队」时显示「团队」', () => {
    renderPage();
    act(() => { requestDashboardTab('team'); });
    expect(screen.getByText('团队负载')).toBeTruthy();
    expect(screen.queryByTestId('week-and-beyond-card')).toBeNull();
  });
});
