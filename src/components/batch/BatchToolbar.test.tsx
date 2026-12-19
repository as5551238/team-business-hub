/**
 * 批量操作栏（BatchToolbar）
 * - 勾选的事项很多时照常操作（执行时分几批进行，操作栏上显示进度）；超过一次能处理的数量（2000 项）时只提示一句，不打开窗口，也不执行
 * - 操作刚完成时，说明与撤销提示是同一句话，只显示一处；之后的说明与撤销提示并列显示，不会被遮住
 * - 删除的确认框里有一句补充说明：撤销会恢复关系，相关通知不恢复
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { BATCH_BUSY_NOTICE, BATCH_DELETE_HINT, BATCH_LIMIT_NOTICE, type BatchItem } from '@/lib/batchOps';
import { BatchToolbar } from './BatchToolbar';

type ToolbarProps = Parameters<typeof BatchToolbar>[0];

const items = (count: number): BatchItem[] => Array.from({ length: count }, (_, index) => ({
  id: `t${index}`, title: `任务${index}`, status: 'todo', leaderId: 'boss', endDate: null, category: '',
}));

/** 操作栏里的六种操作 */
const OPS = ['complete', 'restore', 'status', 'delete', 'edit', 'move'];

function mount(selected: BatchItem[], extra: Partial<ToolbarProps> = {}) {
  const onNotice = vi.fn<(text: string) => void>();
  const props: ToolbarProps = {
    kind: 'task', selected, slice: { tasks: [], goals: [], projects: [] }, members: [],
    canEdit: true, canDelete: true, undo: null, notice: '',
    onRun: vi.fn(), onUndo: vi.fn(), onClear: vi.fn(), onNotice,
    ...extra,
  };
  return { props, onNotice, view: render(<BatchToolbar {...props} />) };
}

afterEach(() => { cleanup(); });

describe('批量操作栏：一次操作的数量上限', () => {
  it('勾选 101 项或 361 项时（2026-12-19 之前要求分几次操作）：照常打开确认框，确认文字里的数量是全部勾选的数量', () => {
    for (const count of [101, 361]) {
      cleanup();
      const { props } = mount(items(count));
      expect(screen.getByTestId('batch-selected-count').textContent).toBe(`已选 ${count} 项`);
      fireEvent.click(screen.getByTestId('batch-op-complete'));
      expect(within(screen.getByTestId('batch-confirm-dialog')).getByTestId('batch-confirm-text').textContent).toBe(`将把 ${count} 项任务标记为已完成，操作后可以撤销。`);
      fireEvent.click(within(screen.getByTestId('batch-confirm-dialog')).getByTestId('batch-confirm-ok'));
      expect(props.onRun).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('batch-notice')).toBeNull();
    }
  });

  it('执行中再点操作按钮：只提示一句，不打开窗口，也不执行', () => {
    const { props, onNotice } = mount(items(3), { progress: { done: 100, total: 361 } });
    for (const name of OPS) fireEvent.click(screen.getByTestId(`batch-op-${name}`));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(props.onRun).not.toHaveBeenCalled();
    expect(onNotice).toHaveBeenCalledTimes(OPS.length);
    for (const [text] of onNotice.mock.calls) expect(text).toBe(BATCH_BUSY_NOTICE);
  });

  it('执行中显示进度', () => {
    mount(items(3), { progress: { done: 100, total: 361 } });
    expect(screen.getByTestId('batch-progress').textContent).toBe('正在处理 100/361 项…');
    cleanup();
    mount(items(3));
    expect(screen.queryByTestId('batch-progress')).toBeNull();
  });

  it('超过一次能处理的数量（2000 项）时，点哪种操作都只提示一句：不打开窗口，也不执行', () => {
    const { props, onNotice } = mount(items(2001));
    for (const name of OPS) fireEvent.click(screen.getByTestId(`batch-op-${name}`));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByTestId('batch-confirm-dialog')).toBeNull();
    expect(props.onRun).not.toHaveBeenCalled();
    expect(onNotice).toHaveBeenCalledTimes(OPS.length);
    for (const [text] of onNotice.mock.calls) expect(text).toBe(BATCH_LIMIT_NOTICE);
  });

  it('提示里写明一次最多操作多少项、要分批操作', () => {
    expect(BATCH_LIMIT_NOTICE).toBe('一次最多操作 2000 项，请分批操作');
    mount(items(2001), { notice: BATCH_LIMIT_NOTICE });
    expect(screen.getByTestId('batch-notice').textContent).toBe('一次最多操作 2000 项，请分批操作');
  });

  it('勾选 100 项时照常打开确认框，确认文字里的数量是 100', () => {
    const { props } = mount(items(100));
    fireEvent.click(screen.getByTestId('batch-op-complete'));

    expect(within(screen.getByTestId('batch-confirm-dialog')).getByTestId('batch-confirm-text').textContent).toBe('将把 100 项任务标记为已完成，操作后可以撤销。');
    fireEvent.click(within(screen.getByTestId('batch-confirm-dialog')).getByTestId('batch-confirm-ok'));
    expect(props.onRun).toHaveBeenCalledTimes(1);
  });

  it('「恢复」在没有可恢复的事项时，原来只提示一句；超过数量上限时先提示分批操作', () => {
    const { props, onNotice } = mount(items(2001));
    fireEvent.click(screen.getByTestId('batch-op-restore'));
    expect(onNotice).toHaveBeenCalledWith(BATCH_LIMIT_NOTICE);
    expect(onNotice).not.toHaveBeenCalledWith('勾选的事项里没有已完成的，不需要恢复');
    expect(props.onRun).not.toHaveBeenCalled();
  });
});

describe('批量操作栏：说明的显示', () => {
  const message = '已删除 1 项任务，可以撤销';

  it('操作刚完成时，说明与撤销提示是同一句话，只在撤销提示里显示一次', () => {
    mount(items(1), { undo: { op: 'delete', kind: 'task', message, changes: [] }, notice: message });
    expect(screen.getByTestId('batch-undo-message').textContent).toBe(message);
    expect(screen.queryByTestId('batch-notice')).toBeNull();
  });

  it('撤销提示还在时，新来的说明与它并列显示，不会被遮住', () => {
    mount(items(1), { undo: { op: 'delete', kind: 'task', message, changes: [] }, notice: BATCH_LIMIT_NOTICE });
    expect(screen.getByTestId('batch-undo-message').textContent).toBe(message);
    expect(screen.getByTestId('batch-notice').textContent).toBe(BATCH_LIMIT_NOTICE);
    expect(screen.getByTestId('batch-undo')).toBeTruthy();
  });
});

describe('批量操作栏：删除的确认框', () => {
  it('写明撤销会恢复关系、相关通知不恢复；确认文字本身不变', () => {
    mount(items(2));
    fireEvent.click(screen.getByTestId('batch-op-delete'));

    const dialog = screen.getByTestId('batch-confirm-dialog');
    expect(within(dialog).getByTestId('batch-confirm-text').textContent).toBe('将删除 2 项任务，删除后进入回收站，操作后可以撤销。');
    expect(within(dialog).getByTestId('batch-confirm-hint').textContent).toBe(BATCH_DELETE_HINT);
  });

  it('其他操作的确认框没有这句补充说明', () => {
    mount(items(2));
    fireEvent.click(screen.getByTestId('batch-op-complete'));
    expect(screen.queryByTestId('batch-confirm-hint')).toBeNull();
  });
});
