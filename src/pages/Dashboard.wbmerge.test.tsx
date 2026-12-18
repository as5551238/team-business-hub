/**
 * 工作台合并（开关 wbmerge）
 * - 打开：「后续计划」「其他」两个页签并入「我的今日」，页签栏和手机端「更多」里不再有它们；
 *   「我的今日」原有的卡片都在、顺序不变，后面依次是「本周和以后」、团队工作量（仅管理员）、「更多」
 * - 关闭：页签栏、「我的今日」的内容、请求打开页签的结果都与改动前一致
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Activity, AppState, Bookmark, Member, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { requestDashboardTab } from '@/lib/dashboardTab';

// jsdom 没有 matchMedia：工作台判断手机端时会用到，这里替换成空实现
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

const mockDispatch = vi.fn();
let mockState: AppState;
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mockDispatch }),
}));
// 「AI对话」页签要调用 AI 服务，不在本测试范围内
vi.mock('@/components/ConversationalDashboard', () => ({
  ConversationalDashboard: () => <div data-testid="chat-stub">AI对话内容</div>,
}));
// 新布局（试用）下「我的今日」最上方的今日看板不在本测试范围内
vi.mock('@/components/dashboard/today/TodayBoard', () => ({
  default: () => <div data-testid="today-board-stub">今日看板</div>,
}));
// 全局的甘特图弹窗和详情面板很重，这里只关心「请求打开了哪一条」，换成占位内容
vi.mock('@/components/GanttModal', () => ({ GanttModal: () => null }));
vi.mock('@/components/ItemDetailPanel', () => ({
  ItemDetailPanel: ({ itemId }: { itemId: string }) => <div data-testid="detail-stub">{itemId}</div>,
}));

import Dashboard from './Dashboard';

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const MANAGER: Member = { ...ADMIN, id: 'wang', name: '王芳', avatar: '王', role: 'manager' };
const MEMBER: Member = { ...ADMIN, id: 'li', name: '李聪', avatar: '李', role: 'member' };
const AT = '2026-12-01T00:00:00.000Z';

/** 以今天为基准，前后移动几天 */
const iso = (offsetDays: number) => {
  const d = new Date(); d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `任务${id}`, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium',
  leaderId: 'li', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: iso(3), reminderDate: null,
  completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  discussionThreadId: null, summary: '', teamId: '__default__', createdAt: AT, updatedAt: AT, ...extra,
});

const TASKS: Task[] = [
  task('today', { dueDate: iso(0) }),            // 今天到期：在「到期今日」里
  task('overdue', { dueDate: iso(-2) }),          // 已经逾期：在「逾期未完」里
  task('tomorrow', { dueDate: iso(1) }),
  task('three-days', { dueDate: iso(3) }),
  task('seven-days', { dueDate: iso(7) }),        // 第 7 天：算近 7 天
  task('eight-days', { dueDate: iso(8) }),        // 第 8 天：算更晚
  task('next-month', { dueDate: iso(31) }),
  task('done', { dueDate: iso(2), status: 'done' }),
  task('others', { dueDate: iso(2), leaderId: 'boss' }),
  task('no-date', { dueDate: null }),
  task('deleted', { dueDate: iso(4), deletedAt: `${iso(-1)}T00:00:00.000Z` }),
  task('in-recycle-bin', { deletedAt: `${iso(-1)}T00:00:00.000Z` }),
];

const activity = (id: string, memberId: string): Activity => ({
  id, memberId, action: 'created', targetType: 'task', targetId: 'tomorrow', targetTitle: '任务tomorrow', details: '', createdAt: AT,
});
const BOOKMARK: Bookmark = { id: 'bm1', teamId: '__default__', title: '团队文档', url: 'https://example.com/docs', category: '工作', icon: '', order: 0, createdAt: AT };

function setState(partial: Partial<AppState>) {
  mockState = ensureAppStateDefaults({
    members: [ADMIN, MANAGER, MEMBER], tasks: TASKS, activities: [activity('a-li', 'li'), activity('a-boss', 'boss')],
    bookmarks: [BOOKMARK], ...partial,
  } as AppState);
}

/** 以某个人的身份打开工作台。员工和经理只使用个人界面（查看对象是本人）；管理员默认是团队整体视图 */
function loginAs(user: Member, extra: Partial<AppState> = {}) {
  setState({ currentUser: user, viewingMemberId: user.role === 'admin' ? null : user.id, ...extra });
}

