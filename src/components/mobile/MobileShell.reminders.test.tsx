/**
 * 移动壳层的通知与「任务」角标，与电脑端侧栏保持一致：
 * - 「任务」角标是本人还没有处理的逾期提醒数（不是未读通知数；未读通知数显示在铃铛上）
 * - 通知列表里有「提醒」一节，可以稍后提醒、忽略，「全部已读」后角标消失
 * - 以前管理员查看成员界面时发出的通知不再显示、不计入未读
 * - 「逾期提醒」开关关闭后恢复原样
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppState, Member, Notification, Task } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { toLocalDateISO } from '@/lib/localDate';
import { openPendingDetail } from '@/lib/openDetail';

// jsdom 没有 matchMedia：视口判断和「是否已安装」的检测会用到，这里替换成手机宽度的空实现
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

let mockState: AppState;
const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mocks.dispatch }),
}));

import { MobileShell } from './MobileShell';

const MEMBER: Member = {
  id: 'li', name: '李聪', nickname: '', wechatId: '', phone: '', email: '', role: 'member', department: '', avatar: '李',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const AT = '2026-12-01T00:00:00.000Z';
const DAY = 86400000;

const task = (id: string): Task => ({
  id, title: id, description: '', projectId: null, goalId: null, parentId: null, status: 'todo', priority: 'medium', leaderId: 'li',
  supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: toLocalDateISO(new Date(Date.now() - 3 * DAY)), reminderDate: null, completedAt: null,
  subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null, discussionThreadId: null,
  summary: '', teamId: '__default__', createdAt: AT, updatedAt: AT,
} as Task);
const notice = (id: string, title: string): Notification => ({ id, type: 'assigned', title, message: '', relatedId: '', relatedType: 'note', memberId: 'boss', read: false, createdAt: '2026-12-09T08:00:00.000Z' });

function stateWith(extra: Partial<AppState>) {
  return ensureAppStateDefaults({ members: [MEMBER], currentUser: MEMBER, viewingMemberId: 'li', currentTeamId: '__default__', ...extra } as AppState);
}
function renderShell(currentPage = 'dashboard', onPageChange = vi.fn()) {
  return render(<MobileShell currentPage={currentPage} onPageChange={onPageChange}>内容</MobileShell>);
}
const taskBadge = () => screen.queryByTestId('tab-badge-tasks')?.textContent ?? null;
const bell = () => screen.getByRole('button', { name: /通知/ });

beforeEach(() => {
  mocks.dispatch.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  setMaster(true);
  // 这个文件验证的是逾期提醒的角标；「手机端快捷操作与任务数量」打开后角标改为今天待处理的任务数，这里按关闭验证原来的做法
  setFeature('mGest', false);
  setFeature('reminders', true);
  mockState = stateWith({});
});
afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); });

describe('移动壳层：通知与「任务」角标', () => {
  it('以前管理员查看成员界面时发出的通知不再显示，也不计入未读', () => {
    mockState = stateWith({ notifications: [notice('view-1700000000000', '管理员查看了你的个人界面')] });
    renderShell();
    expect(bell().getAttribute('aria-label')).toBe('通知');
    fireEvent.click(bell());
    const dialog = screen.getByRole('dialog', { name: '通知' });
    expect(within(dialog).queryByText('管理员查看了你的个人界面')).toBeNull();
    expect(within(dialog).getByText('暂无通知')).toBeTruthy();
  });

  it('「任务」角标是本人还没有处理的逾期任务数（与电脑端侧栏相同）；未读通知数显示在铃铛上', () => {
    mockState = stateWith({ tasks: [task('overdue-1')], notifications: [notice('n1', '你被指派了新事项'), notice('n2', '有一条新任务')] });
    renderShell();
    expect(taskBadge()).toBe('1');
    expect(bell().getAttribute('aria-label')).toBe('通知，2 条未读');
  });

  it('别人的逾期任务不计入「任务」角标', () => {
    mockState = stateWith({ tasks: [{ ...task('others'), leaderId: 'boss' } as Task] });
    renderShell();
    expect(taskBadge()).toBeNull();
  });

  it('通知列表里有「提醒」一节：可以稍后提醒、忽略；点「全部已读」后任务角标消失', () => {
    mockState = stateWith({ tasks: [task('overdue-a'), task('overdue-b'), task('overdue-c')] });
    renderShell();
    expect(taskBadge()).toBe('3');
    fireEvent.click(bell());
    let dialog = screen.getByRole('dialog', { name: '通知' });
    expect(within(dialog).getByRole('heading', { name: '通知与提醒' })).toBeTruthy();
    expect(within(dialog).getAllByTestId('reminder-row')).toHaveLength(3);

    fireEvent.change(within(dialog).getAllByTestId('reminder-snooze')[0], { target: { value: '3h' } });
    expect(taskBadge()).toBe('2');
    dialog = screen.getByRole('dialog', { name: '通知' });
    fireEvent.click(within(dialog).getAllByTestId('reminder-dismiss')[0]);
    expect(taskBadge()).toBe('1');

    fireEvent.click(within(dialog).getByTestId('notif-mark-all'));
    expect(taskBadge()).toBeNull();
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'MARK_ALL_NOTIFICATIONS_READ' });
  });

  it('点提醒标题：跳到任务页，请求留给任务页，等它显示后再打开这条任务', () => {
    const onPageChange = vi.fn();
    mockState = stateWith({ tasks: [task('overdue-1')] });
    renderShell('dashboard', onPageChange);
    fireEvent.click(bell());
    fireEvent.click(screen.getByTestId('reminder-open'));
    expect(onPageChange).toHaveBeenCalledWith('tasks');
    expect(screen.queryByRole('dialog', { name: '通知' })).toBeNull();
    const open = vi.fn();
    openPendingDetail('task', open);
    expect(open).toHaveBeenCalledWith('overdue-1');
  });

  it('「逾期提醒」开关关闭后恢复原样：通知列表里没有「提醒」一节，角标是逾期任务的数量', () => {
    setFeature('reminders', false);
    mockState = stateWith({ tasks: [task('overdue-1')] });
    renderShell();
    expect(taskBadge()).toBe('1');
    fireEvent.click(bell());
    const dialog = screen.getByRole('dialog', { name: '通知' });
    expect(within(dialog).getByRole('heading', { name: '通知' })).toBeTruthy();
    expect(within(dialog).queryByTestId('reminder-list')).toBeNull();
    expect(within(dialog).queryByTestId('notif-mark-all')).toBeNull();
  });

  it('新功能总开关关闭后同样恢复原样', () => {
    setMaster(false);
    mockState = stateWith({ tasks: [task('overdue-1')] });
    renderShell();
    expect(taskBadge()).toBe('1');
    fireEvent.click(bell());
    expect(within(screen.getByRole('dialog', { name: '通知' })).queryByTestId('reminder-list')).toBeNull();
    setMaster(true);
  });
});
