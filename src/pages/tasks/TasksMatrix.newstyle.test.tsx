/**
 * 四象限的新样式（「四象限新样式与手机端四象限首页」开关）：开关关闭时与原来一致；打开后是淡色标题栏和任务行。
 * 覆盖：点圆圈完成后任务留在原位约 5 秒并且可以撤销；手机端按住任务行拖到其他象限（2026-12-19 起取消左右滑动）；
 * 键盘可以打开任务详情；每个象限的加号。
 * 状态管理换成简易版：页面收到的任务列表会随着动作变化（与真实应用一样，已完成的任务默认不再显示）。
 */
import { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Action } from '@/store/types';
import type { AppState, Task } from '@/types';
import { setFeature, setMaster } from '@/lib/assistant/core';
import { applyFakeListAction } from '@/test/listBatchFixtures';
import { getQuadrantForPriority } from './constants';
import { KEEP_DONE_MS, dueText, repeatText } from './quadMeta';
import { HOLD_TO_DRAG_MS, TaskMatrixView, type TaskMatrixViewProps } from './TasksMatrix';

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id, title: `任务${id}`, description: '', status: 'todo', priority: 'medium', leaderId: 'boss', supporterIds: [],
  startDate: null, dueDate: null, completedAt: null, subtasks: [], tags: [], category: '', blockedBy: [], sprintId: null,
  summary: '', teamId: '__default__', discussionThreadId: null, ...extra,
} as Task);

const batchOff = { batchMode: false, selectedIds: new Set<string>(), onToggleSelect: () => {}, onRowSelect: undefined } as never;
const noop = () => {};
const phone = { quadGestures: true, quadCanEdit: true, quadCanDelete: true };

/**
 * 把动作作用到一份简易的状态上，再把「现在显示在列表里的任务」交给四象限：
 * 已删除的不显示；没有勾选「显示已完成」时已完成的也不显示（与任务中心的规则一致）。
 */
function setup(initialTasks: Task[], extra: Partial<TaskMatrixViewProps> = {}, options: { showDone?: boolean } = {}) {
  const showDone = !!options.showDone;
  function Harness() {
    const [state, setState] = useState({ tasks: initialTasks } as unknown as AppState);
    const dispatch = vi.fn((action: Action) => setState(prev => applyFakeListAction(prev, action)));
    const setDetailItem = vi.fn();
    const visible = state.tasks.filter(t => !t.deletedAt && (showDone || t.status !== 'done'));
    return (
      <TaskMatrixView
        filteredTasks={visible}
        setDetailItem={setDetailItem}
        getMemberName={() => '张三'}
        getQuadrantForPriority={getQuadrantForPriority}
        handleDropToQuadrant={noop}
        commentCounts={{}}
        batchProps={batchOff}
        dispatch={dispatch}
        todayISO="2026-12-18"
        quadNewStyle
        {...extra}
      />
    );
  }
  return render(<Harness />);
}

/** 模拟手指在任务行上的按下、移动、抬起（测试环境没有指针事件，用鼠标事件加上 pointerType） */
function pointer(el: Element, type: string, x: number, y = 100) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(event, 'pointerType', { value: 'touch' });
  fireEvent(el, event);
}
function swipe(el: Element, dx: number) {
  pointer(el, 'pointerdown', 200);
  pointer(el, 'pointermove', 200 + dx);
  pointer(el, 'pointerup', 200 + dx);
}

