/**
 * 任务中心的列表批量操作（新）：开关打开时的六种操作（完成、恢复、改状态、删除、改负责人和截止日期、归类移动）、
 * 撤销、显示已完成、全选与清空，以及筛选下拉框。
 * 状态管理替换成一个只实现这几个动作的简易版本；页面、操作栏和操作流程都是真实的。
 * 开关关闭时页面与原来一致的回归检查也在这个文件里。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Action } from '@/store/types';
import type { AppState, Member } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { SHOW_DONE_PREF_KEY } from '@/lib/batchOps';
import { ADMIN, MEMBER, applyFakeListAction, goal, project, task } from '@/test/listBatchFixtures';

// jsdom 没有 matchMedia：任务页判断手机宽度时会用到，这里替换成空实现
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

const mocks = vi.hoisted(() => ({ state: {} as AppState, dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));
// 在线协作需要网络通道，这里替换成空实现；AI 对话区只在用户发送消息时才调用 AI 服务
vi.mock('@/lib/collab', () => ({ useCollabPresence: () => ({ onlineUsers: [] }), useCollabBroadcast: () => ({ broadcastOp: () => {} }) }));
vi.mock('@/components/AiChatPanel', () => ({ AiChatPanel: () => null }));

import Tasks from './Tasks';

/**
 * 四条任务：a 待处理，b 进行中，c 已完成，d 待处理；另有目标 g1（进行中）、g2（已完成）和项目 p1、p2。
 * 以「查看本人」的范围打开（界面分层打开时，团队视图只显示归属于目标或项目的任务）。
 * 列表行的标题用 heading 角色查找：页面顶部的助手条里也有写着任务名的下拉选项，按文字查找会找错。
 */
function setState(extra: Partial<AppState> = {}) {
  mocks.state = ensureAppStateDefaults({
    members: [ADMIN, MEMBER], currentUser: ADMIN, viewingMemberId: ADMIN.id, currentTeamId: '__default__',
    tasks: [task('a'), task('b', { status: 'in_progress' }), task('c', { status: 'done', completedAt: '2026-12-01T00:00:00.000Z' }), task('d')],
    goals: [goal('g1'), goal('g2', { status: 'done' })],
    projects: [project('p1', { goalId: 'g1' }), project('p2')],
    ...extra,
  } as Partial<AppState> & { members: Member[] });
}

const stored = (id: string) => mocks.state.tasks.find(t => t.id === id)!;

// 状态管理替换成简易版：只实现批量操作会用到的动作
mocks.dispatch.mockImplementation((action: Action) => { mocks.state = applyFakeListAction(mocks.state, action); });

const showDoneBox = () => screen.getByLabelText(/显示已完成/) as HTMLInputElement;
const selectAllBox = () => screen.getByTestId('batch-select-all').querySelector('input') as HTMLInputElement;
const rowBox = (title: string) => screen.getByLabelText(`选择${title}`) as HTMLInputElement;
const op = (name: string) => screen.getByTestId(`batch-op-${name}`);
const confirmDialog = () => screen.getByTestId('batch-confirm-dialog');
const editDialog = () => screen.getByRole('dialog', { name: '改负责人和截止日期' });
const moveDialog = () => screen.getByRole('dialog', { name: '归类移动' });
const statusDialog = () => screen.getByRole('dialog', { name: '改状态' });
/** 操作栏里的六种操作 */
const OPS = ['complete', 'restore', 'status', 'delete', 'edit', 'move'];

/** 打开任务中心，等列表渲染出来 */
async function openPage() {
  const view = render(<Tasks />);
  await screen.findByRole('heading', { name: '任务a' });
  return view;
}
/** 进入批量模式（列表视图是延迟加载的，等行上的勾选框出现） */
async function enterBatch() {
  fireEvent.click(screen.getByRole('button', { name: '批量操作' }));
  await screen.findByLabelText('选择任务a');
}
/** 勾选「显示已完成」，等已完成的任务出现 */
async function revealDone() {
  fireEvent.click(showDoneBox());
  await screen.findByRole('heading', { name: '任务c' });
}

