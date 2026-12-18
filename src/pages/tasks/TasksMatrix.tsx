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
import { KEEP_DONE_MS, dueText, repeatText } from './quadMeta';

/**
 * 四象限视图。
 *
 * 「四象限新样式与手机端四象限首页」开关关闭时，是原来的样子（带彩色边框的四个大框、可以拖动的卡片），与改动前完全一致。
 * 开关打开时改用新样式：四个象限排成两行两列，每个象限上方是一条淡色的标题栏（罗马数字、名称、数量），
 * 象限里是任务行（左侧圆圈表示完成，右侧是名称和一行小字）。
 * - 电脑端和平板：保留卡片上原有的信息（状态、负责人、评论数）和拖动换象限（鼠标和手指都可以），不显示象限加号。
 * - 手机端「手机端快捷操作」打开时：每个象限有加号；任务行可以左右滑动（右滑完成、左滑露出「删除」）；
 *   点圆圈完成的任务留在原位约 5 秒，期间可以撤销，再点一次圆圈也可以恢复。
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
  /** 手机宽度：任务行支持左右滑动，不启用手指拖动 */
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

/** 向左滑动多少像素算一次滑动 */
const SWIPE_DX = 44;
/** 左滑之后任务行向左移动的距离（露出右侧的操作按钮） */
const SWIPE_OPEN_X = -56;

/** 手机端任务行上的操作（由四象限视图提供，任务行只负责识别手势） */
export interface QuadRowActions {
  /** 是否启用手势 */
  enabled: boolean;
  isOpen: boolean;
  canComplete: boolean;
  canDelete: boolean;
  canEdit: boolean;
  /** 向左滑：有删除权限时露出「删除」，否则（有编辑权限时）露出「改日期」 */
  onSwipeLeft: () => void;
  /** 向右滑且这一行没有滑开：完成任务 */
  onSwipeRight: () => void;
  /** 点圆圈：没有完成时标记完成，已完成时恢复为完成之前的状态 */
  onComplete: () => void;
  /** 已滑开的行再向右滑：收起 */
  onClose: () => void;
  /** 点「删除」：第一次是把这一行滑开，第二次才确认删除 */
  onDelete: () => void;
  /** 点「改日期」：打开这条任务的详情，在里面改日期 */
  onEditDate: () => void;
}

