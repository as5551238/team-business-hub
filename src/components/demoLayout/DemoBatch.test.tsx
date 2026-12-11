/**
 * 新布局（试用）三个列表页（目标、项目中心、任务中心）的列表批量操作
 *
 * 开关 batch 打开：标题下有「显示已完成（N）」和「批量操作」；进入批量模式后行上有带名称的勾选框，
 * 有「全选」和操作栏；可以完成、删除、改负责人和截止日期、归类移动，每一种都能撤销。
 * 开关 batch 关闭：这些内容都不出现，已完成的照常显示，列表与改动前一致。
 *
 * 三个页面共用同一套流程，所以按页面各跑一遍。状态管理替换成只实现这几个动作的简易版
 * （test/listBatchFixtures）；页面、操作栏和操作流程都是真实的。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Action } from '@/store/types';
import type { AppState, Member } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { SHOW_DONE_PREF_KEY, type BatchKind } from '@/lib/batchOps';
import { ADMIN, MEMBER, applyFakeListAction, goal, project, task } from '@/test/listBatchFixtures';

const mocks = vi.hoisted(() => ({ state: {} as AppState, dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));

import DemoGoalsPage from './DemoGoalsPage';
import { DemoProjectsPage } from './DemoProjectsPage';
import { DemoTasksPage } from './DemoListPages';

/**
 * 每类事项各有三条，编号都是 a、b、c：a、c 还在进行中，b 已完成。
 * 以管理员身份、查看本人的范围打开；每条事项的负责人都是管理员。
 */
function setState() {
  mocks.state = ensureAppStateDefaults({
    members: [ADMIN, MEMBER], currentUser: ADMIN, viewingMemberId: ADMIN.id,
    tasks: [task('a'), task('b', { status: 'done', completedAt: '2026-12-01T00:00:00.000Z' }), task('c')],
    goals: [goal('a'), goal('b', { status: 'done' }), goal('c')],
    projects: [project('a'), project('b', { status: 'done' }), project('c')],
    currentTeamId: '__default__',
  } as Partial<AppState> & { members: Member[] });
}

// 状态管理替换成简易版：只实现批量操作会用到的动作
mocks.dispatch.mockImplementation((action: Action) => { mocks.state = applyFakeListAction(mocks.state, action); });

/** 三个页面：事项的叫法、开关保存「显示已完成」用的键、怎样打开这个页面、从状态里取出一条事项 */
const PAGES = [
  {
    page: '任务中心', label: '任务', kind: 'task' as BatchKind, openStatus: 'todo',
    mount: () => render(<DemoTasksPage />),
    stored: (id: string) => ({ ...mocks.state.tasks.find(item => item.id === id) }),
  },
  {
    page: '目标', label: '目标', kind: 'goal' as BatchKind, openStatus: 'in_progress',
    mount: () => render(<DemoGoalsPage />),
    stored: (id: string) => ({ ...mocks.state.goals.find(item => item.id === id) }),
  },
  {
    page: '项目中心', label: '项目', kind: 'project' as BatchKind, openStatus: 'in_progress',
    mount: () => render(<DemoProjectsPage />),
    stored: (id: string) => ({ ...mocks.state.projects.find(item => item.id === id) }),
  },
];

const item = (label: string, id: string) => label + id;
const showDoneBox = () => screen.getByLabelText(/显示已完成/) as HTMLInputElement;
const selectAllBox = () => screen.getByTestId('batch-select-all').querySelector('input') as HTMLInputElement;
const rowBox = (label: string, id: string) => screen.getByLabelText(`选择${item(label, id)}`) as HTMLInputElement;
const batchToggle = () => screen.getByRole('button', { name: '批量操作' });
const op = (name: string) => screen.getByTestId(`batch-op-${name}`);
const confirmDialog = () => screen.getByTestId('batch-confirm-dialog');

/** 进入批量模式：按钮变成「退出批量」，行上出现勾选框 */
function enterBatch(label: string) {
  fireEvent.click(batchToggle());
  expect(screen.getByRole('button', { name: '退出批量' })).toBeTruthy();
  expect(rowBox(label, 'a')).toBeTruthy();
}

// 打开项目详情时会调用 window.scrollTo；jsdom 没有实现，会打印报错，这里替换成空操作（这个文件里一直生效）
vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

beforeEach(() => {
  localStorage.clear();
  setMaster(true);
  setFeature('batch', true);
  mocks.dispatch.mockClear();
  setState();
});
afterEach(() => { cleanup(); localStorage.clear(); setFeature('batch', true); });