beforeEach(() => {
  localStorage.clear();
  setMaster(true);
  setFeature('batch', true);
  mocks.dispatch.mockClear();
  setState();
});
afterEach(() => { cleanup(); localStorage.clear(); setFeature('batch', true); });

describe('任务中心：显示已完成', () => {
  it('默认不勾选：已完成的任务不显示，复选框上写着被隐藏的数量', async () => {
    await openPage();
    expect(screen.getByRole('heading', { name: '任务a' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: '任务c' })).toBeNull();
    expect(showDoneBox().checked).toBe(false);
    expect(screen.getByTestId('batch-show-done').textContent).toBe('显示已完成（1）');
  });

  it('勾选后显示已完成的任务，取消勾选又隐藏；勾选的状态会记住', async () => {
    const view = await openPage();
    await revealDone();
    expect(showDoneBox().checked).toBe(true);
    expect(screen.getByTestId('batch-show-done').textContent).toBe('显示已完成（0）');
    expect(localStorage.getItem(SHOW_DONE_PREF_KEY.task)).toBe('1');

    fireEvent.click(showDoneBox());
    expect(screen.queryByRole('heading', { name: '任务c' })).toBeNull();
    expect(screen.getByTestId('batch-show-done').textContent).toBe('显示已完成（1）');
    expect(localStorage.getItem(SHOW_DONE_PREF_KEY.task)).toBe('0');

    // 勾选后离开页面再回来：仍然记得
    await revealDone();
    view.unmount();
    await openPage();
    expect(showDoneBox().checked).toBe(true);
    expect(await screen.findByRole('heading', { name: '任务c' })).toBeTruthy();
  });

  it('状态筛选里明确勾选了「已完成」时，照常显示已完成的任务', async () => {
    await openPage();
    // 状态筛选可以由工作台跳转过来时设置，页面监听的是 tbh-nav-filter 事件
    act(() => { window.dispatchEvent(new CustomEvent('tbh-nav-filter', { detail: { page: 'tasks', statuses: ['done'] } })); });
    expect(await screen.findByRole('heading', { name: '任务c' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: '任务a' })).toBeNull();
    expect(showDoneBox().checked).toBe(false);
    expect(screen.getByTestId('batch-show-done').textContent).toBe('显示已完成（0）');
  });

  it('在状态筛选里勾选「已完成」后，即使「显示已完成」没有勾选，也能看到已完成的事项', async () => {
    await openPage();
    expect(screen.queryByRole('heading', { name: '任务c' })).toBeNull();

    fireEvent.click(screen.getByTestId('filter-trigger-状态'));
    fireEvent.click(screen.getByTestId('filter-option-状态-done'));
    expect(await screen.findByRole('heading', { name: '任务c' })).toBeTruthy();
    // 状态筛选只选了「已完成」，其他任务不显示
    expect(screen.queryByRole('heading', { name: '任务a' })).toBeNull();
    expect(showDoneBox().checked).toBe(false);
    expect(screen.getByTestId('batch-show-done').textContent).toBe('显示已完成（0）');

    // 取消勾选「已完成」：已完成的任务又被藏起来
    fireEvent.click(screen.getByTestId('filter-option-状态-done'));
    expect(await screen.findByRole('heading', { name: '任务a' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: '任务c' })).toBeNull();
  });
});

