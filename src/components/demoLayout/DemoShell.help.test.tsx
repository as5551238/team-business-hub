/**
 * 优化布局外壳里「帮助与更新说明」的入口
 * - 宽屏：左侧栏底部
 * - 窄屏：「更多」抽屉里
 * 入口受同名开关控制；所有角色都能看到（与「设置」不同，「设置」只对管理员开放）
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll, beforeAll } from 'vitest';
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
/** 管理员：「帮助与更新说明」只对管理员开放 */
const ADMIN: Member = { ...MEMBER, id: 'admin1', name: '张明', avatar: '张', role: 'admin' };
function asAdmin() { mockState = { ...mockState, currentUser: ADMIN, members: [ADMIN, ...mockState.members.filter(m => m.id !== ADMIN.id)] }; }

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
  it('宽屏：只有管理员能看到入口', () => {
    asAdmin();
    const onPageChange = vi.fn();
    const view = render(<DemoShell currentPage="dashboard" onPageChange={onPageChange}>x</DemoShell>);
    const side = view.container.querySelector('.side') as HTMLElement;
    const entry = within(side).getByTestId('nav-help');
    expect(entry.textContent).toContain('帮助与更新说明');
    expect(within(side).getByTestId('nav-settings')).toBeTruthy();
    fireEvent.click(entry);
    expect(onPageChange).toHaveBeenCalledWith('help');
  });

  it('宽屏：员工看不到「帮助与更新说明」的入口', () => {
    const view = render(<DemoShell currentPage="dashboard" onPageChange={vi.fn()}>x</DemoShell>);
    const side = view.container.querySelector('.side') as HTMLElement;
    expect(within(side).queryByTestId('nav-help')).toBeNull();
  });

  it('宽屏：打开帮助页面时，入口显示为当前页面', () => {
    asAdmin();
    const view = render(<DemoShell currentPage="help" onPageChange={() => {}}>x</DemoShell>);
    const side = view.container.querySelector('.side') as HTMLElement;
    expect(within(side).getByTestId('nav-help').getAttribute('aria-current')).toBe('page');
  });

  it('窄屏：入口在「更多」抽屉里；打开帮助页面时「更多」高亮', () => {
    asAdmin();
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
    asAdmin();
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


describe('优化布局：「外观」入口（所有角色都能用）', () => {
  beforeAll(() => {
    // 弹窗的焦点管理会用到 requestAnimationFrame，jsdom 默认没有
    if (!window.requestAnimationFrame) {
      Object.defineProperty(window, 'requestAnimationFrame', { configurable: true, writable: true, value: (callback: (time: number) => void) => window.setTimeout(() => callback(Date.now()), 0) });
    }
  });

  it('宽屏：左侧栏有「外观」；点开是选择主题和调整施耐德2027 图层的弹窗，按 Esc 关闭', () => {
    render(<DemoShell currentPage="goals" onPageChange={vi.fn()}>页面内容</DemoShell>);
    fireEvent.click(screen.getByTestId('nav-appearance'));
    const dialog = screen.getByTestId('appearance-dialog');
    // 单选项：主题、侧栏风格，以及 2026-12-19 新增的文字大小（紧凑、舒适）
    expect(within(dialog).getAllByRole('radio').length).toBe(7);
    expect(within(dialog).getAllByRole('switch').length).toBe(5);
    // 文字大小：默认紧凑，可以改成舒适，并保存下来
    expect(within(dialog).getByTestId('ui-density-compact').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(dialog).getByTestId('ui-density-comfortable'));
    expect(document.documentElement.getAttribute('data-density')).toBe('comfortable');
    expect(localStorage.getItem('tbh-ui-density')).toBe('comfortable');
    fireEvent.click(within(dialog).getByTestId('ui-density-compact'));
    fireEvent.click(within(dialog).getByTestId('appearance-theme-se2027'));
    expect(localStorage.getItem('tbh-theme')).toBe('se2027');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('appearance-dialog')).toBeNull();
    expect(localStorage.getItem('tbh-theme')).toBe('se2027');
  });

  it('关闭「外观」入口开关后：左侧栏和「更多」里都不再有「外观」（恢复原样）', () => {
    setFeature('appearance', false);
    const view = render(<DemoShell currentPage="goals" onPageChange={vi.fn()}>页面内容</DemoShell>);
    expect(screen.queryByTestId('nav-appearance')).toBeNull();
    setViewport(375);
    view.rerender(<DemoShell currentPage="goals" onPageChange={vi.fn()}>页面内容</DemoShell>);
    fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: '更多' }));
    const sheet = screen.getByRole('dialog', { name: '更多' });
    expect(within(sheet).queryByRole('button', { name: /外观/ })).toBeNull();
    setFeature('appearance', true);
  });

  it('窄屏：「更多」抽屉里有「外观」，点开同样的弹窗；它不是页面，不会触发页面跳转', () => {
    setViewport(375);
    const onPageChange = vi.fn();
    render(<DemoShell currentPage="goals" onPageChange={onPageChange}>页面内容</DemoShell>);
    const bottomNav = screen.getByRole('navigation', { name: '主导航' });
    fireEvent.click(within(bottomNav).getByRole('button', { name: '更多' }));
    const sheet = screen.getByRole('dialog', { name: '更多' });
    fireEvent.click(within(sheet).getByRole('button', { name: /外观/ }));
    expect(screen.getByTestId('appearance-dialog')).toBeTruthy();
    expect(onPageChange).not.toHaveBeenCalledWith('__appearance');
  });
});
