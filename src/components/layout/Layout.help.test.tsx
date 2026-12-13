/**
 * 现有布局的侧边栏：「帮助与更新说明」入口
 * 所有角色都能用，放在侧边栏底部；入口受同名开关控制，关闭后不显示
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppState, Member } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';

// jsdom 没有 matchMedia：侧边栏宽度、主题和「是否已安装」的检测会用到，这里替换成空实现
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));
let mockState: AppState;
vi.mock('@/store/useStore', () => ({
  useStore: () => ({
    state: mockState, dispatch: mocks.dispatch, connectSupabase: vi.fn(), connectionMode: 'local', stateRef: { current: mockState },
    undoInfo: { canUndo: false, canRedo: false, undoLabel: null, redoLabel: null },
  }),
}));
// 在线协作需要网络通道，这里替换成空实现
vi.mock('@/lib/collab', () => ({
  useCollabPresence: () => ({ onlineUsers: [], updateCursor: () => {} }),
}));

import Layout from './Layout';

const MEMBER: Member = {
  id: 'li', name: '李聪', nickname: '', wechatId: '', phone: '', email: '', role: 'member', department: '', avatar: '李',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
/** 管理员：「帮助与更新说明」只对管理员开放 */
const ADMIN: Member = { ...MEMBER, id: 'admin1', name: '张明', avatar: '张', role: 'admin' };
function asAdmin() { mockState = { ...mockState, currentUser: ADMIN, members: [ADMIN, ...mockState.members.filter(m => m.id !== ADMIN.id)] }; }


type LayoutProps = Parameters<typeof Layout>[0];

function renderLayout(page: LayoutProps['currentPage'], onPageChange = vi.fn()) {
  return render(<Layout currentPage={page} onPageChange={onPageChange} currentUser={MEMBER}>页面内容</Layout>);
}

beforeEach(() => {
  mocks.dispatch.mockReset();
  localStorage.clear();
  setMaster(true);
  setFeature('help', true);
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1280 });
  mockState = ensureAppStateDefaults({ members: [MEMBER], currentUser: MEMBER, viewingMemberId: 'li', currentTeamId: '__default__' } as AppState);
});
afterEach(() => { cleanup(); localStorage.clear(); });

/** 打开右上角的通知列表 */
function openNotifications() {
  fireEvent.click(screen.getByRole('button', { name: '通知' }));
  return screen.getByRole('region', { name: '通知列表' });
}

describe('现有布局的侧边栏：帮助与更新说明的入口', () => {
  it('入口在侧边栏底部，点击后跳转到帮助页面', () => {
    asAdmin();
    const onPageChange = vi.fn();
    const view = renderLayout('dashboard', onPageChange);
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    const entry = within(sidebar).getByTestId('nav-help');
    expect(entry.textContent).toContain('帮助与更新说明');
    fireEvent.click(entry);
    expect(onPageChange).toHaveBeenCalledWith('help');
  });

  it('打开帮助页面时入口显示为当前页面，页面名称是「帮助与更新说明」', () => {
    asAdmin();
    const view = renderLayout('help');
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    expect(within(sidebar).getByTestId('nav-help').getAttribute('aria-current')).toBe('page');
  });

  it('帮助开关关闭时没有入口', () => {
    setFeature('help', false);
    const view = renderLayout('dashboard');
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    expect(within(sidebar).queryByTestId('nav-help')).toBeNull();
  });

  it('员工看不到入口（只对管理员开放）', () => {
    const view = renderLayout('dashboard');
    const sidebar = view.container.querySelector('aside') as HTMLElement;
    expect(within(sidebar).queryByTestId('nav-help')).toBeNull();
  });

  it('正在使用时切换开关，入口立即出现或消失', () => {
    asAdmin();
    setFeature('help', false);
    renderLayout('dashboard');
    expect(screen.queryByTestId('nav-help')).toBeNull();
    act(() => { setFeature('help', true); });
    expect(screen.getByTestId('nav-help')).toBeTruthy();
    act(() => { setFeature('help', false); });
    expect(screen.queryByTestId('nav-help')).toBeNull();
  });

  it('新手引导不再自动弹出：首次使用（没有完成标记）时侧边栏里也没有引导向导', () => {
    localStorage.removeItem('tbh-onboarded');
    renderLayout('dashboard');
    expect(screen.queryByRole('dialog', { name: '引导向导' })).toBeNull();
  });
});

