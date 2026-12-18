/**
 * 任务中心在手机上的四象限（「四象限新样式与手机端四象限首页」开关打开时）：
 * 没有主动选过视图时默认显示四象限；手机上多了「四象限」这个视图；四象限和清单视图按范围（今天 / 近 7 天 / 全部）显示；
 * 开关关闭时手机上只有看板和清单，与原来一致。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BATCH_LONG_PRESS_MS } from '@/components/batch/useBatchLongPress';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AppState, Member } from '@/types';
import { ensureAppStateDefaults } from '@/store/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { TASKS_VIEW_CHOSEN_KEY } from '@/lib/defaultViews';
import { ADMIN, MEMBER, applyFakeListAction, task } from '@/test/listBatchFixtures';

const mocks = vi.hoisted(() => ({ state: {} as AppState, dispatch: vi.fn() }));
vi.mock('@/store/useStore', () => ({ useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }) }));
vi.mock('@/lib/collab', () => ({ useCollabPresence: () => ({ onlineUsers: [] }), useCollabBroadcast: () => ({ broadcastOp: () => {} }) }));
vi.mock('@/components/AiChatPanel', () => ({ AiChatPanel: () => null }));

import Tasks from './Tasks';

Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});
function setViewport(width: number) { Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width }); }

const TITLE = (id: string) => `任务${id}`;

function setState() {
  const today = new Date().toLocaleDateString('sv-SE');
  mocks.state = ensureAppStateDefaults({
    members: [ADMIN, MEMBER], currentUser: ADMIN, viewingMemberId: ADMIN.id,
    tasks: [task('a', { dueDate: today, priority: 'urgent' }), task('b', { dueDate: '2040-01-01' }), task('c', { dueDate: null })],
  } as Partial<AppState> & { members: Member[] });
}
async function openPage() {
  const view = render(<Tasks />);
  await screen.findAllByText(TITLE('a'));
  return view;
}
const rowOf = (id: string) => screen.queryByTestId(`quad-row-${id}`);
const rangeButton = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  localStorage.clear();
  setMaster(true);
  setFeature('qHome', true);
  setFeature('mGest', true);
  setViewport(390);
  mocks.dispatch.mockReset();
  mocks.dispatch.mockImplementation((action) => { mocks.state = applyFakeListAction(mocks.state, action); });
  setState();
});
afterEach(() => { cleanup(); localStorage.clear(); setViewport(1024); vi.useRealTimers(); });

/** 模拟手指按在任务行上（测试环境没有触摸事件，用鼠标事件加上 pointerType） */
function pointer(el: Element, type: string) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 120, clientY: 200 });
  Object.defineProperty(event, 'pointerType', { value: 'touch' });
  fireEvent(el, event);
}

describe('任务中心：手机上的四象限', () => {
  it('开关打开：没有主动选过视图时，手机上默认显示四象限；视图里多了「四象限」', async () => {
    await openPage();
    expect(screen.getByTestId('quad-new')).toBeTruthy();
    expect(screen.getByTestId('quad-row-a')).toBeTruthy();
    const names = screen.getAllByRole('button').map(b => b.textContent).filter(t => ['看板', '清单', '四象限'].includes(t || ''));
    expect(names).toEqual(['看板', '清单', '四象限']);
  });

  it('范围默认是「今天」：显示今天到期和没有截止日期的任务，不显示以后到期的；切换到「全部」后都显示，并且记住选择', async () => {
    await openPage();
    expect(screen.getByTestId('quad-range').textContent).toContain('今天');
    expect(rowOf('a')).toBeTruthy();
    expect(rowOf('c')).toBeTruthy();
    expect(rowOf('b')).toBeNull();

    fireEvent.click(screen.getByTestId('quad-range-week'));
    expect(rowOf('b')).toBeNull();
    fireEvent.click(screen.getByTestId('quad-range-all'));
    expect(rowOf('b')).toBeTruthy();
    expect(localStorage.getItem('tbh-tasks-quad-range')).toBe('all');
  });

  it('主动选过清单视图后，下次打开沿用清单；清单视图同样按范围显示，并且带范围切换', async () => {
    localStorage.setItem(TASKS_VIEW_CHOSEN_KEY, 'list');
    await openPage();
    expect(screen.queryByTestId('quad-new')).toBeNull();
    expect(screen.getByTestId('quad-range')).toBeTruthy();
    expect(screen.queryByText(TITLE('b'))).toBeNull();
    fireEvent.click(screen.getByTestId('quad-range-all'));
    expect(screen.getByText(TITLE('b'))).toBeTruthy();
  });

  it('电脑端不套用范围，也不默认显示四象限（电脑端的默认视图不变）', async () => {
    setViewport(1360);
    await openPage();
    expect(screen.queryByTestId('quad-range')).toBeNull();
    expect(screen.queryByTestId('quad-new')).toBeNull();
  });

  it('开关关闭：手机上只有看板和清单两种视图，没有范围切换，与原来一致', async () => {
    setFeature('qHome', false);
    await openPage();
    expect(screen.queryByTestId('quad-new')).toBeNull();
    expect(screen.queryByTestId('quad-range')).toBeNull();
    expect(screen.queryByRole('button', { name: '四象限' })).toBeNull();
    expect(screen.getByRole('button', { name: '清单' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '看板' })).toBeTruthy();
  });
});

describe('任务中心：长按一条任务进入批量操作', () => {
  it('手机上手指按住一条任务约半秒：进入批量模式，并选中这一条', () => {
    vi.useFakeTimers();
    try {
      mocks.dispatch.mockImplementation((action) => { mocks.state = applyFakeListAction(mocks.state, action); });
      setState();
      render(<Tasks />);
      act(() => { vi.advanceTimersByTime(0); });
      const row = screen.getByTestId('quad-row-a');
      pointer(row, 'pointerdown');
      act(() => { vi.advanceTimersByTime(BATCH_LONG_PRESS_MS + 10); });
      pointer(row, 'pointerup');
      // 手指抬起时浏览器补发的那一次点击被拦住：这一条保持选中
      fireEvent.click(row);
      // 进入批量模式，并且这一条已被选中（操作栏显示已选 1 项）
      expect(screen.getByTestId('batch-selected-count').textContent).toBe('已选 1 项');
      expect(screen.getByTestId('quad-row-a').getAttribute('data-batch-selected')).toBe('true');
      // 之后的点击恢复正常：再点一次取消选中
      fireEvent.click(screen.getByTestId('quad-row-a'));
      expect(screen.getByTestId('quad-row-a').getAttribute('data-batch-selected')).toBeNull();
      expect(screen.getByTestId('batch-hint')).toBeTruthy();
    } finally { vi.useRealTimers(); }
  });

  it('鼠标按住不放不会进入批量模式（长按只针对手指）', () => {
    vi.useFakeTimers();
    try {
      render(<Tasks />);
      act(() => { vi.advanceTimersByTime(0); });
      const row = screen.getByTestId('quad-row-a');
      const event = new MouseEvent('pointerdown', { bubbles: true, clientX: 120, clientY: 200 });
      Object.defineProperty(event, 'pointerType', { value: 'mouse' });
      fireEvent(row, event);
      act(() => { vi.advanceTimersByTime(BATCH_LONG_PRESS_MS + 10); });
      expect(screen.queryByTestId('batch-hint')).toBeNull();
    } finally { vi.useRealTimers(); }
  });
});
