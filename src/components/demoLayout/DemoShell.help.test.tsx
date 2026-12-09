/**
 * 优化布局外壳里「帮助与更新说明」的入口
 * - 宽屏：左侧栏底部
 * - 窄屏：「更多」抽屉里
 * 入口受同名开关控制；所有角色都能看到（与「设置」不同，「设置」只对管理员开放）
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppState, Member } from '@/types';
import type { NavLayout } from '@/lib/navLayout';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { DemoShell } from './DemoShell';
import { DEMO_MOBILE_MAX_WIDTH } from './DemoMobileShell';

const matchMediaMock = vi.fn((query: string) => {
  const max = /max-width:\s*(\d+)px/.exec(query);
  return {
    matches: max !== null && window.innerWidth <= Number(max[1]),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  };
});
Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: matchMediaMock });
afterAll(() => {
  delete (window as { matchMedia?: unknown }).matchMedia;
});

let mockState: AppState;
const mockDispatch = vi.fn();
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mockDispatch }),
}));

vi.mock('@/lib/navLayout', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/navLayout')>();
  return { ...actual, useNavLayout: () => ['optimized' as NavLayout, vi.fn()] };
});

const MEMBER: Member = {
  id: 'li', name: '李聪', nickname: '', wechatId: '', phone: '', email: '', role: 'member', department: '', avatar: '李',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};

function setViewport(width: number) {
  act(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
    window.dispatchEvent(new Event('resize'));
  });
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  mockDispatch.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  setMaster(true);
  setFeature('help', true);
  mockState = ensureAppStateDefaults({ members: [MEMBER], currentUser: MEMBER, viewingMemberId: 'li', currentTeamId: '__default__' } as AppState);
  setViewport(1024);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setViewport(1024);
});

describe('优化布局：帮助与更新说明的入口', () => {
  it('宽屏：入口在左侧栏；员工也能看到（「设置」只对管理员开放，员工没有）', () => {
    const onPageChange = vi.fn();
    const view = render(<DemoShell currentPage="dashboard" onPageChange={onPageChange}>x</DemoShell>);
    const side = view.container.querySelector('.side') as HTMLElement;
    const entry = within(side).getByTestId('nav-help');
    expect(entry.textContent).toContain('帮助与更新说明');
    expect(within(side).queryByTestId('nav-settings')).toBeNull();
    fireEvent.click(entry);
    expect(onPageChange).toHaveBeenCalledWith('help');
  });

  it('宽屏：打开帮助页面时，入口显示为当前页面', () => {
    const view = render(<DemoShell currentPage="help" onPageChange={() => {}}>x</DemoShell>);
    const side = view.container.querySelector('.side') as HTMLElement;
    expect(within(side).getByTestId('nav-help').getAttribute('aria-current')).toBe('page');
  });

  it('窄屏：入口在「更多」抽屉里；打开帮助页面时「更多」高亮', () => {
    setViewport(DEMO_MOBILE_MAX_WIDTH);
    const onPageChange = vi.fn();
    const view = render(<DemoShell currentPage="dashboard" onPageChange={onPageChange}>x</DemoShell>);
    const bottomNav = () => screen.getByRole('navigation', { name: '主导航' });
    // 底部导航的入口数量不变（帮助入口收在「更多」里）
    expect(within(bottomNav()).getAllByTestId('demo-nav-entry')).toHaveLength(5);

    fireEvent.click(within(bottomNav()).getByRole('button', { name: '更多' }));
    const sheet = screen.getByRole('dialog', { name: '更多' });
    fireEvent.click(within(sheet).getByTestId('nav-help'));
    expect(onPageChange).toHaveBeenCalledWith('help');
    expect(screen.queryByRole('dialog', { name: '更多' })).toBeNull();

    view.rerender(<DemoShell currentPage="help" onPageChange={onPageChange}>x</DemoShell>);
    expect(within(bottomNav()).getByRole('button', { name: '更多' }).getAttribute('aria-current')).toBe('page');
  });

  it('帮助开关关闭时没有入口：左侧栏和「更多」抽屉里都没有', () => {
    setFeature('help', false);
    const view = render(<DemoShell currentPage="dashboard" onPageChange={() => {}}>x</DemoShell>);
    expect(within(view.container.querySelector('.side') as HTMLElement).queryByTestId('nav-help')).toBeNull();

    setViewport(DEMO_MOBILE_MAX_WIDTH);
    fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: '更多' }));
    expect(within(screen.getByRole('dialog', { name: '更多' })).queryByTestId('nav-help')).toBeNull();
  });

  it('总开关关闭时同样没有入口', () => {
    setMaster(false);
    const view = render(<DemoShell currentPage="dashboard" onPageChange={() => {}}>x</DemoShell>);
    expect(within(view.container.querySelector('.side') as HTMLElement).queryByTestId('nav-help')).toBeNull();
  });
});