beforeEach(() => { localStorage.clear(); setMaster(true); setFeature('qHome', true); setFeature('mGest', true); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('四象限视图', () => {
  it('开关关闭时是原来的样子：带彩色边框的四个大框，没有新样式的标记', () => {
    setFeature('qHome', false);
    setup([task('a')], { quadNewStyle: false });
    expect(screen.queryByTestId('quad-new')).toBeNull();
    expect(document.querySelector('[data-qk="紧急重要"]')?.className).toContain('border-2');
    expect(screen.queryByTestId('quad-ring-a')).toBeNull();
  });

  it('新样式：四个象限依次是紧急重要、重要不紧急、紧急不重要、不紧急不重要，标题栏带罗马数字和数量', () => {
    setup([task('a', { priority: 'urgent' }), task('b', { priority: 'low' })]);
    expect(screen.getByTestId('quad-new')).toBeTruthy();
    expect(['I', 'II', 'III', 'IV'].map(r => screen.getByTestId(`quad-head-${r}`).textContent)).toEqual([
      'I紧急重要1 项', 'II重要不紧急0 项', 'III紧急不重要0 项', 'IV不紧急不重要1 项',
    ]);
    expect(screen.getByTestId('quad-row-a').textContent).toContain('任务a');
    expect(screen.getByTestId('quad-row-b').textContent).toContain('任务b');
  });

  it('电脑端没有象限加号；手机端「手机端快捷操作」打开时每个象限有加号，点加号按这个象限的级别新建', () => {
    const onAddToQuadrant = vi.fn();
    setup([task('a')], { quadShowAdd: false, onAddToQuadrant });
    expect(screen.queryByTestId('quad-add-I')).toBeNull();
    cleanup();
    setup([task('a')], { quadShowAdd: true, onAddToQuadrant });
    fireEvent.click(screen.getByTestId('quad-add-IV'));
    expect(onAddToQuadrant).toHaveBeenCalledWith('low');
    fireEvent.click(screen.getByTestId('quad-add-I'));
    expect(onAddToQuadrant).toHaveBeenCalledWith('urgent');
  });

  it('点圆圈标记完成：任务留在原位并变灰，出现可以撤销的提示；5 秒后提示和这一行一起消失', () => {
    vi.useFakeTimers();
    try {
      setup([task('a', { status: 'in_progress' })], phone);
      fireEvent.click(screen.getByTestId('quad-ring-a'));
      expect(screen.getByTestId('quad-undo-bar').textContent).toContain('已完成 1 项');
      expect(screen.getByTestId('quad-row-a').textContent).toContain('任务a');
      // 手机端按演示的样式：删除线由样式表按「已完成」的标记画出来
      expect(screen.getByTestId('quad-row-a').className).toContain('tq-done');
      expect(screen.getByTestId('quad-count-III').textContent).toBe('1 项');
      act(() => { vi.advanceTimersByTime(KEEP_DONE_MS + 10); });
      expect(screen.queryByTestId('quad-undo-bar')).toBeNull();
      expect(screen.queryByTestId('quad-row-a')).toBeNull();
      expect(screen.getByTestId('quad-count-III').textContent).toBe('0 项');
    } finally { vi.useRealTimers(); }
  });

  it('撤销完成后恢复为原来的状态（任务回到列表里，不再是已完成）', () => {
    setup([task('a', { status: 'in_progress' })], phone);
    fireEvent.click(screen.getByTestId('quad-ring-a'));
    fireEvent.click(screen.getByTestId('quad-undo'));
    expect(screen.queryByTestId('quad-undo-bar')).toBeNull();
    expect(screen.getByTestId('quad-row-a').querySelector('p')?.className).not.toContain('line-through');
    expect(screen.getByTestId('quad-ring-a').getAttribute('aria-pressed')).toBe('false');
  });

  it('再点一次圆圈也可以恢复为未完成', () => {
    setup([task('a')], phone);
    fireEvent.click(screen.getByTestId('quad-ring-a'));
    fireEvent.click(screen.getByTestId('quad-ring-a'));
    expect(screen.queryByTestId('quad-undo-bar')).toBeNull();
    expect(screen.getByTestId('quad-ring-a').getAttribute('aria-pressed')).toBe('false');
  });

  it('勾选了「显示已完成」时，刚完成的任务不会出现两次', () => {
    setup([task('a')], phone, { showDone: true });
    fireEvent.click(screen.getByTestId('quad-ring-a'));
    expect(screen.getAllByTestId('quad-row-a')).toHaveLength(1);
      // 手机端按演示的样式：删除线由样式表按「已完成」的标记画出来
      expect(screen.getByTestId('quad-row-a').className).toContain('tq-done');
  });

  it('电脑端（不启用手势）：圆圈同样可以点，点后任务留在原位、可以撤销', () => {
    setup([task('a', { status: 'in_progress' })], { quadCanEdit: true });
    const ring = screen.getByTestId('quad-ring-a');
    expect(ring.getAttribute('aria-disabled')).toBe('false');
    fireEvent.click(ring);
    expect(screen.getByTestId('quad-undo-bar').textContent).toContain('已完成 1 项');
    expect(screen.getByTestId('quad-row-a').querySelector('p')?.className).toContain('line-through');
  });

  it('手机端不再有左右滑动（2026-12-19）：滑动任务行不会完成、删除，也不露出按钮；轻点照常打开详情', () => {
    const setDetailItem = vi.fn();
    render(
      <TaskMatrixView
        filteredTasks={[task('a')]}
        setDetailItem={setDetailItem}
        getMemberName={() => '张三'}
        getQuadrantForPriority={getQuadrantForPriority}
        handleDropToQuadrant={noop}
        commentCounts={{}}
        batchProps={batchOff}
        dispatch={vi.fn()}
        todayISO="2026-12-18"
        quadNewStyle
        {...phone}
      />,
    );
    const row = screen.getByTestId('quad-row-a');
    swipe(row, 80);
    swipe(row, -80);
    expect(screen.queryByTestId('quad-swipe-delete-a')).toBeNull();
    expect(screen.queryByTestId('quad-swipe-date-a')).toBeNull();
    expect(screen.queryByTestId('quad-undo-bar')).toBeNull();
    expect(row.getAttribute('data-swipe-open')).toBeNull();
    // 行上不再有左右滑动的操作按钮，删除要到任务详情里进行
    expect(row.textContent).not.toContain('删除');
    fireEvent.click(row);
    expect(setDetailItem).toHaveBeenCalledTimes(1);
  });

  it('手机端按住任务行约 0.2 秒后开始拖动：行变为拖动中的样子，松手时落在哪个象限就移到哪个象限', () => {
    vi.useFakeTimers();
    try {
      // 四个象限在页面上的位置：左上、右上、左下、右下
      const rects: Record<string, DOMRect> = {
        '紧急重要': { left: 0, right: 100, top: 0, bottom: 100 } as DOMRect,
        '重要不紧急': { left: 100, right: 200, top: 0, bottom: 100 } as DOMRect,
        '紧急不重要': { left: 0, right: 100, top: 100, bottom: 200 } as DOMRect,
        '不紧急不重要': { left: 100, right: 200, top: 100, bottom: 200 } as DOMRect,
      };
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        return rects[this.getAttribute('data-qk') ?? ''] ?? ({ left: 0, right: 0, top: 0, bottom: 0 } as DOMRect);
      });
      const handleDropToQuadrant = vi.fn();
      setup([task('a', { priority: 'medium' })], { ...phone, handleDropToQuadrant });
      const row = screen.getByTestId('quad-row-a');
      pointer(row, 'pointerdown', 50, 150);
      // 还没按够时间：不是拖动
      act(() => { vi.advanceTimersByTime(HOLD_TO_DRAG_MS - 50); });
      expect(row.getAttribute('data-dragging')).toBeNull();
      // 按够时间：开始拖动
      act(() => { vi.advanceTimersByTime(100); });
      expect(row.getAttribute('data-dragging')).toBe('true');
      expect(row.className).toContain('opacity-30');
      // 手指移到左上角（紧急重要）：所在的象限高亮
      pointer(row, 'pointermove', 50, 50);
      expect(screen.getByTestId('quad-box-I').style.boxShadow).toContain('inset');
      // 松手：移到这个象限
      pointer(row, 'pointerup', 50, 50);
      expect(handleDropToQuadrant).toHaveBeenCalledWith('a', '紧急重要');
      expect(row.getAttribute('data-dragging')).toBeNull();
      expect(screen.getByTestId('quad-box-I').style.boxShadow).toBe('');
    } finally { vi.useRealTimers(); }
  });

  it('按下后手指立即移动（是在滚动页面）：不会开始拖动，也不会改动任务', () => {
    vi.useFakeTimers();
    try {
      const handleDropToQuadrant = vi.fn();
      setup([task('a')], { ...phone, handleDropToQuadrant });
      const row = screen.getByTestId('quad-row-a');
      pointer(row, 'pointerdown', 100, 100);
      pointer(row, 'pointermove', 100, 140);
      act(() => { vi.advanceTimersByTime(HOLD_TO_DRAG_MS + 100); });
      expect(row.getAttribute('data-dragging')).toBeNull();
      pointer(row, 'pointerup', 100, 140);
      expect(handleDropToQuadrant).not.toHaveBeenCalled();
      expect(screen.queryByTestId('quad-undo-bar')).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('拖动之后，浏览器紧接着补发的那一次点击被拦住，不会打开任务详情；之后的点击恢复正常', () => {
    vi.useFakeTimers();
    try {
      const setDetailItem = vi.fn();
      setup([task('a')], { ...phone, setDetailItem });
      const row = screen.getByTestId('quad-row-a');
      pointer(row, 'pointerdown', 50, 50);
      act(() => { vi.advanceTimersByTime(HOLD_TO_DRAG_MS + 20); });
      expect(row.getAttribute('data-dragging')).toBe('true');
      // 拖动结束时的触摸事件不再让浏览器补发点击
      const touchEnd = new Event('touchend', { bubbles: true, cancelable: true });
      fireEvent(row, touchEnd);
      expect(touchEnd.defaultPrevented).toBe(true);
      pointer(row, 'pointerup', 50, 50);
      fireEvent.click(row);
      expect(setDetailItem).not.toHaveBeenCalled();
      fireEvent.click(row);
      expect(setDetailItem).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it('浏览器取消了这次触摸（例如系统手势）：拖动结束，行恢复原样', () => {
    vi.useFakeTimers();
    try {
      const handleDropToQuadrant = vi.fn();
      setup([task('a')], { ...phone, handleDropToQuadrant });
      const row = screen.getByTestId('quad-row-a');
      pointer(row, 'pointerdown', 50, 50);
      act(() => { vi.advanceTimersByTime(HOLD_TO_DRAG_MS + 20); });
      expect(row.getAttribute('data-dragging')).toBe('true');
      pointer(row, 'pointercancel', 50, 50);
      expect(row.getAttribute('data-dragging')).toBeNull();
      expect(handleDropToQuadrant).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('批量模式下按住任务行不会拖动；点击是选中这一条', () => {
    vi.useFakeTimers();
    try {
      const handleDropToQuadrant = vi.fn();
      const onToggleSelect = vi.fn();
      setup([task('a')], { ...phone, handleDropToQuadrant, batchProps: { batchMode: true, selectedIds: new Set<string>(), onToggleSelect, onRowSelect: undefined } as never });
      const row = screen.getByTestId('quad-row-a');
      pointer(row, 'pointerdown', 50, 50);
      act(() => { vi.advanceTimersByTime(HOLD_TO_DRAG_MS + 100); });
      expect(row.getAttribute('data-dragging')).toBeNull();
      pointer(row, 'pointerup', 50, 50);
      expect(handleDropToQuadrant).not.toHaveBeenCalled();
      fireEvent.click(row);
      expect(onToggleSelect).toHaveBeenCalledWith('a');
    } finally { vi.useRealTimers(); }
  });

  it('电脑端（不启用手机手势）：按下鼠标就开始拖动，松手时移到所在的象限', () => {
    const rects: Record<string, DOMRect> = {
      '紧急重要': { left: 0, right: 100, top: 0, bottom: 100 } as DOMRect,
      '重要不紧急': { left: 100, right: 200, top: 0, bottom: 100 } as DOMRect,
    };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return rects[this.getAttribute('data-qk') ?? ''] ?? ({ left: 0, right: 0, top: 0, bottom: 0 } as DOMRect);
    });
    const handleDropToQuadrant = vi.fn();
    setup([task('a')], { quadCanEdit: true, handleDropToQuadrant });
    const row = screen.getByTestId('quad-row-a');
    fireEvent.mouseDown(row, { button: 0 });
    expect(row.className).toContain('opacity-30');
    fireEvent.mouseMove(document, { clientX: 150, clientY: 50 });
    fireEvent.mouseUp(document);
    expect(handleDropToQuadrant).toHaveBeenCalledWith('a', '重要不紧急');
    expect(row.className).not.toContain('opacity-30');
  });
  it('按回车可以打开任务详情（键盘也能操作）；点名称同样打开', () => {
    const setDetailItem = vi.fn();
    render(
      <TaskMatrixView
        filteredTasks={[task('a')]}
        setDetailItem={setDetailItem}
        getMemberName={() => '张三'}
        getQuadrantForPriority={getQuadrantForPriority}
        handleDropToQuadrant={noop}
        commentCounts={{}}
        batchProps={batchOff}
        todayISO="2026-12-18"
        quadNewStyle
        {...phone}
      />,
    );
    fireEvent.keyDown(screen.getByTestId('quad-row-a'), { key: 'Enter' });
    fireEvent.click(screen.getByTestId('quad-row-a'));
    expect(setDetailItem).toHaveBeenCalledTimes(2);
    expect(setDetailItem).toHaveBeenCalledWith({ type: 'task', id: 'a' });
  });

  it('任务行的小字：逾期、今天到期用醒目的颜色，并显示子任务数量、重复和负责人', () => {
    setup([
      task('a', { dueDate: '2026-12-16' }),
      task('b', { dueDate: '2026-12-18' }),
      task('c', { subtasks: [{ id: 's1', title: '子任务', done: false }] as never, repeatCycle: 'daily' }),
    ]);
    expect(screen.getByTestId('quad-meta-a').textContent).toContain('已逾期 2 天');
    expect(screen.getByTestId('quad-meta-b').textContent).toContain('今天到期');
    expect(screen.getByTestId('quad-meta-c').textContent).toContain('子任务 1');
    expect(screen.getByTestId('quad-meta-c').textContent).toContain('每天重复');
    expect(screen.getByTestId('quad-meta-c').textContent).toContain('张三');
    expect(dueText({ dueDate: '2026-12-19' }, '2026-12-18')).toEqual({ text: '明天到期', tone: 'normal' });
    expect(dueText({ dueDate: null }, '2026-12-18').text).toBe('');
    expect(repeatText('weekly')).toBe('每周重复');
    expect(repeatText('none')).toBe('');
  });

  it('电脑端（不启用手势）在任务行里显示状态和评论数，手机端不显示', () => {
    const base: TaskMatrixViewProps = {
      filteredTasks: [task('a', { status: 'in_progress' })],
      setDetailItem: noop,
      getMemberName: () => '张三',
      getQuadrantForPriority: getQuadrantForPriority,
      handleDropToQuadrant: noop,
      commentCounts: { a: 2 },
      batchProps: batchOff,
      todayISO: '2026-12-18',
      quadNewStyle: true,
    };
    const view = render(<TaskMatrixView {...base} />);
    expect(screen.getByTestId('quad-meta-a').textContent).toContain('进行中');
    expect(screen.getByTestId('quad-meta-a').textContent).toContain('2');
    view.rerender(<TaskMatrixView {...base} {...phone} />);
    expect(screen.getByTestId('quad-meta-a').textContent).not.toContain('进行中');
  });
});