/** 新样式里的一行任务 */
function QuadTaskRow({ task, batchProps, onOpen, onToggle, actions, touchDrag, leaderName, commentCount, todayISO }: {
  task: Task;
  batchProps: BatchProps;
  onOpen: () => void;
  onToggle?: () => void;
  /** 手机端的手势操作；不传时任务行不响应手势 */
  actions?: QuadRowActions;
  /** 电脑端和平板：按住这一行拖到其他象限（鼠标），或手指按住拖动（触摸），与原来的拖动一致 */
  touchDrag?: (event: React.MouseEvent<HTMLElement> | React.TouchEvent<HTMLElement>) => void;
  leaderName: string;
  commentCount: number;
  todayISO: string;
}) {
  const innerRef = useRef<HTMLDivElement | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const row = batchRowState(batchProps, task.id);
  const gestures = !!actions?.enabled;
  const isOpen = !!actions?.isOpen;
  const done = task.status === 'done';
  // 能否完成只看编辑权限，电脑端和手机端一样可以点圆圈
  const canComplete = !!actions?.canComplete;
  const showDelete = !!actions?.canDelete;
  const showDate = !actions?.canDelete && !!actions?.canEdit;
  // 手势触发了操作之后，浏览器如果紧接着补发一次点击，把它拦住（否则会打开任务详情）
  const swallowClick = useRef(false);

  const resetTransform = () => { if (innerRef.current) innerRef.current.style.transform = ''; };
  // 这一行自己带有按钮角色：判断是否点在行里的操作元素上时，不能把行自己算进去
  const onControl = (target: Element) => target !== innerRef.current && isControlElement(target);
  const onPointerDown = (event: React.PointerEvent) => {
    if (!gestures || event.pointerType === 'mouse' || batchProps.batchMode) return;
    if (onControl(event.target as Element)) return;
    // 新的一次按下：之前拦截补发点击的标记复位（浏览器没有补发点击时，下一次点击照常生效）
    swallowClick.current = false;
    start.current = { x: event.clientX, y: event.clientY };
  };
  // 浏览器接管了这次触摸（例如从屏幕边缘开始的系统手势）：只复位，不触发任何操作
  const onPointerCancel = () => { start.current = null; resetTransform(); };
  const onPointerMove = (event: React.PointerEvent) => {
    const s = start.current;
    if (!s || !innerRef.current) return;
    const dx = event.clientX - s.x;
    const dy = event.clientY - s.y;
    // 竖向滚动：不当作滑动
    if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { start.current = null; resetTransform(); return; }
    const base = isOpen ? SWIPE_OPEN_X : 0;
    const x = Math.max(SWIPE_OPEN_X - 12, Math.min(0, base + dx));
    innerRef.current.style.transform = `translateX(${x}px)`;
  };
  const onPointerEnd = (event: React.PointerEvent) => {
    const s = start.current;
    if (!s || !actions) return;
    start.current = null;
    const dx = event.clientX - s.x;
    resetTransform();
    if (Math.abs(dx) < SWIPE_DX) return;
    swallowClick.current = true;
    if (dx < 0 && !isOpen) actions.onSwipeLeft();
    else if (dx > 0 && isOpen) actions.onClose();
    else if (dx > 0 && !isOpen) actions.onSwipeRight();
  };

  const due = dueText(task, todayISO);
  const repeat = repeatText(task.repeatCycle);
  const subtasks = Array.isArray(task.subtasks) ? task.subtasks.length : 0;
  const narrow = !!actions?.enabled; // 手机宽度（启用手势）不显示状态、评论数，留出空间给名称

  return (
    <div className="relative overflow-hidden border-b border-border/60 last:border-b-0">
      {gestures && !batchProps.batchMode && (showDelete || showDate) && (
        <div className={cn('absolute inset-y-0 right-0 flex items-center justify-center', showDelete ? 'w-11 bg-destructive' : 'w-14 bg-primary')}>
          {showDelete ? (
            <button
              type="button"
              data-testid={`quad-swipe-delete-${task.id}`}
              aria-label={`删除任务「${task.title}」`}
              aria-hidden={!isOpen}
              tabIndex={isOpen ? 0 : -1}
              onClick={() => actions && actions.onDelete()}
              className="w-full h-full text-destructive-foreground text-xs font-medium cursor-pointer"
            >删除</button>
          ) : (
            <button
              type="button"
              data-testid={`quad-swipe-date-${task.id}`}
              aria-label={`修改任务「${task.title}」的日期`}
              aria-hidden={!isOpen}
              tabIndex={isOpen ? 0 : -1}
              onClick={() => actions && actions.onEditDate()}
              className="w-full h-full text-primary-foreground text-xs font-medium cursor-pointer"
            >改日期</button>
          )}
        </div>
      )}
      <div
        ref={innerRef}
        data-testid={`quad-row-${task.id}`}
        // 行的编号标记放在这一行上（而不是外面的包裹层）：长按、划选都按这一行的范围计算
        data-batch-row-id={task.id}
        data-batch-selected={row.active && row.selected || undefined}
        data-swipe-open={isOpen || undefined}
        role="button"
        tabIndex={0}
        aria-label={batchProps.batchMode ? `批量模式：点击选中任务「${task.title}」` : `任务「${task.title}」，点击查看详情`}
        className={cn('relative bg-card flex items-start gap-2 px-2 py-1.5 min-h-[56px] transition-transform duration-150 select-none cursor-pointer', row.className)}
        style={{ touchAction: gestures ? 'pan-y' : undefined }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerCancel}
        // 手机宽度（启用手势）时不响应鼠标按下：避免轻点之后浏览器补发的鼠标事件启动拖动
        onMouseDown={touchDrag && !gestures && !batchProps.batchMode ? event => { if (onControl(event.target as Element)) return; touchDrag(event); } : undefined}
        onTouchStart={touchDrag && !gestures && !batchProps.batchMode ? event => { if (onControl(event.target as Element)) return; touchDrag(event); } : undefined}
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
            onClick={e => { e.stopPropagation(); if (actions && actions.canComplete) actions.onComplete(); }}
            // 可点范围 44 × 44 像素，圆圈的图形是 22 像素
            className="w-11 h-11 -ml-2.5 -my-2 flex-shrink-0 inline-flex items-center justify-center rounded-full cursor-pointer"
          >
            <span className={cn('w-[22px] h-[22px] rounded-full border-2 border-amber-500 inline-flex items-center justify-center text-white', done && 'bg-amber-500', !canComplete && 'opacity-50')}>
              {done && (
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12.5l4.5 4.5L19 7" />
                </svg>
              )}
            </span>
          </button>
        )}
        <div className="flex-1 min-w-0 py-1.5">
          <p className={cn('text-sm leading-snug line-clamp-2', done && 'line-through text-muted-foreground')}>{task.title}</p>
          <p className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-1.5" data-testid={`quad-meta-${task.id}`}>
            {!narrow && <StatusBadge status={task.status} />}
            {due.text && <span data-testid={`quad-due-${task.id}`} className={cn(due.tone === 'overdue' && 'text-destructive', due.tone === 'due' && 'text-orange-600 font-medium')}>{due.text}</span>}
            {subtasks > 0 && <span>子任务 {subtasks}</span>}
            {repeat && <span>{repeat}</span>}
            {leaderName && <span>{leaderName}</span>}
            {!narrow && commentCount > 0 && <span className="inline-flex items-center gap-0.5"><MessageSquare size={10} />{commentCount}</span>}
          </p>
        </div>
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

  // ===== 新样式：完成与撤销、删除与撤销、左滑露出的操作 =====
  /** 刚完成或刚删除的一条，留在提示里约 5 秒，期间可以撤销 */
  const [recent, setRecent] = useState<{ kind: 'done' | 'deleted'; task: Task; prevStatus: Task['status'] } | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  useEffect(() => {
    if (!recent) return;
    const timer = window.setTimeout(() => setRecent(null), KEEP_DONE_MS);
    return () => window.clearTimeout(timer);
  }, [recent]);
  const today = todayISO || toLocalDateISO(new Date());
  const canEdit = !!dispatch && quadCanEdit;

  function toggleDone(task: Task) {
    if (!dispatch || !canEdit) return;
    setOpenRow(null);
    if (task.status === 'done') {
      // 再点一次圆圈：恢复为完成之前的状态（不知道时恢复为待处理）
      const prev = recent && recent.kind === 'done' && recent.task.id === task.id ? recent.prevStatus : 'todo';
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
    if (recent.kind === 'done') dispatch({ type: 'UPDATE_TASK', payload: { id: recent.task.id, updates: { status: recent.prevStatus } } });
    else dispatch({ type: 'RESTORE_TASK', payload: recent.task.id });
    setRecent(null);
  }
  /** 左滑露出的「删除」：第一次点只是确认提示，取消时不删除；确认后删除，并可以撤销 */
  function deleteTask(task: Task) {
    if (!dispatch || !quadCanDelete) return;
    setOpenRow(null);
    if (window.confirm(`确定删除任务「${task.title}」？删除后进入回收站，30 天内可以恢复。`)) {
      dispatch({ type: 'DELETE_TASK', payload: task.id });
      setRecent({ kind: 'deleted', task, prevStatus: task.status });
    }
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
    /** 开始拖动这一行（鼠标或手指），与原来的卡片一致 */
    const startDrag = (task: Task) => (event: React.MouseEvent<HTMLElement> | React.TouchEvent<HTMLElement>) => {
      if ('button' in event && event.button !== 0) return;
      dragRef.current = { id: task.id, el: event.currentTarget };
      event.currentTarget.classList.add('opacity-30', 'scale-95');
    };
    return (
      <div data-testid="quad-new" className="space-y-2 pb-16 md:pb-0">
        <div className="grid grid-cols-2 md:gap-3 gap-2">
          {QUADRANTS.map(q => {
            const qTasks = filteredTasks.filter(t => gfq(t.priority) === q.key);
            // 刚完成的任务暂时留在原位（变灰）；勾选了「显示已完成」时它本来就在列表里，不再重复显示
            const kept = recent && recent.kind === 'done' && gfq(recent.task.priority) === q.key && !qTasks.some(t => t.id === recent.task.id) ? [recent.task] : [];
            const rows = [...qTasks, ...kept];
            return (
              <div key={q.key} data-qk={q.key} data-testid={`quad-box-${q.roman}`} ref={el => { quadrantBoxRefs.current[q.key] = el; }} className="rounded-xl border border-border overflow-hidden bg-card min-h-[160px]">
                <div className={cn('flex items-center gap-1.5 px-2 md:px-3 h-11', q.head)} data-testid={`quad-head-${q.roman}`}>
                  <span className="font-serif text-base leading-none" aria-hidden="true">{q.roman}</span>
                  <span className="text-sm font-semibold flex-1 truncate">{q.key}</span>
                  {/* 手机上每一列较窄：数量不显示，给象限名称留出位置 */}
                  <span className="hidden sm:inline text-xs font-normal opacity-80" data-testid={`quad-count-${q.roman}`}>{rows.length} 项</span>
                  {quadShowAdd && onAddToQuadrant && (
                    <button
                      type="button"
                      data-testid={`quad-add-${q.roman}`}
                      aria-label={`在「${q.key}」里新建任务`}
                      onClick={() => onAddToQuadrant(q.priority)}
                      className="w-11 h-11 -my-2 flex-shrink-0 inline-flex items-center justify-center rounded-lg hover:bg-black/5 cursor-pointer"
                    >
                      <Plus size={22} />
                    </button>
                  )}
                </div>
                {rows.length === 0 && <p className="text-xs text-muted-foreground text-center py-6">暂无任务</p>}
                {rows.map(task => (
                  <QuadTaskRow
                    key={task.id}
                    task={task}
                    batchProps={batchProps}
                    leaderName={getMemberName(task.leaderId)}
                    commentCount={commentCounts[task.id] || 0}
                    todayISO={today}
                    touchDrag={startDrag(task)}
                    actions={{
                      // 手势只在手机宽度启用；完成、撤销等操作电脑端和手机端都有
                      enabled: !!quadGestures,
                      isOpen: openRow === task.id,
                      canComplete: canEdit,
                      canDelete: !!dispatch && quadCanDelete,
                      canEdit,
                      // 既没有删除权限也没有编辑权限时，左滑不露出任何操作
                      onSwipeLeft: () => { if (quadCanDelete || canEdit) setOpenRow(task.id); },
                      onComplete: () => toggleDone(task),
                      onSwipeRight: () => { if (canEdit) toggleDone(task); },
                      onClose: () => setOpenRow(null),
                      onDelete: () => deleteTask(task),
                      onEditDate: () => { setOpenRow(null); setDetailItem({ type: 'task', id: task.id }); },
                    }}
                    onOpen={() => { setOpenRow(null); setDetailItem({ type: 'task', id: task.id }); }}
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
            <span data-testid="quad-undo-label">{recent.kind === 'done' ? '已完成 1 项' : '已删除 1 项'}</span>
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
