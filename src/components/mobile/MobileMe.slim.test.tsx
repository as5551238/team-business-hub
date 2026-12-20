/**
 * 移动端「我的」页面在手机宽度下的减负（2026-12-19）
 * - 一屏只放常用入口（知识库排在前面），不常用的入口收进「更多入口」，设置收进「设置」
 * - 电脑宽度下与原来一样：工作、新增模块、系统、偏好、通知纪律依次排列
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppState, Member } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';

// jsdom 没有 matchMedia：主题和「是否手机宽度」的检测会用到，这里替换成空实现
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
const ADMIN: Member = { ...MEMBER, id: 'admin1', name: '张明', avatar: '张', role: 'admin' };

function setWidth(width: number) { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width }); }
/** 「常用」里的入口，按显示顺序 */
function commonLabels(): string[] {
  const common = screen.getByRole('region', { name: '常用' });
  return Array.from(common.querySelectorAll('button')).map(b => b.textContent);
}

beforeEach(() => {
  localStorage.clear();
  setWidth(390);
  setMaster(true);
  setFeature('help', true);
  setFeature('biz', true);
  setFeature('agents', true);
  setFeature('grow', true);
  setFeature('verInfo', true);
  mockState = ensureAppStateDefaults({ members: [ADMIN, MEMBER], currentUser: ADMIN } as AppState);
});
afterEach(() => { cleanup(); localStorage.clear(); setWidth(1024); });

describe('移动端「我的」：手机宽度', () => {
  it('最前面是常用入口，知识库排在第一个；一屏不需要展开就能点到', () => {
    render(<MobileMe onNavigate={vi.fn()} />);
    expect(commonLabels()).toEqual(['知识库', '目标', '项目中心', '报告', '管理中心', '隐私与设置']);
    // 页面上只有个人信息、常用、两个收起的组
    expect(screen.getByRole('region', { name: '个人信息' })).toBeTruthy();
    expect(screen.getByTestId('me-group-more').getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByTestId('me-group-settings').getAttribute('aria-expanded')).toBe('false');
  });

  it('不常用的入口收在「更多入口」里，点开后才能看到；点入口会跳转', () => {
    const onNavigate = vi.fn();
    render(<MobileMe onNavigate={onNavigate} />);
    expect(screen.queryByTestId('mobile-nav-biz')).toBeNull();
    expect(screen.queryByTestId('mobile-nav-help')).toBeNull();
    fireEvent.click(screen.getByTestId('me-group-more'));
    const body = screen.getByTestId('me-group-more-body');
    expect(within(body).getByTestId('mobile-nav-biz').textContent).toContain('整体业务');
    expect(within(body).getByTestId('mobile-nav-agents').textContent).toContain('Agent 协作');
    expect(within(body).getByTestId('mobile-nav-growth').textContent).toContain('我的成长');
    expect(within(body).getByTestId('mobile-nav-help').textContent).toContain('帮助与更新说明');
    fireEvent.click(within(body).getByTestId('mobile-nav-help'));
    expect(onNavigate).toHaveBeenCalledWith('help');
    // 再点一次收起
    fireEvent.click(screen.getByTestId('me-group-more'));
    expect(screen.queryByTestId('me-group-more-body')).toBeNull();
  });

  it('设置收在「设置」里：外观、文字大小、通知纪律、版本与检查更新', () => {
    render(<MobileMe onNavigate={vi.fn()} />);
    expect(screen.queryByRole('button', { name: '切换主题' })).toBeNull();
    fireEvent.click(screen.getByTestId('me-group-settings'));
    const body = screen.getByTestId('me-group-settings-body');
    expect(within(body).getByRole('button', { name: '切换主题' })).toBeTruthy();
    expect(within(body).getByTestId('mobile-ui-density')).toBeTruthy();
    expect(within(body).getByRole('switch', { name: '每日摘要' })).toBeTruthy();
    expect(within(body).getByTestId('mobile-version-info')).toBeTruthy();
  });

  it('员工看不到管理中心、整体业务、Agent 协作；帮助与更新说明只对管理员开放', () => {
    mockState = { ...mockState, currentUser: MEMBER };
    setFeature('focus', true);
    render(<MobileMe onNavigate={vi.fn()} />);
    expect(commonLabels()).toEqual(['知识库', '目标', '项目中心', '报告', '隐私与设置']);
    fireEvent.click(screen.getByTestId('me-group-more'));
    const body = screen.getByTestId('me-group-more-body');
    expect(within(body).queryByTestId('mobile-nav-biz')).toBeNull();
    expect(within(body).queryByTestId('mobile-nav-agents')).toBeNull();
    expect(within(body).queryByTestId('mobile-nav-help')).toBeNull();
    expect(within(body).getByTestId('mobile-nav-growth')).toBeTruthy();
  });
});

describe('移动端「我的」：电脑宽度与原来一样', () => {
  it('工作、新增模块、系统、偏好、通知纪律依次显示，不用展开', () => {
    setWidth(1024);
    render(<MobileMe onNavigate={vi.fn()} />);
    const work = screen.getByRole('region', { name: '工作' });
    expect(Array.from(work.querySelectorAll('button')).map(b => b.textContent)).toEqual(['目标', '项目中心', '知识库', '报告']);
    expect(screen.getByRole('region', { name: '新增模块' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: '系统' })).getByTestId('mobile-nav-help')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: '偏好' })).getByRole('button', { name: '切换主题' })).toBeTruthy();
    expect(screen.getByRole('region', { name: '通知纪律' })).toBeTruthy();
    expect(screen.queryByTestId('me-group-more')).toBeNull();
    expect(screen.queryByTestId('me-group-settings')).toBeNull();
  });
});
