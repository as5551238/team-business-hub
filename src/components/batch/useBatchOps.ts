/**
 * 列表批量操作（新）在页面里要用到的状态：显示已完成、全选、执行、撤销。
 * 任务、目标、项目三个列表页面共用。功能开关关闭时不做任何事，页面与原来一致。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Action } from '@/store/types';
import type { ItemType } from '@/types';
import { isFeatureOn } from '@/lib/assistant/core';
import {
  applyActions,
  BATCH_BUSY_NOTICE,
  BATCH_CHUNK_SIZE,
  batchItems,
  batchLimitNotice,
  captureBatchSnapshot,
  captureDeleteLinks,
  checkUndo,
  deleteActions,
  finalizeBatch,
  loadShowDonePref,
  resolveSelection,
  saveShowDonePref,
  undoActions,
  undoDoneMessage,
  type BatchItem,
  type BatchKind,
  type BatchPending,
  type BatchPlanOk,
  type BatchStateSlice,
  type BatchUndoRecord,
} from '@/lib/batchOps';

/**
 * 「显示已完成」是否勾选。每个人的选择按列表分别保存在浏览器本地存储里。
 * 功能开关关闭时一律返回「不勾选」，也不保存任何选择。
 */
export function useShowDonePref(kind: BatchKind, enabled: boolean): readonly [boolean, (value: boolean) => void] {
  const [showDone, setShowDoneState] = useState<boolean>(() => loadShowDonePref(kind));
  const setShowDone = useCallback((value: boolean) => {
    if (!enabled) return;
    saveShowDonePref(kind, value);
    setShowDoneState(value);
  }, [kind, enabled]);
  return [enabled ? showDone : false, setShowDone] as const;
}

export interface UseBatchOpsParams {
  /** 功能开关是否打开 */
  enabled: boolean;
  kind: BatchKind;
  slice: BatchStateSlice;
  dispatch: React.Dispatch<Action>;
  canEdit: boolean;
  canDelete: boolean;
  batchMode: boolean;
  selectedIds: ReadonlySet<string>;
  setSelectedIds: (next: Set<string>) => void;
  /** 现在显示在列表里的事项（已经应用了筛选条件和「显示已完成」） */
  visibleItems: readonly { id: string }[];
  /** 当前登录成员的编号。撤销记录按团队和成员分别保存在本机，共用一台电脑换账号后看不到上一位的撤销记录 */
  ownerId?: string;
  /** 当前团队的编号，和成员编号一起决定撤销记录保存在哪个键下 */
  teamId?: string | null;
}

export interface UseBatchOpsResult {
  /** 勾选了、并且现在仍显示在列表里的事项 */
  selected: BatchItem[];
  /** 列表里显示出来的事项是否全部被勾选 */
  allSelected: boolean;
  someSelected: boolean;
  /** 勾选或取消勾选列表里所有显示出来的事项 */
  selectAll: () => void;
  clearSelection: () => void;
  /** 最近一次操作，可以撤销；撤销后为空 */
  undo: BatchUndoRecord | null;
  /** 给使用者看的一条说明 */
  notice: string;
  showNotice: (text: string) => void;
  /** 执行一次操作：先记下操作前的值，再逐项派发动作。一次操作的事项超过数量上限时不执行，只给出提示 */
  run: (plan: BatchPlanOk) => void;
  /** 撤销最近一次操作。动作生效后会逐项核对，没有完全恢复时在说明里如实写明 */
  undoLast: () => void;
  /** 现在是否应当显示操作栏（「批量操作入口改进」打开时，进入批量模式就显示；不在批量模式但还有上一次的撤销记录时也显示） */
  toolbarVisible: boolean;
  /** 一次操作的事项很多时分几批执行时的进度；没有正在执行的操作时为空 */
  progress: { done: number; total: number } | null;
}

/** 撤销记录在本机保留的时间：「批量操作入口改进」打开时，离开页面或刷新后 24 小时内仍然可以撤销 */
const UNDO_TTL_MS = 24 * 60 * 60 * 1000;
/** 超过这个大小的撤销记录不保存到本机（只在当前页面有效），避免占满浏览器的存储 */
const UNDO_MAX_CHARS = 1_500_000;

/** 撤销记录按团队、列表和成员分别保存 */
function undoStorageKey(kind: BatchKind, scope: string) { return `tbh-batch-undo:${scope}:${kind}`; }

