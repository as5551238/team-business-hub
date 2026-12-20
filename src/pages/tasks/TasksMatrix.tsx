import { useRef, useCallback, useEffect, useState } from 'react';
import type { Task, TaskPriority } from '@/types';
import type { Action } from '@/store/types';
import { cn } from '@/lib/utils';
import { GripVertical, MessageSquare, Plus } from 'lucide-react';
import { toLocalDateISO } from '@/lib/localDate';
import { StatusBadge } from './TasksComponents';
import { getQuadrantForPriority, getTouchPos, type BatchProps } from './constants';
import { batchRowAriaLabel, batchRowHandler, batchRowState, isControlElement } from '@/components/batch/batchRow';
import { BatchRowHitArea } from '@/components/batch/BatchRowHitArea';
import { KEEP_DONE_MS, dueText, dueTextShort, repeatText } from './quadMeta';

/**
 * 四象限视图。
 *
 * 「四象限新样式与手机端四象限首页」开关关闭时，是原来的样子（带彩色边框的四个大框、可以拖动的卡片），与改动前完全一致。
 * 开关打开时改用新样式：四个象限排成两行两列，每个象限上方是一条淡色的标题栏（罗马数字、名称、数量），
 * 象限里是任务行（左侧圆圈表示完成，右侧是名称和一行小字）。
 * - 电脑端和平板：保留卡片上原有的信息（状态、负责人、评论数）和拖动换象限（鼠标和手指都可以），不显示象限加号。
 * - 手机端「手机端快捷操作」打开时：每个象限有加号；手指按住任务行约 0.2 秒后可以拖到其他象限（按住拖动，
 *   按下后立即滑动则是滚动页面）。点左侧圆圈完成任务，完成的任务留在原位约 5 秒，期间可以撤销，再点一次圆圈也可以恢复。
 *   2026-12-19 起取消任务行的左右滑动：删除在任务详情里进行。
 */
export interface TaskMatrixViewProps {
  filteredTasks: Task[];
  setDetailItem: (item: { type: 'task'; id: string } | null) => void;
  getMemberName: (id: string) => string;
  getQuadrantForPriority: (p: TaskPriority) => string;
  handleDropToQuadrant: (taskId: string, quadrant: string) => void;
  commentCounts: Record<string, number>;
  batchProps: BatchProps;
  dispatch?: React.Dispatch<Action>;
  /** 以下各项由任务中心在「四象限新样式与手机端四象限首页」「手机端快捷操作」打开时提供 */
  quadNewStyle?: boolean;
  /** 手机宽度：任务行紧凑显示，按住一会儿后可以拖动到其他象限 */
  quadGestures?: boolean;
  quadShowAdd?: boolean;
  quadCanEdit?: boolean;
  quadCanDelete?: boolean;
  onAddToQuadrant?: (priority: TaskPriority) => void;
  /** 今天的日期（yyyy-mm-dd），用来判断是否逾期；没有传入时取当天 */
  todayISO?: string;
}

