/**
 * 新布局（试用）手机版外壳的渲染测试（DemoShell 在屏幕宽度小于 768 像素时的结构）
 *
 * jsdom 不应用样式表，所以这里只验证结构和行为：窄屏时不渲染左侧栏，底部导航的入口不超过 5 个，
 * 另有一个「＋」；「更多」抽屉收着其余入口。窄屏用 window.innerWidth 加 resize 事件来模拟。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppState, Member } from '@/types';
import type { NavLayout } from '@/lib/navLayout';
import { ensureAppStateDefaults } from '@/store/types';
import { DemoShell } from './DemoShell';
import { DEMO_MOBILE_MAX_WIDTH } from './DemoMobileShell';

// ---------- 模拟 matchMedia（jsdom 没有）：按当前窗口宽度判断是否匹配 ----------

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

// ---------- 模拟 store 和布局切换 ----------

const mockDispatch = vi.fn();
let mockState: AppState;
vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mockState, dispatch: mockDispatch }),
}));

let mockLayout: NavLayout = 'optimized';
const mockToggleLayout = vi.fn();
vi.mock('@/lib/navLayout', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/navLayout')>();
  return { ...actual, useNavLayout: () => [mockLayout, mockToggleLayout] };
});

const ME: Member = {
  id: 'm1', name: '林一舟', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '林',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const MEMBER: Member = { ...ME, id: 'm2', name: '周宁', avatar: '周', role: 'member' };

function setState(partial: Partial<AppState>) {
  mockState = ensureAppStateDefaults({ members: [], ...partial } as AppState);
}

/** 设置窗口宽度并派发 resize 事件，模拟屏幕尺寸变化 */
function setViewport(width: number) {
  act(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
    window.dispatchEvent(new Event('resize'));
  });
}

const renderShell = (page: string, onPageChange = vi.fn()) => (
  render(<DemoShell currentPage={page} onPageChange={onPageChange}>x</DemoShell>)
);

const bottomNav = () => screen.getByRole('navigation', { name: '主导航' });

beforeEach(() => {
  // 外壳切换页面时会调用 window.scrollTo；jsdom 没有实现，会打印报错，这里替换成空操作
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  mockDispatch.mockReset();
  mockToggleLayout.mockReset();
  mockLayout = 'optimized';
  localStorage.clear();
  // 「记一条」会留下一个「打开工作台『我的今日』」的请求，每项测试从干净的状态开始
  sessionStorage.clear();
  setState({ members: [ME, MEMBER], currentUser: ME, viewingMemberId: null, currentTeamId: '__default__' });
  setViewport(DEMO_MOBILE_MAX_WIDTH);
});

afterEach(() => {
  vi.restoreAllMocks();
  setViewport(1024);
});

// ---------- 测试 ----------

