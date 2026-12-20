/**
 * 目标、项目中心在手机上的工具栏（2026-12-19 手机减负）
 * - 标题行、视图切换、搜索筛选都带 page-chrome 标记：手机端壳层默认把它们收起，从顶栏的「更多操作」里展开
 * - 顶栏的「搜索」会展开工具栏并派发 tbh-focus-filter：页面把输入焦点放进搜索框
 * - 电脑宽度下这些内容照常显示（标记只由手机端壳层的样式使用）
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Action } from '@/store/types';
import type { AppState } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { ADMIN, MEMBER, applyFakeListAction, goal, project } from '@/test/listBatchFixtures';

Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

const mocks = vi.hoisted(() => ({ state: {} as AppState, dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));
// 在线协作需要网络通道，这里替换成空实现
vi.mock('@/lib/collab', () => ({ useCollabPresence: () => ({ onlineUsers: [] }), useCollabBroadcast: () => ({ broadcastOp: vi.fn() }) }));

import Goals from './Goals';
import Projects from './Projects';

function setState() {
  mocks.state = ensureAppStateDefaults({
    members: [ADMIN, MEMBER], currentUser: ADMIN, viewingMemberId: null,
    projects: [project('a')], goals: [goal('g1')],
  } as Partial<AppState> & { members: typeof ADMIN[] });
}
mocks.dispatch.mockImplementation((action: Action) => { mocks.state = applyFakeListAction(mocks.state, action); });

/** 页面上带 page-chrome 标记的块里的文字 */
function chromeText(): string {
  return Array.from(document.querySelectorAll('.page-chrome')).map(el => el.textContent ?? '').join(' ');
}
/** 带标记的块里的搜索框 */
function chromeSearch(): HTMLInputElement {
  return document.querySelector('.page-chrome input[data-search-input]') as HTMLInputElement;
}

beforeEach(() => {
  localStorage.clear();
  setMaster(true);
  setFeature('batch', true);
  mocks.dispatch.mockClear();
  setState();
});
afterEach(() => { cleanup(); localStorage.clear(); });

describe('目标页的工具栏', () => {
  it('标题行、视图切换、搜索筛选都带 page-chrome 标记，在同一个标记块里能找到它们', async () => {
    render(<Goals />);
    await screen.findByText('目标g1');
    const text = chromeText();
    for (const part of ['目标管理', '批量操作', '新建目标', 'AI 拆解', '详细', '清单', '状态', '时间']) expect(text).toContain(part);
    expect(chromeSearch().placeholder).toBe('搜索...');
    // 列表本身不带标记
    expect(screen.getByText('目标g1').closest('.page-chrome')).toBeNull();
  });

  it('收到 tbh-focus-filter 后，输入焦点在搜索框里', async () => {
    render(<Goals />);
    await screen.findByText('目标g1');
    const input = document.querySelector('input[data-search-input]') as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(document.activeElement).not.toBe(input);
    act(() => { window.dispatchEvent(new Event('tbh-focus-filter')); });
    expect(document.activeElement).toBe(input);
  });
});

describe('项目中心的工具栏', () => {
  it('标题行、视图切换、搜索筛选都带 page-chrome 标记', async () => {
    render(<Projects />);
    await screen.findByText('项目a');
    const text = chromeText();
    for (const part of ['项目中心', '批量操作', '新建项目', 'AI项目规划', '详细', '清单', '状态', '紧急程度', '人员筛选']) expect(text).toContain(part);
    expect(chromeSearch().placeholder).toBe('搜索项目...');
    expect(screen.getByText('项目a').closest('.page-chrome')).toBeNull();
  });

  it('收到 tbh-focus-filter 后，输入焦点在搜索框里', async () => {
    render(<Projects />);
    await screen.findByText('项目a');
    const input = document.querySelector('input[data-search-input]') as HTMLInputElement;
    expect(input).toBeTruthy();
    act(() => { window.dispatchEvent(new Event('tbh-focus-filter')); });
    expect(document.activeElement).toBe(input);
  });

  it('搜索框仍然可以筛选项目', async () => {
    render(<Projects />);
    await screen.findByText('项目a');
    const input = document.querySelector('input[data-search-input]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '不存在的项目' } });
    expect(await screen.findByText('没有匹配的项目，试试调整筛选条件')).toBeTruthy();
    expect(screen.queryByText('项目a')).toBeNull();
  });
});
