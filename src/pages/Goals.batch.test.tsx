/**
 * 目标管理的列表批量操作（新）：显示已完成、操作栏、完成与撤销、改状态、改类别，
 * 以及开关关闭时页面与原来一致的回归检查。写法与任务中心的测试相同。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Action } from '@/store/types';
import type { AppState, Category } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { SHOW_DONE_PREF_KEY } from '@/lib/batchOps';
import { ADMIN, MEMBER, applyFakeListAction, goal } from '@/test/listBatchFixtures';

Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

const mocks = vi.hoisted(() => ({ state: {} as AppState, dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));
// 在线协作需要网络通道，这里替换成空实现
vi.mock('@/lib/collab', () => ({ useCollabPresence: () => ({ onlineUsers: [] }), useCollabBroadcast: () => ({ broadcastOp: () => {} }) }));

import Goals from './Goals';

/** 三个目标：a、c 进行中，b 已完成；类别设置里有一个适用于目标的类别「质量」 */
function setState(extra: Partial<AppState> = {}) {
  const quality: Category = { id: 'c-quality', teamId: '__default__', name: '质量', color: '#6366f1', icon: 'tag', appliesTo: ['goal'], createdAt: '' };
  mocks.state = ensureAppStateDefaults({
    members: [ADMIN, MEMBER], currentUser: ADMIN, viewingMemberId: null,
    goals: [goal('a'), goal('b', { status: 'done' }), goal('c', { category: '销售' })],
    categories: [quality],
    ...extra,
  } as Partial<AppState> & { members: typeof ADMIN[] });
}

const stored = (id: string) => mocks.state.goals.find(g => g.id === id)!;

// 状态管理替换成简易版：只实现批量操作会用到的动作
mocks.dispatch.mockImplementation((action: Action) => { mocks.state = applyFakeListAction(mocks.state, action); });

const showDoneBox = () => screen.getByLabelText(/显示已完成/) as HTMLInputElement;
const selectAllBox = () => screen.getByTestId('batch-select-all').querySelector('input') as HTMLInputElement;
const rowBox = (title: string) => screen.getByLabelText(`选择${title}`) as HTMLInputElement;
const op = (name: string) => screen.getByTestId(`batch-op-${name}`);
const confirmDialog = () => screen.getByTestId('batch-confirm-dialog');
const moveDialog = () => screen.getByRole('dialog', { name: '归类移动' });
const statusDialog = () => screen.getByRole('dialog', { name: '改状态' });
/** 操作栏里的六种操作 */
const OPS = ['complete', 'restore', 'status', 'delete', 'edit', 'move'];

async function openPage() {
  const view = render(<Goals />);
  await screen.findByText('目标a');
  return view;
}
async function enterBatch() {
  fireEvent.click(screen.getByRole('button', { name: '批量操作' }));
  await screen.findByLabelText('选择目标a');
}

beforeEach(() => {
  localStorage.clear();
  setMaster(true);
  setFeature('batch', true);
  mocks.dispatch.mockClear();
  setState();
});
afterEach(() => { cleanup(); localStorage.clear(); setFeature('batch', true); });

describe('目标管理：显示已完成', () => {
  it('默认不勾选：已完成的目标不显示，复选框上写着被隐藏的数量；勾选后显示，选择会记住', async () => {
    await openPage();
    expect(screen.queryByText('目标b')).toBeNull();
    expect(showDoneBox().checked).toBe(false);
    expect(screen.getByTestId('batch-show-done').textContent).toBe('显示已完成（1）');

    fireEvent.click(showDoneBox());
    expect(screen.getByText('目标b')).toBeTruthy();
    expect(screen.getByTestId('batch-show-done').textContent).toBe('显示已完成（0）');
    expect(localStorage.getItem(SHOW_DONE_PREF_KEY.goal)).toBe('1');
  });
});

