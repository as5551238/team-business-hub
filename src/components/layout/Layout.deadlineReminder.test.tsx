/**
 * 定时检查里的「即将到期」提醒
 * - 同一事项在同一截止日期只推送一次：之后每分钟的检查不再重复发浏览器通知和推送
 * - 截止日期改了以后，按新的截止日期再提醒一次
 * - 同一条任务上的其他通知不影响它；不同的事项各提醒一次
 * - 「已逾期」同样只提醒一次（原有行为，保持不变）
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { AppState, Member, Notification, Task } from '@/types';
import type { ConnectionMode } from '@/store/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setMaster } from '@/lib/assistant/core';

// jsdom 没有 matchMedia：侧边栏宽度、主题和「是否已安装」的检测会用到，这里替换成空实现
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));
let mockState: AppState;
const mockConnectionMode: ConnectionMode = 'local';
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
// 提醒生成后的推送（微信、浏览器通知）不需要在测试里真的发出去，只记录调用了几次
vi.mock('@/lib/pushEventEngine', () => ({ pushTaskEvent: vi.fn(), pushGoalEvent: vi.fn(), pushRiskAlert: vi.fn() }));
vi.mock('@/lib/browserNotify', () => ({ sendBrowserNotification: vi.fn(), requestNotificationPermission: vi.fn(), isNotificationSupported: () => false }));
vi.mock('@/supabase/wechat', () => ({ isWeChatEnabled: () => false, sendWeChatMessage: vi.fn() }));
// 新布局（试用）的界面由演示外壳渲染，这里只需要一个占位
vi.mock('@/components/demoLayout/DemoShell', () => ({ DemoShell: ({ children }: { children?: ReactNode }) => <div data-testid="demo-shell">{children}</div> }));

import Layout from './Layout';
import { pushTaskEvent } from '@/lib/pushEventEngine';
import { sendBrowserNotification } from '@/lib/browserNotify';

const MEMBER: Member = {
  id: 'li', name: '李聪', nickname: '', wechatId: '', phone: '', email: '', role: 'member', department: '', avatar: '李',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const AT = '2026-12-01T00:00:00.000Z';
const DAY = 86400000;
/** 以某个时间为基准，前后移动几天，得到“日期”格式的字符串 */
const dayFrom = (base: number, offset: number) => new Date(base + offset * DAY).toISOString().split('T')[0];

const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id, title: id, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium', leaderId: 'li',
  supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: null, reminderDate: null, completedAt: null,
  subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null, discussionThreadId: null,
  summary: '', teamId: '__default__', createdAt: AT, updatedAt: AT, ...patch,
});

function baseState(extra: Partial<AppState> = {}): AppState {
  return ensureAppStateDefaults({ members: [MEMBER], currentUser: MEMBER, viewingMemberId: 'li', currentTeamId: '__default__', ...extra } as AppState);
}

/** 与状态容器一致：加入通知时，同一编号的通知已经存在就不重复加入 */
function applyNotification(action: { type: string; payload?: Notification }): void {
  if (action.type !== 'ADD_NOTIFICATION' || !action.payload) return;
  const added = action.payload;
  if (mockState.notifications.some(n => n.id === added.id)) return;
  mockState = { ...mockState, notifications: [added, ...mockState.notifications] };
}

type RenderResult = ReturnType<typeof renderLayout>;
function renderLayout() {
  return render(<Layout currentPage="dashboard" onPageChange={vi.fn()} currentUser={MEMBER}>页面内容</Layout>);
}
/** 状态变化后界面会重新渲染，定时检查读到的才是最新的通知列表；这里模拟这一次刷新 */
function refresh(view: RenderResult) {
  view.rerender(<Layout currentPage="dashboard" onPageChange={vi.fn()} currentUser={MEMBER}>页面内容</Layout>);
}
/** 过一分钟：定时检查再运行一次。先按上一次检查后的状态刷新界面，再推进时间 */
function nextMinute(view: RenderResult) {
  refresh(view);
  act(() => { vi.advanceTimersByTime(60000); });
}
/** 加入通知列表的「任务即将到期」提醒 */
function approachingRecords() {
  return mocks.dispatch.mock.calls
    .filter(([action]) => action.type === 'ADD_NOTIFICATION' && action.payload.title === '任务即将到期')
    .map(([action]) => action.payload as Notification);
}
/** 发出的「任务即将到期」浏览器通知 */
function browserPushes() {
  return vi.mocked(sendBrowserNotification).mock.calls.filter(([title]) => title === '任务即将到期');
}
/** 某个事项发出的外部推送（「即将到期」按提醒类型推送） */
function externalPushes(taskId: string) {
  return vi.mocked(pushTaskEvent).mock.calls.filter(([type, item]) => type === 'reminder' && item.id === taskId);
}