describe('新布局（试用）的手机版外壳（屏幕宽度小于 768 像素）', () => {
  it('窄屏时不渲染左侧栏；底部导航的入口不超过 5 个，另有一个「＋」新建按钮', () => {
    const view = renderShell('dashboard');
    expect(view.container.querySelector('.side')).toBeNull();

    const entries = within(bottomNav()).getAllByTestId('demo-nav-entry');
    expect(entries).toHaveLength(5);
    expect(entries.length).toBeLessThanOrEqual(5);
    expect(entries.map(entry => entry.textContent)).toEqual(['工作台', '目标', '项目中心', '伙伴', '更多']);

    const create = within(bottomNav()).getByTestId('demo-nav-create');
    expect(create.textContent).toBe('新建');
    // 导航栏里除这 5 个入口和「＋」之外没有别的按钮
    expect(within(bottomNav()).getAllByRole('button')).toHaveLength(6);
  });

  it('顶部标题栏只有品牌和一个「布局」入口，不再平铺切换控件和导航按钮', () => {
    renderShell('dashboard');
    const header = screen.getByTestId('demo-mobile-layout').closest('header');
    expect(header).not.toBeNull();
    // 品牌：一个「T」色块加「TBH」，与左侧栏相同
    expect(header?.textContent).toBe('TTBH布局');
    expect(within(header as HTMLElement).getAllByRole('button')).toHaveLength(1);
  });

  it('宽度大于等于 768 像素时保持左侧栏；屏幕跨过断点时同步切换', () => {
    setViewport(DEMO_MOBILE_MAX_WIDTH + 1);
    const view = renderShell('goals');
    expect(view.container.querySelector('.side')).not.toBeNull();
    expect(screen.queryByRole('navigation', { name: '主导航' })).toBeNull();

    setViewport(DEMO_MOBILE_MAX_WIDTH);
    expect(view.container.querySelector('.side')).toBeNull();
    expect(bottomNav()).toBeTruthy();

    setViewport(DEMO_MOBILE_MAX_WIDTH + 1);
    expect(view.container.querySelector('.side')).not.toBeNull();
    expect(screen.queryByRole('navigation', { name: '主导航' })).toBeNull();
  });

  it('「更多」抽屉里有任务中心、知识库、报告、设置；点一项就跳转并收起抽屉', () => {
    const onPageChange = vi.fn();
    renderShell('dashboard', onPageChange);
    fireEvent.click(within(bottomNav()).getByRole('button', { name: '更多' }));

    const sheet = screen.getByRole('dialog', { name: '更多' });
    const labels = within(sheet).getAllByRole('button').map(button => button.textContent);
    for (const label of ['任务中心', '知识库', '报告', '设置']) expect(labels).toContain(label);
    expect(within(sheet).getByTestId('nav-settings').textContent).toBe('设置');

    fireEvent.click(within(sheet).getByRole('button', { name: '知识库' }));
    expect(onPageChange).toHaveBeenCalledWith('knowledge');
    expect(screen.queryByRole('dialog', { name: '更多' })).toBeNull();
  });

  it('当前页面对应的入口高亮：直达的入口，或者收在「更多」里的入口', () => {
    const view = renderShell('goals');
    expect(within(bottomNav()).getByRole('button', { name: '目标' }).getAttribute('aria-current')).toBe('page');
    expect(within(bottomNav()).getByRole('button', { name: '更多' }).getAttribute('aria-current')).toBeNull();

    view.rerender(<DemoShell currentPage="knowledge" onPageChange={() => {}}>x</DemoShell>);
    expect(within(bottomNav()).getByRole('button', { name: '更多' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(within(bottomNav()).getByRole('button', { name: '更多' }));
    expect(within(screen.getByRole('dialog', { name: '更多' })).getByRole('button', { name: '知识库' }).getAttribute('aria-current')).toBe('page');
  });

  it('「＋」打开的快捷操作面板有三个动作：记一条、新建项目、写进展', () => {
    const onPageChange = vi.fn();
    renderShell('goals', onPageChange);
    fireEvent.click(within(bottomNav()).getByTestId('demo-nav-create'));

    const sheet = screen.getByRole('dialog', { name: '快速新建' });
    const names = within(sheet).getAllByTestId('demo-quick-action').map(button => button.textContent ?? '');
    expect(names).toHaveLength(3);
    expect(names[0]).toMatch(/^记一条/);
    expect(names[1]).toMatch(/^新建项目/);
    expect(names[2]).toMatch(/^写进展/);

    fireEvent.click(within(sheet).getByRole('button', { name: /^新建项目/ }));
    expect(onPageChange).toHaveBeenLastCalledWith('projects');
    expect(screen.queryByRole('dialog', { name: '快速新建' })).toBeNull();

    fireEvent.click(within(bottomNav()).getByTestId('demo-nav-create'));
    fireEvent.click(within(screen.getByRole('dialog', { name: '快速新建' })).getByRole('button', { name: /^写进展/ }));
    expect(onPageChange).toHaveBeenLastCalledWith('goals');
  });

  it('「记一条」进入工作台，并把光标放到「收进任何东西」的输入框', () => {
    const onPageChange = vi.fn();
    const view = renderShell('goals', onPageChange);
    fireEvent.click(within(bottomNav()).getByTestId('demo-nav-create'));
    fireEvent.click(within(screen.getByRole('dialog', { name: '快速新建' })).getByRole('button', { name: /^记一条/ }));
    expect(onPageChange).toHaveBeenCalledWith('dashboard');

    // 页面切换要等地址栏的 hash 变化：工作台渲染出来之后，光标进入输入框
    view.rerender(<DemoShell currentPage="dashboard" onPageChange={onPageChange}>x</DemoShell>);
    const textarea = screen.getByPlaceholderText('随手记一句话，或者转发微信、邮件、照片、文档进来');
    expect(document.activeElement).toBe(textarea);
  });

  it('管理层角色可以在「更多」里切换「我的视角 / 管理者视角」；其他角色不显示这一项', () => {
    const view = renderShell('goals');
    fireEvent.click(within(bottomNav()).getByRole('button', { name: '更多' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: '更多' })).getByRole('button', { name: '管理者视角' }));
    expect(mockDispatch.mock.calls.at(-1)?.[0]).toEqual({ type: 'SET_VIEWING_MEMBER', payload: null });
    view.unmount();

    setState({ members: [ME, MEMBER], currentUser: MEMBER, viewingMemberId: null, currentTeamId: '__default__' });
    renderShell('goals');
    fireEvent.click(within(bottomNav()).getByRole('button', { name: '更多' }));
    const sheet = screen.getByRole('dialog', { name: '更多' });
    expect(within(sheet).queryByRole('button', { name: '我的视角' })).toBeNull();
    expect(within(sheet).queryByRole('button', { name: '管理者视角' })).toBeNull();
  });

  it('顶部标题栏的「布局」入口可以切到现有布局；选的就是当前布局时不重复切换', () => {
    renderShell('goals');
    fireEvent.click(screen.getByTestId('demo-mobile-layout'));
    const panel = screen.getByRole('dialog', { name: '布局' });
    // 两个选项的名称与应用其他地方相同：现有布局、新布局（试用）
    expect(within(panel).getByTestId('nav-layout-toggle').textContent).toBe('新布局（试用）');
    expect(within(panel).getByTestId('nav-layout-toggle-current').textContent).toBe('现有布局');

    // 两个选项按 data-testid 取（与左侧栏里的布局切换相同）
    fireEvent.click(within(panel).getByTestId('nav-layout-toggle'));
    expect(mockToggleLayout).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: '布局' })).toBeNull();

    fireEvent.click(screen.getByTestId('demo-mobile-layout'));
    fireEvent.click(within(screen.getByRole('dialog', { name: '布局' })).getByRole('button', { name: '现有布局' }));
    expect(mockToggleLayout).toHaveBeenCalledTimes(1);
  });
});
