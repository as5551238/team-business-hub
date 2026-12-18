/**
 * 项目中心的列表批量操作（新）：显示已完成、操作栏、移动到其他目标下、改状态、删除与撤销，
 * 全量视图里的全选框，以及开关关闭时页面与原来一致的回归检查。写法与任务中心的测试相同。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Action } from '@/store/types';
import type { AppState } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { SHOW_DONE_PREF_KEY } from '@/lib/batchOps';
import { ADMIN, MEMBER, applyFakeListAction, goal, project } from '@/test/listBatchFixtures';

Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

const mocks = vi.hoisted(() => ({ state: {} as AppState, dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));
// 在线协作需要网络通道，这里替换成空实现
vi.mock('@/lib/collab', () => ({ useCollabPresence: () => ({ onlineUsers: [] }) }));

import Projects from './Projects';

/** 两个项目：a 进行中，b 已完成；目标 g1 进行中，g2 已完成 */
function setState(extra: Partial<AppState> = {}) {
  mocks.state = ensureAppStateDefaults({
    members: [ADMIN, MEMBER], currentUser: ADMIN, viewingMemberId: null,
    projects: [project('a'), project('b', { status: 'done' })],
    goals: [goal('g1'), goal('g2', { status: 'done' })],
    ...extra,
  } as Partial<AppState> & { members: typeof ADMIN[] });
}

const stored = (id: string) => mocks.state.projects.find(p => p.id === id)!;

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

/** 项目列表视图是延迟加载的，等出现项目名称再继续 */
async function openPage() {
  const view = render(<Projects />);
  await screen.findByText('项目a');
  return view;
}
async function enterBatch() {
  fireEvent.click(screen.getByRole('button', { name: '批量操作' }));
  await screen.findByLabelText('选择项目a');
}
/** 切换到全量视图（表格），等表格里的项目行出现 */
async function openTableView() {
  fireEvent.click(screen.getByRole('button', { name: '全量' }));
  await screen.findByRole('cell', { name: '项目a' });
}

beforeEach(() => {
  localStorage.clear();
  setMaster(true);
  setFeature('batch', true);
  mocks.dispatch.mockClear();
  setState();
});
afterEach(() => { cleanup(); localStorage.clear(); setFeature('batch', true); });

describe('项目中心：显示已完成', () => {
  it('默认不勾选：已完成的项目不显示，复选框上写着被隐藏的数量；勾选后显示，选择会记住', async () => {
    await openPage();
    expect(screen.queryByText('项目b')).toBeNull();
    expect(showDoneBox().checked).toBe(false);
    expect(screen.getByTestId('batch-show-done').textContent).toBe('显示已完成（1）');

    fireEvent.click(showDoneBox());
    expect(await screen.findByText('项目b')).toBeTruthy();
    expect(localStorage.getItem(SHOW_DONE_PREF_KEY.project)).toBe('1');
  });
});