describe.each(PAGES)('新布局（试用）的$page：列表批量操作', ({ label, kind, openStatus, mount, stored }) => {
  it('开关打开：标题下有「显示已完成（1）」和「批量操作」；已完成的默认不显示，勾选后显示并记住选择', () => {
    mount();
    expect(screen.getByTestId('batch-show-done').textContent).toBe('显示已完成（1）');
    expect(batchToggle()).toBeTruthy();
    expect(showDoneBox().checked).toBe(false);
    expect(screen.getByText(item(label, 'a'))).toBeTruthy();
    expect(screen.queryByText(item(label, 'b'))).toBeNull();

    fireEvent.click(showDoneBox());
    expect(screen.getByText(item(label, 'b'))).toBeTruthy();
    expect(localStorage.getItem(SHOW_DONE_PREF_KEY[kind])).toBe('1');
  });

  it('进入批量模式后行上有带名称的勾选框；「全选」一次选中两条，完成后可以撤销', () => {
    mount();
    enterBatch(label);
    // 没有进入列表的已完成事项没有勾选框
    expect(screen.queryByLabelText(`选择${item(label, 'b')}`)).toBeNull();

    fireEvent.click(selectAllBox());
    expect(screen.getByTestId('batch-selected-count').textContent).toBe('已选 2 项');
    expect(rowBox(label, 'a').checked).toBe(true);
    expect(rowBox(label, 'c').checked).toBe(true);

    fireEvent.click(op('complete'));
    expect(within(confirmDialog()).getByTestId('batch-confirm-text').textContent).toBe(`将把 2 项${label}标记为已完成，操作后可以撤销。`);
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(stored('a').status).toBe('done');
    expect(stored('c').status).toBe('done');
    // 没有勾选「显示已完成」，完成的两条从列表里消失；操作栏留着，可以撤销
    expect(screen.queryByText(item(label, 'a'))).toBeNull();
    expect(screen.getByTestId('batch-undo-message').textContent).toBe(`已将 2 项${label}标记为已完成，可以撤销`);

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('a').status).toBe(openStatus);
    expect(stored('c').status).toBe(openStatus);
    expect(screen.getByText(item(label, 'a'))).toBeTruthy();
  });

  it('删除前有确认框；删除后可以撤销，事项重新出现', () => {
    mount();
    enterBatch(label);
    fireEvent.click(rowBox(label, 'a'));
    expect(screen.getByTestId('batch-selected-count').textContent).toBe('已选 1 项');

    fireEvent.click(op('delete'));
    expect(within(confirmDialog()).getByTestId('batch-confirm-text').textContent).toBe(`将删除 1 项${label}，删除后进入回收站，操作后可以撤销。`);
    fireEvent.click(within(confirmDialog()).getByTestId('batch-confirm-ok'));
    expect(stored('a').deletedAt).toBeTruthy();
    expect(screen.queryByText(item(label, 'a'))).toBeNull();
    expect(screen.getByTestId('batch-undo-message').textContent).toBe(`已删除 1 项${label}，可以撤销`);

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(stored('a').deletedAt).toBeUndefined();
    expect(screen.getByText(item(label, 'a'))).toBeTruthy();
  });

  it('退出批量模式后，行上的勾选框消失', () => {
    mount();
    enterBatch(label);
    fireEvent.click(screen.getByRole('button', { name: '退出批量' }));
    expect(screen.queryByLabelText(`选择${item(label, 'a')}`)).toBeNull();
    expect(screen.queryByTestId('batch-select-all')).toBeNull();
    expect(screen.getByText(item(label, 'a'))).toBeTruthy();
  });

  it('开关关闭：没有「显示已完成」「全选」「批量操作」和操作栏，已完成的照常显示，行上没有勾选框', () => {
    setFeature('batch', false);
    mount();
    expect(screen.queryByText(/显示已完成/)).toBeNull();
    expect(screen.queryByRole('button', { name: '批量操作' })).toBeNull();
    expect(screen.queryByTestId('batch-bar')).toBeNull();
    expect(screen.queryByTestId('batch-select-all')).toBeNull();
    expect(screen.queryByLabelText(`选择${item(label, 'a')}`)).toBeNull();
    expect(screen.getByText(item(label, 'b'))).toBeTruthy();
  });
});

