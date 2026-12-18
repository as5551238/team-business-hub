/**
 * 长按一条事项进入批量操作（「批量操作入口改进」打开时，在手机和平板上生效）。
 *
 * 用法：页面把返回的 ref 放在最外层的元素上。手指按住某一行（带有 data-batch-row-id 的元素）约半秒、
 * 并且期间没有移动时，调用 onLongPress(这一行的编号)；页面据此进入批量模式并选中这一条。
 *
 * - 只响应手指和触摸笔，不影响电脑上的鼠标操作和四象限里的鼠标拖动。
 * - 按在行里的按钮、勾选框等操作元素上时不触发。
 * - 竖向滚动（手指移动超过 10 像素）时取消。
 * - 长按触发后：拦住手指抬起时补发的那一次点击（否则会取消这一条的选中或打开详情），
 *   并拦住手机系统在长按位置弹出的菜单；下一次手指按下时恢复正常。
 * - 浏览器接管了这次触摸（发出 pointercancel，例如系统自己识别为长按）时长按不会触发。
 */
import { useEffect, useRef } from 'react';
import { isControlElement } from './batchRow';

/** 按住多久算长按（毫秒） */
export const BATCH_LONG_PRESS_MS = 500;
/** 手指移动超过多少像素就不算长按 */
const MOVE_TOLERANCE_PX = 10;

export function useBatchLongPress(onLongPress: (id: string) => void, enabled: boolean) {
  const ref = useRef<HTMLDivElement | null>(null);
  const callback = useRef(onLongPress);
  // 回调总是取最新的一次（不在渲染过程中写入 ref）
  useEffect(() => { callback.current = onLongPress; }, [onLongPress]);

  useEffect(() => {
    const root = ref.current;
    if (!root || !enabled) return;
    let timer: number | undefined;
    let startX = 0;
    let startY = 0;
    // 手指正按在某一行上（用来拦住系统的长按菜单）
    let pressing = false;
    // 刚刚触发了长按：用来拦住手指抬起时补发的那一次点击
    let fired = false;

    const rowOf = (target: EventTarget | null): HTMLElement | null => {
      const el = target as Element | null;
      if (!el || typeof el.closest !== 'function') return null;
      const row = el.closest('[data-batch-row-id]') as HTMLElement | null;
      return row && root.contains(row) ? row : null;
    };
    const clearTimer = () => { if (timer !== undefined) { window.clearTimeout(timer); timer = undefined; } };
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') return;
      // 新的一次按下：之前触发过长按而浏览器没有补发点击时，在这里恢复正常
      fired = false;
      const row = rowOf(event.target);
      if (!row) return;
      if (isControlElement(event.target as Element)) return;
      startX = event.clientX;
      startY = event.clientY;
      const id = row.getAttribute('data-batch-row-id') || '';
      clearTimer();
      pressing = true;
      timer = window.setTimeout(() => { timer = undefined; fired = true; callback.current(id); }, BATCH_LONG_PRESS_MS);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (timer === undefined) return;
      if (Math.abs(event.clientX - startX) > MOVE_TOLERANCE_PX || Math.abs(event.clientY - startY) > MOVE_TOLERANCE_PX) clearTimer();
    };
    const onPointerEnd = () => { clearTimer(); pressing = false; };
    const onClickCapture = (event: MouseEvent) => {
      if (!fired) return;
      fired = false;
      event.preventDefault();
      event.stopPropagation();
    };
    const onContextMenu = (event: MouseEvent) => { if (pressing || fired) event.preventDefault(); };

    root.addEventListener('pointerdown', onPointerDown, { passive: true });
    root.addEventListener('pointermove', onPointerMove, { passive: true });
    root.addEventListener('pointerup', onPointerEnd);
    root.addEventListener('pointercancel', onPointerEnd);
    root.addEventListener('click', onClickCapture, true);
    root.addEventListener('contextmenu', onContextMenu);
    return () => {
      clearTimer();
      root.removeEventListener('pointerdown', onPointerDown);
      root.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('pointerup', onPointerEnd);
      root.removeEventListener('pointercancel', onPointerEnd);
      root.removeEventListener('click', onClickCapture, true);
      root.removeEventListener('contextmenu', onContextMenu);
    };
  }, [enabled]);

  return ref;
}
