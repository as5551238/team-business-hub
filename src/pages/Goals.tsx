import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { useStore } from '@/store/useStore';
import { openPendingDetail } from '@/lib/openDetail';
import { useTags, useViewingMember, useMemberLookup, usePermissions } from '@/store/hooks';
import { ItemDetailPanel } from '@/components/ItemDetailPanel';
import type { Goal, GoalStatus, GoalType, TaskPriority, RepeatCycle } from '@/types';
import { singleTemplates, bundleTemplates, bundleSummary } from '@/lib/bundleTemplateStore';
import { useBundleCreate, BundleManagerModal, SaveAsTemplateModal } from '@/components/bundle/BundleEntry';
import type { BundleRef } from '@/lib/bundleTemplate';
import { Trash2, Edit2, Plus, Target, Filter, ChevronDown, X, FileText, Search, Sparkles, Check, Users, BarChart3 } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { useCollabPresence, useCollabBroadcast } from '@/lib/collab';
import { MultiSelectFilter } from '@/components/MultiSelectFilter';
import { FilterChipSelect } from '@/components/FilterChipSelect';
import { cn } from '@/lib/utils';
import ViewModeSwitch from '@/components/ViewModeSwitch';
import { filterViewModes, computeUserLevel } from '@/lib/progressiveDisclosure';
import {
  GoalCard, GoalTreeNode, GoalListView, GoalMatrixView
} from './goals/views';
import { viewTabs, statusLabels, statusColors, bizLabels, bizColors, type ViewMode, VALID_VIEW_MODES } from './goals/constants';
import { useDraftSave } from '@/hooks/useDraftSave';
import { OKRAlignmentView } from './admin/OKRAlignmentTab';
import { AIItemFlow } from '@/components/AIItemFlow';
import { useNavLayout } from '@/lib/navLayout';
import { TabErrorBoundary } from '@/components/TabErrorBoundary';
import { KpiTab } from './admin/KpiTab';
import { DirectionBar } from '@/components/goals/DirectionBar';
import { PersonalGoalsCard } from '@/components/goals/PersonalGoalsCard';
import { GoalUpdates, GoalUpdatesPicker } from '@/components/goals/GoalUpdates';
import { DEFAULT_VIEW_MODE } from '@/lib/defaultViews';
import { isFeatureOn, useAssistantFeatures, todayISO } from '@/lib/assistant/core';
import { toLocalDateISO } from '@/lib/localDate';
import { applyShowDoneFilter } from '@/lib/batchOps';
import { useBatchOps, useShowDonePref } from '@/components/batch/useBatchOps';
import { useRowSelection } from '@/components/batch/useRowSelection';
import { BatchToolbar } from '@/components/batch/BatchToolbar';
import { BatchListControls } from '@/components/batch/BatchListControls';
import { useBatchLongPress } from '@/components/batch/useBatchLongPress';
import { setBatchModeActive } from '@/lib/mobileUiState';

