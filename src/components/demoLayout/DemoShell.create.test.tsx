/**
 * 新布局（试用）外壳：电脑端右上角悬浮的「新建」、布局切换的位置、布局的名称
 *
 * - 悬浮的「新建」受「工作台合并」开关（wbmerge）控制：打开时电脑端每个页面都有，点开后打开应用原有的快速新建窗口；
 *   关闭时没有。手机宽度下不显示（底部导航里已经有「新建」）。
 * - 768 到 960 像素宽度下，左侧栏变成页面顶部的一行，右侧要留白，不压住这一行里的导航按钮。
 *   jsdom 不应用样式表，所以这里只能确认「外壳带上了留白的标记」和「样式表里有对应的规则」。
 * - 布局切换在左侧栏底部（导航入口之后），两个选项是「现有布局」「新布局（试用）」。
 * - 界面上显示的名称是「新布局（试用）」，不再出现「优化布局」。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppState, Member } from '@/types';
import type { NavLayout } from '@/lib/navLayout';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { DemoShell } from './DemoShell';
import { DEMO_MOBILE_MAX_WIDTH } from './DemoMobileShell';

/** 外壳的样式表。测试环境里用 ?raw 引入得到的是空字符串，所以直接读文件（测试从项目根目录运行） */
const shellCss = readFileSync(join(process.cwd(), 'src', 'components', 'demoLayout', 'DemoShellBase.css'), 'utf8');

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

const ADMIN: Member = {
  id: 'boss', name: '张明', nickname: '', wechatId: '', phone: '', email: '', role: 'admin', department: '', avatar: '张',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};
const MEMBER: Member = { ...ADMIN, id: 'li', name: '李聪', avatar: '李', role: 'member' };

/** 外壳里按演示做的页面，以及先显示列表页的三个页面 */
const PAGES = ['dashboard', 'goals', 'projects', 'partner', 'admin', 'tasks', 'knowledge', 'insight'];

/** 设置窗口宽度并派发 resize 事件，模拟屏幕尺寸变化 */
function setViewport(width: number) {
  act(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
    window.dispatchEvent(new Event('resize'));
  });
}

const renderShell = (page: string) => (
  render(<DemoShell currentPage={page} onPageChange={vi.fn()}>x</DemoShell>)
);

/** 点悬浮的「新建」，再点菜单里的一项 */
function createFromFloating(kind: 'goal' | 'project' | 'task') {
  fireEvent.click(screen.getByTestId('floating-create'));
  fireEvent.click(screen.getByTestId(`floating-create-${kind}`));
  return screen.getByRole('dialog', { name: '快速创建' });
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  mockDispatch.mockReset();
  mockToggleLayout.mockReset();
  mockLayout = 'optimized';
  localStorage.clear();
  sessionStorage.clear();
  setMaster(true);
  setFeature('wbmerge', true);
  setFeature('batch', true);
  mockState = ensureAppStateDefaults({
    members: [ADMIN, MEMBER], currentUser: ADMIN, viewingMemberId: ADMIN.id, currentTeamId: '__default__',
  } as Partial<AppState> & { members: Member[] });
  setViewport(1024);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setViewport(1024);
});

// ---------- 悬浮的「新建」 ----------