describe('任务中心：批量操作栏', () => {
  it('进入批量模式后标题行有「全选」；操作栏立刻出现并提示先勾选，勾选事项后列出六种操作', async () => {
    await openPage();
    await enterBatch();
    expect(selectAllBox().checked).toBe(false);
    expect(screen.getByTestId('batch-hint').textContent).toBe('勾选任务后可以操作');
    expect(screen.queryByTestId('batch-selected-count')).toBeNull();

    fireEvent.click(rowBox('任务a'));
    expect(screen.getByTestId('batch-selected-count').textContent).toBe('已选 1 项');
    for (const name of OPS) expect(op(name)).toBeTruthy();
    expect(screen.getByTestId('batch-clear').textContent).toBe('清空');
    expect(screen.queryByTestId('batch-undo')).toBeNull();
  });

  it('开关打开时，清单视图里原来的「全选」行不再显示，全选只在标题行出现一次', async () => {
    await openPage();
    // 还没有进入批量模式：清单视图里原来的全选行不显示
    expect(screen.queryByTestId('task-list-select-all')).toBeNull();
    expect(screen.queryByText(/全选/)).toBeNull();

    await enterBatch();
    expect(screen.queryByTestId('task-list-select-all')).toBeNull();
    expect(screen.getAllByText(/全选/)).toHaveLength(1);
    expect(screen.getByTestId('batch-select-all')).toBeTruthy();
    // 标题行的全选照常可用
    fireEvent.click(selectAllBox());
    expect(screen.getByTestId('batch-selected-count').textContent).toBe('已选 3 项');
  });

  it('全选：选中列表里所有显示出来的事项；部分勾选时显示为半选；清空取消全部勾选', async () => {
    await openPage();
    await enterBatch();
    fireEvent.click(selectAllBox());
    expect(screen.getByTestId('batch-selected-count').textContent).toBe('已选 3 项');
    expect([rowBox('任务a'), rowBox('任务b'), rowBox('任务d')].every(box => box.checked)).toBe(true);
    expect(selectAllBox().checked).toBe(true);
    expect(selectAllBox().indeterminate).toBe(false);

    fireEvent.click(rowBox('任务b'));
    expect(screen.getByTestId('batch-selected-count').textContent).toBe('已选 2 项');
    expect(selectAllBox().checked).toBe(false);
    expect(selectAllBox().indeterminate).toBe(true);

    fireEvent.click(screen.getByTestId('batch-clear'));
    expect([rowBox('任务a'), rowBox('任务b'), rowBox('任务d')].every(box => !box.checked)).toBe(true);
    // 清空之后操作栏仍在，回到「勾选后可以操作」的提示
    expect(screen.getByTestId('batch-hint').textContent).toBe('勾选任务后可以操作');
    expect(screen.queryByTestId('batch-selected-count')).toBeNull();
    expect(selectAllBox().indeterminate).toBe(false);
  });

  it('全选只选显示出来的事项：被「显示已完成」隐藏的已完成任务不在其中，显示后才被选上', async () => {
    await openPage();
    await enterBatch();
    fireEvent.click(selectAllBox());
    expect(rowBox('任务a').checked).toBe(true);
    fireEvent.click(screen.getByTestId('batch-clear'));
    await revealDone();
    fireEvent.click(selectAllBox());
    expect(screen.getByTestId('batch-selected-count').textContent).toBe('已选 4 项');
    expect(rowBox('任务c').checked).toBe(true);
  });

  it('全选 205 条后点「完成」（2026-12-19 之前超过 100 项要分几次操作）：确认后分几批全部完成，操作栏显示进度，可以整次撤销', async () => {
    setState({ tasks: Array.from({ length: 205 }, (_, index) => task(`t${index}`)) });
    render(<Tasks />);
    fireEvent.click(await screen.findByRole('button', { name: '批量操作' }));
    await screen.findByLabelText('选择任务t0');
    fireEvent.click(selectAllBox());
    expect(screen.getByTestId('batch-selected-count').textContent).toBe('已选 205 项');

    fireEvent.click(op('complete'));
    expect(confirmDialog().textContent).toContain('将把 205 项任务标记为已完成');
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));

    // 第一批 100 项立即完成，其余的分批完成
    expect(mocks.state.tasks.filter(t => t.status === 'done')).toHaveLength(100);
    expect(screen.getByTestId('batch-progress').textContent).toBe('正在处理 100/205 项…');
    await waitFor(() => expect(mocks.state.tasks.every(t => t.status === 'done')).toBe(true));
    expect(screen.queryByTestId('batch-progress')).toBeNull();
    expect((await screen.findByTestId('batch-undo-message')).textContent).toBe('已将 205 项任务标记为已完成，可以撤销');

    fireEvent.click(screen.getByTestId('batch-undo'));
    await waitFor(() => expect(mocks.state.tasks.every(t => t.status === 'todo')).toBe(true));
  }, 30000);
});