beforeEach(() => {
  vi.useFakeTimers();
  // 每个用例单独统计推送和通知的次数
  vi.clearAllMocks();
  mocks.dispatch.mockReset();
  mocks.dispatch.mockImplementation(action => { applyNotification(action); });
  localStorage.clear();
  setMaster(true);
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1280 });
  mockState = baseState();
});
afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers(); });

describe('定时检查：「即将到期」只推送一次', () => {
  it('同一事项在同一截止日期只推送一次：之后每分钟的检查不再重复推送', () => {
    const now = Date.now();
    mockState = baseState({ tasks: [task('due-soon', { dueDate: dayFrom(now, 2) })] });
    const view = renderLayout();
    // 第一次检查：生成提醒，推送一次
    expect(browserPushes()).toHaveLength(1);
    expect(externalPushes('due-soon')).toHaveLength(1);
    expect(approachingRecords()).toHaveLength(1);
    // 之后每分钟检查一次：不再重复
    nextMinute(view);
    nextMinute(view);
    expect(browserPushes()).toHaveLength(1);
    expect(externalPushes('due-soon')).toHaveLength(1);
    expect(approachingRecords()).toHaveLength(1);
  });

  it('截止日期改了以后，按新的截止日期再提醒一次', () => {
    const now = Date.now();
    const firstDue = dayFrom(now, 2);
    const secondDue = dayFrom(now, 3);
    mockState = baseState({ tasks: [task('due-soon', { dueDate: firstDue })] });
    const view = renderLayout();
    nextMinute(view);
    expect(browserPushes()).toHaveLength(1);
    // 把截止日期从 2 天后改到 3 天后
    mockState = { ...mockState, tasks: [task('due-soon', { dueDate: secondDue })] };
    refresh(view);
    nextMinute(view);
    expect(browserPushes()).toHaveLength(2);
    expect(browserPushes()[1][1]?.body).toContain(secondDue);
    // 新的截止日期也只提醒一次
    nextMinute(view);
    expect(browserPushes()).toHaveLength(2);
  });

  it('同一条任务上的其他通知不影响「即将到期」的提醒；不同的事项各提醒一次', () => {
    const now = Date.now();
    const otherNotice: Notification = {
      id: 'n-blocked', type: 'sync', title: '任务被阻塞', message: '「due-soon」的前置任务尚未完成', relatedId: 'due-soon',
      relatedType: 'task', memberId: 'li', read: true, createdAt: AT,
    };
    mockState = baseState({
      tasks: [task('due-soon', { dueDate: dayFrom(now, 2) }), task('due-later', { dueDate: dayFrom(now, 3) })],
      notifications: [otherNotice],
    });
    const view = renderLayout();
    nextMinute(view);
    expect(browserPushes()).toHaveLength(2);
    expect(externalPushes('due-soon')).toHaveLength(1);
    expect(externalPushes('due-later')).toHaveLength(1);
  });

  it('「已逾期」同样只提醒一次（原有行为）', () => {
    const now = Date.now();
    mockState = baseState({ tasks: [task('overdue', { dueDate: dayFrom(now, -3) })] });
    const view = renderLayout();
    nextMinute(view);
    nextMinute(view);
    const overduePushes = vi.mocked(pushTaskEvent).mock.calls.filter(([type, item]) => type === 'overdue' && item.id === 'overdue');
    const overdueRecords = mocks.dispatch.mock.calls.filter(([action]) => action.type === 'ADD_NOTIFICATION' && action.payload.title === '任务已逾期');
    expect(overduePushes).toHaveLength(1);
    expect(overdueRecords).toHaveLength(1);
  });
});