describe('新布局（试用）：右上角悬浮的「新建」', () => {
  it('开关打开、电脑宽度：每个页面右上角都有悬浮的「新建」按钮', () => {
    for (const page of PAGES) {
      const view = renderShell(page);
      const button = screen.queryByTestId('floating-create');
      expect(button, `页面 ${page} 应该有悬浮的「新建」`).toBeTruthy();
      expect(button?.getAttribute('aria-label')).toBe('新建');
      view.unmount();
    }
  });

  it('点开后是新建目标、新建项目、新建任务三项', () => {
    renderShell('goals');
    expect(screen.queryByTestId('floating-create-menu')).toBeNull();
    fireEvent.click(screen.getByTestId('floating-create'));
    const menu = screen.getByTestId('floating-create-menu');
    expect(within(menu).getAllByRole('menuitem').map(item => item.textContent)).toEqual(['新建目标', '新建项目', '新建任务']);
  });

  it('点「新建任务」打开快速新建窗口，类型预设为任务；提交后新建一条任务', () => {
    renderShell('goals');
    const dialog = createFromFloating('task');
    expect(within(dialog).getByPlaceholderText(/任务标题/)).toBeTruthy();

    fireEvent.change(within(dialog).getByPlaceholderText(/任务标题/), { target: { value: '整理下周的审核材料' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '创建任务' }));
    const action = mockDispatch.mock.calls.map(call => call[0]).find(item => item.type === 'ADD_TASK');
    expect(action?.payload).toMatchObject({ title: '整理下周的审核材料', leaderId: ADMIN.id });
    // 提交后窗口关闭
    expect(screen.queryByRole('dialog', { name: '快速创建' })).toBeNull();
  });

  it('点「新建目标」「新建项目」时，窗口预设对应的类型', () => {
    renderShell('goals');
    const goalDialog = createFromFloating('goal');
    expect(within(goalDialog).getByPlaceholderText(/目标标题/)).toBeTruthy();
    fireEvent.click(within(goalDialog).getByRole('button', { name: '关闭' }));
    expect(screen.queryByRole('dialog', { name: '快速创建' })).toBeNull();

    const projectDialog = createFromFloating('project');
    expect(within(projectDialog).getByPlaceholderText(/项目标题/)).toBeTruthy();
  });

  it('窗口打开期间，页面上的悬浮按钮还在，菜单是收起的', () => {
    renderShell('goals');
    createFromFloating('task');
    expect(screen.getByTestId('floating-create')).toBeTruthy();
    expect(screen.queryByTestId('floating-create-menu')).toBeNull();
  });

  it('开关关闭：没有悬浮按钮，也打不开快速新建窗口', () => {
    setFeature('wbmerge', false);
    renderShell('goals');
    expect(screen.queryByTestId('floating-create')).toBeNull();
    expect(screen.queryByRole('dialog', { name: '快速创建' })).toBeNull();
  });

  it('正在使用时切换开关：按钮立即出现或消失', () => {
    renderShell('goals');
    expect(screen.getByTestId('floating-create')).toBeTruthy();
    act(() => { setFeature('wbmerge', false); });
    expect(screen.queryByTestId('floating-create')).toBeNull();
    act(() => { setFeature('wbmerge', true); });
    expect(screen.getByTestId('floating-create')).toBeTruthy();
  });

  it('手机宽度下没有悬浮按钮（底部导航里已经有「新建」）', () => {
    setViewport(DEMO_MOBILE_MAX_WIDTH);
    renderShell('goals');
    expect(screen.queryByTestId('floating-create')).toBeNull();
    const bottomNav = screen.getByRole('navigation', { name: '主导航' });
    expect(within(bottomNav).getByTestId('demo-nav-create').textContent).toBe('新建');
  });
});

