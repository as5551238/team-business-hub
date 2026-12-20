/**
 * 任务中心在手机上的专注样式（显示四象限时，2026-12-19）：
 * 页面上只有四象限；显示已完成、智能匹配、搜索这些次要操作由壳层顶栏的菜单通过事件指令交给任务页。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AppState, Member } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { SHOW_DONE_PREF_KEY } from '@/lib/batchOps';
import { resetMobileViewPickedForTest } from '@/lib/mobileTasksView';
import { ADMIN, MEMBER, applyFakeListAction, task } from '@/test/listBatchFixtures';

Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

const mocks = vi.hoisted(() => ({ state: {} as AppState, dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));
vi.mock('@/lib/collab', () => ({ useCollabPresence: () => ({ onlineUsers: [] }), useCollabBroadcast: () => ({ broadcastOp: () => {} }) }));
vi.mock('@/components/AiChatPanel', () => ({ AiChatPanel: () => null }));
vi.mock('@/components/AIMatchPanel', () => ({ AIMatchPanel: () => <div data-testid="match-panel" /> }));

import Tasks from './Tasks';

function setViewport(width: number) { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width }); }

beforeEach(() => {
  localStorage.clear();
  setMaster(true);
  setFeature('qHome', true);
  setFeature('mGest', true);
  resetMobileViewPickedForTest();
  setViewport(375);
  mocks.dispatch.mockReset();
  mocks.dispatch.mockImplementation((action) => { mocks.state = applyFakeListAction(mocks.state, action); });
  mocks.state = ensureAppStateDefaults({
    members: [ADMIN, MEMBER], currentUser: ADMIN, viewingMemberId: ADMIN.id,
    tasks: [task('a'), task('b', { status: 'done', completedAt: '2026-12-18T00:00:00.000Z' }), task('c', { status: 'cancelled' })],
  } as Partial<AppState> & { members: Member[] });
});
afterEach(() => { cleanup(); localStorage.clear(); setViewport(1024); });

async function openPage() {
  const view = render(<Tasks />);
  await screen.findByTestId('quad-new');
  return view;
}
const emit = (type: string, detail?: unknown) => act(() => { window.dispatchEvent(new CustomEvent(type, { detail })); });

describe('任务中心的手机端专注样式', () => {
  it('页面顶部那一行里的「显示已完成」：勾选后已完成、已取消的任务都显示，并记住选择', async () => {
    await openPage();
    expect(screen.queryByTestId('quad-row-b')).toBeNull();
    expect(screen.queryByTestId('quad-row-c')).toBeNull();
    fireEvent.click(within(screen.getByTestId('mobile-focus-tools')).getByTestId('batch-show-done').querySelector('input') as HTMLElement);
    expect(screen.getByTestId('quad-row-b')).toBeTruthy();
    expect(screen.getByTestId('quad-row-c')).toBeTruthy();
    expect(localStorage.getItem(SHOW_DONE_PREF_KEY.task)).toBe('1');
    fireEvent.click(within(screen.getByTestId('mobile-focus-tools')).getByTestId('batch-show-done').querySelector('input') as HTMLElement);
    expect(screen.queryByTestId('quad-row-b')).toBeNull();
    expect(screen.queryByTestId('quad-row-c')).toBeNull();
  });

  it('顶栏菜单里的「智能匹配」：打开智能匹配面板', async () => {
    await openPage();
    expect(screen.queryByTestId('match-panel')).toBeNull();
    emit('tbh-open-match');
    expect(screen.getByTestId('match-panel')).toBeTruthy();
  });

  it('顶栏菜单里的「搜索与筛选」：切到清单视图后，光标落在搜索框里', async () => {
    await openPage();
    emit('tbh-switch-view', 'list');
    await waitFor(() => expect(document.querySelector('[data-search-input]')).toBeTruthy());
    emit('tbh-focus-filter');
    await waitFor(() => expect(document.activeElement?.hasAttribute('data-search-input')).toBe(true));
  });

  it('关闭「手机端快捷操作」后不使用专注样式：标题行、视图切换、搜索筛选照常显示', async () => {
    setFeature('mGest', false);
    render(<Tasks />);
    await screen.findByTestId('quad-new');
    expect(screen.getByRole('heading', { name: '任务中心' })).toBeTruthy();
    expect(screen.getByTestId('quad-range')).toBeTruthy();
    expect(document.querySelector('[data-search-input]')).toBeTruthy();
  });

  it('电脑宽度不使用专注样式', async () => {
    setViewport(1360);
    render(<Tasks />);
    await screen.findByRole('button', { name: '清单' });
    expect(screen.getByRole('heading', { name: '任务中心' })).toBeTruthy();
    expect(document.querySelector('[data-search-input]')).toBeTruthy();
  });

  it('页面顶部那一行的「批量操作」：进入和退出批量模式', async () => {
    await openPage();
    fireEvent.click(screen.getByTestId('mobile-focus-batch-toggle'));
    expect(screen.getByTestId('batch-bar')).toBeTruthy();
    expect(screen.getByTestId('mobile-focus-batch-toggle').textContent).toBe('退出批量');
    fireEvent.click(screen.getByTestId('mobile-focus-batch-toggle'));
    expect(screen.queryByTestId('batch-bar')).toBeNull();
    expect(screen.getByTestId('mobile-focus-batch-toggle').textContent).toBe('批量操作');
  });

  it('关闭「列表批量操作」开关时：专注样式下进入批量模式，仍然有原来的批量操作栏（删除、改状态、分配）', async () => {
    setFeature('batch', false);
    render(<Tasks />);
    await screen.findByTestId('quad-new');
    expect(screen.queryByTestId('batch-op-delete')).toBeNull();
    act(() => { window.dispatchEvent(new CustomEvent('tbh-toggle-batch')); });
    const row = await screen.findByTestId('quad-row-a');
    fireEvent.click(row);
    const bar = screen.getByTestId('mobile-focus-legacy-batch-bar');
    expect(bar.textContent).toContain('已选 1 项');
    expect(bar.textContent).toContain('删除');
    expect(bar.textContent).toContain('改状态');
    expect(bar.textContent).toContain('分配给');
  });
});