beforeEach(() => {
  cleanup();
  mockDispatch.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('tbh-onboarding-done', '1');
  setMaster(true);
  setFeature('focus', true);
  setFeature('wbmerge', true);
  setFeature('rhythm', true);
  setFeature('greet', true);
  useDesktop();
  loginAs(MEMBER);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  setFeature('focus', true);
  setFeature('wbmerge', true);
});

function useDesktop() { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1280 }); }
function useMobile() { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 }); }

function renderDashboard() {
  return render(<Dashboard onPageChange={vi.fn()} />);
}

/** 打开「我的今日」页签，等它的内容加载完 */
async function openMyToday() {
  const view = renderDashboard();
  fireEvent.click(screen.getByRole('button', { name: '我的今日' }));
  await screen.findByRole('heading', { name: '到期今日' });
  return view;
}

/** 「我的今日」加载完成（「到期今日」这一块出现） */
const myTodayLoaded = () => screen.findByRole('heading', { name: '到期今日' });

/** 页签栏里的页签，按从左到右的顺序 */
function tabLabels(): string[] {
  const bar = screen.getByRole('button', { name: 'AI对话' }).parentElement as HTMLElement;
  return Array.from(bar.querySelectorAll('button')).map(button => button.textContent ?? '');
}

/** 手机端点开「更多」后，下拉里的页签，按顺序 */
function openMobileMore(): string[] {
  const more = screen.getByRole('button', { name: '更多视图' });
  fireEvent.click(more);
  // 「更多」按钮在页签栏里；下拉是页签栏外层（relative）的最后一个子元素
  const dropdown = (more.parentElement as HTMLElement).parentElement?.lastElementChild as HTMLElement;
  return Array.from(dropdown.querySelectorAll('button')).map(button => button.textContent ?? '');
}

/** 「本周和以后」里列出的任务：[属于哪一组, 任务名] */
function upcomingRows(): string[][] {
  return screen.getAllByTestId('week-and-beyond-item').map(row => [row.getAttribute('data-group') ?? '', within(row).getByTestId('week-and-beyond-item-title').textContent ?? '']);
}

/** 按页面上从上到下的顺序检查这些元素 */
function expectInOrder(named: [string, HTMLElement][]) {
  for (let i = 1; i < named.length; i++) {
    const before = named[i - 1][1];
    const after = named[i][1];
    const beforeIsAbove = (before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING) > 0;
    expect(beforeIsAbove, `${named[i - 1][0]} 应该排在 ${named[i][0]} 之前`).toBe(true);
  }
}

describe('页签栏', () => {
  it('开关打开：没有「后续计划」和「其他」，其余页签和顺序不变（管理员）', async () => {
    loginAs(ADMIN);
    renderDashboard();
    await screen.findByTestId('chat-stub');
    expect(tabLabels()).toEqual(['AI对话', '我的今日', '业务现况', '风险智能', '甘特图']);
  });

  it('开关打开：员工和经理只有「AI对话」「我的今日」「甘特图」，仍然看不到「业务现况」「风险智能」', async () => {
    const mine = renderDashboard();
    await myTodayLoaded();
    expect(tabLabels()).toEqual(['AI对话', '我的今日', '甘特图']);
    cleanup();
    loginAs(MANAGER);
    renderDashboard();
    await myTodayLoaded();
    expect(tabLabels()).toEqual(['AI对话', '我的今日', '甘特图']);
    expect(screen.queryByRole('button', { name: '业务现况' })).toBeNull();
    expect(screen.queryByRole('button', { name: '风险智能' })).toBeNull();
  });

  it('开关关闭：页签栏与改动前一致', async () => {
    setFeature('wbmerge', false);
    loginAs(ADMIN);
    renderDashboard();
    await screen.findByTestId('chat-stub');
    expect(tabLabels()).toEqual(['AI对话', '我的今日', '业务现况', '风险智能', '后续计划', '甘特图', '其他']);
    cleanup();
    loginAs(MEMBER);
    renderDashboard();
    await myTodayLoaded();
    expect(tabLabels()).toEqual(['AI对话', '我的今日', '后续计划', '甘特图', '其他']);
  });

  it('新布局（试用）下：「团队」页签保留，「后续计划」「其他」去掉', async () => {
    localStorage.setItem('tbh-nav-layout', 'optimized');
    loginAs(ADMIN);
    renderDashboard();
    // 新布局下管理员打开工作台默认就是「我的今日」
    await myTodayLoaded();
    expect(tabLabels()).toEqual(['AI对话', '我的今日', '业务现况', '风险智能', '甘特图', '团队']);
  });

  it('正在使用时切换开关，页签栏立即变化', async () => {
    loginAs(ADMIN);
    renderDashboard();
    await screen.findByTestId('chat-stub');
    act(() => { setFeature('wbmerge', false); });
    expect(tabLabels()).toHaveLength(7);
    act(() => { setFeature('wbmerge', true); });
    expect(tabLabels()).toEqual(['AI对话', '我的今日', '业务现况', '风险智能', '甘特图']);
  });
});

