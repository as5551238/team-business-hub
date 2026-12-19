/**
 * 列表批量操作（新）的操作栏：已选数量、六种操作、清空和撤销，以及确认框和三个填写窗口。
 * 任务、目标、项目三个列表共用；功能开关打开并进入批量模式后才由页面渲染。
 * 这里只负责界面。影响哪些事项、确认文字、怎样执行和撤销都来自 @/lib/batchOps。
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, CheckCircle2, Copy, ListChecks, RotateCcw, Trash2, Undo2, UserCog, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  BATCH_KIND_LABEL,
  BATCH_BUSY_NOTICE,
  BATCH_STATUS_OPTIONS,
  batchEditSummary,
  batchLimitNotice,
  batchMoveSummary,
  decodeMoveTarget,
  encodeMoveTarget,
  goalCategoryOptions,
  moveDestinations,
  planComplete,
  planDelete,
  planEdit,
  planMove,
  planRestore,
  planStatus,
  type BatchItem,
  type BatchKind,
  type BatchMoveTarget,
  type BatchPlanOk,
  type BatchStateSlice,
  type BatchUndoRecord,
} from '@/lib/batchOps';

export interface BatchToolbarProps {
  kind: BatchKind;
  /** 勾选了并且仍显示在列表里的事项 */
  selected: BatchItem[];
  slice: BatchStateSlice;
  /** 可以选为负责人的成员 */
  members: { id: string; name: string }[];
  canEdit: boolean;
  canDelete: boolean;
  undo: BatchUndoRecord | null;
  notice: string;
  /** 一次操作的事项很多时分几批执行，这里显示进度；没有正在执行的操作时为空 */
  progress?: { done: number; total: number } | null;
  onRun: (plan: BatchPlanOk) => void;
  onUndo: () => void;
  onClear: () => void;
  onNotice: (text: string) => void;
  /** 「存为模板」：由页面提供；不传时不显示这个按钮（例如「事项模板」开关关闭时） */
  onSaveAsTemplate?: () => void;
  /** 还没有勾选任何事项时，是否在操作栏里显示「勾选后可以操作」的提示（「批量操作入口改进」打开、并且处在批量模式时为 true） */
  hintWhenEmpty?: boolean;
}

type BatchDialog =
  | { type: 'confirm'; plan: BatchPlanOk }
  | { type: 'edit' }
  | { type: 'move' }
  | { type: 'status' };

const inputClass = 'w-full text-sm border border-input rounded-lg px-3 py-2 bg-card focus:outline-none focus:ring-1 focus:ring-ring min-h-[36px]';
const cancelButtonClass = 'rounded-lg px-4 py-2 text-sm font-medium hover:bg-muted transition-colors min-h-[36px]';
const primaryButtonClass = 'rounded-lg px-4 py-2 text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors min-h-[36px]';
const dangerButtonClass = 'rounded-lg px-4 py-2 text-sm font-medium bg-destructive text-destructive-foreground hover:bg-destructive/90 transition-colors min-h-[36px]';

