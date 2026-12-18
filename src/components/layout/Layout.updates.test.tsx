/**
 * 现有布局（电脑端）的几处调整
 * - 定时检查：已删除的任务、知识库条目不再生成通知；侧边栏上的数量不统计已删除的事项
 * - 离线横幅关闭后，侧边栏底部的「网络离线」一行可以点击，点一下重新显示横幅
 * - 电脑端右上角悬浮的「新建」按钮：受「工作台合并」开关控制，点开后打开快速新建窗口并预设类型
 * - 布局切换放在侧边栏底部，默认是现有布局
 * - 任务中心的角标是逾期提醒，通知下拉里有「提醒」一节；「逾期提醒」开关关闭后恢复原样
 * - 以前管理员查看成员界面时发出的通知不再显示
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { AppState, Knowledge, Member, Task } from '@/types';
import type { ConnectionMode } from '@/store/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { toLocalDateISO } from '@/lib/localDate';
import { dismissOfflineBanner, isOfflineBannerDismissed, resetOfflineBanner } from '@/lib/offlineBanner';
import { OPEN_DETAIL_EVENT, openPendingDetail } from '@/lib/openDetail';
import { dismissItem, inboxStorage } from '@/lib/inboxModel';

// jsdom 没有 matchMedia：侧边栏宽度、主题和「是否已安装」的检测会用到，这里替换成空实现
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));
let mockState: AppState;
let mockConnectionMode: ConnectionMode = 'local';
vi.mock('@/store/useStore', () => ({
  useStore: () => ({
    state: mockState, dispatch: mocks.dispatch, connectSupabase: vi.fn(), connectionMode: mockConnectionMode, stateRef: { current: mockState },
    undoInfo: { canUndo: false, canRedo: false, undoLabel: null, redoLabel: null },
  }),
}));
// 在线协作需要网络通道，这里替换成空实现
vi.mock('@/lib/collab', () => ({
  useCollabPresence: () => ({ onlineUsers: [], updateCursor: () => {} }),
}));
// 提醒生成后的推送（微信、浏览器通知）不需要在测试里真的发出去
vi.mock('@/lib/pushEventEngine', () => ({ pushTaskEvent: vi.fn(), pushGoalEvent: vi.fn(), pushRiskAlert: vi.fn() }));
vi.mock('@/lib/browserNotify', () => ({ sendBrowserNotification: vi.fn(), requestNotificationPermission: vi.fn(), isNotificationSupported: () => false }));
vi.mock('@/supabase/wechat', () => ({ isWeChatEnabled: () => false, sendWeChatMessage: vi.fn() }));
// 新布局（试用）的界面由演示外壳渲染，这里只需要知道有没有切过去
vi.mock('@/components/demoLayout/DemoShell', () => ({ DemoShell: ({ children }: { children?: ReactNode }) => <div data-testid="demo-shell">{children}</div> }));

import Layout from './Layout';

const MEMBER: Member = {
  id: 'li', name: '李聪', nickname: '', wechatId: '', phone: '', email: '', role: 'member', department: '', avatar: '李',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const AT = '2026-12-01T00:00:00.000Z';
const DAY = 86400000;
/** 以某个时间为基准，前后移动几天，得到“日期”格式的字符串（按本地日期，与定时检查里的“今天”口径一致） */
const dayFrom = (base: number, offset: number) => toLocalDateISO(new Date(base + offset * DAY));
/** 数据服务返回的行可能带有类型里没有的列（例如删除时间），这里用来模拟这种情况 */
const withDeletedAt = <T extends object>(item: T): T => ({ ...item, deletedAt: '2026-12-10T00:00:00.000Z' });

type LayoutProps = Parameters<typeof Layout>[0];

function renderLayout(page: LayoutProps['currentPage'] = 'dashboard', onPageChange = vi.fn()) {
  return render(<Layout currentPage={page} onPageChange={onPageChange} currentUser={MEMBER}>页面内容</Layout>);
}