describe('任务中心：六种操作与撤销', () => {
  it('完成：先在应用内确认，确认后标记为已完成；撤销后回到原来的状态', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务a'));
    fireEvent.click(rowBox('任务b'));
    fireEvent.click(op('complete'));
    expect(within(confirmDialog()).getByTestId('batch-confirm-text').textContent).toBe('将把 2 项任务标记为已完成，操作后可以撤销。');
    expect(stored('a').status).toBe('todo');

    // 取消：什么都不改
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-cancel'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stored('a').status).toBe('todo');

    fireEvent.click(op('complete'));
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect([stored('a').status, stored('b').status]).toEqual(['done', 'done']);
    // 不使用浏览器自带的确认框
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已将 2 项任务标记为已完成，可以撤销');
    // 没有勾选「显示已完成」，完成后的任务从列表里消失；操作栏留着撤销按钮
    expect(screen.queryByRole('heading', { name: '任务a' })).toBeNull();
    expect(screen.queryByTestId('batch-selected-count')).toBeNull();
    expect(screen.getByTestId('batch-undo')).toBeTruthy();

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect([stored('a').status, stored('b').status]).toEqual(['todo', 'in_progress']);
    expect(screen.queryByTestId('batch-undo')).toBeNull();
    expect(screen.getByTestId('batch-notice').textContent).toBe('已撤销');
    expect(screen.getByRole('heading', { name: '任务a' })).toBeTruthy();
    confirmSpy.mockRestore();
  });

  it('撤销没有完全生效时，不写「已撤销」，而是如实说明有几项没有恢复', async () => {
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务a'));
    fireEvent.click(rowBox('任务b'));
    fireEvent.click(op('complete'));
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect([stored('a').status, stored('b').status]).toEqual(['done', 'done']);

    // 与状态管理的做法一致：团队规则限制当前角色把「已完成」改回去时，状态不变，只多发一条通知
    mocks.dispatch.mockImplementation((action: Action) => {
      if (action.type === 'UPDATE_TASK' && action.payload.id === 'b' && action.payload.updates.status === 'in_progress') {
        mocks.state = { ...mocks.state, notifications: [...mocks.state.notifications, { id: 'n1', type: 'sync', title: '状态变更被拒绝', message: '流程规则限制', relatedId: 'b', relatedType: 'task', memberId: 'boss', read: false, createdAt: '2026-12-11T00:00:00.000Z' }] };
        return;
      }
      mocks.state = applyFakeListAction(mocks.state, action);
    });
    try {
      fireEvent.click(screen.getByTestId('batch-undo'));
      // 任务 a 恢复了，任务 b 仍然是已完成
      expect([stored('a').status, stored('b').status]).toEqual(['todo', 'done']);
      expect(screen.queryByTestId('batch-undo')).toBeNull();
      expect(screen.getByTestId('batch-notice').textContent).toBe('已撤销，另有 1 项受规则限制没有恢复');
    } finally {
      mocks.dispatch.mockImplementation((action: Action) => { mocks.state = applyFakeListAction(mocks.state, action); });
    }
  });

  it('恢复：只影响勾选中已完成的任务，数量也只按这部分计算；撤销后恢复为已完成', async () => {
    await openPage();
    await revealDone();
    await enterBatch();
    fireEvent.click(rowBox('任务a'));
    fireEvent.click(rowBox('任务c'));
    fireEvent.click(op('restore'));
    expect(within(confirmDialog()).getByTestId('batch-confirm-text').textContent).toBe('将把 1 项已完成的任务恢复为进行中，操作后可以撤销。');
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect([stored('a').status, stored('c').status]).toEqual(['todo', 'in_progress']);
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已将 1 项已完成的任务恢复为进行中，可以撤销');

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('c').status).toBe('done');
    expect(screen.getByTestId('batch-notice').textContent).toBe('已撤销');
  });

  it('恢复：勾选的事项里没有已完成的，不弹确认框，只提示一句', async () => {
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务a'));
    fireEvent.click(op('restore'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('batch-notice').textContent).toBe('勾选的事项里没有已完成的，不需要恢复');
    expect(stored('a').status).toBe('todo');
  });

  it('改状态：下拉框里是待处理、进行中、已阻塞、已取消，没有已完成；没有选状态时提示先选', async () => {
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务a'));
    fireEvent.click(op('status'));
    expect(within(statusDialog()).getByTestId('batch-status-summary').textContent).toBe('将修改 1 项任务的状态。');
    const select = within(statusDialog()).getByTestId('batch-status-select') as HTMLSelectElement;
    expect(Array.from(select.options).map(o => o.textContent)).toEqual(['请选择状态', '待处理', '进行中', '已阻塞', '已取消']);

    fireEvent.click(within(statusDialog()).getByTestId('batch-status-ok'));
    expect(within(statusDialog()).getByTestId('batch-status-error').textContent).toBe('请选择要改成的状态');
    expect(screen.queryByTestId('batch-confirm-dialog')).toBeNull();
    expect(stored('a').status).toBe('todo');
  });

  it('改状态：先在应用内确认，确认后生效；撤销后回到原来的状态', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务a'));
    fireEvent.click(rowBox('任务b'));
    fireEvent.click(op('status'));
    fireEvent.change(within(statusDialog()).getByTestId('batch-status-select'), { target: { value: 'blocked' } });
    fireEvent.click(within(statusDialog()).getByTestId('batch-status-ok'));
    // 点了窗口里的「确认」后先出现确认框，这时还没有改动
    expect(within(confirmDialog()).getByTestId('batch-confirm-text').textContent).toBe('将把 2 项任务改为已阻塞，操作后可以撤销。');
    expect([stored('a').status, stored('b').status]).toEqual(['todo', 'in_progress']);

    // 在确认框里点取消：什么都不改
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-cancel'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect([stored('a').status, stored('b').status]).toEqual(['todo', 'in_progress']);

    fireEvent.click(op('status'));
    fireEvent.change(within(statusDialog()).getByTestId('batch-status-select'), { target: { value: 'blocked' } });
    fireEvent.click(within(statusDialog()).getByTestId('batch-status-ok'));
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect([stored('a').status, stored('b').status]).toEqual(['blocked', 'blocked']);
    // 不使用浏览器自带的确认框
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已将 2 项任务改为已阻塞，可以撤销');

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect([stored('a').status, stored('b').status]).toEqual(['todo', 'in_progress']);
    expect(screen.queryByTestId('batch-undo')).toBeNull();
    expect(screen.getByTestId('batch-notice').textContent).toBe('已撤销');
    confirmSpy.mockRestore();
  });

  it('改状态：已完成的任务也能改成其他状态；撤销后恢复为已完成', async () => {
    const completedAt = '2026-12-01T00:00:00.000Z';
    setState({ tasks: [task('c', { status: 'done', completedAt })] });
    render(<Tasks />);
    // 开关打开时已完成的任务默认不显示，状态筛选里明确选了「已完成」后才会显示
    fireEvent.click(screen.getByTestId('filter-trigger-状态'));
    fireEvent.click(screen.getByTestId('filter-option-状态-done'));
    await screen.findByRole('heading', { name: '任务c' });
    fireEvent.click(screen.getByRole('button', { name: '批量操作' }));
    await screen.findByLabelText('选择任务c');
    fireEvent.click(rowBox('任务c'));
    fireEvent.click(op('status'));
    fireEvent.change(within(statusDialog()).getByTestId('batch-status-select'), { target: { value: 'todo' } });
    fireEvent.click(within(statusDialog()).getByTestId('batch-status-ok'));
    expect(within(confirmDialog()).getByTestId('batch-confirm-text').textContent).toBe('将把 1 项任务改为待处理，操作后可以撤销。');
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(stored('c').status).toBe('todo');

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('c')).toMatchObject({ status: 'done', completedAt });
  });

  it('删除：应用内确认后删除，任务从列表里消失；撤销后重新出现', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务a'));
    fireEvent.click(op('delete'));
    expect(within(confirmDialog()).getByTestId('batch-confirm-text').textContent).toBe('将删除 1 项任务，删除后进入回收站，操作后可以撤销。');
    // 确认框里如实写明：撤销恢复事项和它与其他事项的关系，相关通知不恢复
    expect(within(confirmDialog()).getByTestId('batch-confirm-hint').textContent).toContain('撤销时不恢复');
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(stored('a').deletedAt).toBeTruthy();
    expect(screen.queryByRole('heading', { name: '任务a' })).toBeNull();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已删除 1 项任务，可以撤销');

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('a').deletedAt).toBeUndefined();
    expect(screen.getByRole('heading', { name: '任务a' })).toBeTruthy();
    expect(screen.queryByTestId('batch-undo')).toBeNull();
    expect(screen.getByTestId('batch-notice').textContent).toBe('已撤销');
    confirmSpy.mockRestore();
  });

  it('改负责人和截止日期：两项都不改时提示至少修改一项；只改一项时另一项保持原样；撤销后恢复', async () => {
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务a'));
    fireEvent.click(rowBox('任务b'));
    fireEvent.click(op('edit'));
    expect(within(editDialog()).getByTestId('batch-edit-summary').textContent).toBe('将修改 2 项，修改后可以撤销。');
    const leader = within(editDialog()).getByTestId('batch-edit-leader') as HTMLSelectElement;
    expect(leader.options[0].textContent).toBe('保持不变');
    expect(Array.from(leader.options).map(o => o.textContent)).toEqual(['保持不变', '张明', '李聪']);

    // 两项都不改
    fireEvent.click(within(editDialog()).getByTestId('batch-edit-ok'));
    expect(within(editDialog()).getByTestId('batch-edit-error').textContent).toBe('请至少修改一项，负责人或截止日期');
    expect(stored('a').leaderId).toBe('boss');

    // 只改截止日期：负责人保持原样
    fireEvent.change(within(editDialog()).getByTestId('batch-edit-date'), { target: { value: '2026-12-31' } });
    fireEvent.click(within(editDialog()).getByTestId('batch-edit-ok'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stored('a')).toMatchObject({ leaderId: 'boss', dueDate: '2026-12-31' });
    expect(stored('b')).toMatchObject({ leaderId: 'boss', dueDate: '2026-12-31' });
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已修改 2 项任务，可以撤销');
    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('a')).toMatchObject({ leaderId: 'boss', dueDate: null });
    expect(stored('b').dueDate).toBeNull();

    // 只改负责人：截止日期保持原样
    fireEvent.click(rowBox('任务a'));
    fireEvent.click(op('edit'));
    fireEvent.change(within(editDialog()).getByTestId('batch-edit-leader'), { target: { value: 'li' } });
    fireEvent.click(within(editDialog()).getByTestId('batch-edit-ok'));
    expect(stored('a')).toMatchObject({ leaderId: 'li', dueDate: null });
    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('a').leaderId).toBe('boss');
  });

  it('归类移动：列出未完成、未删除的目标和项目；移动后撤销，回到原来的归属', async () => {
    mocks.state = { ...mocks.state, goals: [...mocks.state.goals, goal('gone', { deletedAt: '2026-12-01T00:00:00.000Z' })] };
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务a'));
    fireEvent.click(op('move'));
    expect(within(moveDialog()).getByTestId('batch-move-summary').textContent).toBe('将移动 1 项，操作后可以撤销。');
    const target = within(moveDialog()).getByTestId('batch-move-target') as HTMLSelectElement;
    // 已完成的 g2 和已删除的 gone 不在可选位置里
    expect(Array.from(target.options).map(o => o.textContent)).toEqual(['请选择位置', '目标g1', '项目p1', '项目p2']);

    // 没有选择位置
    fireEvent.click(within(moveDialog()).getByTestId('batch-move-ok'));
    expect(within(moveDialog()).getByTestId('batch-move-error').textContent).toBe('请选择移动到的位置');

    fireEvent.change(target, { target: { value: 'goal:g1' } });
    fireEvent.click(within(moveDialog()).getByTestId('batch-move-ok'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stored('a')).toMatchObject({ goalId: 'g1', projectId: null });
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已移动 1 项任务，可以撤销');

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('a')).toMatchObject({ goalId: null, projectId: null });
  });

  it('撤销只针对最近一次操作：后做的操作会取代上一次的撤销机会', async () => {
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务a'));
    fireEvent.click(op('complete'));
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(stored('a').status).toBe('done');

    fireEvent.click(rowBox('任务b'));
    fireEvent.click(op('delete'));
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已删除 1 项任务，可以撤销');
    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('b').deletedAt).toBeUndefined();
    // 上一步「完成」不再可以撤销
    expect(stored('a').status).toBe('done');
    expect(screen.queryByTestId('batch-undo')).toBeNull();
  });

  it('「批量操作入口改进」打开时：退出批量模式后仍可以撤销；撤销之后不再出现', async () => {
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务b'));
    fireEvent.click(op('complete'));
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(screen.getByTestId('batch-undo')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '退出批量' }));
    expect(screen.getByTestId('batch-undo')).toBeTruthy();
    expect(screen.queryByTestId('batch-hint')).toBeNull();
    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('b').status).toBe('in_progress');
    expect(screen.queryByTestId('batch-undo')).toBeNull();
  });

  it('撤销记录保存在本机：重新打开页面后（24 小时内）仍然可以撤销', async () => {
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务b'));
    fireEvent.click(op('delete'));
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(stored('b').deletedAt).toBeTruthy();

    // 退出批量模式，再重新打开页面（相当于刷新）
    fireEvent.click(screen.getByRole('button', { name: '退出批量' }));
    cleanup();
    await openPage();
    expect(screen.getByTestId('batch-undo')).toBeTruthy();
    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('b').deletedAt).toBeUndefined();
    expect(screen.queryByTestId('batch-undo')).toBeNull();
  });

  it('超过 24 小时的撤销记录不再出现，并且从本机清除', async () => {
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务b'));
    fireEvent.click(op('delete'));
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    const key = Object.keys(localStorage).find(k => k.startsWith('tbh-batch-undo:'))!;
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    localStorage.setItem(key, JSON.stringify({ ...saved, at: Date.now() - 25 * 3600 * 1000 }));
    cleanup();
    await openPage();
    expect(screen.queryByTestId('batch-undo')).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('本机保存的撤销记录内容不完整时当作没有，不报错', async () => {
    localStorage.setItem('tbh-batch-undo:__default__|' + ADMIN.id + ':task', JSON.stringify({ at: Date.now(), record: { op: 'delete' } }));
    await openPage();
    expect(screen.queryByTestId('batch-undo')).toBeNull();
  });

  it('换一位成员登录：看不到上一位成员留在本机的撤销记录', async () => {
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务b'));
    fireEvent.click(op('delete'));
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    cleanup();
    const other: Member = { ...MEMBER, id: 'wang', name: '王五', permissions: [] };
    setState({ currentUser: other, viewingMemberId: other.id, tasks: [task('a', { leaderId: other.id })] });
    await openPage();
    expect(screen.queryByTestId('batch-undo')).toBeNull();
  });

  it('批量「完成」之后重新打开页面：仍然可以撤销，并恢复为完成之前的状态', async () => {
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务a'));
    fireEvent.click(rowBox('任务b'));
    fireEvent.click(op('complete'));
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(stored('a').status).toBe('done');
    expect(stored('b').status).toBe('done');
    cleanup();
    // 重新打开页面：两项都已完成，默认不显示在列表里，但撤销提示仍然在
    render(<Tasks />);
    await screen.findByTestId('batch-undo');
    fireEvent.click(screen.getByTestId('batch-undo'));
    // 两项都恢复为完成之前的状态
    expect(stored('a').status).toBe('todo');
    expect(stored('b').status).toBe('in_progress');
  });

  it('在页面内切换团队：上一个团队的撤销记录不会显示在新团队里，也不会存到新团队名下', async () => {
    const view = await openPage();
    const { rerender } = view;
    await enterBatch();
    fireEvent.click(rowBox('任务b'));
    fireEvent.click(op('delete'));
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(screen.getByTestId('batch-undo')).toBeTruthy();
    const keyOf = (team: string) => `tbh-batch-undo:${team}|${ADMIN.id}:task`;
    expect(localStorage.getItem(keyOf('__default__'))).toBeTruthy();

    // 在侧边栏切换团队：页面不重新加载，状态里的团队编号直接变化
    mocks.state = { ...mocks.state, currentTeamId: 'team-b' };
    rerender(<Tasks />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId('batch-undo')).toBeNull();
    expect(localStorage.getItem(keyOf('team-b'))).toBeNull();
  });

  it('「批量操作入口改进」关闭时：批量操作之后不把撤销记录写入本机', async () => {
    setFeature('batchEntry', false);
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务b'));
    fireEvent.click(op('delete'));
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(Object.keys(localStorage).some(k => k.startsWith('tbh-batch-undo:'))).toBe(false);
    cleanup();
  });

  it('「批量操作入口改进」关闭时与原来一致：退出批量模式后，撤销按钮不再出现', async () => {
    setFeature('batchEntry', false);
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务b'));
    fireEvent.click(op('complete'));
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(screen.getByTestId('batch-undo')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '退出批量' }));
    expect(screen.queryByTestId('batch-undo')).toBeNull();
    // 再次进入批量模式：上一次的撤销不会重新出现（任务 b 已完成，不在列表里）
    fireEvent.click(screen.getByRole('button', { name: '批量操作' }));
    await screen.findByLabelText('选择任务a');
    expect(screen.queryByTestId('batch-undo')).toBeNull();
    expect(stored('b').status).toBe('done');
  });

  it('没有删除权限的成员：操作栏里没有「删除」，其他操作照常可用', async () => {
    setState({ currentUser: MEMBER, viewingMemberId: MEMBER.id, tasks: [task('a', { leaderId: 'li' }), task('b', { leaderId: 'li' })] });
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务a'));
    expect(screen.queryByTestId('batch-op-delete')).toBeNull();
    expect(op('complete')).toBeTruthy();
    fireEvent.click(op('complete'));
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(stored('a').status).toBe('done');
  });

  it('没有编辑权限的成员：操作栏里没有「改状态」，也没有其他需要编辑权限的操作', async () => {
    const viewer: Member = { ...MEMBER, id: 'viewer', name: '访客', avatar: '访', permissions: ['tasks_view'] };
    setState({ members: [ADMIN, viewer], currentUser: viewer, viewingMemberId: viewer.id, tasks: [task('a', { leaderId: viewer.id }), task('b', { leaderId: viewer.id })] });
    await openPage();
    await enterBatch();
    fireEvent.click(rowBox('任务a'));
    expect(screen.getByTestId('batch-selected-count').textContent).toBe('已选 1 项');
    for (const name of ['complete', 'restore', 'status', 'edit', 'move']) expect(screen.queryByTestId(`batch-op-${name}`)).toBeNull();
    expect(stored('a').status).toBe('todo');
  });
});

