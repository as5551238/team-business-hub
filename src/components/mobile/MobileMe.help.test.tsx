/**
 * 移动端「我的」页面：「系统」分组里的「帮助与更新说明」入口
 * 所有角色都能用；入口受同名开关控制，关闭后不显示
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppState, Member } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';

// jsdom 没有 matchMedia：主题和「是否已安装」的检测会用到，这里替换成空实现
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

let mockState: AppState;
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: vi.fn() }),
}));

import { MobileMe } from './MobileMe';

const MEMBER: Member = {
  id: 'li', name: '李聪', nickname: '', wechatId: '', phone: '', email: '', role: 'member', department: '', avatar: '李',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
/** 管理员：「帮助与更新说明」只对管理员开放 */
const ADMIN: Member = { ...MEMBER, id: 'admin1', name: '张明', avatar: '张', role: 'admin' };
function asAdmin() { mockState = { ...mockState, currentUser: ADMIN, members: [ADMIN, ...mockState.members.filter(m => m.id !== ADMIN.id)] }; }

beforeEach(() => {
  localStorage.clear();
  setMaster(true);
  setFeature('help', true);
  mockState = ensureAppStateDefaults({ members: [MEMBER], currentUser: MEMBER } as AppState);
});
afterEach(() => { cleanup(); localStorage.clear(); });

describe('移动端「我的」：帮助与更新说明的入口', () => {
  it('管理员：入口在「系统」分组里；点击后跳转到帮助页面', () => {
    asAdmin();
    const onNavigate = vi.fn();
    render(<MobileMe onNavigate={onNavigate} />);
    const system = screen.getByRole('region', { name: '系统' });
    const entry = within(system).getByTestId('mobile-nav-help');
    expect(entry.textContent).toContain('帮助与更新说明');
    fireEvent.click(entry);
    expect(onNavigate).toHaveBeenCalledWith('help');
  });

  it('员工看不到这个入口（只对管理员开放），其他入口不受影响', () => {
    render(<MobileMe onNavigate={() => {}} />);
    expect(screen.queryByTestId('mobile-nav-help')).toBeNull();
    expect(screen.getByText('隐私与设置')).toBeTruthy();
  });

  it('帮助开关关闭时没有这个入口，其他入口不受影响', () => {
    asAdmin();
    setFeature('help', false);
    render(<MobileMe onNavigate={() => {}} />);
    expect(screen.queryByTestId('mobile-nav-help')).toBeNull();
    expect(screen.getByText('隐私与设置')).toBeTruthy();
  });

  it('总开关关闭时也没有这个入口', () => {
    setMaster(false);
    render(<MobileMe onNavigate={() => {}} />);
    expect(screen.queryByTestId('mobile-nav-help')).toBeNull();
  });

  it('正在使用时切换开关，入口立即出现或消失', () => {
    asAdmin();
    setFeature('help', false);
    render(<MobileMe onNavigate={() => {}} />);
    expect(screen.queryByTestId('mobile-nav-help')).toBeNull();
    act(() => { setFeature('help', true); });
    expect(screen.getByTestId('mobile-nav-help')).toBeTruthy();
    act(() => { setFeature('help', false); });
    expect(screen.queryByTestId('mobile-nav-help')).toBeNull();
  });
});
