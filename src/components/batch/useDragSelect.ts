/**
 * 批量模式下按住鼠标划过多行，选中划过的这一段。
 *
 * 做法：在某一行上按下鼠标（左键、不按 Shift、不是点在行里的按钮等操作元素上）时记下起点，
 * 鼠标移到其他行上时，把起点到当前行之间（按页面显示顺序）的记录全部选中，松开鼠标后结束。
 * 划动开始前已经选中的记录保持选中。
 *
 * 行需要带有 data-batch-row-id="记录编号"。显示顺序取页面上这些行的先后顺序。
 * 只在批量模式下生效；不是批量模式时不监听任何事件，与改动前一致。
 */
import { useEffect, useRef } from 'react';
import { selectRange } from '@/lib/batchOps/range';
import { isControlElement } from './batchRow';

export interface UseDragSelectParams {
  /** 是否启用：进入了批量模式，并且功能开关打开 */
  enabled: boolean;
  selectedIds: ReadonlySet<string>;
  setSelectedIds: React.Dispatch<React.SetStateAction<Set<string>>>;
}

/** 页面上所有可以划选的行，按显示顺序排列的记录编号（不显示的行不算；在不排版的环境里按全部行计算） */
export function dragSelectOrder(root: ParentNode = document): string[] {
  const all = Array.from(root.querySelectorAll<HTMLElement>('[data-batch-row-id]'));
  const visible = all.filter(el => el.getClientRects().length > 0);
  return (visible.length > 0 ? visible : all).map(el => el.dataset.batchRowId || '').filter(Boolean);
}

export function useDragSelect({ enabled, selectedIds, setSelectedIds }: UseDragSelectParams): void {
  const selectedRef = useRef(selectedIds);
  selectedRef.current = selectedIds;
  const dragRef = useRef<{ startId: string; initial: Set<string> } | null>(null);
  /** 松开鼠标后的那一下点击需要被拦截 */
  const suppressClickRef = useRef(false);

  useEffect(() => {
    if (!enabled) { dragRef.current = null; return; }
    const rowIdOf = (target: EventTarget | null): string | null => {
      if (!(target instanceof Element)) return null;
      const row = target.closest<HTMLElement>('[data-batch-row-id]');
      return row ? row.dataset.batchRowId || null : null;
    };
    const onMouseDown = (event: MouseEvent) => {
      // 新的一次按下开始：上一次划选可能没有产生点击（例如在窗口外松开），不能让它吞掉这一次点击
      suppressClickRef.current = false;
      if (event.button !== 0 || event.shiftKey) return;
      const startId = rowIdOf(event.target);
      if (!startId) return;
      // 点在行里的操作元素上（按钮、链接、勾选框等）不开始划选
      if (event.target instanceof Element && isControlElement(event.target)) return;
      dragRef.current = { startId, initial: new Set(selectedRef.current) };
      // 阻止这一下按下引发的其他动作（例如行本身可以拖动排序）：划选期间只做选中
      event.preventDefault();
    };
    const onMouseOver = (event: MouseEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const targetId = rowIdOf(event.target);
      if (!targetId || targetId === drag.startId) return;
      const result = selectRange({ anchorId: drag.startId, targetId, orderedIds: dragSelectOrder(), selectedIds: drag.initial });
      setSelectedIds(result.selected);
      // 已经划过了别的行：松开鼠标时随之产生的那一下点击不算“点击整行”，否则会把松开位置的那一行取消选中
      suppressClickRef.current = true;
    };
    // 捕获阶段拦截：划选松开后的那一下点击不传给行
    const onClickCapture = (event: MouseEvent) => {
      if (!suppressClickRef.current) return;
      suppressClickRef.current = false;
      event.stopPropagation();
      event.preventDefault();
    };
    // 松开鼠标：结束划选。拦截标记保留到随之而来的那一下点击（会被拦截）
    const finish = () => { dragRef.current = null; };
    // 窗口失去焦点（例如在浏览器窗口外松开鼠标）：结束划选，并清除拦截标记，避免吞掉用户之后的点击
    const abort = () => { dragRef.current = null; suppressClickRef.current = false; };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mouseover', onMouseOver);
    document.addEventListener('click', onClickCapture, true);
    document.addEventListener('mouseup', finish);
    window.addEventListener('blur', abort);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('mouseover', onMouseOver);
      document.removeEventListener('click', onClickCapture, true);
      document.removeEventListener('mouseup', finish);
      window.removeEventListener('blur', abort);
      dragRef.current = null;
    };
  }, [enabled, setSelectedIds]);
}