describe('项目中心：批量操作', () => {
  it('进入批量模式后有「全选」；操作栏立刻出现并提示先勾选，勾选事项后列出六种操作', async () => {
    await openPage();
    await enterBatch();
    expect(screen.getByTestId('batch-hint').textContent).toBe('勾选项目后可以操作');
    expect(screen.queryByTestId('batch-selected-count')).toBeNull();
    fireEvent.click(selectAllBox());
    expect(screen.getByTestId('batch-selected-count').textContent).toBe('已选 1 项');
    expect(rowBox('项目a').checked).toBe(true);
    for (const name of OPS) expect(op(name)).toBeTruthy();
    expect(screen.getByTestId('batch-clear').textContent).toBe('清空');
  });

  it('改状态：下拉框里是待办、进行中、已阻塞、已取消（没有已完成）；应用内确认后生效，撤销后恢复', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('项目a'));
    fireEvent.click(op('status'));
    const select = within(statusDialog()).getByTestId('batch-status-select') as HTMLSelectElement;
    expect(Array.from(select.options).map(o => o.textContent)).toEqual(['请选择状态', '待办', '进行中', '已阻塞', '已取消']);

    fireEvent.change(select, { target: { value: 'cancelled' } });
    fireEvent.click(within(statusDialog()).getByTestId('batch-status-ok'));
    // 这时还没有改动
    expect(within(confirmDialog()).getByTestId('batch-confirm-text').textContent).toBe('将把 1 项项目改为已取消，操作后可以撤销。');
    expect(stored('a').status).toBe('in_progress');

    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(stored('a').status).toBe('cancelled');
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已将 1 项项目改为已取消，可以撤销');

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('a').status).toBe('in_progress');
    confirmSpy.mockRestore();
  });

  it('开关打开时，全量视图表头里不再显示原来的全选框；行上的勾选框和标题行的全选照常可用', async () => {
    await openPage();
    await openTableView();
    await enterBatch();
    expect(screen.queryByTestId('project-table-select-all')).toBeNull();
    // 「全选」只在标题行出现一次
    expect(screen.getAllByText(/^全选（\d+）$/)).toHaveLength(1);
    // 表头留着一个空的表头单元格，行上的勾选框和各列仍然对齐
    expect(screen.getAllByRole('columnheader')[0].textContent).toBe('');
    fireEvent.click(rowBox('项目a'));
    expect(screen.getByTestId('batch-selected-count').textContent).toBe('已选 1 项');
    fireEvent.click(screen.getByTestId('batch-clear'));
    fireEvent.click(selectAllBox());
    expect(rowBox('项目a').checked).toBe(true);
  });

  it('归类移动：项目可以移到未完成、未删除的目标下；撤销后回到原来的归属', async () => {
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('项目a'));
    fireEvent.click(op('move'));
    expect(within(moveDialog()).getByTestId('batch-move-summary').textContent).toBe('将移动 1 项，操作后可以撤销。');
    const target = within(moveDialog()).getByTestId('batch-move-target') as HTMLSelectElement;
    // 已完成的目标 g2 不在可选位置里
    expect(Array.from(target.options).map(o => o.textContent)).toEqual(['请选择目标', '目标g1']);

    fireEvent.click(within(moveDialog()).getByTestId('batch-move-ok'));
    expect(within(moveDialog()).getByTestId('batch-move-error').textContent).toBe('请选择移动到的目标');

    fireEvent.change(target, { target: { value: 'goal:g1' } });
    fireEvent.click(within(moveDialog()).getByTestId('batch-move-ok'));
    expect(stored('a').goalId).toBe('g1');
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已移动 1 项项目，可以撤销');

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('a').goalId).toBeNull();
  });

  it('删除：应用内确认后删除；撤销后项目重新出现', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('项目a'));
    fireEvent.click(op('delete'));
    expect(within(confirmDialog()).getByTestId('batch-confirm-text').textContent).toBe('将删除 1 项项目，删除后进入回收站，操作后可以撤销。');
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(stored('a').deletedAt).toBeTruthy();
    expect(screen.queryByText('项目a')).toBeNull();
    expect(confirmSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('a').deletedAt).toBeUndefined();
    expect(screen.getByText('项目a')).toBeTruthy();
    expect(screen.queryByTestId('batch-undo')).toBeNull();
    expect(screen.getByTestId('batch-notice').textContent).toBe('已撤销');
    confirmSpy.mockRestore();
  });
});

describe('项目中心：开关关闭时与原来一致', () => {
  it('没有「显示已完成」复选框，已完成的项目照常显示', async () => {
    setFeature('batch', false);
    await openPage();
    expect(screen.queryByText(/显示已完成/)).toBeNull();
    expect(screen.getByText('项目b')).toBeTruthy();
  });

  it('批量模式下显示的是原来的操作栏：删除、改状态、分配给；没有新的操作和「全选」', async () => {
    setFeature('batch', false);
    await openPage();
    fireEvent.click(screen.getByRole('button', { name: '批量操作' }));
    expect(screen.queryByLabelText('选择项目a')).toBeNull();
    // 行上的勾选框与原来一样，按顺序第一个是项目 a 那一行
    const [rowCheckbox] = await screen.findAllByRole('checkbox');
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

  it('开关关闭时，全量视图表头里的全选框照旧显示，并且能用', async () => {
    setFeature('batch', false);
    await openPage();
    await openTableView();
    fireEvent.click(screen.getByRole('button', { name: '批量操作' }));
    const selectAll = await screen.findByTestId('project-table-select-all') as HTMLInputElement;
    expect(screen.queryByTestId('batch-select-all')).toBeNull();

    // 开关关闭时已完成的项目也显示，一共 2 个；表头的全选框把两个项目都选上
    fireEvent.click(selectAll);
    expect(screen.getByText('已选 2 项')).toBeTruthy();
  });
});