export default function Goals() {
  const { state, dispatch } = useStore();
  const { getName: getMemberName } = useMemberLookup();
  const { can } = usePermissions();
  // 列表批量操作（新）：受开关 batch 控制；开关关闭时，页面与原来完全一致
  useAssistantFeatures();
  const batchOn = isFeatureOn('batch');
  const [showDone, setShowDone] = useShowDonePref('goal', batchOn);
  const { tags } = useTags();
  const { isTeamView, viewingMember, viewingMemberId, setViewingMember } = useViewingMember();
  const { onlineUsers } = useCollabPresence(state.currentUser?.id || '', state.currentUser?.name || '');
  const { broadcastOp } = useCollabBroadcast(state.currentUser?.id || '');
  // 优化布局专属：「目标 | 指标」切换、方向一栏、我的目标。现有布局（current）下这些都不渲染，页面与原来完全一致
  const [layout] = useNavLayout();
  const [mainTab, setMainTab] = useState<'goals' | 'kpi'>('goals');
  // 「指标」选项只在优化布局下存在，所以现有布局下 showKpi 恒为 false，原有内容原样显示
  const showKpi = layout === 'optimized' && mainTab === 'kpi';
  // 「我的目标」只在查看本人数据时显示
  const isOwnView = !viewingMemberId || viewingMemberId === state.currentUser?.id;
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showAIFlow, setShowAIFlow] = useState(false);
  const [expandedGoals, setExpandedGoals] = useState<Set<string>>(new Set());
  // 默认用清单视图（已确认的默认值）；仍然可以切换到其他视图
  const [viewMode, setViewMode] = useState<ViewMode>(DEFAULT_VIEW_MODE);
  // L6: 渐进披露 — 如果当前 viewMode 被过滤掉，回退到 detail
  const allowedGoalModes = filterViewModes('goals', VALID_VIEW_MODES);
  const effectiveViewMode = allowedGoalModes.includes(viewMode) ? viewMode : 'detail';
  const [detailItem, setDetailItem] = useState<{ type: 'goal'; id: string } | null>(null);
  useEffect(() => { const h = (e: Event) => { const d = (e as CustomEvent).detail; if (d && d.itemType === 'goal') setDetailItem({ type: 'goal', id: d.itemId }); }; window.addEventListener('tbh-open-detail', h); openPendingDetail('goal', id => setDetailItem({ type: 'goal', id })); return () => window.removeEventListener('tbh-open-detail', h); }, []);
  useEffect(() => { const h = (e: Event) => { const d = (e as CustomEvent).detail; if (!d || d.page !== 'goals') return; if (d.statuses) setSelectedStatuses(new Set(d.statuses as string[])); }; window.addEventListener('tbh-nav-filter', h); return () => window.removeEventListener('tbh-nav-filter', h); }, []);

  const [selectedStatuses, setSelectedStatuses] = useState<Set<string>>(new Set());
  const [selectedPriorities, setSelectedPriorities] = useState<Set<string>>(new Set());
  const [selectedLevels, setSelectedLevels] = useState<Set<string>>(new Set());
  const [selectedCategories, setSelectedCategories] = useState<Set<string>>(new Set());
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [selectedMembers, setSelectedMembers] = useState<Set<string>>(new Set());
  const [timeRange, setTimeRange] = useState<string>('all');
  const [searchText, setSearchText] = useState('');

  const [showTemplateDropdown, setShowTemplateDropdown] = useState(false);
  const [customRepeatDays, setCustomRepeatDays] = useState(0);
  const [customRepeatWeeks, setCustomRepeatWeeks] = useState(0);

  const [batchMode, setBatchMode] = useState(false);
  // 通知手机端壳层：批量模式下暂时隐藏悬浮的新建按钮（「手机端快捷操作」打开时）
  useEffect(() => { setBatchModeActive(batchMode && isFeatureOn('mGest')); return () => setBatchModeActive(false); }, [batchMode]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchStatus, setBatchStatus] = useState('');
  const [batchAssignee, setBatchAssignee] = useState('');
  const [focusedId, setFocusedId] = useState<string | null>(null);

  const activeMembers = useMemo(() => state.members.filter(m => m.status === 'active'), [state.members]);
  // 单条模板里不含整组模板；整组模板在「从模板创建」里单独列出
  const goalTemplates = useMemo(() => singleTemplates(state.templates, 'goal'), [state.templates]);
  const bundle = useBundleCreate('goal', state.templates, () => setShowCreateDialog(false));
  const [showBundleManager, setShowBundleManager] = useState(false);
  // 批量工具栏里点「存为模板」时记下选中的事项
  const [saveTemplateRoots, setSaveTemplateRoots] = useState<BundleRef[] | null>(null);

  const todayStr = useMemo(() => todayISO(), []);

  // filteredGoals MUST be declared before useEffect that references it (TDZ fix)
  // matchedGoals 是应用了原有筛选条件的目标
  const matchedGoals = useMemo(() => {
    let result = state.goals.filter(g => !g.deletedAt);
    if (selectedStatuses.size > 0) result = result.filter(g => selectedStatuses.has(g.status));
    if (selectedPriorities.size > 0) result = result.filter(g => selectedPriorities.has(g.priority));
    if (selectedLevels.size > 0) { const bpOf = (p: TaskPriority) => p === 'urgent' ? 'S' : p === 'high' ? 'A' : p === 'medium' ? 'B' : 'C'; result = result.filter(g => selectedLevels.has(bpOf(g.priority))); }
    if (selectedCategories.size > 0) result = result.filter(g => selectedCategories.has(g.category));
    if (selectedTags.size > 0) result = result.filter(g => (g.tags ?? []).some(t => selectedTags.has(t)));
    if (selectedMembers.size > 0) result = result.filter(g => selectedMembers.has(g.leaderId) || (g.supporterIds ?? []).some(s => selectedMembers.has(s)));
    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      result = result.filter(g => g.title.toLowerCase().includes(q) || (g.description || '').toLowerCase().includes(q));
    }
    if (timeRange === 'today') {
      result = result.filter(g => g.startDate <= todayStr && g.endDate >= todayStr);
    } else if (timeRange === 'this_week') {
      const d = new Date(todayStr); const day = d.getDay(); const mon = new Date(d); mon.setDate(d.getDate() - (day === 0 ? 6 : day - 1)); const ws = toLocalDateISO(mon);
      const sun = new Date(mon); sun.setDate(mon.getDate() + 6); const we = toLocalDateISO(sun);
      result = result.filter(g => g.startDate <= we && g.endDate >= ws);
    } else if (timeRange === 'this_month') {
      const ms = toLocalDateISO(new Date(new Date(todayStr).getFullYear(), new Date(todayStr).getMonth(), 1));
      const me = toLocalDateISO(new Date(new Date(todayStr).getFullYear(), new Date(todayStr).getMonth() + 1, 0));
      result = result.filter(g => g.startDate <= me && g.endDate >= ms);
    } else if (timeRange === 'this_quarter') {
      const nowDate = new Date(todayStr); const qi = Math.floor(nowDate.getMonth() / 3);
      const qs = toLocalDateISO(new Date(nowDate.getFullYear(), qi * 3, 1));
      const qe = toLocalDateISO(new Date(nowDate.getFullYear(), qi * 3 + 3, 0));
      result = result.filter(g => g.startDate <= qe && g.endDate >= qs);
    }
    if (!isTeamView && viewingMember) {
      result = result.filter(g => g.leaderId === viewingMember.id || (g.supporterIds ?? []).includes(viewingMember.id));
    }
    return result;
  }, [state.goals, selectedStatuses, selectedPriorities, selectedLevels, selectedCategories, selectedTags, selectedMembers, searchText, timeRange, todayStr, isTeamView, viewingMember]);

  // 「显示已完成」没有勾选时，不显示已完成的目标；状态筛选里明确选了「已完成」时照常显示。功能开关关闭时原样返回
  const shownGoals = useMemo(
    () => applyShowDoneFilter(matchedGoals, { enabled: batchOn, showDone, doneInStatusFilter: selectedStatuses.has('done'), cancelledInStatusFilter: selectedStatuses.has('cancelled') }),
    [matchedGoals, batchOn, showDone, selectedStatuses],
  );
  const filteredGoals = shownGoals.visible;

  const batchOps = useBatchOps({
    enabled: batchOn, kind: 'goal', slice: state, dispatch,
    canEdit: can('goals_edit'), canDelete: can('goals_delete'),
    batchMode, selectedIds, setSelectedIds, visibleItems: filteredGoals,
    ownerId: state.currentUser?.id, teamId: state.currentTeamId,
  });
  // 手机上长按一个目标：进入批量模式并选中这一条（「批量操作入口改进」打开时）
  const longPressRef = useBatchLongPress(id => { setBatchMode(true); setSelectedIds(new Set([id])); }, batchOn && isFeatureOn('batchEntry'));

  // P3#11 fix: reset focusedId when it's no longer in the filtered list
  useEffect(() => {
    if (focusedId && !filteredGoals.some(g => g.id === focusedId)) {
      setFocusedId(null);
    }
  }, [filteredGoals, focusedId]);

  // Keyboard event handlers for j/k/e/d/x navigation + batch toggle
  useEffect(() => {
    const getFilteredIds = () => filteredGoals.map(g => g.id);
    const onNavDown = () => { const ids = getFilteredIds(); if (ids.length === 0) return; const idx = focusedId ? ids.indexOf(focusedId) : -1; setFocusedId(ids[Math.min(idx + 1, ids.length - 1)]); };
    const onNavUp = () => { const ids = getFilteredIds(); if (ids.length === 0) return; const idx = focusedId ? ids.indexOf(focusedId) : 0; setFocusedId(ids[Math.max(idx - 1, 0)]); };
    const onEdit = () => { if (focusedId) setDetailItem({ type: 'goal', id: focusedId }); };
    const onOpen = () => { if (focusedId) setDetailItem({ type: 'goal', id: focusedId }); };
    const onDelete = () => { if (focusedId && can('goals_delete')) dispatch({ type: 'DELETE_GOAL', payload: focusedId }); };
    const onComplete = () => { const id = focusedId; if (id) { const goal = state.goals.find(g => g.id === id); if (goal) { const oldStatus = goal.status; const newStatus = goal.status === 'done' ? 'in_progress' : 'done'; dispatch({ type: 'UPDATE_GOAL', payload: { id, updates: { status: newStatus } } }); broadcastOp({ type: 'update', entity: 'goal', entityId: id, field: 'status', oldValue: oldStatus, newValue: newStatus }); } } };
    const onFilter = () => { const input = document.querySelector<HTMLInputElement>('input[data-search-input]'); if (input) { input.focus(); } };
    const onViewSwitch = (e: Event) => { const mode = (e as CustomEvent).detail; if (VALID_VIEW_MODES.includes(mode as ViewMode)) setViewMode(mode as ViewMode); };
    const onToggleBatch = () => { setBatchMode(prev => !prev); setSelectedIds(new Set()); setBatchStatus(''); setBatchAssignee(''); };
    window.addEventListener('tbh-nav-down', onNavDown);
    window.addEventListener('tbh-nav-up', onNavUp);
    window.addEventListener('tbh-edit-selected', onEdit);
    window.addEventListener('tbh-open-selected', onOpen);
    window.addEventListener('tbh-delete-selected', onDelete);
    window.addEventListener('tbh-complete-selected', onComplete);
    window.addEventListener('tbh-focus-filter', onFilter);
    window.addEventListener('tbh-switch-view', onViewSwitch);
    window.addEventListener('tbh-toggle-batch', onToggleBatch);
    return () => {
      window.removeEventListener('tbh-nav-down', onNavDown);
      window.removeEventListener('tbh-nav-up', onNavUp);
      window.removeEventListener('tbh-edit-selected', onEdit);
      window.removeEventListener('tbh-open-selected', onOpen);
      window.removeEventListener('tbh-delete-selected', onDelete);
      window.removeEventListener('tbh-complete-selected', onComplete);
      window.removeEventListener('tbh-focus-filter', onFilter);
      window.removeEventListener('tbh-switch-view', onViewSwitch);
      window.removeEventListener('tbh-toggle-batch', onToggleBatch);
    };
  }, [focusedId, filteredGoals, can, dispatch, batchMode]);

  const toggleExpand = useCallback((id: string) => {
    setExpandedGoals(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);
  // 勾选：点行上的勾选框、批量模式下点击整行、按住 Shift 点击选中一段。功能开关关闭时与原来的勾选一致
  const rowSelection = useRowSelection({ enabled: batchOn, batchMode, selectedIds, setSelectedIds });

  const commentCounts = useMemo(() => {
    const map = new Map<string, number>();
    state.comments.forEach(c => {
      if (c.itemType === 'goal') {
        map.set(c.itemId, (map.get(c.itemId) || 0) + 1);
      }
    });
    return map;
  }, [state.comments]);

  const topGoals = useMemo(() => filteredGoals.filter(g => !g.parentId), [filteredGoals]);
  const goalsByStatus = useMemo(() => { const m: Record<string, Goal[]> = {}; filteredGoals.forEach(g => { (m[g.status] ||= []).push(g); }); return m; }, [filteredGoals]);
  const emptyMessage = filteredGoals.length < state.goals.length ? '没有匹配的目标，试试调整筛选条件' : '暂无目标';
  const emptyAction = filteredGoals.length < state.goals.length ? undefined : '新建目标';
  const emptyDesc = filteredGoals.length < state.goals.length ? undefined : '设定团队目标，驱动关键结果达成';

  const activeFilterCount = (selectedStatuses.size > 0 ? 1 : 0) + (selectedPriorities.size > 0 ? 1 : 0) + (selectedLevels.size > 0 ? 1 : 0) + (selectedCategories.size > 0 ? 1 : 0) + (selectedTags.size > 0 ? 1 : 0) + (selectedMembers.size > 0 ? 1 : 0) + (timeRange !== 'all' ? 1 : 0) + (searchText.trim().length > 0 ? 1 : 0);

  const clearFilters = () => {
    setSelectedStatuses(new Set()); setSelectedPriorities(new Set()); setSelectedLevels(new Set());
    setSelectedCategories(new Set()); setSelectedTags(new Set()); setSelectedMembers(new Set());
    setTimeRange('all'); setSearchText('');
  };

  const handleBatchDelete = useCallback(() => {
    if (!can('goals_delete')) return;
    if (!confirm(`确认删除选中的 ${selectedIds.size} 个目标？`)) return;
    selectedIds.forEach(id => { dispatch({ type: 'DELETE_GOAL', payload: id }); });
    setSelectedIds(new Set());
    setBatchMode(false);
  }, [selectedIds, dispatch]);

  const handleBatchStatus = useCallback(() => {
    if (!can('goals_edit')) return;
    if (!batchStatus) return;
    selectedIds.forEach(id => {
      dispatch({ type: 'UPDATE_GOAL', payload: { id, updates: { status: batchStatus as GoalStatus } } });
      broadcastOp({ type: 'update', entity: 'goal', entityId: id, field: 'status', oldValue: '', newValue: batchStatus });
    });
    setSelectedIds(new Set());
    setBatchStatus('');
  }, [selectedIds, dispatch, batchStatus]);

  const handleBatchAssign = useCallback(() => {
    if (!can('goals_edit')) return;
    if (!batchAssignee) return;
    selectedIds.forEach(id => {
      dispatch({ type: 'UPDATE_GOAL', payload: { id, updates: { leaderId: batchAssignee } } });
    });
    setSelectedIds(new Set());
    setBatchAssignee('');
  }, [selectedIds, dispatch, batchAssignee]);

  const [formData, setFormData] = useState({
    title: '', description: '', type: 'okr' as GoalType, priority: 'medium' as TaskPriority,
    startDate: todayISO(),
    endDate: toLocalDateISO(new Date(Date.now() + 90 * 86400000)),
    parentId: '', krTitle: '', krTarget: '', krUnit: '', category: '', repeatCycle: 'none' as RepeatCycle,
  });

  // 创建对话框草稿自动保存。恢复草稿只在对话框打开时执行一次，依赖里放稳定的函数（原因见 Projects.tsx 同一处）
  const goalDraft = useDraftSave('goal-create', formData);
  const { loadDraft: loadGoalDraft, saveDraft: saveGoalDraft } = goalDraft;
  useEffect(() => { if (!showCreateDialog) return; const draft = loadGoalDraft(); if (draft) setFormData(f => ({ ...f, ...draft })); }, [showCreateDialog, loadGoalDraft]);
  useEffect(() => { if (showCreateDialog && formData.title) saveGoalDraft(formData); }, [showCreateDialog, formData, saveGoalDraft]);

  function handleCreateGoal() {
    if (!formData.title.trim()) return;
    dispatch({
      type: 'ADD_GOAL',
      payload: {
        title: formData.title, description: formData.description,
        type: formData.type, status: 'in_progress' as GoalStatus, parentId: formData.parentId || null,
        level: formData.parentId ? (state.goals.find(g => g.id === formData.parentId)?.level ?? 0) + 1 : 0,
        startDate: formData.startDate, endDate: formData.endDate, priority: formData.priority,
        leaderId: state.currentUser?.id || '', supporterIds: [], category: formData.category,
        appType: 'personal', tags: [], selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', discussionThreadId: null, summary: '', teamId: '__default__',
        keyResults: formData.krTitle ? [{
          id: 'kr_new_' + Date.now(), title: formData.krTitle,
          targetValue: Number(formData.krTarget) || 100, currentValue: 0, unit: formData.krUnit || '%', selected: true,
        }] : [],
      }
    });
    setShowCreateDialog(false);
    setShowTemplateDropdown(false);
    goalDraft.clearDraft();
    setFormData({ title: '', description: '', type: 'okr', priority: 'medium', startDate: todayISO(), endDate: toLocalDateISO(new Date(Date.now() + 90 * 86400000)), parentId: '', krTitle: '', krTarget: '', krUnit: '', category: '', repeatCycle: 'none' });
  }

  function applyTemplate(tpl: typeof goalTemplates[0]) {
    try {
      const content = JSON.parse(tpl.content);
      setFormData(f => ({
        ...f,
        title: content.title || tpl.title,
        description: content.description || tpl.description,
      }));
    } catch {
      setFormData(f => ({ ...f, title: tpl.title, description: tpl.description }));
    }
    setShowTemplateDropdown(false);
  }

  const TIME_LABELS: Record<string, string> = { all: '时间', today: '今天', this_week: '本周', this_month: '本月', this_quarter: '本季度' };
  // 手机上工具栏里按钮、筛选下拉框的可点区域不小于 44 像素；电脑端高度不变
  const touch = 'min-h-[44px] md:min-h-0';

  return (
    <div ref={longPressRef} className={cn('h-full animate-fade-in transition-all duration-300', detailItem ? 'flex' : 'flex flex-col p-4 md:p-6 space-y-6')}>
      <div className={cn(detailItem ? 'flex-1 min-w-0 overflow-y-auto p-4 md:p-6 space-y-6' : '')}>
      <div className="page-chrome flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold">目标管理</h1>
          {onlineUsers.length > 1 && (
            <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground ml-2">
              <Users size={12} /> {onlineUsers.length}人在线
            </span>
          )}
          <EmptyState title="管理团队目标，确保业务方向一致性" compact />
          {batchOn && (
            <BatchListControls
              showDone={showDone} onShowDoneChange={setShowDone} hiddenDone={shownGoals.hiddenDone} hiddenCancelled={shownGoals.hiddenCancelled}
              batchMode={batchMode} itemCount={filteredGoals.length}
              allSelected={batchOps.allSelected} someSelected={batchOps.someSelected} onSelectAll={batchOps.selectAll}
            />
          )}
        </div>
        <div className="flex items-center gap-2">
          {!batchOn && batchMode && selectedIds.size > 0 && (
            <div className="flex items-center gap-2 bg-primary/5 border border-primary/20 rounded-lg px-3 py-1.5 mr-2">
              <span className="text-xs font-medium">已选 {selectedIds.size} 项</span>
               <button className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { if (!can('goals_delete')) return; handleBatchDelete(); }}>
                 <Trash2 size={12} /> 删除
               </button>
              <select value={batchStatus} onChange={e => setBatchStatus(e.target.value)} className="border border-border rounded px-1.5 py-1 text-xs bg-card focus:outline-none">
                <option value="">改状态</option>
                <option value="todo">待办</option>
                <option value="in_progress">进行中</option>
                <option value="done">已完成</option>
                <option value="blocked">已阻塞</option>
                <option value="cancelled">已取消</option>
              </select>
              {batchStatus && <button className="text-xs px-2 py-1 rounded bg-primary text-primary-foreground" onClick={handleBatchStatus}>确认</button>}
              <select value={batchAssignee} onChange={e => setBatchAssignee(e.target.value)} className="border border-border rounded px-1.5 py-1 text-xs bg-card focus:outline-none">
                <option value="">分配给</option>
                {activeMembers.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              {batchAssignee && <button className="text-xs px-2 py-1 rounded bg-primary text-primary-foreground" onClick={handleBatchAssign}>确认</button>}
              <button className="text-xs px-2 py-1 text-muted-foreground hover:text-foreground" onClick={() => setSelectedIds(new Set())}>清空</button>
            </div>
          )}
          {!showKpi && (
          <button onClick={() => { setBatchMode(!batchMode); setSelectedIds(new Set()); setBatchStatus(''); setBatchAssignee(''); }} className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium border transition-colors ${touch} ${batchMode ? 'bg-primary/10 border-primary text-primary' : 'border-border hover:bg-muted'}`}>
            <Check size={14} />
            <span className={isFeatureOn('batchEntry') ? undefined : 'hidden sm:inline'}>{batchMode ? '退出批量' : '批量操作'}</span>
          </button>
          )}
          <button onClick={() => setShowCreateDialog(true)} className={`inline-flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors ${touch}`}>
            <Plus size={16} /> 新建目标
          </button>
          <button onClick={() => setShowAIFlow(true)} className={`inline-flex items-center gap-2 border border-primary/30 bg-primary/5 text-primary px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/10 transition-colors ${touch}`}>
            <Sparkles size={16} /> AI 拆解
          </button>
        </div>
      </div>

      {saveTemplateRoots && <SaveAsTemplateModal roots={saveTemplateRoots} onClose={() => setSaveTemplateRoots(null)} />}
      {batchOps.toolbarVisible && !showKpi && (
        <div className="sticky top-0 z-20 -mx-1 px-1 bg-background py-1" data-testid="batch-toolbar-wrap">
        <BatchToolbar
          kind="goal" selected={batchOps.selected} onSaveAsTemplate={isFeatureOn('itemTpl') ? () => setSaveTemplateRoots(batchOps.selected.map(x => ({ kind: 'goal', id: x.id }))) : undefined} slice={state} members={activeMembers}
          canEdit={can('goals_edit')} canDelete={can('goals_delete')}
          undo={batchOps.undo} notice={batchOps.notice} progress={batchOps.progress} hintWhenEmpty={batchMode}
          onRun={batchOps.run} onUndo={batchOps.undoLast} onClear={batchOps.clearSelection} onNotice={batchOps.showNotice}
        />
        </div>
      )}

      {/* 优化布局专属：标题区下方的「目标 | 指标」切换。现有布局下不渲染 */}
      {layout === 'optimized' && (
        <div className="page-chrome flex items-center gap-2 flex-wrap">
          <ViewModeSwitch items={[{ value: 'goals', label: '目标', icon: Target }, { value: 'kpi', label: '指标', icon: BarChart3 }]} value={mainTab} onChange={v => setMainTab(v === 'kpi' ? 'kpi' : 'goals')} />
        </div>
      )}

      {/* 优化布局专属：选「指标」时只显示 KPI；选「目标」时显示原有内容（默认）。
          新建目标弹窗夹在原有内容中间，留在两种模式之外，保证标题栏的「新建目标」始终可用 */}
      {showKpi ? (
        <TabErrorBoundary name="指标"><KpiTab /></TabErrorBoundary>
      ) : (
        <>
      <div className="page-chrome space-y-2 md:space-y-6">
      <div className="flex items-center gap-2 flex-wrap">
        <ViewModeSwitch items={viewTabs.filter(t => filterViewModes('goals', VALID_VIEW_MODES).includes(t.value)).map(t => ({ value: t.value, label: t.label, icon: t.icon }))} value={viewMode} onChange={v => setViewMode(v as ViewMode)} />
      </div>

      <div className="flex items-center gap-2 flex-wrap py-2">
        <Filter size={14} className="text-muted-foreground flex-shrink-0" />
        <div className="relative flex-1 min-w-[140px] max-w-[220px]"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" /><input data-search-input type="text" placeholder="搜索..." value={searchText} onChange={e => setSearchText(e.target.value)} className={`w-full pl-8 pr-3 py-1 text-xs border border-input rounded-full bg-muted/30 focus:outline-none focus:ring-1 focus:ring-primary/20 ${touch}`} /></div>
        <MultiSelectFilter label="状态" options={[{value:'todo',label:'待办'},{value:'in_progress',label:'进行中'},{value:'done',label:'已完成'},{value:'blocked',label:'已阻塞'}]} selected={selectedStatuses} onToggle={v => setSelectedStatuses(p => { const n = new Set(p); n.has(v) ? n.delete(v) : n.add(v); return n; })} onClear={() => setSelectedStatuses(new Set())} className={`!text-xs !px-2 !py-1 !min-w-0 ${touch}`} />
        <MultiSelectFilter className={touch} label="紧急程度" options={[{value:'urgent',label:'紧急'},{value:'high',label:'高'},{value:'medium',label:'中'},{value:'low',label:'低'}]} selected={selectedPriorities} onToggle={v => setSelectedPriorities(p => { const n = new Set(p); n.has(v) ? n.delete(v) : n.add(v); return n; })} onClear={() => setSelectedPriorities(new Set())} />
        <MultiSelectFilter className={touch} label="重要程度" options={[{value:'S',label:'S级'},{value:'A',label:'A级'},{value:'B',label:'B级'},{value:'C',label:'C级'}]} selected={selectedLevels} onToggle={v => setSelectedLevels(p => { const n = new Set(p); n.has(v) ? n.delete(v) : n.add(v); return n; })} onClear={() => setSelectedLevels(new Set())} />
        <MultiSelectFilter className={touch} label="分类" options={state.categories.map(c => ({value: c.name, label: c.name}))} selected={selectedCategories} onToggle={v => setSelectedCategories(p => { const n = new Set(p); n.has(v) ? n.delete(v) : n.add(v); return n; })} onClear={() => setSelectedCategories(new Set())} />
        <MultiSelectFilter className={touch} label="标签" options={tags.map(t => ({value: t.id, label: t.name}))} selected={selectedTags} onToggle={v => setSelectedTags(p => { const n = new Set(p); n.has(v) ? n.delete(v) : n.add(v); return n; })} onClear={() => setSelectedTags(new Set())} />
        <FilterChipSelect className={touch} label="人员" options={activeMembers.map(m => ({value: m.id, label: m.name}))} selected={selectedMembers} onSelect={v => setSelectedMembers(new Set(v as string[]))} onClear={() => setSelectedMembers(new Set())} multiple />
        <FilterChipSelect className={touch} label={timeRange === 'all' ? '时间' : TIME_LABELS[timeRange] || '时间'} options={[{value:'all',label:'全部时间'},{value:'today',label:'今天'},{value:'this_week',label:'本周'},{value:'this_month',label:'本月'},{value:'this_quarter',label:'本季度'}]} selected={timeRange} onSelect={v => setTimeRange(v as string)} onClear={() => setTimeRange('all')} />
        {activeFilterCount > 0 && (
          <button onClick={clearFilters} className={`text-xs text-muted-foreground hover:text-foreground underline flex items-center gap-1 ${touch}`}><X size={12} /> 清除 ({activeFilterCount})</button>
        )}
        <span className="text-xs text-muted-foreground ml-auto">{filteredGoals.length} 条</span>
      </div>
      </div>

      {/* 优化布局专属：目标列表上方的方向一栏 */}
      {layout === 'optimized' && <DirectionBar />}

      {effectiveViewMode === 'detail' && (
        <div className="space-y-4">
          {topGoals.map(goal => {
            const node = (
              <GoalTreeNode key={goal.id} goal={goal} filteredGoals={filteredGoals} members={state.members} projects={state.projects} expandedGoals={expandedGoals} toggleExpand={toggleExpand} tags={tags} depth={0} onOpenDetail={() => setDetailItem({ type: 'goal', id: goal.id })} commentCounts={commentCounts} batchMode={batchMode} selectedIds={selectedIds} onToggleSelect={rowSelection.onToggleSelect} onRowSelect={rowSelection.onRowSelect} />
            );
            // 优化布局专属：目标行下方显示「进展更新」。现有布局下仍然只有原来的目标行，结构不变
            return layout === 'optimized' ? (
              <div key={goal.id} className="space-y-2">
                {node}
                <GoalUpdates goalId={goal.id} />
              </div>
            ) : node;
          })}
          {topGoals.length === 0 && (
            <div className="bg-card rounded-xl border">
              <EmptyState icon={Target} title={emptyMessage} description={emptyDesc} actionLabel={emptyAction} onAction={emptyAction ? () => setShowCreateDialog(true) : undefined} />
            </div>
          )}
        </div>
      )}

      {effectiveViewMode === 'list' && (
        <div>
          {filteredGoals.length > 0 ? (
            <GoalListView goals={filteredGoals} members={state.members} onOpenDetail={id => setDetailItem({ type: 'goal', id })} commentCounts={commentCounts} batchMode={batchMode} selectedIds={selectedIds} onToggleSelect={rowSelection.onToggleSelect} onRowSelect={rowSelection.onRowSelect} />
          ) : (
            <div className="bg-card rounded-xl border"><EmptyState icon={Target} title={emptyMessage} description={emptyDesc} actionLabel={emptyAction} onAction={emptyAction ? () => setShowCreateDialog(true) : undefined} /></div>
          )}
        </div>
      )}

      {effectiveViewMode === 'matrix' && (
        <div>
          {filteredGoals.length > 0 ? (
            <GoalMatrixView goals={filteredGoals} members={state.members} onOpenDetail={id => setDetailItem({ type: 'goal', id })} commentCounts={commentCounts} batchMode={batchMode} selectedIds={selectedIds} onToggleSelect={rowSelection.onToggleSelect} onRowSelect={rowSelection.onRowSelect} />
          ) : (
            <div className="bg-card rounded-xl border"><EmptyState icon={Target} title={emptyMessage} description={emptyDesc} actionLabel={emptyAction} onAction={emptyAction ? () => setShowCreateDialog(true) : undefined} /></div>
          )}
        </div>
      )}

      {/* 优化布局专属：清单 / 四象限视图的目标行里放不下「进展更新」，改为在视图下方选一个目标再看 */}
      {layout === 'optimized' && (effectiveViewMode === 'list' || effectiveViewMode === 'matrix') && filteredGoals.length > 0 && (
        <GoalUpdatesPicker goals={filteredGoals} commentCounts={commentCounts} />
      )}
        </>
      )}

      {showCreateDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50" onClick={() => { setShowCreateDialog(false); setShowTemplateDropdown(false); }} />
          <div className="relative bg-card rounded-xl shadow-xl border w-full max-w-lg animate-slide-up max-h-[90vh] flex flex-col">
            <div className="px-5 md:px-6 py-4 border-b flex items-center justify-between flex-shrink-0">
              <h3 className="font-semibold">新建目标</h3>
              <button onClick={() => { setShowCreateDialog(false); setShowTemplateDropdown(false); }} className="p-1 rounded hover:bg-muted"><X size={16} /></button>
            </div>
            <div className="px-5 md:px-6 py-4 space-y-4 overflow-y-auto flex-1">
              <div className="flex items-center gap-2">
                <button onClick={() => setShowTemplateDropdown(!showTemplateDropdown)} className="text-xs px-3 py-1.5 rounded-lg border border-border hover:bg-muted flex items-center gap-1">
                  <FileText size={14} /> 从模板创建 <ChevronDown size={12} />
                </button>
                {showTemplateDropdown && (goalTemplates.length > 0 || bundle.bundles.length > 0) && (
                  <div className="absolute z-30 bg-card border rounded-lg shadow-lg min-w-[200px] max-h-48 overflow-y-auto" style={{ marginTop: '-2px' }}>
                    {goalTemplates.map(tpl => (
                      <button key={tpl.id} className="w-full text-left px-3 py-2 text-xs hover:bg-muted" onClick={() => applyTemplate(tpl)}>
                        <div className="font-medium">{tpl.title}</div>
                        <div className="text-muted-foreground truncate">{tpl.description}</div>
                      </button>
                    ))}
                    {bundle.bundles.map(tpl => (
                      <button key={`bundle-${tpl.id}`} className="w-full text-left px-3 py-2 text-xs hover:bg-muted" onClick={() => { bundle.pick(tpl); setShowTemplateDropdown(false); }} data-testid="bundle-template-item">
                        <div className="font-medium">{tpl.title}</div>
                        <div className="text-muted-foreground truncate">{bundleSummary(tpl)}</div>
                      </button>
                    ))}
                    {bundle.all.length > 0 && (
                      <button type="button" className="w-full text-left px-3 py-2 min-h-[36px] text-xs text-primary hover:bg-muted" onClick={() => { setShowBundleManager(true); setShowTemplateDropdown(false); }} data-testid="bundle-manage">管理模板</button>
                    )}
                  </div>
                )}
                {bundle.modal}
                {showBundleManager && <BundleManagerModal templates={bundle.all} onClose={() => setShowBundleManager(false)} onCreated={() => setShowCreateDialog(false)} />}
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">目标名称 *</label>
                <input className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" placeholder="例：2026年Q2业务增长" value={formData.title} onChange={e => setFormData(f => ({ ...f, title: e.target.value }))} />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">描述</label>
                <textarea className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary resize-none" rows={2} placeholder="目标的详细描述..." value={formData.description} onChange={e => setFormData(f => ({ ...f, description: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium mb-1">类型</label>
                  <select className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={formData.type} onChange={e => setFormData(f => ({ ...f, type: e.target.value as GoalType }))}>
                    <option value="okr">OKR</option>
                    <option value="kpi">KPI</option>
                    <option value="milestone">里程碑</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">重要程度</label>
                  <select className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={formData.priority} onChange={e => setFormData(f => ({ ...f, priority: e.target.value as TaskPriority }))}>
                    <option value="low">C级-低</option>
                    <option value="medium">B级-中</option>
                    <option value="high">A级-高</option>
                    <option value="urgent">S级-紧急</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium mb-1">开始日期</label>
                  <input type="date" className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={formData.startDate} onChange={e => setFormData(f => ({ ...f, startDate: e.target.value }))} />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">截止日期</label>
                  <input type="date" className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={formData.endDate} onChange={e => setFormData(f => ({ ...f, endDate: e.target.value }))} />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">循环方式</label>
                <select className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={formData.repeatCycle} onChange={e => setFormData(f => ({ ...f, repeatCycle: e.target.value as RepeatCycle }))}>
                  <option value="none">无</option>
                  <option value="daily">每天</option>
                  <option value="weekly">每周</option>
                  <option value="biweekly">每两周</option>
                  <option value="monthly">每月</option>
                  <option value="quarterly">每季度</option>
                  <option value="yearly">每年</option>
                  <option value="custom">自定义</option>
                </select>
              </div>
              {(formData.repeatCycle as string) === 'custom' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium mb-1">间隔天数</label>
                    <input type="number" className="w-full border border-border rounded-lg px-3 py-1.5 text-sm" placeholder="例: 3" value={customRepeatDays} onChange={e => setCustomRepeatDays(parseInt(e.target.value) || 0)} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">间隔周数</label>
                    <input type="number" className="w-full border border-border rounded-lg px-3 py-1.5 text-sm" placeholder="例: 2" value={customRepeatWeeks} onChange={e => setCustomRepeatWeeks(parseInt(e.target.value) || 0)} />
                  </div>
                </div>
              )}
              <div>
                <label className="block text-sm font-medium mb-1">分类</label>
                <select className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={formData.category} onChange={e => setFormData(f => ({ ...f, category: e.target.value }))}>
                  <option value="">无分类</option>
                  {state.categories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">父级目标</label>
                <select className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={formData.parentId} onChange={e => setFormData(f => ({ ...f, parentId: e.target.value }))}>
                  <option value="">无（顶级目标）</option>
                  {state.goals.map(g => <option key={g.id} value={g.id}>{'\u3000'.repeat(g.level) + (g.level > 0 ? '\u2514 ' : '')}{g.title}</option>)}
                </select>
              </div>
              <div className="border-t pt-4">
                <div className="text-sm font-medium mb-2">关键结果（可选）</div>
                <div className="grid grid-cols-3 gap-3">
                  <input className="col-span-1 border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" placeholder="KR名称" value={formData.krTitle} onChange={e => setFormData(f => ({ ...f, krTitle: e.target.value }))} />
                  <input type="number" className="col-span-1 border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" placeholder="目标值" value={formData.krTarget} onChange={e => setFormData(f => ({ ...f, krTarget: e.target.value }))} />
                  <input className="col-span-1 border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" placeholder="单位" value={formData.krUnit} onChange={e => setFormData(f => ({ ...f, krUnit: e.target.value }))} />
                </div>
              </div>
            </div>
            <div className="px-5 md:px-6 py-4 border-t flex justify-end gap-3 flex-shrink-0">
              <button className="px-4 py-2 rounded-lg text-sm font-medium hover:bg-muted transition-colors" onClick={() => { setShowCreateDialog(false); setShowTemplateDropdown(false); }}>取消</button>
              <button className="px-4 py-2 rounded-lg text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors" onClick={handleCreateGoal}>创建目标</button>
            </div>
           </div>
          </div>
        )}

      {!showKpi && (
        <>
      {effectiveViewMode === 'okr' && <OKRAlignmentView />}

      {/* 优化布局专属：目标列表下方的「我的目标」，只在查看本人数据时显示 */}
      {layout === 'optimized' && isOwnView && <PersonalGoalsCard />}
        </>
      )}
      </div>
      {detailItem && <div className="flex-shrink-0 border-l border-border bg-card" style={{ width: 480 }}><ItemDetailPanel key={detailItem.id} inline isOpen={true} onClose={() => setDetailItem(null)} itemType={detailItem.type} itemId={detailItem.id} /></div>}

      {showAIFlow && <AIItemFlow onClose={() => setShowAIFlow(false)} />}
    </div>
  );
}