describe('现有布局的通知列表：没有关联事项的通知', () => {
  it('成员提交的使用反馈没有关联事项：点一下只标记为已读，不跳转页面', () => {
    const onPageChange = vi.fn();
    mockState = ensureAppStateDefaults({
      members: [MEMBER], currentUser: MEMBER, viewingMemberId: 'li', currentTeamId: '__default__',
      notifications: [{ id: 'nfb_f1_boss', type: 'assigned', title: '收到一条使用反馈', message: '李聪 在「帮助与更新说明」里提交了反馈：导出时少了一列', relatedId: '', relatedType: 'note', memberId: 'li', read: false, createdAt: '2026-12-09T08:00:00.000Z' }],
    } as AppState);
    renderLayout('dashboard', onPageChange);
    fireEvent.click(within(openNotifications()).getByText('收到一条使用反馈'));
    expect(onPageChange).not.toHaveBeenCalled();
    // 只标记为已读
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'MARK_NOTIFICATION_READ', payload: 'nfb_f1_boss' });
  });

  it('有关联事项的通知照常跳转到对应的页面', () => {
    const onPageChange = vi.fn();
    mockState = ensureAppStateDefaults({
      members: [MEMBER], currentUser: MEMBER, viewingMemberId: 'li', currentTeamId: '__default__',
      notifications: [{ id: 'n1', type: 'assigned', title: '你被指派了新事项', message: '有一条新任务', relatedId: 't1', relatedType: 'task', memberId: 'li', read: false, createdAt: '2026-12-09T08:00:00.000Z' }],
    } as AppState);
    renderLayout('dashboard', onPageChange);
    fireEvent.click(within(openNotifications()).getByText('你被指派了新事项'));
    expect(onPageChange).toHaveBeenCalledWith('tasks');
  });

  it('原有类型的通知里没有关联事项的（例如同步失败），点击后与原来一样跳转到对应的页面', () => {
    const onPageChange = vi.fn();
    mockState = ensureAppStateDefaults({
      members: [MEMBER], currentUser: MEMBER, viewingMemberId: 'li', currentTeamId: '__default__',
      notifications: [{ id: 'err-1700000000000', type: 'error', title: '同步失败', message: '数据同步失败，已自动重试。请检查网络后刷新页面。', relatedId: '', relatedType: 'note', memberId: '', read: false, createdAt: '2026-12-09T08:00:00.000Z' }],
    } as AppState);
    renderLayout('dashboard', onPageChange);
    fireEvent.click(within(openNotifications()).getByText('同步失败'));
    expect(onPageChange).toHaveBeenCalledWith('knowledge');
  });

  it('以前管理员查看成员界面时发出的通知不再显示，也不计入未读', () => {
    const onPageChange = vi.fn();
    mockState = ensureAppStateDefaults({
      members: [MEMBER], currentUser: MEMBER, viewingMemberId: 'li', currentTeamId: '__default__',
      notifications: [{ id: 'view-abc123', type: 'mentioned', title: '管理员查看了你的个人界面', message: '张明 查看了你的个人界面。管理员查看会留下记录。', relatedId: '', relatedType: 'note', memberId: 'li', read: false, createdAt: '2026-12-09T08:00:00.000Z' }],
    } as AppState);
    renderLayout('dashboard', onPageChange);
    fireEvent.click(screen.getByRole('button', { name: '通知' }));
    const list = screen.getByRole('region', { name: '通知列表' });
    expect(within(list).queryByText('管理员查看了你的个人界面')).toBeNull();
    expect(within(list).getByText('暂无通知')).toBeTruthy();
    expect(screen.queryByTestId('notif-mark-all')).toBeNull();
  });
});