/** 读出来的内容是否是一条完整的撤销记录；不完整时当作没有，避免点「撤销」时报错 */
function isUndoRecord(value: unknown, kind: BatchKind): value is BatchUndoRecord {
  if (!value || typeof value !== 'object') return false;
  const r = value as Partial<BatchUndoRecord>;
  const before = r.before as { tasks?: unknown; goals?: unknown; projects?: unknown } | undefined;
  return r.kind === kind
    && typeof r.message === 'string'
    && ['complete', 'restore', 'status', 'edit', 'move', 'delete'].includes(String(r.op))
    && Array.isArray(r.changes)
    // 只有删除操作的记录带有「删除时记下的关系」和「操作前的完整记录」；其他操作的记录没有这两项
    && (r.op !== 'delete' || (Array.isArray(r.links)
      && !!before && Array.isArray(before.tasks) && Array.isArray(before.goals) && Array.isArray(before.projects)));
}

function loadSavedUndo(kind: BatchKind, scope: string): BatchUndoRecord | null {
  if (!scope) return null;
  const key = undoStorageKey(kind, scope);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: unknown; record?: unknown } | null;
    // 已经过期、内容不完整或存储损坏：清除后当作没有
    if (!parsed || typeof parsed.at !== 'number' || Date.now() - parsed.at > UNDO_TTL_MS || !isUndoRecord(parsed.record, kind)) { localStorage.removeItem(key); return null; }
    return parsed.record;
  } catch { try { localStorage.removeItem(key); } catch { /* 忽略 */ } return null; }
}

function saveSavedUndo(kind: BatchKind, scope: string, record: BatchUndoRecord | null) {
  if (!scope) return;
  const key = undoStorageKey(kind, scope);
  try {
    if (!record) { localStorage.removeItem(key); return; }
    const text = JSON.stringify({ at: Date.now(), record });
    if (text.length > UNDO_MAX_CHARS) return;
    localStorage.setItem(key, text);
  } catch { /* 浏览器存储不可用或已满：忽略，这次撤销只在当前页面有效 */ }
}

/* ================= 还没执行完的分批操作 ================= */

/** 没执行完的分批操作记在本机：页面被刷新或关闭后，下次打开这个页面时继续执行完 */
const RESUME_PREFIX = 'tbh-batch-resume:';
/** 与撤销记录的上限相同：更大的不保存 */
const RESUME_MAX_CHARS = UNDO_MAX_CHARS;
interface BatchQueueJob { /** 记下的时间（毫秒）。超过 24 小时的记录不再执行（保存在本机的记录里一定有） */ at?: number; plan: BatchPlanOk; base: Omit<BatchPending, 'directIds'>; directIds: string[]; remaining: BatchItem[] }
/** 恢复记录的有效期，与撤销记录相同 */
export const RESUME_TTL_MS = 24 * 60 * 60 * 1000;
const resumeKey = (scope: string, kind: BatchKind) => `${RESUME_PREFIX}${scope}:${kind}`;
function saveResumeJob(job: BatchQueueJob, scope: string, kind: BatchKind): void {
  if (!scope) return;
  try {
    const text = JSON.stringify({ ...job, at: Date.now() });
    if (text.length > RESUME_MAX_CHARS) return;
    localStorage.setItem(resumeKey(scope, kind), text);
  } catch { /* 浏览器存储不可用或已满：忽略，这时刷新后会剩下没执行的部分 */ }
}
function loadResumeJob(scope: string, kind: BatchKind): BatchQueueJob | null {
  if (!scope) return null;
  const key = resumeKey(scope, kind);
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || 'null');
    // 内容不完整或存储损坏：清除后当作没有
    if (!parsed || typeof parsed.at !== 'number' || !parsed.plan || !parsed.base || !Array.isArray(parsed.directIds) || !Array.isArray(parsed.remaining)) { localStorage.removeItem(key); return null; }
    // 超过 24 小时的记录不再执行：隔了这么久，使用者未必还希望继续这次操作
    if (Date.now() - parsed.at > RESUME_TTL_MS) { localStorage.removeItem(key); return null; }
    return parsed as BatchQueueJob;
  } catch { try { localStorage.removeItem(key); } catch { /* 忽略 */ } return null; }
}
function clearResumeJob(scope: string, kind: BatchKind): void {
  if (!scope) return;
  try { localStorage.removeItem(resumeKey(scope, kind)); } catch { /* 忽略 */ }
}

