/**
 * 优化布局三个页面共用的小组件：提示条、遮罩、弹层、抽屉、进度条。
 * 结构和类名都沿用演示（toast / mask / modal / drawer / pbar），样式来自同目录的 demo.css。
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useDemoToastMessage } from './DemoShared';

/**
 * 弹层的显示状态：mounted = 是否渲染在页面里，shown = 是否加了 .on。
 * 打开时先渲染、下一帧再加 .on；关闭时先去掉 .on，等过渡动画结束后再从页面里移除（与演示相同）。
 */
function useOverlay(open: boolean, ms: number): { mounted: boolean; shown: boolean } {
  const [shown, setShown] = useState(false);
  // 关闭后是否还留在页面里（过渡动画期间）
  const [closing, setClosing] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);
  if (prevOpen !== open) {
    setPrevOpen(open);
    setClosing(!open);
  }
  if (!open && shown) setShown(false);

  useEffect(() => {
    if (open) {
      // 下一帧再加 .on，让打开时的过渡动画生效
      let inner = 0;
      const outer = window.requestAnimationFrame(() => {
        inner = window.requestAnimationFrame(() => setShown(true));
      });
      return () => {
        window.cancelAnimationFrame(outer);
        window.cancelAnimationFrame(inner);
      };
    }
    if (!closing) return;
    const timer = window.setTimeout(() => setClosing(false), ms);
    return () => window.clearTimeout(timer);
  }, [open, closing, ms]);
  return { mounted: open || closing, shown };
}

/** 屏幕下方的提示条 */
export function DemoToast() {
  const message = useDemoToastMessage();
  return <div className={message ? 'toast on' : 'toast'} role="status">{message}</div>;
}

/** 弹层和抽屉后面的遮罩，点一下关闭 */
export function DemoMask({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <div className={open ? 'mask on' : 'mask'} onClick={onClose} aria-hidden="true" />;
}

/** 居中的弹层 */
export function DemoModal({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const { mounted, shown } = useOverlay(open, 220);
  if (!mounted) return null;
  return (
    <div className={shown ? 'modal on' : 'modal'} role="dialog" aria-modal="true">
      <button className="x" aria-label="关闭" onClick={onClose}>✕</button>
      {children}
    </div>
  );
}

/** 从右侧滑出的抽屉 */
export function DemoDrawer({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const { mounted, shown } = useOverlay(open, 240);
  if (!mounted) return null;
  return (
    <aside className={shown ? 'drawer on' : 'drawer'} aria-label="方法库">
      <button className="x" aria-label="关闭" onClick={onClose}>✕</button>
      {children}
    </aside>
  );
}

/** 进度条和百分比（演示里的 pbar 函数） */
export function Pbar({ value }: { value: number }) {
  const width = typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 0;
  return (
    <>
      <span className="pbar"><i style={{ width: `${width}%` }} /></span>
      <span className="pill">{width}%</span>
    </>
  );
}