describe('新布局（试用）的任务中心：两个填写窗口', () => {
  it('改负责人和截止日期：两项都填后生效，可以撤销', () => {
    render(<DemoTasksPage />);
    enterBatch('任务');
    fireEvent.click(rowBox('任务', 'a'));
    fireEvent.click(op('edit'));
    const dialog = screen.getByRole('dialog', { name: '改负责人和截止日期' });
    expect(within(dialog).getByTestId('batch-edit-summary').textContent).toBe('将修改 1 项，修改后可以撤销。');

    // 两项都不填时不能执行
    fireEvent.click(within(dialog).getByTestId('batch-edit-ok'));
    expect(within(dialog).getByTestId('batch-edit-error').textContent).toBe('请至少修改一项，负责人或截止日期');

    fireEvent.change(within(dialog).getByTestId('batch-edit-leader'), { target: { value: MEMBER.id } });
    fireEvent.change(within(dialog).getByTestId('batch-edit-date'), { target: { value: '2026-12-20' } });
    fireEvent.click(within(dialog).getByTestId('batch-edit-ok'));
    expect(mocks.state.tasks.find(item => item.id === 'a')).toMatchObject({ leaderId: MEMBER.id, dueDate: '2026-12-20' });
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已修改 1 项任务，可以撤销');

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(mocks.state.tasks.find(item => item.id === 'a')).toMatchObject({ leaderId: ADMIN.id, dueDate: null });
  });

  it('归类移动：任务可以移到目标或项目下；撤销后回到原来的归属', () => {
    render(<DemoTasksPage />);
    enterBatch('任务');
    fireEvent.click(rowBox('任务', 'a'));
    fireEvent.click(op('move'));
    const dialog = screen.getByRole('dialog', { name: '归类移动' });
    const target = within(dialog).getByTestId('batch-move-target') as HTMLSelectElement;
    // 已完成的目标 b、项目 b 不在可选位置里
    expect(Array.from(target.options).map(option => option.textContent)).toEqual([
      '请选择位置', '目标a', '目标c', '项目a', '项目c',
    ]);

    fireEvent.change(target, { target: { value: 'goal:a' } });
    fireEvent.click(within(dialog).getByTestId('batch-move-ok'));
    expect(mocks.state.tasks.find(item => item.id === 'a')).toMatchObject({ goalId: 'a', projectId: null });
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已移动 1 项任务，可以撤销');

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(mocks.state.tasks.find(item => item.id === 'a')).toMatchObject({ goalId: null });
  });
});

describe('新布局（试用）的项目中心：批量操作不干扰行本身', () => {
  it('点行上的勾选框只改变勾选，不会打开这个项目', () => {
    render(<DemoProjectsPage />);
    enterBatch('项目');
    fireEvent.click(rowBox('项目', 'a'));
    expect(screen.getByTestId('batch-selected-count').textContent).toBe('已选 1 项');
    expect(screen.getByText('全部项目')).toBeTruthy();
    expect(screen.queryByText('← 全部项目')).toBeNull();
    // 焦点在勾选框上按键（例如用空格键勾选）也不会打开项目
    rowBox('项目', 'a').focus();
    fireEvent.keyDown(rowBox('项目', 'a'), { key: ' ' });
    expect(screen.queryByText('← 全部项目')).toBeNull();
    // 直接在行上按回车，才会打开项目
    fireEvent.keyDown(screen.getByText('项目a').closest('.prow') as HTMLElement, { key: 'Enter' });
    expect(screen.getByText('← 全部项目')).toBeTruthy();
  });

  it('归类移动：项目可以移到其他目标下；撤销后回到原来的归属', () => {
    render(<DemoProjectsPage />);
    enterBatch('项目');
    fireEvent.click(rowBox('项目', 'a'));
    fireEvent.click(op('move'));
    const dialog = screen.getByRole('dialog', { name: '归类移动' });
    fireEvent.change(within(dialog).getByTestId('batch-move-target'), { target: { value: 'goal:c' } });
    fireEvent.click(within(dialog).getByTestId('batch-move-ok'));
    expect(mocks.state.projects.find(item => item.id === 'a')?.goalId).toBe('c');
    expect(screen.getByTestId('batch-undo-message').textContent).toBe('已移动 1 项项目，可以撤销');

    fireEvent.click(screen.getByTestId('batch-undo'));
    expect(mocks.state.projects.find(item => item.id === 'a')?.goalId).toBeNull();
  });
});

describe('新布局（试用）的列表批量操作：按权限显示', () => {
  it('没有删除权限的成员：操作栏里没有「删除」，有完成、恢复、改负责人和归类移动', () => {
    // 以成员身份、查看成员本人的范围打开；任务由成员负责
    mocks.state = ensureAppStateDefaults({
      ...mocks.state, currentUser: MEMBER, viewingMemberId: MEMBER.id,
      tasks: [task('a', { leaderId: MEMBER.id }), task('c', { leaderId: MEMBER.id })],
    } as Partial<AppState> & { members: Member[] });
    render(<DemoTasksPage />);
    enterBatch('任务');
    fireEvent.click(rowBox('任务', 'a'));
    expect(screen.queryByTestId('batch-op-delete')).toBeNull();
    for (const name of ['complete', 'restore', 'edit', 'move']) expect(op(name)).toBeTruthy();
  });

  it('正在使用时切换开关：批量操作的内容立即消失，再打开后恢复', () => {
    render(<DemoTasksPage />);
    expect(batchToggle()).toBeTruthy();
    act(() => { setFeature('batch', false); });
    expect(screen.queryByRole('button', { name: '批量操作' })).toBeNull();
    expect(screen.getByText('任务b')).toBeTruthy();
    act(() => { setFeature('batch', true); });
    expect(batchToggle()).toBeTruthy();
    expect(screen.getByTestId('batch-show-done').textContent).toBe('显示已完成（1）');
  });
});
