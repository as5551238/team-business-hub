/**
 * SwipeRow — 收件箱条目行
 *
 * 左滑唤起「稍后处理」（手势快捷），同时右侧常驻一个可见按钮（可达性兜底，不依赖手势）。
 * 对标 Linear Inbox："Tap to take action, swipe to snooze"。
 */
import { useRef, useState, type ReactNode, type PointerEvent } from 'react';
import { ChevronRight, Clock3 } from 'lucide-react';

interface Props {
  leading: ReactNode;
  children: ReactNode;
  onClick: () => void;
  onSnooze: () => void;
  snoozeLabel?: string;
  ariaLabel: string;
  tone?: 'red' | 'purple' | 'amber' | 'default';
}

const TONE: Record<NonNullable<Props['tone']>, string> = {
  red: 'border-red-200 dark:border-red-900/40',
  purple: 'border-purple-200 dark:border-purple-900/40',
  amber: 'border-amber-200 dark:border-amber-900/40',
  default: 'border-border',
};

export function SwipeRow({ leading, children, onClick, onSnooze, snoozeLabel = '稍后处理', ariaLabel, tone = 'default' }: Props) {
  const startX = useRef<number | null>(null);
  const [drag, setDrag] = useState(0);
  const SWIPE_THRESHOLD = 64;

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse') return; // 鼠标用按钮即可
    startX.current = e.clientX;
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (startX.current == null) return;
    const dx = e.clientX - startX.current;
    if (dx < 0) setDrag(Math.max(dx, -96));
  }
  function onPointerUp() {
    if (startX.current == null) return;
    if (drag <= -SWIPE_THRESHOLD) onSnooze();
    startX.current = null;
    setDrag(0);
  }

  return (
    <div className="relative overflow-hidden rounded-xl">
      {/* 左滑露出的背景提示 */}
      <div className="absolute inset-y-0 right-0 flex items-center pr-4 bg-primary/10 text-primary text-xs font-medium gap-1 w-24 justify-end" aria-hidden="true">
        <Clock3 size={14} /> {snoozeLabel}
      </div>
      <div
        role="button"
        tabIndex={0}
        aria-label={ariaLabel}
        onClick={onClick}
        onKeyDown={e => { if (e.key === 'Enter') onClick(); }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className={`shell-no-callout relative flex items-start gap-3 p-3 rounded-xl border bg-card active:bg-muted transition-transform ${TONE[tone]}`}
        style={{ transform: drag ? `translateX(${drag}px)` : undefined, transitionProperty: drag ? 'none' : undefined, touchAction: 'pan-y' }}
      >
        <span className="mt-0.5 shrink-0">{leading}</span>
        <div className="flex-1 min-w-0">{children}</div>
        {/* 可点区域用一圈看不见的边扩大到 44×44 像素，样子和原来一样 */}
        <button
          onClick={e => { e.stopPropagation(); onSnooze(); }}
          onPointerDown={e => e.stopPropagation()}
          className="relative shrink-0 w-[44px] h-[44px] -my-[14px] flex items-center justify-center rounded-md text-muted-foreground hover:text-primary active:bg-muted"
          aria-label={`${snoozeLabel}：${ariaLabel}`}
        >
          <Clock3 size={16} />
        </button>
        <ChevronRight size={16} className="text-muted-foreground/50 shrink-0 mt-1" />
      </div>
    </div>
  );
}