export function useBatchOps(params: UseBatchOpsParams): UseBatchOpsResult {
  const { enabled, kind, slice, dispatch, canEdit, canDelete, batchMode, selectedIds, setSelectedIds, visibleItems, ownerId, teamId } = params;
  const [pending, setPending] = useState<BatchPending | null>(null);
  const entryOn = enabled && isFeatureOn('batchEntry');
  // 撤销记录按团队和成员分别保存；没有成员编号时不保存到本机
  const undoScope = teamId && ownerId ? `${teamId}|${ownerId}` : '';
  // 「批量操作入口改进」打开时，上次留在本机的撤销记录（24 小时内）在回到这个页面后仍然可用。
  // 读出来的那一份记在 ref 里：挂载时不重新保存，保留它原来的保存时间，24 小时后才会过期
  const loadedUndo = useRef<BatchUndoRecord | null>(null);
  const [undo, setUndo] = useState<BatchUndoRecord | null>(() => (enabled && isFeatureOn('batchEntry') ? loadSavedUndo(kind, undoScope) : null));
  // 挂载时读出来的那一份记下来（在副作用里写入 ref）：之后保存记录的副作用据此跳过它，不重新保存
  const initialUndo = useRef(undo);
  useEffect(() => { loadedUndo.current = initialUndo.current; }, []);
  // 已经发出撤销的动作、还在等状态更新后核对的一次撤销
  const [checking, setChecking] = useState<{ record: BatchUndoRecord; repaired: boolean } | null>(null);
  const [notice, setNotice] = useState('');
  /**
   * 一次操作的事项超过一批时，剩下的几批在这里排队，每批之间隔一小会儿（让页面先刷新、显示进度）。
   * 「批量操作入口改进」关闭时也照样分批，执行方式不受开关影响。
   */
  const queueRef = useRef<{ plan: BatchPlanOk; base: Omit<BatchPending, 'directIds'>; directIds: string[]; remaining: BatchItem[] } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const CHUNK_DELAY_MS = 200;

  const items = useMemo(() => (enabled ? batchItems(kind, slice) : []), [enabled, kind, slice.tasks, slice.goals, slice.projects]);
  const visibleIdSet = useMemo(() => new Set(visibleItems.map(item => item.id)), [visibleItems]);
  // 被筛选条件或「显示已完成」藏起来的事项虽然还在勾选状态里，但不算在「已选」里，也不会被操作
  const selected = useMemo(
    () => (enabled ? resolveSelection(selectedIds, items).filter(item => visibleIdSet.has(item.id)) : []),
    [enabled, selectedIds, items, visibleIdSet],
  );
  const allSelected = enabled && visibleItems.length > 0 && visibleItems.every(item => selectedIds.has(item.id));
  const someSelected = enabled && visibleItems.some(item => selectedIds.has(item.id));

  const selectAll = useCallback(() => {
    if (!enabled) return;
    if (allSelected) setSelectedIds(new Set([...selectedIds].filter(id => !visibleIdSet.has(id))));
    else setSelectedIds(new Set(visibleIdSet));
  }, [enabled, allSelected, selectedIds, setSelectedIds, visibleIdSet]);

  const clearSelection = useCallback(() => {
    if (!enabled) return;
    setSelectedIds(new Set());
  }, [enabled, setSelectedIds]);

  const showNotice = useCallback((text: string) => setNotice(text), []);
  // 「上次有操作没有执行完，这次没有继续」的说明：单独保存，不随退出批量模式而消失，下一次操作时才清掉
  const [resumeNotice, setResumeNotice] = useState('');

  const run = useCallback((plan: BatchPlanOk) => {
    if (!enabled || plan.targets.length === 0) return;
    // 上一次操作还有几批没有执行完：不再接受新的操作（否则剩下的批次会被丢掉）
    if (queueRef.current) { setNotice(BATCH_BUSY_NOTICE); return; }
    // 权限沿用现有的做法：修改（包括改状态）要有编辑权限，删除要有删除权限
    if (plan.op === 'delete' ? !canDelete : !canEdit) return;
    // 一次操作的事项数量有上限（操作栏在打开窗口之前已经拦下一次，这里再拦一次）
    const limitNotice = batchLimitNotice(plan.targets.length);
    if (limitNotice) { setNotice(limitNotice); return; }
    const before = captureBatchSnapshot(slice);
    // 删除之前，先记下会被连带改动的关系字段（归属、上级、依赖），撤销时恢复
    const links = plan.op === 'delete' ? captureDeleteLinks(kind, plan.targets.map(item => item.id), slice) : [];
    // 一次操作的事项很多时分几批执行：先执行第一批，其余的在下面的副作用里接着执行，操作栏上显示进度
    const first = plan.targets.slice(0, BATCH_CHUNK_SIZE);
    const actions = plan.op === 'delete' ? deleteActions(kind, first) : applyActions(kind, first, plan.updates ?? {});
    for (const action of actions) dispatch(action);
    // 新的操作会取代上一次的撤销机会
    setUndo(null);
    setChecking(null);
    setNotice('');
    setResumeNotice('');
    setSelectedIds(new Set());
    const base = { op: plan.op, kind, before, statusLabel: plan.statusLabel, links };
    const directIds = plan.targets.map(item => item.id);
    if (first.length === plan.targets.length) {
      queueRef.current = null;
      setProgress(null);
      setPending({ ...base, directIds });
      return;
    }
    queueRef.current = { plan, base, directIds, remaining: plan.targets.slice(first.length) };
    // 记在本机：页面被刷新或关闭时，下次打开这个页面继续执行完
    saveResumeJob(queueRef.current, undoScopeRef.current, kind);
    setProgress({ done: first.length, total: directIds.length });
  }, [enabled, canEdit, canDelete, kind, slice, dispatch, setSelectedIds]);

  // 分批执行：上一批执行完、稍等片刻之后执行下一批；全部执行完再按整次操作生成可以撤销的记录和说明
  useEffect(() => {
    const job = queueRef.current;
    if (!job || !progress) return;
    const timer = window.setTimeout(() => {
      const current = queueRef.current;
      if (!current) return;
      const batch = current.remaining.slice(0, BATCH_CHUNK_SIZE);
      const actions = current.plan.op === 'delete' ? deleteActions(kind, batch) : applyActions(kind, batch, current.plan.updates ?? {});
      for (const action of actions) dispatch(action);
      const remaining = current.remaining.slice(batch.length);
      if (remaining.length === 0) {
        queueRef.current = null;
        clearResumeJob(undoScopeRef.current, kind);
        setProgress(null);
        setPending({ ...current.base, directIds: current.directIds });
      } else {
        queueRef.current = { ...current, remaining };
        saveResumeJob(queueRef.current, undoScopeRef.current, kind);
        setProgress({ done: current.directIds.length - remaining.length, total: current.directIds.length });
      }
    }, CHUNK_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [progress, kind, dispatch]);

  // 上次页面被刷新或关闭时没执行完的分批操作：回到这个页面后继续执行完（整次操作仍然可以撤销）
  const undoScopeRef = useRef(undoScope);
  undoScopeRef.current = undoScope;
  const resumedRef = useRef(false);
  useEffect(() => {
    if (resumedRef.current) return;
    resumedRef.current = true;
    const job = loadResumeJob(undoScopeRef.current, kind);
    if (!job) return;
    if (job.remaining.length === 0) { clearResumeJob(undoScopeRef.current, kind); return; }
    // 恢复执行前重新检查功能开关和这次操作需要的权限：不满足时不继续，并说明情况
    const allowed = enabled && (job.plan.op === 'delete' ? canDelete : canEdit);
    if (!allowed) {
      clearResumeJob(undoScopeRef.current, kind);
      const text = `上次有 ${job.remaining.length} 项没有执行完，这次没有继续（功能已关闭或没有相应权限）`;
      // 回到页面时通常不在批量模式：让批量操作栏为了这条说明显示出来
      setResumeNotice(text);
      // 功能已经关闭时批量操作栏不显示：改用通知告诉本人
      if (!enabled) {
        dispatch({
          type: 'ADD_NOTIFICATION',
          payload: { id: `nbatch_${kind}_${Date.now()}`, type: 'sync', title: '批量操作没有继续执行', message: text, relatedId: '', relatedType: kind as ItemType, memberId: ownerId ?? '', read: false, createdAt: new Date().toISOString() },
        });
      }
      return;
    }
    queueRef.current = job;
    setProgress({ done: job.directIds.length - job.remaining.length, total: job.directIds.length });
    // 只在真正打开过这个页面时继续；其余情况（例如测试环境里反复挂载）由后面的副作用按进度继续执行
    // 只在回到这个页面时执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  // 在应用内离开这个页面时还有没执行完的几批：立即全部执行完，不留下一半（这时没法再显示进度和撤销）
  const latestRef = useRef({ kind, dispatch });
  latestRef.current = { kind, dispatch };
  useEffect(() => () => {
    const job = queueRef.current;
    queueRef.current = null;
    if (!job) return;
    clearResumeJob(undoScopeRef.current, latestRef.current.kind);
    const { kind: k, dispatch: d } = latestRef.current;
    const actions = job.plan.op === 'delete' ? deleteActions(k, job.remaining) : applyActions(k, job.remaining, job.plan.updates ?? {});
    for (const action of actions) d(action);
  }, []);

  // 操作执行后、状态已经更新时，对比操作前后，得出可以撤销的记录和提示
  useEffect(() => {
    if (!pending) return;
    const result = finalizeBatch(pending, captureBatchSnapshot(slice));
    setPending(null);
    setUndo(result.undo);
    setNotice(result.message);
  }, [pending, slice.tasks, slice.goals, slice.projects]);

  const undoLast = useCallback(() => {
    if (!undo) return;
    // 撤销的机会只有一次；给使用者的说明等动作生效、核对之后再给
    setUndo(null);
    setChecking({ record: undo, repaired: false });
    setNotice('');
    for (const action of undoActions(undo)) dispatch(action);
  }, [undo, dispatch]);

  // 撤销的动作生效后，把操作前记下的值与现在的实际值逐项核对，再给出说明
  useEffect(() => {
    if (!checking) return;
    const { record } = checking;
    const result = checkUndo(record, captureBatchSnapshot(slice));
    // 撤销的动作自身会带来一些连带改动（例如恢复任务的所属项目时，项目上的任务数会被重新累计），
    // 先把这些改回原值，等状态更新后再核对一次
    if (!checking.repaired && result.repairs.length > 0) {
      for (const action of result.repairs) dispatch(action);
      setChecking({ record, repaired: true });
      return;
    }
    setChecking(null);
    setNotice(undoDoneMessage(result.unrestored));
  }, [checking, slice.tasks, slice.goals, slice.projects, dispatch]);

  // 退出批量模式或功能开关关闭时的处理。
  // 「批量操作入口改进」打开时：退出批量模式后撤销记录保留（保存在本机，24 小时内有效），只清掉还没完成的核对和提示；
  // 开关关闭时与原来一致：撤销机会一并消失，撤销只在当前页面、本次操作后有效。
  useEffect(() => {
    if (enabled && batchMode) return;
    setPending(null);
    setChecking(null);
    setNotice('');
    if (!enabled || !isFeatureOn('batchEntry')) setUndo(null);
  }, [enabled, batchMode]);

  // 撤销记录随变化保存到本机（或清除）。刚从本机读出来的那一份不重新保存；没有团队或成员编号时不保存。
  // 团队或成员变了（例如在侧边栏切换团队、共用一台电脑换账号，页面没有重新加载）：先把内存里的记录换成新范围里保存的那一条，
  // 上一个团队这次操作产生的记录不会被存到新团队名下
  const scopeRef = useRef(undoScope);
  useEffect(() => {
    // 只在「批量操作入口改进」打开时保存；开关关闭时撤销只在当前页面有效，与原来一致
    if (!enabled || !isFeatureOn('batchEntry')) return;
    if (undoScope !== scopeRef.current) {
      scopeRef.current = undoScope;
      const saved = isFeatureOn('batchEntry') ? loadSavedUndo(kind, undoScope) : null;
      loadedUndo.current = saved;
      setUndo(saved);
      return;
    }
    if (undo && undo === loadedUndo.current) return;
    loadedUndo.current = null;
    saveSavedUndo(kind, undoScope, undo);
  }, [enabled, kind, undoScope, undo]);

  // 重新勾选事项时，上一条说明不再显示
  useEffect(() => {
    if (selected.length > 0) setNotice('');
  }, [selected.length]);

  const toolbarVisible = enabled && (batchMode ? (selected.length > 0 || !!undo || !!notice || entryOn) : ((entryOn && !!undo) || !!resumeNotice));

  return { selected, allSelected, someSelected, selectAll, clearSelection, undo, notice: resumeNotice || notice, showNotice, run, undoLast, toolbarVisible, progress };
}