describe('手机端的页签', () => {
  it('开关打开：「更多」里没有「后续计划」和「其他」，常用页签不变', async () => {
    useMobile();
    loginAs(ADMIN);
    renderDashboard();
    await screen.findByTestId('chat-stub');
    expect(screen.getByRole('button', { name: 'AI对话' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '我的今日' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '业务现况' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '后续计划' })).toBeNull();
    expect(openMobileMore()).toEqual(['风险智能', '甘特图']);
    expect(screen.queryByRole('button', { name: '后续计划' })).toBeNull();
    expect(screen.queryByRole('button', { name: '其他' })).toBeNull();
  });

  it('开关关闭：「更多」里仍是原来的 4 个页签', async () => {
    useMobile();
    setFeature('wbmerge', false);
    loginAs(ADMIN);
    renderDashboard();
    await screen.findByTestId('chat-stub');
    expect(openMobileMore()).toEqual(['风险智能', '后续计划', '甘特图', '其他']);
  });

  it('开关打开：员工点开「更多」只有「甘特图」，没有「业务现况」「风险智能」', async () => {
    useMobile();
    renderDashboard();
    await myTodayLoaded();
    expect(screen.queryByRole('button', { name: '业务现况' })).toBeNull();
    expect(openMobileMore()).toEqual(['甘特图']);
  });
});

