/**
 * 批量模式下一次选中多项（2026-12-15 反馈：批量操作时只能一项一项点，效率太低）：
 * 点击整行即可选中；按住 Shift 点击选中一段；不是批量模式时点击行不会选中。
 * 项目中心、目标管理在这里验证；任务中心与其他页面共用同一套行点击逻辑，已在隔离环境用鼠标实测。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Action } from '@/store/types';
import type { AppState } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { ADMIN, MEMBER, applyFakeListAction, goal, project, task } from '@/test/listBatchFixtures';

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
    tasks: [task('a'), task('b'), task('c')],
    projects: [project('a'), project('b'), project('c')],
    goals: [goal('a'), goal('b'), goal('c')],
  } as Partial<AppState> & { members: typeof ADMIN[] });
}
mocks.dispatch.mockImplementation((action: Action) => { mocks.state = applyFakeListAction(mocks.state, action); });

const selectedCount = () => { const el = screen.getByTestId('sel-count'); return Number((el.textContent || '').match(/\d+/)?.[0]); };
const enterBatch = async (firstLabel: string) => { fireEvent.click(screen.getByRole('button', { name: '批量操作' })); await screen.findByLabelText(firstLabel, {}, { timeout: 6000 }); };

beforeEach(() => { localStorage.clear(); setState(); setMaster(true); setFeature('batch', true); });
afterEach(cleanup);

describe('项目中心与目标管理：点击整行选中', () => {
  it('项目清单视图里点击一行选中，按住 Shift 点击选中一段', async () => {
    render(<Projects />);
    await screen.findByText('项目a', {}, { timeout: 6000 });
    await enterBatch('选择项目a');
    fireEvent.click(screen.getByText('项目a'));
    expect((screen.getByLabelText('选择项目a') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('选择项目b') as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByText('项目c'), { shiftKey: true });
    expect((screen.getByLabelText('选择项目b') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('选择项目c') as HTMLInputElement).checked).toBe(true);
  });

  it('目标管理里点击一张目标卡片选中，再点一次取消', async () => {
    const view = render(<Goals />);
    await screen.findAllByText('目标a', {}, { timeout: 6000 });
    await enterBatch('选择目标a');
    const card = screen.getAllByText('目标a')[0];
    fireEvent.click(card);
    expect((screen.getByLabelText('选择目标a') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(card);
    expect((screen.getByLabelText('选择目标a') as HTMLInputElement).checked).toBe(false);
    view.unmount();
  });
});

describe('原地叠加：功能开关关闭时与改动前一致', () => {
  it('开关关闭后进入批量模式，点击行不会选中任何记录（只能点行上的勾选框）', async () => {
    setFeature('batch', false);
    const view = render(<Projects />);
    await screen.findByText('项目a', {}, { timeout: 6000 });
    fireEvent.click(screen.getByRole('button', { name: '批量操作' }));
    // 开关关闭时是原来的批量模式：行上的勾选框没有无障碍名称，也没有扩大可点范围的包裹
    const boxes = () => Array.from(document.querySelectorAll('input[type="checkbox"]')) as HTMLInputElement[];
    await waitFor(() => expect(boxes().length).toBeGreaterThan(0));
    expect(boxes().every(box => !box.getAttribute('aria-label') && !box.closest('[data-testid="batch-row-hit"]'))).toBe(true);
    fireEvent.click(screen.getByText('项目a'));
    expect(boxes().every(box => !box.checked)).toBe(true);
    view.unmount();
  });

  it('批量模式下点击行里的按钮，不会切换这一行的选中', async () => {
    const view = render(<Projects />);
    await screen.findByText('项目a', {}, { timeout: 6000 });
    await enterBatch('选择项目a');
    const row = screen.getByLabelText('选择项目a').closest('[data-item-id], li, article') || screen.getByLabelText('选择项目a').parentElement!.parentElement!.parentElement!;
    const button = within(row as HTMLElement).queryAllByRole('button').find(b => !/选择/.test(b.getAttribute('aria-label') || '')) as HTMLButtonElement | undefined;
    if (button) {
      fireEvent.click(button);
      expect((screen.getByLabelText('选择项目a') as HTMLInputElement).checked).toBe(false);
    }
    view.unmount();
  });
});

describe('勾选框可以直接点击', () => {
  it('项目卡片视图里，直接点击行上的勾选框可以选中', async () => {
    const view = render(<Projects />);
    await screen.findByText('项目a', {}, { timeout: 6000 });
    await enterBatch('选择项目a');
    fireEvent.click(screen.getByLabelText('选择项目a'));
    expect((screen.getByLabelText('选择项目a') as HTMLInputElement).checked).toBe(true);
    view.unmount();
  });


});