/** 应用内的窗口：遮罩点击关闭，右上角有关闭按钮。挂在页面最外层，不受列表滚动区域影响 */
function BatchDialogShell({ testId, titleId, title, children, onClose }: { testId: string; titleId: string; title: string; children: React.ReactNode; onClose: () => void }) {
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid={testId} className="relative bg-card rounded-xl shadow-xl border border-border w-full max-w-md p-5 animate-slide-up">
        <div className="flex items-center justify-between mb-3">
          <h3 id={titleId} className="font-semibold">{title}</h3>
          <button type="button" aria-label="关闭" className="p-1.5 rounded hover:bg-accent cursor-pointer" onClick={onClose}><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

const CONFIRM_TITLE: Record<string, string> = { complete: '标记为已完成', restore: '恢复为进行中', delete: '删除', status: '改状态' };

/** 完成、恢复、删除、改状态之前的确认框（不用浏览器自带的确认框） */
function BatchConfirmDialog({ plan, onConfirm, onClose }: { plan: BatchPlanOk; onConfirm: () => void; onClose: () => void }) {
  const isDelete = plan.op === 'delete';
  return (
    <BatchDialogShell testId="batch-confirm-dialog" titleId="batch-confirm-title" title={CONFIRM_TITLE[plan.op]} onClose={onClose}>
      <p className="text-sm text-muted-foreground" data-testid="batch-confirm-text">{plan.confirmText}</p>
      {plan.hint && <p className="text-xs text-muted-foreground mt-2" data-testid="batch-confirm-hint">{plan.hint}</p>}
      <div className="flex justify-end gap-2 mt-5">
        <button type="button" data-testid="batch-confirm-cancel" className={cancelButtonClass} autoFocus={isDelete} onClick={onClose}>取消</button>
        <button type="button" data-testid="batch-confirm-ok" className={isDelete ? dangerButtonClass : primaryButtonClass} autoFocus={!isDelete} onClick={onConfirm}>
          {isDelete ? '确认删除' : '确认'}
        </button>
      </div>
    </BatchDialogShell>
  );
}

/** 改负责人和截止日期 */
function BatchEditDialog({ kind, selected, members, onRun, onClose }: { kind: BatchKind; selected: BatchItem[]; members: { id: string; name: string }[]; onRun: (plan: BatchPlanOk) => void; onClose: () => void }) {
  const [leaderId, setLeaderId] = useState('');
  const [endDate, setEndDate] = useState('');
  const [error, setError] = useState('');

  function submit() {
    const plan = planEdit(selected, kind, { leaderId, endDate });
    if (!plan.ok) { setError(plan.notice); return; }
    onRun(plan);
  }

  return (
    <BatchDialogShell testId="batch-edit-dialog" titleId="batch-edit-title" title="改负责人和截止日期" onClose={onClose}>
      <p className="text-sm text-muted-foreground" data-testid="batch-edit-summary">{batchEditSummary(selected.length)}</p>
      <div className="mt-4 space-y-4">
        <div>
          <label htmlFor="batch-edit-leader" className="block text-sm font-medium mb-1">负责人</label>
          <select id="batch-edit-leader" data-testid="batch-edit-leader" value={leaderId} onChange={e => setLeaderId(e.target.value)} className={inputClass}>
            <option value="">保持不变</option>
            {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="batch-edit-date" className="block text-sm font-medium mb-1">截止日期</label>
          <input id="batch-edit-date" data-testid="batch-edit-date" type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className={inputClass} />
          <p className="text-xs text-muted-foreground mt-1">留空表示不改</p>
        </div>
        {error && <p role="alert" data-testid="batch-edit-error" className="text-sm text-destructive">{error}</p>}
      </div>
      <div className="flex justify-end gap-2 mt-5">
        <button type="button" data-testid="batch-edit-cancel" className={cancelButtonClass} onClick={onClose}>取消</button>
        <button type="button" data-testid="batch-edit-ok" className={primaryButtonClass} onClick={submit}>确认修改</button>
      </div>
    </BatchDialogShell>
  );
}

/** 改状态：先在下拉框里选状态，点「确认」后进入确认框 */
function BatchStatusDialog({ kind, selected, onConfirm, onClose }: { kind: BatchKind; selected: BatchItem[]; onConfirm: (plan: BatchPlanOk) => void; onClose: () => void }) {
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  function submit() {
    const plan = planStatus(selected, kind, status);
    if (!plan.ok) { setError(plan.notice); return; }
    onConfirm(plan);
  }

  return (
    <BatchDialogShell testId="batch-status-dialog" titleId="batch-status-title" title="改状态" onClose={onClose}>
      <p className="text-sm text-muted-foreground" data-testid="batch-status-summary">将修改 {selected.length} 项{BATCH_KIND_LABEL[kind]}的状态。</p>
      <div className="mt-4">
        <label htmlFor="batch-status-select" className="block text-sm font-medium mb-1">改为</label>
        <select id="batch-status-select" data-testid="batch-status-select" value={status} onChange={e => { setStatus(e.target.value); setError(''); }} className={inputClass}>
          <option value="">请选择状态</option>
          {BATCH_STATUS_OPTIONS[kind].map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <p className="text-xs text-muted-foreground mt-1">要改为「已完成」时，请使用操作栏里的「完成」。</p>
        {error && <p role="alert" data-testid="batch-status-error" className="text-sm text-destructive mt-2">{error}</p>}
      </div>
      <div className="flex justify-end gap-2 mt-5">
        <button type="button" data-testid="batch-status-cancel" className={cancelButtonClass} onClick={onClose}>取消</button>
        <button type="button" data-testid="batch-status-ok" className={primaryButtonClass} onClick={submit}>确认</button>
      </div>
    </BatchDialogShell>
  );
}

/** 归类移动：任务移到其他目标或项目下，项目移到其他目标下，目标改类别 */
function BatchMoveDialog({ kind, selected, slice, onRun, onClose }: { kind: BatchKind; selected: BatchItem[]; slice: BatchStateSlice; onRun: (plan: BatchPlanOk) => void; onClose: () => void }) {
  const [choice, setChoice] = useState('');
  const [category, setCategory] = useState('');
  const [error, setError] = useState('');
  const { goals, projects } = useMemo(() => moveDestinations(kind, slice), [kind, slice.goals, slice.projects]);
  const categories = useMemo(() => (kind === 'goal' ? goalCategoryOptions(slice) : []), [kind, slice.goals, slice.categories]);

  function submit() {
    const target: BatchMoveTarget | null = kind === 'goal' ? { type: 'category', name: category } : decodeMoveTarget(choice);
    const plan = planMove(kind, selected, target, slice);
    if (!plan.ok) { setError(plan.notice); return; }
    onRun(plan);
  }

  return (
    <BatchDialogShell testId="batch-move-dialog" titleId="batch-move-title" title="归类移动" onClose={onClose}>
      <p className="text-sm text-muted-foreground" data-testid="batch-move-summary">{batchMoveSummary(selected.length)}</p>
      <div className="mt-4">
        {kind === 'goal' ? (
          <div>
            <label htmlFor="batch-move-category" className="block text-sm font-medium mb-1">类别</label>
            <input id="batch-move-category" data-testid="batch-move-category" type="text" value={category} onChange={e => setCategory(e.target.value)} placeholder="选择或输入类别" className={inputClass} />
            {categories.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {categories.map(name => (
                  <button
                    type="button"
                    key={name}
                    data-testid="batch-move-category-option"
                    aria-pressed={category === name}
                    className={cn('text-xs px-2.5 py-1 min-h-[36px] rounded-full border transition-colors cursor-pointer', category === name ? 'bg-primary/10 border-primary text-primary' : 'bg-card border-border hover:border-primary/50')}
                    onClick={() => setCategory(name)}
                  >{name}</button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div>
            <label htmlFor="batch-move-target" className="block text-sm font-medium mb-1">{kind === 'project' ? '移动到目标' : '移动到'}</label>
            <select id="batch-move-target" data-testid="batch-move-target" value={choice} onChange={e => setChoice(e.target.value)} className={inputClass}>
              <option value="">{kind === 'project' ? '请选择目标' : '请选择位置'}</option>
              {goals.length > 0 && (
                <optgroup label="目标">
                  {goals.map(g => <option key={g.id} value={encodeMoveTarget({ type: 'goal', id: g.id })}>{g.title}</option>)}
                </optgroup>
              )}
              {projects.length > 0 && (
                <optgroup label="项目">
                  {projects.map(p => <option key={p.id} value={encodeMoveTarget({ type: 'project', id: p.id })}>{p.title}</option>)}
                </optgroup>
              )}
            </select>
            {goals.length + projects.length === 0 && (
              <p className="text-xs text-muted-foreground mt-1">{kind === 'project' ? '没有可以移动到的目标' : '没有可以移动到的目标或项目'}</p>
            )}
          </div>
        )}
        {error && <p role="alert" data-testid="batch-move-error" className="text-sm text-destructive mt-3">{error}</p>}
      </div>
      <div className="flex justify-end gap-2 mt-5">
        <button type="button" data-testid="batch-move-cancel" className={cancelButtonClass} onClick={onClose}>取消</button>
        <button type="button" data-testid="batch-move-ok" className={primaryButtonClass} onClick={submit}>确认移动</button>
      </div>
    </BatchDialogShell>
  );
}

function BatchOpButton({ testId, icon, danger, onClick, children }: { testId: string; icon: React.ReactNode; danger?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 min-h-[36px] text-xs sm:text-sm transition-colors cursor-pointer',
        danger ? 'border-destructive/40 bg-card text-destructive hover:bg-destructive/10' : 'border-border bg-card hover:bg-accent',
      )}
    >{icon}{children}</button>
  );
}

export function BatchToolbar({ kind, selected, slice, members, canEdit, canDelete, undo, notice, progress = null, onRun, onUndo, onClear, onNotice, onSaveAsTemplate, hintWhenEmpty = false }: BatchToolbarProps) {
  const [dialog, setDialog] = useState<BatchDialog | null>(null);

  // 窗口打开时按 Esc 关闭
  useEffect(() => {
    if (!dialog) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setDialog(null); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dialog]);

  /** 上一次操作还在执行：不打开新的窗口，只提示一句 */
  function busy(): boolean { if (progress) { onNotice(BATCH_BUSY_NOTICE); return true; } return false; }
  function startComplete() { if (!busy() && !overLimit()) setDialog({ type: 'confirm', plan: planComplete(selected, kind) }); }
  function startDelete() { if (!busy() && !overLimit()) setDialog({ type: 'confirm', plan: planDelete(selected, kind) }); }
  function startRestore() {
    if (busy()) return;
    if (overLimit()) return;
    const plan = planRestore(selected, kind);
    // 勾选的事项里没有已完成的：不弹确认框，只提示一句
    if (!plan.ok) { onNotice(plan.notice); return; }
    setDialog({ type: 'confirm', plan });
  }
  function closeDialog() { setDialog(null); }

  /** 勾选的事项超过一次能处理的数量时只提示一句，不打开窗口；返回是否超过了上限 */
  function overLimit(): boolean {
    const notice = batchLimitNotice(selected.length);
    if (!notice) return false;
    onNotice(notice);
    return true;
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2" data-testid="batch-bar" role="region" aria-label="批量操作">
        {/* 「批量操作入口改进」打开时，进入批量模式就显示操作栏；还没有勾选时提示一句 */}
        {selected.length === 0 && hintWhenEmpty && (
          <span className="text-sm text-muted-foreground" data-testid="batch-hint">勾选{BATCH_KIND_LABEL[kind]}后可以操作</span>
        )}
        {selected.length > 0 && <span className="text-sm font-medium" data-testid="batch-selected-count">已选 {selected.length} 项</span>}
        {selected.length > 0 && (
          <>
            {canEdit && <BatchOpButton testId="batch-op-complete" icon={<CheckCircle2 size={14} />} onClick={startComplete}>完成</BatchOpButton>}
            {canEdit && <BatchOpButton testId="batch-op-restore" icon={<RotateCcw size={14} />} onClick={startRestore}>恢复</BatchOpButton>}
            {canEdit && <BatchOpButton testId="batch-op-status" icon={<ListChecks size={14} />} onClick={() => { if (!busy() && !overLimit()) setDialog({ type: 'status' }); }}>改状态</BatchOpButton>}
            {canDelete && <BatchOpButton testId="batch-op-delete" icon={<Trash2 size={14} />} danger onClick={startDelete}>删除</BatchOpButton>}
            {onSaveAsTemplate && <BatchOpButton testId="batch-op-save-template" icon={<Copy size={14} />} onClick={onSaveAsTemplate}>存为模板</BatchOpButton>}
            {canEdit && <BatchOpButton testId="batch-op-edit" icon={<UserCog size={14} />} onClick={() => { if (!busy() && !overLimit()) setDialog({ type: 'edit' }); }}>改负责人和截止日期</BatchOpButton>}
            {canEdit && <BatchOpButton testId="batch-op-move" icon={<ArrowLeftRight size={14} />} onClick={() => { if (!busy() && !overLimit()) setDialog({ type: 'move' }); }}>归类移动</BatchOpButton>}
            <button type="button" data-testid="batch-clear" onClick={onClear} className="text-xs sm:text-sm text-muted-foreground hover:text-foreground px-2 py-1.5 min-h-[36px] rounded cursor-pointer">清空</button>
          </>
        )}
        {undo && (
          <>
            <span role="status" className="text-sm text-muted-foreground" data-testid="batch-undo-message">{undo.message}</span>
            <button type="button" data-testid="batch-undo" onClick={onUndo} className="inline-flex items-center gap-1 rounded-md bg-primary text-primary-foreground px-2.5 py-1.5 min-h-[36px] text-xs sm:text-sm font-medium hover:bg-primary/90 transition-colors cursor-pointer">
              <Undo2 size={14} />撤销
            </button>
          </>
        )}
        {/* 事项很多时分几批执行：显示进度；执行完之前点操作按钮只会提示，不打开新的窗口 */}
        {progress && (
          <span role="status" data-testid="batch-progress" className="text-sm text-muted-foreground">正在处理 {progress.done}/{progress.total} 项…</span>
        )}
        {/* 操作刚完成时，说明与撤销提示是同一句话，只在撤销提示里显示；之后的说明（例如超过了数量上限）与撤销提示并列显示 */}
        {notice && (!undo || notice !== undo.message) && <span role="status" data-testid="batch-notice" className="text-sm text-muted-foreground">{notice}</span>}
      </div>

      {dialog?.type === 'confirm' && (
        <BatchConfirmDialog
          plan={dialog.plan}
          onClose={closeDialog}
          onConfirm={() => { closeDialog(); onRun(dialog.plan); }}
        />
      )}
      {dialog?.type === 'edit' && <BatchEditDialog kind={kind} selected={selected} members={members} onRun={plan => { closeDialog(); onRun(plan); }} onClose={closeDialog} />}
      {dialog?.type === 'status' && (
        <BatchStatusDialog
          kind={kind}
          selected={selected}
          onClose={closeDialog}
          // 选好状态并点「确认」后，换成确认框；确认框里点「确认」才真正执行
          onConfirm={plan => setDialog({ type: 'confirm', plan })}
        />
      )}
      {dialog?.type === 'move' && <BatchMoveDialog kind={kind} selected={selected} slice={slice} onRun={plan => { closeDialog(); onRun(plan); }} onClose={closeDialog} />}
    </>
  );
}