describe('目标管理：批量操作', () => {
  it('进入批量模式后有「全选」；操作栏立刻出现并提示先勾选，勾选事项后列出六种操作', async () => {
    await openPage();
    await enterBatch();
    expect(selectAllBox()).toBeTruthy();
    expect(screen.getByTestId('batch-hint').textContent).toBe('勾选目标后可以操作');
    expect(screen.queryByTestId('batch-selected-count')).toBeNull();
    fireEvent.click(selectAllBox());
    expect(screen.getByTestId('batch-selected-count').textContent).toBe('已选 2 项');
    for (const name of OPS) expect(op(name)).toBeTruthy();
    expect(screen.getByTestId('batch-clear').textContent).toBe('清空');
  });

  it('改状态：下拉框里是待办、进行中、已阻塞（没有已完成和已取消）；应用内确认后生效，撤销后恢复', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('目标a'));
    fireEvent.click(rowBox('目标c'));
    fireEvent.click(op('status'));
    expect(within(statusDialog()).getByTestId('batch-status-summary').textContent).toBe('将修改 2 项目标的状态。');
    const select = within(statusDialog()).getByTestId('batch-status-select') as HTMLSelectElement;
    expect(Array.from(select.options).map(o => o.textContent)).toEqual(['请选择状态', '待办', '进行中', '已阻塞']);

    // 没有选状态
    fireEvent.click(within(statusDialog()).getByTestId('batch-status-ok'));
    expect(within(statusDialog()).getByTestId('batch-status-error').textContent).toBe('请选择要改成的状态');

    fireEvent.change(select, { target: { value: 'blocked' } });
    fireEvent.click(within(statusDialog()).getByTestId('batch-status-ok'));
    // 这时还没有改动
    expect(within(confirmDialog()).getByTestId('batch-confirm-text').textContent).toBe('将把 2 项目标改为已阻塞，操作后可以撤销。');
    expect(stored('a').status).toBe('in_progress');

    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect([stored('a').status, stored('c').status]).toEqual(['blocked', 'blocked']);
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已将 2 项目标改为已阻塞，可以撤销');

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect([stored('a').status, stored('c').status]).toEqual(['in_progress', 'in_progress']);
    confirmSpy.mockRestore();
  });

  it('完成：应用内确认后标记为已完成；撤销后回到进行中', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('目标a'));
    fireEvent.click(rowBox('目标c'));
    fireEvent.click(op('complete'));
    expect(within(confirmDialog()).getByTestId('batch-confirm-text').textContent).toBe('将把 2 项目标标记为已完成，操作后可以撤销。');
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect([stored('a').status, stored('c').status]).toEqual(['done', 'done']);
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已将 2 项目标标记为已完成，可以撤销');
    expect(screen.queryByText('目标a')).toBeNull();

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect([stored('a').status, stored('c').status]).toEqual(['in_progress', 'in_progress']);
    expect(screen.queryByTestId('batch-undo')).toBeNull();
    confirmSpy.mockRestore();
  });

  it('归类移动：目标可以改成现有的类别，也可以输入新类别；撤销后恢复原来的类别', async () => {
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('目标a'));
    fireEvent.click(op('move'));
    expect(within(moveDialog()).getByTestId('batch-move-summary').textContent).toBe('将移动 1 项，操作后可以撤销。');
    // 现有的类别：类别设置里的「质量」，以及目标们正在使用的「销售」
    const chips = within(moveDialog()).getAllByTestId('batch-move-category-option').map(el => el.textContent);
    expect(chips).toEqual(['质量', '销售']);

    // 没有选择也没有输入
    fireEvent.click(within(moveDialog()).getByTestId('batch-move-ok'));
    expect(within(moveDialog()).getByTestId('batch-move-error').textContent).toBe('请选择或输入类别');

    fireEvent.click(within(moveDialog()).getByText('质量'));
    expect((within(moveDialog()).getByTestId('batch-move-category') as HTMLInputElement).value).toBe('质量');
    fireEvent.click(within(moveDialog()).getByTestId('batch-move-ok'));
    expect(stored('a').category).toBe('质量');
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已移动 1 项目标，可以撤销');
    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('a').category).toBe('');

    // 输入新类别
    fireEvent.click(rowBox('目标a'));
    fireEvent.click(op('move'));
    fireEvent.change(within(moveDialog()).getByTestId('batch-move-category'), { target: { value: '全新的类别' } });
    fireEvent.click(within(moveDialog()).getByTestId('batch-move-ok'));
    expect(stored('a').category).toBe('全新的类别');
  });

  it('删除：应用内确认后删除；撤销后目标重新出现，并提示「已撤销」', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('目标a'));
    fireEvent.click(op('delete'));
    expect(within(confirmDialog()).getByTestId('batch-confirm-text').textContent).toBe('将删除 1 项目标，删除后进入回收站，操作后可以撤销。');
    // 确认框里如实写明：撤销恢复事项和它与其他事项的关系，相关通知不恢复
    expect(within(confirmDialog()).getByTestId('batch-confirm-hint').textContent).toContain('撤销时不恢复');
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(stored('a').deletedAt).toBeTruthy();
    expect(screen.queryByText('目标a')).toBeNull();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已删除 1 项目标，可以撤销');

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('a').deletedAt).toBeUndefined();
    expect(screen.getByText('目标a')).toBeTruthy();
    expect(screen.queryByTestId('batch-undo')).toBeNull();
    expect(screen.getByTestId('batch-notice').textContent).toBe('已撤销');
    confirmSpy.mockRestore();
  });
});

describe('目标管理：开关关闭时与原来一致', () => {
  it('没有「显示已完成」复选框，已完成的目标照常显示', async () => {
    setFeature('batch', false);
    await openPage();
    expect(screen.queryByText(/显示已完成/)).toBeNull();
    expect(screen.getByText('目标b')).toBeTruthy();
    expect(localStorage.getItem(SHOW_DONE_PREF_KEY.goal)).toBeNull();
  });

  it('批量模式下显示的是原来的操作栏：删除、改状态、分配给；没有新的操作和「全选」', async () => {
    setFeature('batch', false);
    await openPage();
    fireEvent.click(screen.getByRole('button', { name: '批量操作' }));
    expect(screen.queryByLabelText('选择目标a')).toBeNull();
    const rowCheckbox = screen.getByText('目标a').closest('[data-item-id="a"]')!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    fireEvent.click(rowCheckbox);

    expect(screen.getByText('已选 1 项')).toBeTruthy();
    expect(screen.getByRole('button', { name: '删除' })).toBeTruthy();
    expect(screen.getByText('改状态')).toBeTruthy();
    expect(screen.getByText('分配给')).toBeTruthy();
    expect(screen.getByRole('button', { name: '清空' })).toBeTruthy();
    expect(screen.queryByTestId('batch-bar')).toBeNull();
    expect(screen.queryByTestId('batch-select-all')).toBeNull();
    for (const name of OPS) expect(screen.queryByTestId(`batch-op-${name}`)).toBeNull();
  });
});