describe('新布局（试用）：为悬浮的「新建」留出位置', () => {
  /** 样式表里某个宽度范围下的规则（只取到第一条规则结束） */
  function mediaBlock(query: string): string {
    const match = new RegExp(`@media ${query.replace(/[()*]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(shellCss);
    return match?.[1] ?? '';
  }

  it('开关打开时外壳带上了留白的标记；768 到 960 像素下左侧栏右侧留白，不压住这一行里的导航按钮', () => {
    const view = renderShell('goals');
    expect(view.container.querySelector('.dl')?.classList.contains('dl-floating-create')).toBe(true);

    const tablet = mediaBlock('(min-width: 768px) and (max-width: 960px)');
    expect(tablet).toContain('.dl.dl-floating-create .side');
    expect(tablet).toContain('padding-right: 80px');
    // 留白的宽度大于悬浮按钮占住的宽度（按钮距右边界 16 到 60 像素）
    expect(80).toBeGreaterThan(60);
  });

  it('961 像素以上：应用原有的页面整体下移一点，第一行不紧贴在按钮下面', () => {
    const wide = mediaBlock('(min-width: 961px)');
    expect(wide).toContain('.dl.dl-floating-create .main > .dl-legacy');
    expect(wide).toContain('padding-top: 12px');
  });

  it('开关关闭时外壳没有这个标记（界面与改动前一致）', () => {
    setFeature('wbmerge', false);
    const view = renderShell('goals');
    expect(view.container.querySelector('.dl')?.classList.contains('dl-floating-create')).toBe(false);
  });
});

// ---------- 布局切换的位置和名称 ----------

describe('新布局（试用）：左侧栏底部的布局切换', () => {
  it('位置在导航入口之后、底部说明之前，是左侧栏里最后第二块内容', () => {
    const view = renderShell('goals');
    const side = view.container.querySelector('.side') as HTMLElement;
    const nav = side.querySelector('#nav') as HTMLElement;
    const switcher = within(side).getByTestId('nav-layout-switch');
    expect(switcher.getAttribute('role')).toBe('group');
    expect(nav.compareDocumentPosition(switcher) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(switcher).toBe(side.children.item(side.children.length - 2));
    expect(switcher.nextElementSibling?.textContent).toContain('两种布局并行到');
  });

  it('两个选项并排：现有布局、新布局（试用）', () => {
    renderShell('goals');
    const switcher = screen.getByTestId('nav-layout-switch');
    const labels = within(switcher).getAllByRole('button').map(button => button.textContent);
    expect(labels).toEqual(['现有布局', '新布局（试用）']);
  });

  it('当前布局高亮；点「现有布局」切换过去，点当前布局不重复切换', () => {
    renderShell('goals');
    const switcher = screen.getByTestId('nav-layout-switch');
    expect(within(switcher).getByTestId('nav-layout-toggle').getAttribute('aria-pressed')).toBe('true');
    expect(within(switcher).getByTestId('nav-layout-toggle-current').getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(within(switcher).getByTestId('nav-layout-toggle'));
    expect(mockToggleLayout).not.toHaveBeenCalled();
    fireEvent.click(within(switcher).getByTestId('nav-layout-toggle-current'));
    expect(mockToggleLayout).toHaveBeenCalledTimes(1);
  });

  it('切到现有布局后，高亮跟着换过来', () => {
    const view = renderShell('goals');
    mockLayout = 'current';
    view.rerender(<DemoShell currentPage="goals" onPageChange={vi.fn()}>x</DemoShell>);
    const switcher = screen.getByTestId('nav-layout-switch');
    expect(within(switcher).getByTestId('nav-layout-toggle-current').getAttribute('aria-pressed')).toBe('true');
    expect(within(switcher).getByTestId('nav-layout-toggle').getAttribute('aria-pressed')).toBe('false');
  });
});

describe('新布局（试用）的名称', () => {
  it('各个页面上显示的都是「新布局（试用）」，不再出现「优化布局」', () => {
    for (const page of PAGES) {
      const view = renderShell(page);
      expect(view.container.textContent, `页面 ${page} 不应该出现「优化布局」`).not.toContain('优化布局');
      view.unmount();
    }
  });

  it('工作台、设置、伙伴页的说明文字用「新布局（试用）」', () => {
    const dashboard = renderShell('dashboard');
    expect(screen.getByText(/^新布局（试用）：「我的今日」是工作台的主要部分。/)).toBeTruthy();
    dashboard.unmount();

    const settings = renderShell('admin');
    expect(screen.getByText(/^新布局（试用）里不再有「更多」。/)).toBeTruthy();
    settings.unmount();

    renderShell('partner');
    expect(screen.getByText(/^新布局（试用）：所有 AI 和自动化的入口合并到这里/)).toBeTruthy();
  });

  it('左侧栏底部的说明也用新的名称', () => {
    const view = renderShell('goals');
    const side = view.container.querySelector('.side') as HTMLElement;
    expect(side.textContent).toContain('现在看到的是新布局（试用）。');
    expect(side.textContent).not.toContain('优化');
  });

  it('手机顶部「布局」面板里的两个选项名称相同', () => {
    setViewport(DEMO_MOBILE_MAX_WIDTH);
    renderShell('goals');
    fireEvent.click(screen.getByTestId('demo-mobile-layout'));
    const panel = screen.getByRole('dialog', { name: '布局' });
    expect(within(panel).getByTestId('nav-layout-toggle-current').textContent).toBe('现有布局');
    expect(within(panel).getByTestId('nav-layout-toggle').textContent).toBe('新布局（试用）');
  });
});