describe('任务中心：开关关闭时与原来一致', () => {
  it('没有「显示已完成」复选框，已完成的任务照常显示，也不保存任何选择', async () => {
    setFeature('batch', false);
    await openPage();
    expect(screen.queryByTestId('batch-show-done')).toBeNull();
    expect(screen.queryByText(/显示已完成/)).toBeNull();
    expect(screen.getByRole('heading', { name: '任务c' })).toBeTruthy();
    expect(localStorage.getItem(SHOW_DONE_PREF_KEY.task)).toBeNull();
  });

  it('批量模式下显示的是原来的操作栏：删除、改状态、分配给；没有新的操作和「全选」', async () => {
    setFeature('batch', false);
    await openPage();
    fireEvent.click(screen.getByRole('button', { name: '批量操作' }));
    // 行上的勾选框与原来一样，没有新加的名称
    expect(screen.queryByLabelText('选择任务a')).toBeNull();
    const rowCheckbox = screen.getByRole('heading', { name: '任务a' }).closest('[data-item-id="a"]')!.querySelector('input[type="checkbox"]') as HTMLInputElement;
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

  it('清单视图里原来的「全选」行照旧显示，并且能用', async () => {
    setFeature('batch', false);
    await openPage();
    // 开关关闭时已完成的任务照常显示，一共 4 条
    expect(screen.getByTestId('task-list-select-all').textContent).toBe('全选 (4)');
    expect(screen.queryByTestId('batch-select-all')).toBeNull();

    const box = screen.getByTestId('task-list-select-all').querySelector('input') as HTMLInputElement;
    fireEvent.click(box);
    expect(screen.getByTestId('task-list-select-all').textContent).toBe('取消全选 (4)');
    fireEvent.click(box);
    expect(screen.getByTestId('task-list-select-all').textContent).toBe('全选 (4)');
  });
});
