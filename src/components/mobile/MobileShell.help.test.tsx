/**
 * 「帮助与更新说明」在移动壳层里的登记：它是从「我的」进入的子页面，
 * 所以要有返回栏和中文标题，并让「我的」保持高亮。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppState, Member } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { isSubPage, pageToTab, SUB_PAGE_LABELS } from '@/lib/mobileNav';
import { setFeature, setMaster } from '@/lib/assistant/core';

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

beforeEach(() => {
  mocks.dispatch.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  setMaster(true);
  // 这个文件从「我的」等页面开始验证；「四象限新样式与手机端四象限首页」打开时，打开应用会直接进入「任务」，这里按关闭验证
  setFeature('qHome', false);
  setFeature('help', true);
  mockState = ensureAppStateDefaults({ members: [MEMBER], currentUser: MEMBER, viewingMemberId: 'li', currentTeamId: '__default__' } as AppState);
});
afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); });

describe('移动壳层：帮助与更新说明作为子页面', () => {
  it('登记为子页面：有中文标题，从「我的」进入', () => {
    expect(isSubPage('help')).toBe(true);
    expect(pageToTab('help')).toBe('me');
    expect(SUB_PAGE_LABELS.help).toBe('帮助与更新说明');
  });

  it('顶部显示返回栏和标题，页面内容显示在下面；点「返回」回到「我的」', () => {
    const onPageChange = vi.fn();
    render(<MobileShell currentPage="help" onPageChange={onPageChange}>帮助页面内容</MobileShell>);
    const header = screen.getByRole('banner');
    expect(within(header).getByText('帮助与更新说明')).toBeTruthy();
    expect(screen.getByText('帮助页面内容')).toBeTruthy();

    fireEvent.click(within(header).getByRole('button', { name: '返回' }));
    expect(onPageChange).toHaveBeenCalledWith('dashboard');
  });
});

describe('移动壳层的通知列表：没有关联事项的通知', () => {
  it('成员提交的使用反馈没有关联事项：点一下只关闭通知列表，不跳转页面', () => {
    const onPageChange = vi.fn();
    mockState = ensureAppStateDefaults({
      members: [MEMBER], currentUser: MEMBER, viewingMemberId: 'li', currentTeamId: '__default__',
      notifications: [{ id: 'nfb_f1_boss', type: 'assigned', title: '收到一条使用反馈', message: '李聪 提交了反馈', relatedId: '', relatedType: 'note', memberId: 'li', read: false, createdAt: '2026-12-09T08:00:00.000Z' }],
    } as AppState);
    render(<MobileShell currentPage="dashboard" onPageChange={onPageChange}>内容</MobileShell>);
    fireEvent.click(screen.getByRole('button', { name: /通知/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: '通知' })).getByText('收到一条使用反馈'));
    expect(screen.queryByRole('dialog', { name: '通知' })).toBeNull();
    expect(onPageChange).not.toHaveBeenCalled();
    // 只标记为已读
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'MARK_NOTIFICATION_READ', payload: 'nfb_f1_boss' });
  });

  it('原有类型的通知里没有关联事项的（例如同步失败），点击后与原来一样跳转到对应的页面', () => {
    const onPageChange = vi.fn();
    mockState = ensureAppStateDefaults({
      members: [MEMBER], currentUser: MEMBER, viewingMemberId: 'li', currentTeamId: '__default__',
      notifications: [{ id: 'err-1700000000000', type: 'error', title: '同步失败', message: '数据同步失败，已自动重试。请检查网络后刷新页面。', relatedId: '', relatedType: 'note', memberId: '', read: false, createdAt: '2026-12-09T08:00:00.000Z' }],
    } as AppState);
    render(<MobileShell currentPage="dashboard" onPageChange={onPageChange}>内容</MobileShell>);
    fireEvent.click(screen.getByRole('button', { name: /通知/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: '通知' })).getByText('同步失败'));
    expect(screen.queryByRole('dialog', { name: '通知' })).toBeNull();
    // 与改动前相同：关联类型是「笔记」的通知，在手机端跳转到任务页
    expect(onPageChange).toHaveBeenCalledWith('tasks');
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'MARK_NOTIFICATION_READ', payload: 'err-1700000000000' });
  });

  it('有关联事项的通知照常跳转', () => {
    const onPageChange = vi.fn();
    mockState = ensureAppStateDefaults({
      members: [MEMBER], currentUser: MEMBER, viewingMemberId: 'li', currentTeamId: '__default__',
      notifications: [{ id: 'n1', type: 'assigned', title: '你被指派了新事项', message: '有一条新任务', relatedId: 't1', relatedType: 'task', memberId: 'li', read: false, createdAt: '2026-12-09T08:00:00.000Z' }],
    } as AppState);
    render(<MobileShell currentPage="dashboard" onPageChange={onPageChange}>内容</MobileShell>);
    fireEvent.click(screen.getByRole('button', { name: /通知/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: '通知' })).getByText('你被指派了新事项'));
    expect(onPageChange).toHaveBeenCalledWith('tasks');
  });
});