describe('「我的今日」的内容', () => {
  it('开关打开：原有的卡片都在、顺序不变；新内容排在它们后面', async () => {
    renderDashboard();
    await myTodayLoaded();
    await screen.findByTestId('week-and-beyond-card');
    expectInOrder([
      ['开场问候', screen.getByTestId('greeting-card')],
      ['我的业务优先级等面板', screen.getByTestId('assistant-today-panels')],
      ['我的隐私', screen.getByTestId('my-privacy-card')],
      ['到期今日', screen.getByRole('heading', { name: '到期今日' })],
      ['本周和以后', screen.getByTestId('week-and-beyond-card')],
      ['更多', screen.getByTestId('my-today-more-toggle')],
    ]);
    // 问候卡里的快捷按钮保持原样
    for (const label of ['新建任务', '查看目标', '查看项目', 'AI助手']) expect(screen.getByRole('button', { name: label })).toBeTruthy();
  });

  it('「本周和以后」：先列近 7 天内到期的，再列更晚的；今天到期、已逾期、已完成、已删除、别人的任务不列', async () => {
    renderDashboard();
    await screen.findByTestId('week-and-beyond-card');
    const titles = upcomingRows();
    expect(titles).toEqual([
      ['soon', '任务tomorrow'], ['soon', '任务three-days'], ['soon', '任务seven-days'],
      ['later', '任务eight-days'], ['later', '任务next-month'],
    ]);
    // 两组都有内容时，分别标出来
    expect(within(screen.getByTestId('week-and-beyond-soon')).getByText('近 7 天内到期')).toBeTruthy();
    expect(within(screen.getByTestId('week-and-beyond-later')).getByText('更晚到期')).toBeTruthy();
  });

  it('「本周和以后」里的时间说明：近的写「明天」「几天后」，远的写「几月几日」', async () => {
    renderDashboard();
    await screen.findByTestId('week-and-beyond-card');
    const rows = screen.getAllByTestId('week-and-beyond-item');
    expect(rows[0].textContent).toContain('明天');
    expect(rows[2].textContent).toContain('7天后');
    expect(rows[4].textContent).toMatch(/\d+月\d+日/);
  });

  it('今天以后没有到期的事项时，「本周和以后」显示一句说明', async () => {
    loginAs(MEMBER, { tasks: [task('today', { dueDate: iso(0) }), task('overdue', { dueDate: iso(-2) })] });
    renderDashboard();
    const card = await screen.findByTestId('week-and-beyond-card');
    expect(card.textContent).toContain('今天以后暂时没有到期的事项');
    expect(screen.queryByTestId('week-and-beyond-item')).toBeNull();
  });

  it('点「本周和以后」里的一条任务，打开它的详情', async () => {
    renderDashboard();
    await screen.findByTestId('week-and-beyond-card');
    fireEvent.click(screen.getAllByTestId('week-and-beyond-item')[0]);
    expect((await screen.findByTestId('detail-stub')).textContent).toBe('tomorrow');
  });

  it('团队工作量：管理员能看到', async () => {
    loginAs(ADMIN);
    await openMyToday();
    const card = await screen.findByTestId('team-workload-card');
    expect(within(card).getByRole('heading', { name: '团队工作量' })).toBeTruthy();
    expectInOrder([
      ['本周和以后', screen.getByTestId('week-and-beyond-card')],
      ['团队工作量', card],
      ['更多', screen.getByTestId('my-today-more-toggle')],
    ]);
  });

  it('管理员在团队整体视图下：列出整个团队的任务', async () => {
    loginAs(ADMIN);
    await openMyToday();
    await screen.findByTestId('week-and-beyond-card');
    expect(upcomingRows().map(([, title]) => title)).toEqual(['任务tomorrow', '任务others', '任务three-days', '任务seven-days', '任务eight-days', '任务next-month']);
  });

  it('管理员正在查看某位成员时：「本周和以后」只列出这位成员的任务', async () => {
    loginAs(ADMIN, { viewingMemberId: 'boss' });
    await openMyToday();
    await screen.findByTestId('week-and-beyond-card');
    // 数据里由张明（boss）负责、今天以后到期的只有「任务others」；李聪负责的几条不列
    expect(upcomingRows().map(([, title]) => title)).toEqual(['任务others']);
  });

  it('团队工作量：员工和经理的工作台里没有任何团队工作量的内容和提示', async () => {
    renderDashboard();
    await screen.findByTestId('my-today-merged-extras');
    expect(screen.queryByTestId('team-workload-card')).toBeNull();
    expect(screen.queryByText(/团队工作量/)).toBeNull();
    cleanup();
    loginAs(MANAGER);
    renderDashboard();
    await screen.findByTestId('my-today-merged-extras');
    expect(screen.queryByTestId('team-workload-card')).toBeNull();
    expect(screen.queryByText(/团队工作量/)).toBeNull();
  });

  it('「个人聚焦与可见范围」开关关闭时，团队工作量仍然只有管理员能看到', async () => {
    setFeature('focus', false);
    loginAs(MANAGER);
    await openMyToday();
    await screen.findByTestId('week-and-beyond-card');
    expect(screen.queryByTestId('team-workload-card')).toBeNull();
    cleanup();
    loginAs(ADMIN);
    await openMyToday();
    expect(await screen.findByTestId('team-workload-card')).toBeTruthy();
  });

  it('「更多」：默认收起；点开后显示常用网址、最近动态、回收站；再点一次收起', async () => {
    renderDashboard();
    const toggle = await screen.findByTestId('my-today-more-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('merged-other-sections')).toBeNull();
    expect(screen.queryByText('常用网址')).toBeNull();

    fireEvent.click(toggle);
    const sections = await screen.findByTestId('merged-other-sections');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expectInOrder([
      ['常用网址', within(sections).getByRole('heading', { name: /常用网址/ })],
      ['最近动态', within(sections).getByRole('heading', { name: '最近动态' })],
      ['回收站', within(sections).getByText('回收站')],
    ]);
    // 三块都是原来的界面：网址可以打开，动态可以点开，回收站点开后里面的东西可以恢复
    expect(within(sections).getByText('团队文档').closest('a')?.getAttribute('href')).toBe(BOOKMARK.url);
    expect(within(sections).getByText(/任务tomorrow/)).toBeTruthy();
    fireEvent.click(within(sections).getByText('回收站'));
    // 回收站里两条已删除的任务都可以逐条恢复；「批量操作入口改进」打开时还有一个「全部恢复」
    expect(within(sections).getAllByRole('button', { name: /^恢复$/ })).toHaveLength(2);
    // 「全部恢复」只对有删除权限的成员显示（规则见 RecycleBin.restore.test）
    const restoreAll = within(sections).queryByTestId('recycle-restore-all');
    if (restoreAll) expect(restoreAll.textContent).toContain('全部恢复（2）');

    fireEvent.click(toggle);
    expect(screen.queryByTestId('merged-other-sections')).toBeNull();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('原「其他」页签的「快捷操作」、原「后续计划」的「今日待办」不再单独显示', async () => {
    renderDashboard();
    await screen.findByTestId('my-today-merged-extras');
    expect(screen.queryByRole('button', { name: '新建目标' })).toBeNull();
    expect(screen.queryByRole('button', { name: '新建项目' })).toBeNull();
    expect(screen.queryByRole('heading', { name: /今日待办/ })).toBeNull();
    expect(screen.queryByRole('heading', { name: '即将到期' })).toBeNull();
    // 问候卡里原有的「新建任务」等快捷按钮还在
    expect(screen.getByRole('button', { name: '新建任务' })).toBeTruthy();
  });

  it('开关关闭：「我的今日」里没有新增的内容', async () => {
    setFeature('wbmerge', false);
    loginAs(ADMIN);
    await openMyToday();
    expect(screen.getByTestId('assistant-today-panels')).toBeTruthy();
    expect(screen.queryByTestId('week-and-beyond-card')).toBeNull();
    expect(screen.queryByTestId('team-workload-card')).toBeNull();
    expect(screen.queryByTestId('my-today-more-toggle')).toBeNull();
  });
});

describe('请求打开「后续计划」或「其他」', () => {
  it('开关打开：保存在会话存储里的请求是这两个页签时，显示「我的今日」', async () => {
    loginAs(ADMIN);
    for (const tab of ['plans', 'other']) {
      requestDashboardTab(tab);
      renderDashboard();
      await myTodayLoaded();
      expect(await screen.findByTestId('week-and-beyond-card')).toBeTruthy();
      // 请求已被取出，不会留到下一次打开工作台
      expect(sessionStorage.getItem('tbh-dashboard-tab-request')).toBeNull();
      cleanup();
    }
  });

  it('开关打开：页面打开后收到打开「其他」的事件，显示「我的今日」，不显示快捷操作', async () => {
    loginAs(ADMIN);
    renderDashboard();
    await screen.findByTestId('chat-stub');
    act(() => { requestDashboardTab('other'); });
    await myTodayLoaded();
    expect(await screen.findByTestId('my-today-more-toggle')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: '快捷操作' })).toBeNull();
    expect(tabLabels().length).toBe(5);
  });

  it('开关打开：正停在「后续计划」时打开开关，改为显示「我的今日」', async () => {
    setFeature('wbmerge', false);
    loginAs(ADMIN);
    renderDashboard();
    await screen.findByTestId('chat-stub');
    fireEvent.click(screen.getByRole('button', { name: '后续计划' }));
    await screen.findByRole('heading', { name: /今日待办/ });
    act(() => { setFeature('wbmerge', true); });
    await myTodayLoaded();
    expect(await screen.findByTestId('week-and-beyond-card')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /今日待办/ })).toBeNull();
  });

  it('开关关闭：请求打开「后续计划」或「其他」时，照常打开这两个页签', async () => {
    setFeature('wbmerge', false);
    loginAs(ADMIN);
    requestDashboardTab('plans');
    renderDashboard();
    expect(await screen.findByRole('heading', { name: /今日待办/ })).toBeTruthy();
    cleanup();
    loginAs(ADMIN);
    requestDashboardTab('other');
    renderDashboard();
    expect(await screen.findByRole('heading', { name: '快捷操作' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '团队工作量' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /常用网址/ })).toBeTruthy();
    cleanup();
    loginAs(ADMIN);
    renderDashboard();
    await screen.findByTestId('chat-stub');
    act(() => { requestDashboardTab('other'); });
    expect(await screen.findByRole('heading', { name: '快捷操作' })).toBeTruthy();
  });
});