const QUADRANTS = [
  { key: '紧急重要', roman: 'I', priority: 'urgent' as TaskPriority, head: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300' },
  { key: '重要不紧急', roman: 'II', priority: 'high' as TaskPriority, head: 'bg-orange-50 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300' },
  { key: '紧急不重要', roman: 'III', priority: 'medium' as TaskPriority, head: 'bg-primary/10 text-primary' },
  { key: '不紧急不重要', roman: 'IV', priority: 'low' as TaskPriority, head: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300' },
] as const;

/** 手机端：手指按下后按住这么久（期间没有移动）就开始拖动，之后跟着手指移动 */
export const HOLD_TO_DRAG_MS = 220;
/** 手机端：按下后移动超过这么多像素算作滚动页面，不再开始拖动 */
export const DRAG_SLOP_PX = 10;

/** 新样式里的一行任务 */
function QuadTaskRow({ task, batchProps, onOpen, onToggle, onToggleDone, canComplete, compact, touchDrag, holdDrag, onBeginDrag, onDragMove, onDragEnd, leaderName, commentCount, todayISO }: {
  task: Task;
  batchProps: BatchProps;
  onOpen: () => void;
  onToggle?: () => void;
  /** 点圆圈：完成这一条，或把刚完成的恢复 */
  onToggleDone?: () => void;
  /** 有编辑权限时才能点圆圈完成 */
  canComplete: boolean;
  /** 手机宽度：不显示状态和评论数，给名称留出位置 */
  compact: boolean;
  /** 电脑端和平板：按下这一行即开始拖动（鼠标或手指），与原来的拖动一致 */
  touchDrag?: (event: React.MouseEvent<HTMLElement> | React.TouchEvent<HTMLElement>) => void;
  /** 手机端：手指按住这一行一会儿后开始拖动 */
  holdDrag?: boolean;
  onBeginDrag?: (element: HTMLElement) => void;
  /** 拖动中手指的位置（用来高亮所在的象限） */
  onDragMove?: (x: number, y: number) => void;
  onDragEnd?: () => void;
  leaderName: string;
  commentCount: number;
  todayISO: string;
}) {
  const innerRef = useRef<HTMLDivElement | null>(null);
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const dragging = useRef(false);
  const row = batchRowState(batchProps, task.id);
  const done = task.status === 'done';
  // 拖动之后，浏览器如果紧接着补发一次点击，把它拦住（否则会打开任务详情）
  const swallowClick = useRef(false);
  // 这一行自己带有按钮角色：判断是否点在行里的操作元素上时，不能把行自己算进去
  const onControl = (target: Element) => target !== innerRef.current && isControlElement(target);

  const cancelHold = () => { const h = hold.current; hold.current = null; if (h) window.clearTimeout(h.timer); };
  const beginDrag = () => {
    if (!innerRef.current) return;
    dragging.current = true;
    swallowClick.current = true;
    innerRef.current.setAttribute('data-dragging', 'true');
    onBeginDrag?.(innerRef.current);
  };

  // 按住拖动期间：不让页面跟着手指滚动（否则浏览器一接管滚动就取消这次触摸）；拖动结束后也不补发点击
  useEffect(() => {
    const el = innerRef.current;
    if (!el || !holdDrag) return;
    const keepTouch = (event: TouchEvent) => { if (dragging.current) event.preventDefault(); };
    el.addEventListener('touchmove', keepTouch, { passive: false });
    el.addEventListener('touchend', keepTouch, { passive: false });
    return () => { el.removeEventListener('touchmove', keepTouch); el.removeEventListener('touchend', keepTouch); };
  }, [holdDrag]);

  const onPointerDown = (event: React.PointerEvent) => {
    if (!holdDrag || event.pointerType === 'mouse' || batchProps.batchMode) return;
    if (onControl(event.target as Element)) return;
    swallowClick.current = false;
    cancelHold();
    hold.current = { x: event.clientX, y: event.clientY, timer: window.setTimeout(() => { hold.current = null; beginDrag(); }, HOLD_TO_DRAG_MS) };
  };
  const onPointerMove = (event: React.PointerEvent) => {
    if (dragging.current) { onDragMove?.(event.clientX, event.clientY); return; }
    const h = hold.current;
    if (!h) return;
    // 按下后手指很快移动：这是在滚动页面，不开始拖动
    if (Math.abs(event.clientX - h.x) > DRAG_SLOP_PX || Math.abs(event.clientY - h.y) > DRAG_SLOP_PX) cancelHold();
  };
  const endPointer = () => {
    cancelHold();
    if (dragging.current) {
      dragging.current = false;
      innerRef.current?.removeAttribute('data-dragging');
      onDragEnd?.();
    }
  };

  const due = dueText(task, todayISO);
  const repeat = repeatText(task.repeatCycle);
  const subtasks = Array.isArray(task.subtasks) ? task.subtasks.length : 0;
  // 手机端按演示的样式显示（颜色、间距、标签都与演示一致）
  const demo = !!holdDrag;

  return (
    <div
      ref={innerRef}
      data-testid={`quad-row-${task.id}`}
      // 行的编号标记放在这一行上（而不是外面的包裹层）：长按、划选都按这一行的范围计算
      data-batch-row-id={task.id}
      data-batch-selected={row.active && row.selected || undefined}
      role="button"
      tabIndex={0}
      aria-label={batchProps.batchMode ? `批量模式：点击选中任务「${task.title}」` : holdDrag ? `任务「${task.title}」，点击查看详情，按住可以拖到其他象限` : `任务「${task.title}」，点击查看详情`}
      className={cn(demo ? 'tq-row tq-flex relative transition-transform duration-150 select-none cursor-pointer' : 'relative bg-card flex items-start gap-2 px-2 py-1.5 min-h-[56px] transition-transform duration-150 select-none cursor-pointer', demo && done && 'tq-done', row.className)}
      style={{ touchAction: holdDrag ? 'pan-y' : undefined, WebkitTouchCallout: 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      // 长按不弹出系统的文字选择菜单
      onContextMenu={holdDrag ? event => event.preventDefault() : undefined}
      // 电脑端：按下即开始拖动。手机上浏览器在轻点之后补发的鼠标事件不启动拖动
      onMouseDown={touchDrag && !holdDrag && !batchProps.batchMode ? event => { if (onControl(event.target as Element)) return; touchDrag(event); } : undefined}
      onTouchStart={touchDrag && !holdDrag && !batchProps.batchMode ? event => { if (onControl(event.target as Element)) return; touchDrag(event); } : undefined}
      onClick={event => {
        if (swallowClick.current) { swallowClick.current = false; event.preventDefault(); event.stopPropagation(); return; }
        if (batchProps.batchMode) { if (!onControl(event.target as Element) && onToggle) onToggle(); return; }
        if (!onControl(event.target as Element)) onOpen();
      }}
      onKeyDown={event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (onControl(event.target as Element)) return;
        event.preventDefault();
        if (batchProps.batchMode) { if (onToggle) onToggle(); } else onOpen();
      }}
    >
      {batchProps.batchMode ? (
        <div className="pt-1" onClick={e => e.stopPropagation()}>
          <BatchRowHitArea onHit={() => onToggle && onToggle()}>
            <input type="checkbox" checked={batchProps.selectedIds.has(task.id)} aria-label={batchRowAriaLabel(task.title)} className="rounded" onChange={() => onToggle && onToggle()} />
          </BatchRowHitArea>
        </div>
      ) : (
        <button
          type="button"
          data-testid={`quad-ring-${task.id}`}
          aria-label={done ? `恢复任务「${task.title}」` : `完成任务「${task.title}」`}
          aria-pressed={done}
          aria-disabled={!canComplete}
          onClick={e => { e.stopPropagation(); if (canComplete && onToggleDone) onToggleDone(); }}
          // 可点范围不小于 44 × 44 像素（用像素值，界面密度调成紧凑后也不变小），圆圈的图形是 22 像素
          className={demo ? 'tq-ring' : 'min-w-[44px] min-h-[44px] -ml-2.5 -my-2 flex-shrink-0 inline-flex items-center justify-center rounded-full cursor-pointer'}
        >
          <span className={demo ? cn('tq-ringd', !canComplete && 'opacity-50') : cn('w-[22px] h-[22px] rounded-full border-2 border-amber-500 inline-flex items-center justify-center text-white', done && 'bg-amber-500', !canComplete && 'opacity-50')}>
            {done && (
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12.5l4.5 4.5L19 7" />
              </svg>
            )}
          </span>
        </button>
      )}
      <div className="flex-1 min-w-0 py-1.5">
        <p className={demo ? 'tq-title' : cn('text-sm leading-snug line-clamp-2', done && 'line-through text-muted-foreground')}>{task.title}</p>
        {demo ? (
          <p className="tq-meta" data-testid={`quad-meta-${task.id}`}>
            {due.text && (due.tone === 'overdue'
              ? <span className="tq-tag tq-tag-od" data-testid={`quad-due-${task.id}`}>{dueTextShort(task, todayISO)}</span>
              : <span data-testid={`quad-due-${task.id}`}>{dueTextShort(task, todayISO)}</span>)}
            {subtasks > 0 && <span className="tq-tag">子任务 {subtasks}</span>}
            {repeat && <span className="tq-tag">{repeat}</span>}
            {leaderName && <span>{leaderName}</span>}
          </p>
        ) : (
        <p className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-1.5" data-testid={`quad-meta-${task.id}`}>
          {!compact && <StatusBadge status={task.status} />}
          {due.text && <span data-testid={`quad-due-${task.id}`} className={cn(due.tone === 'overdue' && 'text-destructive', due.tone === 'due' && 'text-orange-600 font-medium')}>{due.text}</span>}
          {subtasks > 0 && <span>子任务 {subtasks}</span>}
          {repeat && <span>{repeat}</span>}
          {leaderName && <span>{leaderName}</span>}
          {!compact && commentCount > 0 && <span className="inline-flex items-center gap-0.5"><MessageSquare size={10} />{commentCount}</span>}
        </p>
        )}
      </div>
    </div>
  );
}

export function TaskMatrixView({ filteredTasks, setDetailItem, getMemberName, getQuadrantForPriority: _gfq, handleDropToQuadrant, commentCounts, batchProps, dispatch, quadNewStyle = false, quadGestures = false, quadShowAdd = false, quadCanEdit = false, quadCanDelete = false, onAddToQuadrant, todayISO }: TaskMatrixViewProps) {
  const gfq = _gfq;
  const dragRef = useRef<{ id: string; el: HTMLElement } | null>(null);
  const hoverQRef = useRef<string | null>(null);
  const quadrantBoxRefs = useRef<Record<string, HTMLElement | null>>({});
  const quadrantMap: Record<string, { accent: string; hoverAccent: string }> = {
    '紧急重要': { accent: 'border-red-200 bg-red-50', hoverAccent: 'border-red-300 bg-red-50 ring-2 ring-red-200' },
    '重要不紧急': { accent: 'border-blue-200 bg-blue-50', hoverAccent: 'border-blue-300 bg-blue-50 ring-2 ring-blue-200' },
    '紧急不重要': { accent: 'border-yellow-200 bg-yellow-50', hoverAccent: 'border-yellow-300 bg-yellow-50 ring-2 ring-yellow-200' },
    '不紧急不重要': { accent: 'border-gray-200 bg-gray-50', hoverAccent: 'border-gray-300 bg-gray-50 ring-2 ring-gray-200' },
  };
  const quadrantKeys = ['紧急重要', '重要不紧急', '紧急不重要', '不紧急不重要'];
  // 各张卡片的显示顺序：四个象限从左上到右下，象限里的卡片从上到下
  const rowOrder = () => quadrantKeys.flatMap(key => filteredTasks.filter(t => gfq(t.priority) === key).map(t => t.id));

  // ===== 新样式：完成与撤销 =====
  /** 刚完成的一条，留在提示里约 5 秒，期间可以撤销 */
  const [recent, setRecent] = useState<{ kind: 'done'; task: Task; prevStatus: Task['status'] } | null>(null);
  useEffect(() => {
    if (!recent) return;
    const timer = window.setTimeout(() => setRecent(null), KEEP_DONE_MS);
    return () => window.clearTimeout(timer);
  }, [recent]);
  const today = todayISO || toLocalDateISO(new Date());
  const canEdit = !!dispatch && quadCanEdit;

  function toggleDone(task: Task) {
    if (!dispatch || !canEdit) return;
    if (task.status === 'done') {
      // 再点一次圆圈：恢复为完成之前的状态（不知道时恢复为待处理）
      const prev = recent && recent.task.id === task.id ? recent.prevStatus : 'todo';
      dispatch({ type: 'UPDATE_TASK', payload: { id: task.id, updates: { status: prev } } });
      if (recent && recent.task.id === task.id) setRecent(null);
      return;
    }
    dispatch({ type: 'UPDATE_TASK', payload: { id: task.id, updates: { status: 'done' } } });
    // 记下完成之后的任务，让它留在原位（变灰）约 5 秒
    setRecent({ kind: 'done', task: { ...task, status: 'done' }, prevStatus: task.status });
  }
  function undoRecent() {
    if (!dispatch || !recent) return;
    dispatch({ type: 'UPDATE_TASK', payload: { id: recent.task.id, updates: { status: recent.prevStatus } } });
    setRecent(null);
  }

  function setHoverBox(key: string | null) {
    for (const k of quadrantKeys) {
      const el = quadrantBoxRefs.current[k];
      if (el) el.style.boxShadow = k === key ? 'inset 0 0 0 2px hsl(var(--primary))' : '';
    }
  }

  function resetHover() {
    const prev = hoverQRef.current;
    hoverQRef.current = null;
    if (prev && quadrantBoxRefs.current[prev]) {
      const box = quadrantBoxRefs.current[prev];
      if (box) box.className = box.className.replace(quadrantMap[prev].hoverAccent, quadrantMap[prev].accent);
    }
    if (quadNewStyle) setHoverBox(null);
  }

  function handlePointerMove(cx: number, cy: number) {
    if (!dragRef.current) return;
    let found = false;
    for (const key of quadrantKeys) {
      const el = quadrantBoxRefs.current[key];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (cx >= rect.left && cx <= rect.right && cy >= rect.top && cy <= rect.bottom) {
        if (hoverQRef.current !== key) {
          if (hoverQRef.current) {
            const prevBox = quadrantBoxRefs.current[hoverQRef.current];
            if (prevBox) prevBox.className = prevBox.className.replace(quadrantMap[hoverQRef.current].hoverAccent, quadrantMap[hoverQRef.current].accent);
          }
          hoverQRef.current = key;
          const box = quadrantBoxRefs.current[key];
          if (box) box.className = box.className.replace(quadrantMap[key].accent, quadrantMap[key].hoverAccent);
          if (quadNewStyle) setHoverBox(key);
        }
        found = true;
        break;
      }
    }
    if (!found && hoverQRef.current) resetHover();
  }

  function handlePointerUp() {
    if (dragRef.current) {
      if (dragRef.current.el) dragRef.current.el.classList.remove('opacity-30', 'scale-95');
      if (hoverQRef.current) handleDropToQuadrant(dragRef.current.id, hoverQRef.current);
      resetHover();
      dragRef.current = null;
    }
  }

  // Ref pattern: always access latest closure without stale-capture-risk
  const fnsRef = useRef({ handlePointerMove, handlePointerUp });
  fnsRef.current = { handlePointerMove, handlePointerUp };

  const mmHandler = useCallback((e: MouseEvent) => fnsRef.current.handlePointerMove(e.clientX, e.clientY), []);
  const muHandler = useCallback(() => fnsRef.current.handlePointerUp(), []);
  const tmHandler = useCallback((e: TouchEvent) => { const pos = getTouchPos(e); fnsRef.current.handlePointerMove(pos.x, pos.y); }, []);
  const teHandler = useCallback(() => fnsRef.current.handlePointerUp(), []);

  useEffect(() => {
    document.addEventListener('mousemove', mmHandler);
    document.addEventListener('mouseup', muHandler);
    document.addEventListener('touchmove', tmHandler, { passive: true });
    document.addEventListener('touchend', teHandler);
    return () => { document.removeEventListener('mousemove', mmHandler); document.removeEventListener('mouseup', muHandler); document.removeEventListener('touchmove', tmHandler); document.removeEventListener('touchend', teHandler); };
  }, [mmHandler, muHandler, tmHandler, teHandler]);

  // ===== 新样式 =====
  if (quadNewStyle) {
    /** 开始拖动这一行（鼠标，或手机上按住之后） */
    const beginDrag = (task: Task, el: HTMLElement) => {
      dragRef.current = { id: task.id, el };
      el.classList.add('opacity-30', 'scale-95');
    };
    const startDrag = (task: Task) => (event: React.MouseEvent<HTMLElement> | React.TouchEvent<HTMLElement>) => {
      if ('button' in event && event.button !== 0) return;
      beginDrag(task, event.currentTarget);
    };
    return (
      <div data-testid="quad-new" className={quadGestures ? 'tq' : 'space-y-2 pb-16 md:pb-0'}>
        <div className={quadGestures ? 'tq-grid' : 'grid grid-cols-2 md:gap-3 gap-2'}>
          {QUADRANTS.map(q => {
            const qTasks = filteredTasks.filter(t => gfq(t.priority) === q.key);
            // 刚完成的任务暂时留在原位（变灰）；勾选了「显示已完成」时它本来就在列表里，不再重复显示
            const kept = recent && gfq(recent.task.priority) === q.key && !qTasks.some(t => t.id === recent.task.id) ? [recent.task] : [];
            const rows = [...qTasks, ...kept];
            return (
              <div key={q.key} data-qk={q.key} data-testid={`quad-box-${q.roman}`} ref={el => { quadrantBoxRefs.current[q.key] = el; }} className={quadGestures ? `tq-box ${q.key === '紧急重要' ? 'i' : q.key === '重要不紧急' ? 'ii' : q.key === '紧急不重要' ? 'iii' : 'iv'}` : 'rounded-xl border border-border overflow-hidden bg-card min-h-[160px]'}>
                <div className={quadGestures ? 'tq-head' : cn('flex items-center gap-1.5 px-2 md:px-3 h-11', q.head)} data-testid={`quad-head-${q.roman}`}>
                  <span className={quadGestures ? 'tq-rn' : 'font-serif text-base leading-none'} aria-hidden="true">{q.roman}</span>
                  <span className={quadGestures ? 'tq-nm' : 'text-sm font-semibold flex-1 truncate'}>{q.key}</span>
                  {/* 手机上每一列较窄：数量不显示，给象限名称留出位置 */}
                  <span className="hidden sm:inline text-xs font-normal opacity-80" data-testid={`quad-count-${q.roman}`}>{rows.length} 项</span>
                  {quadShowAdd && onAddToQuadrant && (
                    <button
                      type="button"
                      data-testid={`quad-add-${q.roman}`}
                      aria-label={`在「${q.key}」里新建任务`}
                      onClick={() => onAddToQuadrant(q.priority)}
                      className={quadGestures ? 'tq-add' : 'w-11 h-11 -my-2 flex-shrink-0 inline-flex items-center justify-center rounded-lg hover:bg-black/5 cursor-pointer'}
                    >
                      <Plus size={22} />
                    </button>
                  )}
                </div>
                {rows.length === 0 && <p className={quadGestures ? 'tq-empty' : 'text-xs text-muted-foreground text-center py-6'}>暂无任务</p>}
                {rows.map(task => (
                  <QuadTaskRow
                    key={task.id}
                    task={task}
                    batchProps={batchProps}
                    leaderName={getMemberName(task.leaderId)}
                    commentCount={commentCounts[task.id] || 0}
                    todayISO={today}
                    compact={!!quadGestures}
                    touchDrag={startDrag(task)}
                    holdDrag={!!quadGestures}
                    onBeginDrag={el => beginDrag(task, el)}
                    onDragMove={handlePointerMove}
                    onDragEnd={handlePointerUp}
                    canComplete={canEdit}
                    onToggleDone={() => toggleDone(task)}
                    onOpen={() => setDetailItem({ type: 'task', id: task.id })}
                    onToggle={() => batchProps.onToggleSelect(task.id)}
                  />
                ))}
              </div>
            );
          })}
        </div>
        {recent && (
          // 提示停在滚动区域底部附近：在上方完成任务时也能看到
          <div className="sticky bottom-2 z-10 flex items-center gap-2 text-xs text-muted-foreground bg-card/95 border border-border rounded-lg px-3 py-1.5 w-fit mx-auto" data-testid="quad-undo-bar">
            <span data-testid="quad-undo-label">已完成 1 项</span>
            <button type="button" data-testid="quad-undo" onClick={undoRecent} className="px-2.5 py-1 rounded bg-primary text-primary-foreground text-xs font-medium min-h-[44px] cursor-pointer">撤销</button>
          </div>
        )}
      </div>
    );
  }

  // ===== 原来的样子（开关关闭时） =====
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 min-h-[500px] select-none">
      {quadrantKeys.map(key => {
        const q = quadrantMap[key];
        const qTasks = filteredTasks.filter(t => gfq(t.priority) === key);
        return (
          <div key={key} data-qk={key} ref={el => { quadrantBoxRefs.current[key] = el; }} className={`rounded-xl border-2 p-4 min-h-[240px] transition-all duration-150 ${q.accent}`}>
            <div className="flex items-center gap-2 mb-3"><span className="text-sm font-bold">{key}</span><span className="text-xs text-muted-foreground ml-auto">{qTasks.length} 项</span></div>
            <div className="space-y-2 max-h-[calc(100vh-380px)] overflow-y-auto">
              {qTasks.length === 0 && <p className="text-xs text-muted-foreground text-center py-8 opacity-60">拖入任务</p>}
              {qTasks.map(task => {
                // 批量模式下点击卡片切换选中（不再打开详情）；其他时候点击卡片打开详情
                const onCardClick = batchRowHandler(batchProps, task.id, () => setDetailItem({ type: 'task', id: task.id }), rowOrder);
                const row = batchRowState(batchProps, task.id);
                return (
                <div data-batch-row-id={task.id} key={task.id} role="button" aria-label={batchProps.batchMode ? `批量模式：点击选中任务「${task.title}」` : `拖拽任务：${task.title}，或点击查看详情`} data-batch-selected={row.active && row.selected || undefined} className={cn('bg-white/80 rounded-lg border border-border/50 shadow-sm p-2.5 hover:shadow-md transition-all cursor-pointer', row.className)} onMouseDown={row.active ? undefined : e => { if (e.button !== 0) return; e.preventDefault(); dragRef.current = { id: task.id, el: e.currentTarget }; e.currentTarget.classList.add('opacity-30', 'scale-95'); }} onTouchStart={row.active ? undefined : e => { const t = e.touches[0]; if (!t) return; dragRef.current = { id: task.id, el: e.currentTarget as HTMLElement }; (e.currentTarget as HTMLElement).classList.add('opacity-30', 'scale-95'); }} onClick={event => { if (!dragRef.current) onCardClick(event); }}>
                  {batchProps.batchMode && <div className="mb-1" onClick={e => e.stopPropagation()}><BatchRowHitArea onHit={() => batchProps.onToggleSelect(task.id)}><input type="checkbox" checked={batchProps.selectedIds.has(task.id)} aria-label={batchRowAriaLabel(task.title)} className="rounded" onChange={() => batchProps.onToggleSelect(task.id)} /></BatchRowHitArea></div>}
                  <div className="flex items-center gap-2 mb-1">
                    <GripVertical className="w-3.5 h-3.5 text-muted-foreground/50 flex-shrink-0" aria-hidden="true" />
                    <StatusBadge status={task.status} />
                    <span className="text-xs text-muted-foreground ml-auto">{getMemberName(task.leaderId)}</span>
                  </div>
                  <p className="text-sm font-medium truncate pl-5">{task.title}</p>
                  {(commentCounts[task.id] || 0) > 0 && <span className="text-[10px] text-muted-foreground flex items-center gap-0.5 pl-5 mt-0.5"><MessageSquare size={10} />{commentCounts[task.id]}</span>}
                </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