function baseState(extra: Partial<AppState> = {}): AppState {
  return ensureAppStateDefaults({ members: [MEMBER], currentUser: MEMBER, viewingMemberId: 'li', currentTeamId: '__default__', ...extra } as AppState);
}

function addedNotifications() {
  return mocks.dispatch.mock.calls
    .filter(([action]) => action.type === 'ADD_NOTIFICATION')
    .map(([action]) => ({ relatedId: action.payload.relatedId as string, type: action.payload.type as string, title: action.payload.title as string }));
}

beforeEach(() => {
  mocks.dispatch.mockReset();
  localStorage.clear();
  setMaster(true);
  // 这个文件验证的是逾期提醒的角标；「手机端快捷操作与任务数量」打开后角标改为今天待处理的任务数，这里按关闭验证原来的做法
  setFeature('mGest', false);
  setFeature('help', true);
  setFeature('wbmerge', true);
  setFeature('reminders', true);
  mockConnectionMode = 'local';
  resetOfflineBanner();
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1280 });
  mockState = baseState();
});
afterEach(() => { cleanup(); localStorage.clear(); resetOfflineBanner(); });

describe('定时检查：已删除的事项不再生成通知', () => {
  const task = (id: string, patch: Partial<Task>): Task => ({
    id, title: id, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium', leaderId: 'li',
    supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: null, reminderDate: null, completedAt: null,
    subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null, discussionThreadId: null,
    summary: '', teamId: '__default__', createdAt: AT, updatedAt: AT, ...patch,
  });
  const knowledge = (id: string, patch: Partial<Knowledge> = {}): Knowledge => ({
    id, teamId: '__default__', title: id, content: '', tags: [], status: 'active', assigneeId: 'li', dueDate: null, memberId: 'li',
    relatedItems: [], createdAt: AT, updatedAt: AT, ...patch,
  });
  const now = Date.now();

  it('已删除的任务不生成任务提醒、逾期、即将到期三种通知；没有删除的任务照常生成', () => {
    mockState = baseState({ tasks: [
      task('live-reminder', { reminderDate: dayFrom(now, -1) }),
      withDeletedAt(task('deleted-reminder', { reminderDate: dayFrom(now, -1) })),
      task('live-overdue', { dueDate: dayFrom(now, -3) }),
      withDeletedAt(task('deleted-overdue', { dueDate: dayFrom(now, -3) })),
      task('live-approaching', { dueDate: dayFrom(now, 2) }),
      withDeletedAt(task('deleted-approaching', { dueDate: dayFrom(now, 2) })),
    ] });
    renderLayout();
    const added = addedNotifications();
    expect(added.some(n => n.relatedId === 'live-reminder' && n.title === '任务提醒')).toBe(true);
    expect(added.some(n => n.relatedId === 'live-overdue' && n.title === '任务已逾期')).toBe(true);
    expect(added.some(n => n.relatedId === 'live-approaching' && n.title === '任务即将到期')).toBe(true);
    expect(added.some(n => n.relatedId.startsWith('deleted-'))).toBe(false);
  });

  it('已删除的知识库条目不再生成到期提醒，也不会被自动归档', () => {
    mockState = baseState({ knowledge: [
      knowledge('live-due-today', { dueDate: dayFrom(now, 0) }),
      withDeletedAt(knowledge('deleted-due-today', { dueDate: dayFrom(now, 0) })),
      knowledge('live-old', { dueDate: dayFrom(now, -10) }),
      withDeletedAt(knowledge('deleted-old', { dueDate: dayFrom(now, -10) })),
    ] });
    renderLayout();
    const added = addedNotifications();
    expect(added.some(n => n.relatedId === 'live-due-today')).toBe(true);
    expect(added.some(n => n.relatedId === 'live-old' && n.title === '知识条目已自动归档')).toBe(true);
    expect(added.some(n => n.relatedId.startsWith('deleted-'))).toBe(false);
    const archived = mocks.dispatch.mock.calls
      .filter(([action]) => action.type === 'UPDATE_KNOWLEDGE')
      .map(([action]) => action.payload.id as string);
    expect(archived).toEqual(['live-old']);
  });

  it('侧边栏上的数量不统计已删除的事项', () => {
    // 目标、项目中心的数量默认不显示；这里打开开关来验证它们统计得对不对
    setFeature('sideCounts', true);
    mockState = baseState({
      tasks: [task('live-overdue', { dueDate: dayFrom(now, -3) }), withDeletedAt(task('deleted-overdue', { dueDate: dayFrom(now, -3) }))],
      goals: [
        { id: 'g-live', title: '进行中的目标', description: '', type: 'okr', status: 'in_progress', priority: 'medium', parentId: null, level: 0, category: '', appType: 'personal', startDate: '', endDate: '', leaderId: 'li', supporterIds: [], tags: [], keyResults: [], selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', progress: 0, discussionThreadId: null, summary: '', teamId: '__default__', createdAt: AT, updatedAt: AT },
        { id: 'g-deleted', title: '已删除的目标', description: '', type: 'okr', status: 'in_progress', priority: 'medium', parentId: null, level: 0, category: '', appType: 'personal', startDate: '', endDate: '', leaderId: 'li', supporterIds: [], tags: [], keyResults: [], selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', progress: 0, discussionThreadId: null, summary: '', teamId: '__default__', createdAt: AT, updatedAt: AT, deletedAt: AT },
      ],
    });
    const view = renderLayout();
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    const taskButton = within(sidebar).getByRole('button', { name: /任务中心/ });
    expect(taskButton.textContent).toContain('1');
    const goalButton = within(sidebar).getByRole('button', { name: /目标/ });
    expect(goalButton.textContent).toContain('1');
    setFeature('sideCounts', false);
  });
  it('目标、项目中心的角标默认不显示（它们是进行中的数量，不是提醒）；任务中心的逾期角标是提醒，可以在通知里查看和处理', () => {
    mockState = baseState({
      tasks: [task('overdue-1', { dueDate: dayFrom(now, -3) })],
      goals: [{ id: 'g-live', title: '进行中的目标', description: '', type: 'okr', status: 'in_progress', priority: 'medium', parentId: null, level: 0, category: '', appType: 'personal', startDate: '', endDate: '', leaderId: 'li', supporterIds: [], tags: [], keyResults: [], selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', progress: 0, discussionThreadId: null, summary: '', teamId: '__default__', createdAt: AT, updatedAt: AT }],
    });
    const view = renderLayout();
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    expect(within(sidebar).getByRole('button', { name: /任务中心/ }).textContent).toContain('1');
    expect(within(sidebar).getByRole('button', { name: /目标/ }).textContent).not.toContain('1');
    // 通知下拉里列出这条逾期提醒
    fireEvent.click(screen.getByRole('button', { name: '通知' }));
    const list = screen.getByRole('region', { name: '通知列表' });
    expect(within(list).getByTestId('reminder-row').textContent).toContain('overdue-1');
    // 点「全部已读」后，逾期角标消失
    fireEvent.click(within(list).getByTestId('notif-mark-all'));
    expect(within(sidebar).getByRole('button', { name: /任务中心/ }).textContent).not.toContain('1');
  });

  it('逾期提醒可以「稍后提醒」或「忽略」，处理后角标随之消失', () => {
    mockState = baseState({ tasks: [task('overdue-a', { dueDate: dayFrom(now, -3) }), task('overdue-b', { dueDate: dayFrom(now, -2) })] });
    const view = renderLayout();
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    const badge = () => within(sidebar).getByRole('button', { name: /任务中心/ }).textContent;
    expect(badge()).toContain('2');
    fireEvent.click(screen.getByRole('button', { name: '通知' }));
    let list = screen.getByRole('region', { name: '通知列表' });
    fireEvent.change(within(list).getAllByTestId('reminder-snooze')[0], { target: { value: '3h' } });
    expect(badge()).toContain('1');
    list = screen.getByRole('region', { name: '通知列表' });
    fireEvent.click(within(list).getAllByTestId('reminder-dismiss')[0]);
    expect(within(sidebar).getByRole('button', { name: /任务中心/ }).textContent).not.toContain('1');
  });
});

describe('侧边栏底部的「网络离线」一行', () => {
  it('离线时显示「网络离线」；横幅没有被关闭时这一行不能点击', () => {
    mockConnectionMode = 'offline';
    const view = renderLayout();
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    const row = within(sidebar).getByTestId('connection-status');
    expect(row.textContent).toContain('网络离线');
    expect(within(sidebar).queryByTestId('offline-status-reopen')).toBeNull();
  });

  it('横幅关闭后这一行变为可以点击，点一下重新显示横幅', () => {
    mockConnectionMode = 'offline';
    const view = renderLayout();
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    act(() => { dismissOfflineBanner(); });
    const row = within(sidebar).getByTestId('offline-status-reopen');
    expect(row.tagName).toBe('BUTTON');
    expect(row.textContent).toContain('网络离线');
    expect(isOfflineBannerDismissed()).toBe(true);
    fireEvent.click(row);
    // 关闭状态被清除：横幅会重新显示，这一行恢复为不能点击
    expect(isOfflineBannerDismissed()).toBe(false);
    expect(within(sidebar).getByTestId('connection-status').tagName).toBe('DIV');
  });

  it('待同步的数量照常显示在这一行里', () => {
    mockConnectionMode = 'offline';
    localStorage.setItem('tbh-offline-writes', '3');
    const view = renderLayout();
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    expect(within(sidebar).getByTestId('connection-status').textContent).toContain('3项待同步');
  });
});

describe('电脑端右上角悬浮的「新建」按钮', () => {
  const CREATE_LABEL = { task: '创建任务', goal: '创建目标', project: '创建项目' } as const;

  it('开关打开：右上角有圆形的「新建」按钮，提示文字是“新建”', () => {
    renderLayout();
    const button = screen.getByTestId('floating-create');
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('title')).toBe('新建');
    expect(button.getAttribute('aria-label')).toBe('新建');
    expect(button.className).toContain('rounded-full');
  });

  it('开关关闭：不显示这个按钮，顶栏右侧也不留空位', () => {
    setFeature('wbmerge', false);
    const view = renderLayout();
    expect(screen.queryByTestId('floating-create-root')).toBeNull();
    const header = view.container.querySelector('header') as HTMLElement;
    expect(header.className).not.toContain('md:pr-[76px]');
  });

  it('开关打开时顶栏右侧留出位置，按钮不会挡住主题切换、通知等操作', () => {
    const view = renderLayout();
    const header = view.container.querySelector('header') as HTMLElement;
    expect(header.className).toContain('md:pr-[76px]');
  });

  it('正在使用时切换开关，按钮立即出现或消失', () => {
    setFeature('wbmerge', false);
    renderLayout();
    expect(screen.queryByTestId('floating-create')).toBeNull();
    act(() => { setFeature('wbmerge', true); });
    expect(screen.getByTestId('floating-create')).toBeTruthy();
    act(() => { setFeature('wbmerge', false); });
    expect(screen.queryByTestId('floating-create')).toBeNull();
  });

  it.each([
    ['新建任务', 'task'],
    ['新建项目', 'project'],
    ['新建目标', 'goal'],
  ] as const)('点「%s」打开快速新建窗口，并预设为对应的类型', (label, kind) => {
    renderLayout('tasks');
    fireEvent.click(screen.getByTestId('floating-create'));
    fireEvent.click(screen.getByRole('menuitem', { name: label }));
    const dialog = screen.getByRole('dialog', { name: '快速创建' });
    expect(within(dialog).getByRole('button', { name: CREATE_LABEL[kind] })).toBeTruthy();
    // 选完以后菜单收起
    expect(screen.queryByTestId('floating-create-menu')).toBeNull();
  });

  it('菜单收起后再点一次按钮可以重新打开', () => {
    renderLayout();
    fireEvent.click(screen.getByTestId('floating-create'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('floating-create-menu')).toBeNull();
    fireEvent.click(screen.getByTestId('floating-create'));
    expect(screen.getByTestId('floating-create-menu')).toBeTruthy();
  });
});

describe('布局切换放在侧边栏底部', () => {
  it('两个选项并排：「现有布局」和「新布局（试用）」；没有保存过选择时是现有布局', () => {
    const view = renderLayout();
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    const switcher = within(sidebar).getByTestId('nav-layout-switch');
    expect(within(switcher).getByTestId('nav-layout-toggle-current').textContent).toBe('现有布局');
    expect(within(switcher).getByTestId('nav-layout-toggle').textContent).toBe('新布局（试用）');
    expect(within(switcher).getByTestId('nav-layout-toggle-current').getAttribute('aria-pressed')).toBe('true');
    expect(within(switcher).getByTestId('nav-layout-toggle').getAttribute('aria-pressed')).toBe('false');
  });

  it('位置在侧边栏底部、「帮助与更新说明」上方，导航入口之后', () => {
    // 「帮助与更新说明」只对管理员开放，这里用管理员身份查看
    mockState = { ...mockState, currentUser: { ...MEMBER, id: 'admin1', name: '张明', avatar: '张', role: 'admin' } };
    const view = renderLayout();
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    const switcher = within(sidebar).getByTestId('nav-layout-switch');
    const nav = within(sidebar).getByRole('navigation', { name: '侧边栏' });
    const help = within(sidebar).getByTestId('nav-help');
    // nav 在 switcher 之前，help 在 switcher 之后
    expect(nav.compareDocumentPosition(switcher) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(switcher.compareDocumentPosition(help) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('点「新布局（试用）」保存选择并切换到新布局', () => {
    const view = renderLayout();
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    fireEvent.click(within(sidebar).getByTestId('nav-layout-toggle'));
    expect(localStorage.getItem('tbh-nav-layout')).toBe('optimized');
    expect(screen.getByTestId('demo-shell')).toBeTruthy();
  });

  it('收窄或隐藏侧边栏时不显示切换', () => {
    localStorage.setItem('tbh-sidebar-mode', 'narrow');
    const view = renderLayout();
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    expect(within(sidebar).queryByTestId('nav-layout-switch')).toBeNull();
  });
});

describe('逾期提醒：开关关闭后恢复原样', () => {
  const task = (id: string, patch: Partial<Task>): Task => ({
    id, title: id, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium', leaderId: 'li',
    supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: null, reminderDate: null, completedAt: null,
    subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null, discussionThreadId: null,
    summary: '', teamId: '__default__', createdAt: AT, updatedAt: AT, ...patch,
  });
  const now = Date.now();
  const overdue = (id: string) => task(id, { dueDate: dayFrom(now, -3) });

  /** 原来的样子：角标是本人逾期任务的数量，通知下拉的标题是「通知」，里面没有「提醒」一节 */
  function expectOriginal() {
    const view = renderLayout();
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    expect(within(sidebar).getByRole('button', { name: /任务中心/ }).textContent).toContain('1');
    fireEvent.click(screen.getByRole('button', { name: '通知' }));
    const list = screen.getByRole('region', { name: '通知列表' });
    expect(within(list).getByText('通知')).toBeTruthy();
    expect(within(list).queryByTestId('reminder-list')).toBeNull();
    expect(within(list).queryByTestId('notif-mark-all')).toBeNull();
    expect(list.textContent).toContain('暂无通知');
  }

  it('「逾期提醒」开关关闭：恢复原来的角标和通知下拉，「忽略」过的任务也照常计数', () => {
    setFeature('reminders', false);
    dismissItem({ id: 'overdue-1', kind: 'overdue', title: '', detailType: 'task', detailId: 'overdue-1', taskId: 'overdue-1', commentId: null, priority: 1, goalId: null, goalTitle: null, goalProgress: null } as never, inboxStorage('li'));
    mockState = baseState({ tasks: [overdue('overdue-1')] });
    expectOriginal();
  });

  it('新功能总开关关闭：同样恢复原样', () => {
    setMaster(false);
    mockState = baseState({ tasks: [overdue('overdue-1')] });
    expectOriginal();
    setMaster(true);
  });

  it('开关打开时，「忽略」过的任务不再计数', () => {
    setFeature('reminders', true);
    dismissItem({ id: 'overdue-1', kind: 'overdue', title: '', detailType: 'task', detailId: 'overdue-1', taskId: 'overdue-1', commentId: null, priority: 1, goalId: null, goalTitle: null, goalProgress: null } as never, inboxStorage('li'));
    const view = renderLayout();
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    expect(within(sidebar).getByRole('button', { name: /任务中心/ }).textContent).not.toContain('1');
  });
});

describe('逾期提醒：「全部已读」与打开任务', () => {
  const task = (id: string): Task => ({
    id, title: id, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium', leaderId: 'li',
    supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: dayFrom(Date.now(), -3), reminderDate: null, completedAt: null,
    subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null, discussionThreadId: null,
    summary: '', teamId: '__default__', createdAt: AT, updatedAt: AT,
  });

  it('24 小时内连续两次点「全部已读」：之前已读的提醒不会重新出现', () => {
    mockState = baseState({ tasks: [task('overdue-a')] });
    const view = renderLayout();
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    const badge = () => within(sidebar).getByRole('button', { name: /任务中心/ }).textContent;
    expect(badge()).toContain('1');
    fireEvent.click(screen.getByRole('button', { name: '通知' }));
    fireEvent.click(screen.getByTestId('notif-mark-all'));
    expect(badge()).not.toContain('1');
    // 之后又有一项逾期：只计数新的这一项
    mockState = baseState({ tasks: [task('overdue-a'), task('overdue-b')] });
    view.rerender(<Layout currentPage="dashboard" onPageChange={vi.fn()} currentUser={MEMBER}>页面内容</Layout>);
    expect(badge()).toContain('1');
    // 通知下拉还开着，直接再点一次「全部已读」：两项都不计数，而不是变回 2
    fireEvent.click(screen.getByTestId('notif-mark-all'));
    expect(badge()).not.toContain('1');
    expect(badge()).not.toContain('2');
  });

  it('以前管理员查看成员界面时发出的通知不再显示，也不计入未读', () => {
    mockState = baseState({ notifications: [{ id: 'view-1700000000000', type: 'assigned', title: '管理员查看了你的个人界面', message: '', relatedId: '', relatedType: 'note', memberId: 'boss', read: false, createdAt: '2026-12-09T08:00:00.000Z' }] });
    const view = renderLayout();
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    expect(within(sidebar).queryByText('1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '通知' }));
    expect(screen.queryByText('管理员查看了你的个人界面')).toBeNull();
  });

  it('点提醒标题：任务页不是当前页面时，请求留给任务页，等它显示后再打开这条任务', () => {
    mockState = baseState({ tasks: [task('overdue-1')] });
    const onPageChange = vi.fn();
    renderLayout('dashboard', onPageChange);
    fireEvent.click(screen.getByRole('button', { name: '通知' }));
    fireEvent.click(screen.getByTestId('reminder-open'));
    expect(onPageChange).toHaveBeenCalledWith('tasks');
    // 任务页显示出来（开始监听）时取回这个请求
    const open = vi.fn();
    openPendingDetail('task', open);
    expect(open).toHaveBeenCalledWith('overdue-1');
  });

  it('已经停在任务页时点提醒标题：立即打开这条任务，请求不留给下一个页面', () => {
    mockState = baseState({ tasks: [task('overdue-1')] });
    const listener = vi.fn();
    window.addEventListener(OPEN_DETAIL_EVENT, listener);
    try {
      renderLayout('tasks', vi.fn());
      fireEvent.click(screen.getByRole('button', { name: '通知' }));
      fireEvent.click(screen.getByTestId('reminder-open'));
      expect(listener).toHaveBeenCalledTimes(1);
      const open = vi.fn();
      openPendingDetail('task', open);
      expect(open).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(OPEN_DETAIL_EVENT, listener);
    }
  });
});
