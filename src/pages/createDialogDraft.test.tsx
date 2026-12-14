/**
 * 新建项目、新建目标对话框里的名称输入：逐字输入后，输入框的值必须等于输入的内容，并且保持稳定。
 * 2026-12-14 反馈“新建项目时名称无法输入（持续跳动）”：恢复草稿的代码在每次输入后重复执行，
 * 把上一次保存的草稿填回输入框，刚输入的字被冲掉。这里锁定修复后的行为。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AppState } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { ADMIN, MEMBER, goal, project } from '@/test/listBatchFixtures';

Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

const mocks = vi.hoisted(() => ({ state: {} as AppState, dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));
vi.mock('@/lib/collab', () => ({ useCollabPresence: () => ({ onlineUsers: [] }), useCollabBroadcast: () => () => {} }));

import Projects from './Projects';
import Goals from './Goals';

function setState() {
  mocks.state = ensureAppStateDefaults({
    members: [ADMIN, MEMBER], currentUser: ADMIN, viewingMemberId: null,
    projects: [project('a')], goals: [goal('g1')],
  } as Partial<AppState> & { members: typeof ADMIN[] });
}
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
/** 对话框里提示文字以“例：”开头的输入框就是名称输入框 */
const titleInput = () => screen.getAllByPlaceholderText(/^例：/)[0] as HTMLInputElement;
/**
 * 像真实输入那样一个字一个字地输入。每输入一个字之后再让页面额外重新渲染一次，
 * 相当于真实使用中在线状态、数据更新等引起的页面刷新——名称输入框的内容不应该因此被改动。
 */
async function typeChars(text: string, rerender: () => void) {
  for (const ch of text) {
    const input = titleInput();
    fireEvent.change(input, { target: { value: input.value + ch } });
    await wait(20);
    rerender();
    await wait(20);
  }
}

beforeEach(() => { localStorage.clear(); setState(); mocks.dispatch.mockReset(); });
afterEach(cleanup);

describe('新建项目的名称输入', () => {
  it('逐字输入后，名称等于输入的内容，并且过一会儿仍然不变', async () => {
    const view = render(<Projects />);
    await screen.findByText('项目a');
    fireEvent.click(screen.getByRole('button', { name: '新建项目' }));
    await waitFor(() => titleInput());
    await typeChars('项目名称测试', () => view.rerender(<Projects />));
    expect(titleInput().value).toBe('项目名称测试');
    await wait(300);
    expect(titleInput().value).toBe('项目名称测试');
    view.unmount();
  });

  it('草稿仍然会被保存：关闭对话框再打开，名称恢复为刚才输入的内容', async () => {
    const view = render(<Projects />);
    await screen.findByText('项目a');
    fireEvent.click(screen.getByRole('button', { name: '新建项目' }));
    await waitFor(() => titleInput());
    await typeChars('第二季计划', () => view.rerender(<Projects />));
    expect(localStorage.getItem('tbh-draft-project-create')).toContain('第二季计划');
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await wait(50);
    // 关掉整个页面再重新打开：这时内存里已经没有刚才输入的内容，名称只能来自本机保存的草稿
    view.unmount();
    const again = render(<Projects />);
    await screen.findByText('项目a');
    fireEvent.click(screen.getByRole('button', { name: '新建项目' }));
    await waitFor(() => titleInput());
    await wait(50);
    expect(titleInput().value).toBe('第二季计划');
    again.unmount();
  });
});

describe('新建目标的名称输入', () => {
  it('逐字输入后，名称等于输入的内容，并且过一会儿仍然不变', async () => {
    const view = render(<Goals />);
    await screen.findByText('目标g1');
    fireEvent.click(screen.getByRole('button', { name: /新建目标/ }));
    await waitFor(() => titleInput());
    await typeChars('目标名称测试', () => view.rerender(<Goals />));
    expect(titleInput().value).toBe('目标名称测试');
    await wait(300);
    expect(titleInput().value).toBe('目标名称测试');
    view.unmount();
  });
});

describe('草稿保存工具返回的对象保持稳定', () => {
  it('连续两次渲染拿到的对象是同一个', async () => {
    const { renderHook } = await import('@testing-library/react');
    const { useDraftSave } = await import('@/hooks/useDraftSave');
    const { result, rerender } = renderHook(({ data }) => useDraftSave('stable-check', data), { initialProps: { data: { title: '甲' } } });
    const first = result.current;
    rerender({ data: { title: '乙' } });
    expect(result.current).toBe(first);
    expect(result.current.loadDraft).toBe(first.loadDraft);
  });
});
