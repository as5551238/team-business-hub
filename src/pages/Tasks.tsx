import React, { useState, useMemo, useRef, useCallback, useEffect, Suspense, useTransition, useSyncExternalStore } from 'react';
import { ExternalBar } from '@/components/assistant/AssistantPanels';
import { isFeatureOn, useAssistantFeatures } from '@/lib/assistant/core';
import { toLocalDateISO } from '@/lib/localDate';
import { applyShowDoneFilter } from '@/lib/batchOps';
import { useBatchOps, useShowDonePref } from '@/components/batch/useBatchOps';
import { useRowSelection } from '@/components/batch/useRowSelection';
import { BatchToolbar } from '@/components/batch/BatchToolbar';
import { BatchListControls } from '@/components/batch/BatchListControls';
import { useBatchLongPress } from '@/components/batch/useBatchLongPress';
import { setBatchModeActive } from '@/lib/mobileUiState';
import { visibleTasks, rangeFromViewing, type VisibilityTask } from '@/lib/assistant/visibility';
import { useStore } from '@/store/useStore';
import { openPendingDetail } from '@/lib/openDetail';
import { useTags, useViewingMember, useMemberLookup, useItemLookupMaps, usePermissions } from '@/store/hooks';
import { ItemDetailPanel } from '@/components/ItemDetailPanel';
import type { Task, TaskStatus, TaskPriority, Comment } from '@/types';
import { singleTemplates, bundleSummary } from '@/lib/bundleTemplateStore';
import { useBundleCreate, BundleManagerModal, SaveAsTemplateModal } from '@/components/bundle/BundleEntry';
import type { BundleRef } from '@/lib/bundleTemplate';
import { cn } from '@/lib/utils';
import { Plus, Search, ChevronDown, ChevronRight, Calendar, X, Clock, AlertCircle, CheckCircle2, Circle, FileText, Copy, MessageSquare, Trash2, Check, Filter, Sparkles, Users, MonitorSmartphone } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { useCollabPresence, useCollabBroadcast } from '@/lib/collab';
import { MultiSelectFilter } from '@/components/MultiSelectFilter';
import { AIMatchPanel } from '@/components/AIMatchPanel';
import { viewRegistry } from '@/lib/viewRegistry';
import '@/pages/tasks/taskViewRegistry';
import { TASKS_VIEW_NS } from '@/pages/tasks/taskViewRegistry';
import { useDeferredSearch } from '@/hooks/useDeferredSearch';
import { DEFAULT_VIEW_MODE, TASKS_VIEW_CHOSEN_KEY, TASKS_VIEW_MODE_KEY, resolveTasksViewMode, saveTasksViewChoice } from '@/lib/defaultViews';
import { QUAD_RANGES, loadQuadRange, saveQuadRange, taskInQuadRange, type QuadRange } from '@/lib/quadrantRange';
import { markMobileViewPicked, mobileTasksView, useIsPhoneWidth } from '@/lib/mobileTasksView';
import {
  STATUS_CONFIG, TIME_OPTIONS,
  getTodayStr, priorityToBP, getQuadrantForPriority, isOverdue, isInTimeRange,
  type ViewMode, type BusinessPriority, type BatchProps
} from './tasks/constants';

export default function Tasks() {
  const { state, dispatch } = useStore();
  const { can } = usePermissions();
  // 列表批量操作（新）：受开关 batch 控制；开关关闭时，页面与原来完全一致
  useAssistantFeatures();
  const batchOn = isFeatureOn('batch');
  // 四象限新样式与手机端四象限首页、手机端快捷操作：两个分项开关
  const qHomeOn = isFeatureOn('qHome');
  const gestOn = isFeatureOn('mGest');
  // 手机端四象限和清单视图的范围（今天 / 近 7 天 / 全部），本人选过的会记住
  const [quadRange, setQuadRangeState] = useState<QuadRange>(() => loadQuadRange());
  // 在象限里点加号新建时，预先设好的紧急程度和截止日期（今天）
  const [quadPreset, setQuadPreset] = useState<{ priority: Task['priority'] } | null>(null);
  const [showDone, setShowDone] = useShowDonePref('task', batchOn);
  const { tags } = useTags();
  const { isTeamView, viewingMember, setViewingMember, viewingMemberId } = useViewingMember();
  const { onlineUsers } = useCollabPresence(state.currentUser?.id || '', state.currentUser?.name || '');
  const { broadcastOp } = useCollabBroadcast(state.currentUser?.id || '');
  const currentUser = state.currentUser;
  // 默认用清单视图。本人主动选过视图的，沿用选的；没有选过的（包括旧版本只要打开过任务中心就存下的「看板」）显示清单
  const TASKS_VIEW_MODES: readonly string[] = ['board', 'list', 'table', 'matrix', 'timeline'];
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      // 「四象限新样式与手机端四象限首页」打开时：手机上每次打开应用先显示四象限；本次打开期间选过别的视图的，沿用选的
      if (isFeatureOn('qHome') && window.innerWidth < 768) return mobileTasksView() as ViewMode;
      return resolveTasksViewMode(localStorage.getItem(TASKS_VIEW_CHOSEN_KEY), localStorage.getItem(TASKS_VIEW_MODE_KEY), TASKS_VIEW_MODES) as ViewMode; } catch { return DEFAULT_VIEW_MODE as ViewMode; }
  });
  // 移动端视图降级（P1，对标共识③）：全量/四象限/时间线为桌面宽表格视图，
  // 移动端仅保留看板/清单；桌面偏好持久化不被动改，临时以清单呈现并提示
  const isMobile = useIsPhoneWidth();
  // 「四象限新样式与手机端四象限首页」打开时，手机上多了一个四象限视图
  const MOBILE_SUPPORTED_VIEWS: ViewMode[] = qHomeOn ? ['board', 'list', 'matrix'] : ['board', 'list'];
  const mobileViewFallback = isMobile && !MOBILE_SUPPORTED_VIEWS.includes(viewMode);
  /** 本人主动选择视图：记下来，下次打开任务中心时沿用（默认值不记录） */
  const chooseViewMode = useCallback((mode: ViewMode) => {
    saveTasksViewChoice(mode); setViewMode(mode);
    // 手机端壳层的顶栏（范围菜单、更多操作）要知道现在显示的是哪个视图
    if (window.innerWidth < 768) markMobileViewPicked();
    try { window.dispatchEvent(new CustomEvent('tbh-view-changed', { detail: mode })); } catch { /* 环境不支持时忽略 */ }
  }, []);
  const [selectedStatuses, setSelectedStatuses] = useState<Set<string>>(new Set());
  const [selectedPriorities, setSelectedPriorities] = useState<Set<string>>(new Set());
  const [selectedLevels, setSelectedLevels] = useState<Set<string>>(new Set());
  const [selectedCategories, setSelectedCategories] = useState<Set<string>>(new Set());
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [selectedPersons, setSelectedPersons] = useState<Set<string>>(new Set());
  const [timeFilter, setTimeFilter] = useState('all');
  // 手机端四象限和清单视图按范围显示（电脑端不变，仍然显示全部）。用了筛选条件里的时间范围时，以筛选条件为准
  const applyQuadRange = qHomeOn && isMobile && (viewMode === 'matrix' || viewMode === 'list') && timeFilter === 'all';
  const [searchQuery, setSearchQuery] = useState('');
  // 手机端的专注样式：四象限占满页面，标题、范围、搜索筛选、批量操作等收进顶栏的菜单（见 MobileShell）
  const mobileFocus = isMobile && qHomeOn && gestOn && viewMode === 'matrix';
  const [groupByDate, setGroupByDate] = useState(false);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [expandedTask, setExpandedTask] = useState<string | null>(null);
  const [detailItem, setDetailItem] = useState<{ type: 'task'; id: string } | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);

  const [showPersonPicker, setShowPersonPicker] = useState(false);
  const [showCustomDate, setShowCustomDate] = useState(false);
  const [customDateFrom, setCustomDateFrom] = useState('');
  const [customDateTo, setCustomDateTo] = useState('');
  const [newTags, setNewTags] = useState<Set<string>>(new Set());
  const [newSupporters, setNewSupporters] = useState<Set<string>>(new Set());
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [showMatchPanel, setShowMatchPanel] = useState(false);
  const [sortField, setSortField] = useState('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [viewPending, startViewTransition] = useTransition();
  const personPickerRef = useRef<HTMLDivElement>(null);
  const [batchMode, setBatchMode] = useState(false);
  // 通知手机端壳层：批量模式下暂时隐藏悬浮的新建按钮（「手机端快捷操作」打开时）
  useEffect(() => { setBatchModeActive(batchMode && isFeatureOn('mGest')); return () => setBatchModeActive(false); }, [batchMode]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchStatus, setBatchStatus] = useState('');
  const [batchLeader, setBatchLeader] = useState('');
  const [fromTemplate, setFromTemplate] = useState(false);

  const { getName, getAvatar } = useMemberLookup();
  const { getProjectTitle: getProjectTitleFn, getTaskTitle } = useItemLookupMaps();
  const activeMembers = useMemo(() => state.members.filter(m => m.status === 'active'), [state.members]);
  const allCategories = useMemo(() => { const cats = new Set<string>(); state.tasks.forEach(t => { if (t.category) cats.add(t.category); }); return Array.from(cats).sort(); }, [state.tasks]);
  const allTags = useMemo(() => { const t = new Set<string>(); state.tasks.forEach(task => (task.tags || []).forEach(tag => t.add(tag))); return Array.from(t).sort(); }, [state.tasks]);
  // 单条模板里不含整组模板；整组模板在「选择模板」里单独列出
  const taskTemplates = useMemo(() => singleTemplates(state.templates, 'task'), [state.templates]);
  const bundle = useBundleCreate('task', state.templates, () => closeCreateDialog());
  const [showBundleManager, setShowBundleManager] = useState(false);
  // 批量工具栏里点「存为模板」时记下选中的事项
  const [saveTemplateRoots, setSaveTemplateRoots] = useState<BundleRef[] | null>(null);

  const commentCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    (state.comments || []).forEach((c: Comment) => { if (c.itemType === 'task') counts[c.itemId] = (counts[c.itemId] || 0) + 1; });
    return counts;
  }, [state.comments]);

  // filteredTasks MUST be declared before useEffect that references it (TDZ fix)
  const baseFilteredTasks = useMemo(() => {
    let list = state.tasks.filter(t => !t.deletedAt);
    // 界面分层开启时，所有任务列表按统一的可见范围规则过滤；关闭时保持原来的做法
    if (isFeatureOn('layers')) {
      const viewer = state.currentUser;
      list = visibleTasks(state.tasks as VisibilityTask[], { id: viewer?.id, role: viewer?.role }, rangeFromViewing(viewingMemberId, viewer?.id), viewingMemberId) as typeof list;
    } else if (!isTeamView && viewingMember) list = list.filter(t => t.leaderId === viewingMember.id || (t.supporterIds || []).includes(viewingMember.id));
    if (selectedStatuses.size > 0) list = list.filter(t => selectedStatuses.has(t.status));
    if (selectedPriorities.size > 0) list = list.filter(t => selectedPriorities.has(t.priority));
    if (selectedLevels.size > 0) list = list.filter(t => selectedLevels.has(priorityToBP(t.priority)));
    if (selectedCategories.size > 0) list = list.filter(t => selectedCategories.has(t.category));
    if (selectedTags.size > 0) list = list.filter(t => (t.tags || []).some(tag => selectedTags.has(tag)));
    if (selectedPersons.size > 0) list = list.filter(t => selectedPersons.has(t.leaderId) || (t.supporterIds || []).some(s => selectedPersons.has(s)));
    if (timeFilter !== 'all') {
      const now = new Date();
      const todayStr = toLocalDateISO(now);
      if (timeFilter === 'overdue') list = list.filter(t => t.status !== 'done' && t.status !== 'cancelled' && t.dueDate && t.dueDate < todayStr);
      else if (timeFilter === 'custom' && customDateFrom && customDateTo) list = list.filter(t => t.dueDate && t.dueDate >= customDateFrom && t.dueDate <= customDateTo);
      else list = list.filter(t => isInTimeRange(t.dueDate, timeFilter, now));
    }
    // 手机端四象限和清单视图的范围（今天 / 近 7 天 / 全部）
    if (applyQuadRange) list = list.filter(t => taskInQuadRange(t, quadRange, toLocalDateISO(new Date())));
    return list;
  }, [state.tasks, state.currentUser?.id, viewingMemberId, isTeamView, viewingMember, selectedStatuses, selectedPriorities, selectedLevels, selectedCategories, selectedTags, selectedPersons, timeFilter, customDateFrom, customDateTo, applyQuadRange, quadRange]);

  // Deferred search: input responds immediately, search results render deferred
  const searchFilterFn = useCallback(
    (t: Task, q: string) => {
      if (!q.trim()) return true;
      const lower = q.trim().toLowerCase();
      return t.title.toLowerCase().includes(lower) || (t.description || '').toLowerCase().includes(lower);
    },
    [],
  );
  const { filteredItems: searchFilteredTasks, isStale: isSearchStale } = useDeferredSearch(
    baseFilteredTasks,
    searchQuery,
    searchFilterFn,
  );
  // 「显示已完成」没有勾选时，不显示已完成的任务；状态筛选里明确选了「已完成」时照常显示。功能开关关闭时原样返回
  const shownTasks = useMemo(
    () => applyShowDoneFilter(searchFilteredTasks, { enabled: batchOn, showDone, doneInStatusFilter: selectedStatuses.has('done'), cancelledInStatusFilter: selectedStatuses.has('cancelled') }),
    [searchFilteredTasks, batchOn, showDone, selectedStatuses],
  );
  const filteredTasks = shownTasks.visible;

  // P3#11 fix: reset focusedId when it's no longer in the filtered list
  useEffect(() => {
    if (focusedId && !filteredTasks.some(t => t.id === focusedId)) {
      setFocusedId(null);
    }
  }, [filteredTasks, focusedId]);

  useEffect(() => { const h = (e: Event) => { const d = (e as CustomEvent).detail; if (d && d.itemType === 'task') setDetailItem({ type: 'task', id: d.itemId }); }; window.addEventListener('tbh-open-detail', h); openPendingDetail('task', id => setDetailItem({ type: 'task', id })); return () => window.removeEventListener('tbh-open-detail', h); }, []);
  useEffect(() => { const h = (e: Event) => { const d = (e as CustomEvent).detail; if (!d || d.page !== 'tasks') return; if (d.statuses) setSelectedStatuses(new Set(d.statuses as string[])); if (d.timeFilter) setTimeFilter(d.timeFilter as string); if (d.persons) setSelectedPersons(new Set(d.persons as string[])); }; window.addEventListener('tbh-nav-filter', h); return () => window.removeEventListener('tbh-nav-filter', h); }, []);
  // 手机端顶栏标题菜单发来的指令（范围、智能匹配）
  useEffect(() => {
    const onRange = (e: Event) => { const d = (e as CustomEvent).detail; if (d === 'today' || d === 'week' || d === 'all') setQuadRangeState(d); };
    const onMatch = () => setShowMatchPanel(true);
    window.addEventListener('tbh-quad-range', onRange);
    window.addEventListener('tbh-open-match', onMatch);
    return () => { window.removeEventListener('tbh-quad-range', onRange); window.removeEventListener('tbh-open-match', onMatch); };
  }, []);
  // Keyboard event handlers for j/k/e/d/x navigation
  useEffect(() => {
    const getFilteredIds = () => filteredTasks.map(t => t.id);
    const onNavDown = () => { const ids = getFilteredIds(); if (ids.length === 0) return; const idx = focusedId ? ids.indexOf(focusedId) : -1; setFocusedId(ids[Math.min(idx + 1, ids.length - 1)]); };
    const onNavUp = () => { const ids = getFilteredIds(); if (ids.length === 0) return; const idx = focusedId ? ids.indexOf(focusedId) : 0; setFocusedId(ids[Math.max(idx - 1, 0)]); };
    const onEdit = () => { if (focusedId) setDetailItem({ type: 'task', id: focusedId }); };
    const onOpen = () => { if (focusedId) setDetailItem({ type: 'task', id: focusedId }); };
    const onDelete = () => { if (focusedId && can('tasks_delete')) dispatch({ type: 'DELETE_TASK', payload: focusedId }); };
    const onComplete = () => { if (focusedId) { const task = state.tasks.find(t => t.id === focusedId); if (task) { const oldStatus = task.status; const newStatus = task.status === 'done' ? 'todo' : 'done'; dispatch({ type: 'UPDATE_TASK', payload: { id: focusedId, updates: { status: newStatus } } }); broadcastOp({ type: 'update', entity: 'task', entityId: focusedId, field: 'status', oldValue: oldStatus, newValue: newStatus }); } } };
    const onFilter = () => {
      // 清单视图是按需加载的：刚切到清单时搜索框可能还没出现，稍等再试
      const tryFocus = (attempt: number) => {
        const input = document.querySelector<HTMLInputElement>('input[data-search-input]');
        if (input) input.focus();
        else if (attempt < 20) window.setTimeout(() => tryFocus(attempt + 1), 100);
      };
      tryFocus(0);
    };
    const onViewSwitch = (e: Event) => {     const mode = (e as CustomEvent).detail; if (mode === 'table' || mode === 'board' || mode === 'list' || mode === 'timeline' || mode === 'matrix') startViewTransition(() => chooseViewMode(mode as ViewMode)); };
    const onToggleBatch = () => { setBatchMode(prev => !prev); setSelectedIds(new Set()); };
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
  }, [focusedId, filteredTasks, can, dispatch, batchMode, chooseViewMode]);

  const sortedTasks = useMemo(() => {
    const arr = [...filteredTasks];
    arr.sort((a, b) => {
      let va: any = a[sortField as keyof Task]; let vb: any = b[sortField as keyof Task];
      if (sortField === 'leaderId') { va = getName(a.leaderId); vb = getName(b.leaderId); }
      if (va == null) va = ''; if (vb == null) vb = '';
      if (va < vb) return sortDir === 'asc' ? -1 : 1;
      if (va > vb) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return arr;
  }, [filteredTasks, sortField, sortDir, getName]);

  const topTasks = useMemo(() => filteredTasks.filter(t => !t.parentId), [filteredTasks]);
  const childMap = useMemo(() => {
    const m: Record<string, Task[]> = {};
    filteredTasks.filter(t => t.parentId).forEach(t => { if (!m[t.parentId!]) m[t.parentId!] = []; m[t.parentId!].push(t); });
    return m;
  }, [filteredTasks]);

  const timelineBuckets = useMemo(() => {
    const buckets: Record<string, Task[]> = {};
    filteredTasks.forEach(t => { const key = t.dueDate || '无截止日期'; if (!buckets[key]) buckets[key] = []; buckets[key].push(t); });
    return Object.entries(buckets).sort(([a], [b]) => { if (a === '无截止日期') return 1; if (b === '无截止日期') return -1; return a.localeCompare(b); });
  }, [filteredTasks]);

  const listGroups = useMemo(() => {
    if (!groupByDate) return [{ key: '__all__', label: '', tasks: sortedTasks }];
    const buckets: Record<string, Task[]> = {};
    sortedTasks.forEach(t => { const key = t.dueDate || '无截止日期'; if (!buckets[key]) buckets[key] = []; buckets[key].push(t); });
    const entries = Object.entries(buckets).sort(([a], [b]) => { if (a === '无截止日期') return 1; if (b === '无截止日期') return -1; return a.localeCompare(b); });
    return entries.map(([k, v]) => ({ key: k, label: k === '无截止日期' ? '无截止日期' : k, tasks: v }));
  }, [sortedTasks, groupByDate]);

  // 勾选：点行上的勾选框、批量模式下点击整行、按住 Shift 点击选中一段。功能开关关闭时与原来的勾选一致
  const rowSelection = useRowSelection({ enabled: batchOn, batchMode, selectedIds, setSelectedIds });
  const batchProps = useMemo((): BatchProps => ({
    batchMode, selectedIds,
    onToggleSelect: rowSelection.onToggleSelect,
    onRowSelect: rowSelection.onRowSelect,
  }), [batchMode, selectedIds, rowSelection.onToggleSelect, rowSelection.onRowSelect]);

  const batchOps = useBatchOps({
    enabled: batchOn, kind: 'task', slice: state, dispatch,
    canEdit: can('tasks_edit'), canDelete: can('tasks_delete'),
    batchMode, selectedIds, setSelectedIds, visibleItems: filteredTasks,
    ownerId: state.currentUser?.id, teamId: state.currentTeamId,
  });
  // 手机上长按一条任务：进入批量模式并选中这一条（「批量操作入口改进」打开时）。
  // 四象限里按住任务行是拖动（2026-12-19），所以显示四象限时不用长按进入批量模式，改从顶栏的「更多操作」菜单进入
  const longPressRef = useBatchLongPress(id => { setBatchMode(true); setSelectedIds(new Set([id])); }, batchOn && isFeatureOn('batchEntry') && !mobileFocus);

  function togglePerson(id: string) { setSelectedPersons(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; }); }
  function toggleSetItem(setter: React.Dispatch<React.SetStateAction<Set<string>>>) { return (value: string) => { setter(prev => { const next = new Set(prev); if (next.has(value)) next.delete(value); else next.add(value); return next; }); }; }
  const toggleStatus = toggleSetItem(setSelectedStatuses);
  const togglePriority = toggleSetItem(setSelectedPriorities);
  const toggleLevel = toggleSetItem(setSelectedLevels);
  const toggleCategory = toggleSetItem(setSelectedCategories);
  const toggleTag = toggleSetItem(setSelectedTags);
  function clearFilters() { setSelectedStatuses(new Set()); setSelectedPriorities(new Set()); setSelectedLevels(new Set()); setSelectedCategories(new Set()); setSelectedTags(new Set()); setSelectedPersons(new Set()); setTimeFilter('all'); setSearchQuery(''); setCustomDateFrom(''); setCustomDateTo(''); setShowCustomDate(false); }
  function handleSort(field: string) { if (sortField === field) setSortDir(d => d === 'asc' ? 'desc' : 'asc'); else { setSortField(field); setSortDir('asc'); } }

  function handleCreateFromTemplate() {
    const tpl = taskTemplates.find(t => t.id === selectedTemplate);
    if (!tpl) return;
    try {
      const data = JSON.parse(tpl.content);
      dispatch({ type: 'ADD_TASK', payload: { title: data.title || tpl.title, description: data.description || '', projectId: data.projectId || null, goalId: data.goalId || null, parentId: null, status: 'todo' as TaskStatus, priority: (data.priority || 'medium') as TaskPriority, leaderId: data.leaderId || state.currentUser?.id || '', supporterIds: data.supporterIds || [], tags: data.tags || [], category: data.category || '', appType: 'personal', startDate: data.startDate || null, dueDate: data.dueDate || null, reminderDate: data.reminderDate || null, completedAt: null, subtasks: data.subtasks || [], attachments: [], trackingRecords: [], repeatCycle: data.repeatCycle || 'none', blockedBy: [], sprintId: null, summary: '', teamId: '__default__', discussionThreadId: null } });
    } catch {
      dispatch({ type: 'ADD_TASK', payload: { title: tpl.title, description: tpl.description, projectId: null, goalId: null, parentId: null, status: 'todo' as TaskStatus, priority: 'medium' as TaskPriority, leaderId: state.currentUser?.id || '', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: null, dueDate: null, reminderDate: null, completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null, summary: '', teamId: '__default__', discussionThreadId: null } });
    }
    setShowCreateDialog(false); setFromTemplate(false); setSelectedTemplate(''); setQuadPreset(null);
  }

  const handleDropToQuadrant = useCallback((taskId: string, quadrant: string) => {
    if (!can('tasks_edit')) return;
    let np: TaskPriority = 'low';
    if (quadrant === '紧急重要') np = 'urgent'; else if (quadrant === '重要不紧急') np = 'high'; else if (quadrant === '紧急不重要') np = 'medium';
    dispatch({ type: 'UPDATE_TASK', payload: { id: taskId, updates: { priority: np } } });
  }, [dispatch]);

  function getAllDescendants(parentId: string, visited = new Set<string>()): Task[] {
    if (visited.has(parentId)) return [];
    visited.add(parentId);
    const ch = childMap[parentId] || [];
    let res: Task[] = [];
    ch.forEach(c => { res.push(c); res = res.concat(getAllDescendants(c.id, visited)); });
    return res;
  }

  const activeFilterCount = (selectedStatuses.size > 0 ? 1 : 0) + (selectedPriorities.size > 0 ? 1 : 0) + (selectedLevels.size > 0 ? 1 : 0) + (selectedCategories.size > 0 ? 1 : 0) + (selectedTags.size > 0 ? 1 : 0) + (selectedPersons.size > 0 ? 1 : 0) + (timeFilter !== 'all' ? 1 : 0);

  const toggleSelectAll = useCallback(() => {
    if (selectedIds.size === filteredTasks.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(filteredTasks.map(t => t.id)));
  }, [selectedIds.size, filteredTasks]);

  const batchDelete = useCallback(() => { if (!can('tasks_delete')) return; if (!confirm(`确认删除选中的 ${selectedIds.size} 个任务？`)) return; const c = selectedIds.size; selectedIds.forEach(id => dispatch({ type: 'DELETE_TASK', payload: id })); setSelectedIds(new Set()); setBatchMode(false); try { window.dispatchEvent(new CustomEvent('tbh-toast', { detail: { message: `已删除 ${c} 个任务`, type: 'success' } })); } catch {} }, [selectedIds, dispatch]);
  const batchUpdateStatus = useCallback((status: string) => { if (!can('tasks_edit')) return; if (!status) return; const c = selectedIds.size; selectedIds.forEach(id => dispatch({ type: 'UPDATE_TASK', payload: { id, updates: { status: status as TaskStatus } } })); setSelectedIds(new Set()); setBatchStatus(''); try { window.dispatchEvent(new CustomEvent('tbh-toast', { detail: { message: `已更新 ${c} 个任务状态`, type: 'success' } })); } catch {} }, [selectedIds, dispatch]);
  const batchAssign = useCallback((leaderId: string) => { if (!can('tasks_edit')) return; if (!leaderId) return; selectedIds.forEach(id => dispatch({ type: 'UPDATE_TASK', payload: { id, updates: { leaderId } } })); setSelectedIds(new Set()); setBatchLeader(''); }, [selectedIds, dispatch]);

  function closeCreateDialog() { setShowCreateDialog(false); setFromTemplate(false); setSelectedTemplate(''); setNewTags(new Set()); setNewSupporters(new Set()); }

  // 在象限里点加号打开新建窗口时，紧急程度预设为这个象限对应的级别，截止日期预设为今天
  useEffect(() => {
    if (!showCreateDialog || !quadPreset) return;
    const priority = document.getElementById('new-task-priority') as HTMLSelectElement | null;
    const due = document.getElementById('new-task-due') as HTMLInputElement | null;
    if (priority) priority.value = quadPreset.priority;
    if (due && !due.value) due.value = getTodayStr();
  }, [showCreateDialog, quadPreset]);
  // 新建窗口关闭时清掉预设值（普通关闭和从模板新建后关闭两条路径都清），之后普通的新建任务不再套用

  function doCreateTask() {
    const title = (document.getElementById('new-task-title') as HTMLInputElement)?.value?.trim();
    if (!title) return;
    dispatch({ type: 'ADD_TASK', payload: { title, description: (document.getElementById('new-task-desc') as HTMLTextAreaElement)?.value || '', projectId: (document.getElementById('new-task-project') as HTMLSelectElement)?.value || null, goalId: (document.getElementById('new-task-goal') as HTMLSelectElement)?.value || null, parentId: (document.getElementById('new-task-parent') as HTMLSelectElement)?.value || null, status: 'todo' as TaskStatus, priority: ((document.getElementById('new-task-priority') as HTMLSelectElement)?.value || 'medium') as Task['priority'], leaderId: (document.getElementById('new-task-leader') as HTMLSelectElement)?.value || state.currentUser?.id || '', supporterIds: Array.from(newSupporters), tags: Array.from(newTags), category: (document.getElementById('new-task-category') as HTMLInputElement)?.value || '', appType: 'personal', startDate: (document.getElementById('new-task-start') as HTMLInputElement)?.value || null, dueDate: (document.getElementById('new-task-due') as HTMLInputElement)?.value || null, reminderDate: null, completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null, summary: '', teamId: '__default__', discussionThreadId: null } });
    closeCreateDialog();
  }

  // 「列表批量操作」开关关闭时的原有操作栏：电脑端在标题行里；手机专注样式下标题行不显示，单独放在页面上方
  const legacyBatchBar = !batchOn && batchMode && selectedIds.size > 0 ? (
    <div className="flex flex-wrap items-center gap-2 bg-primary/5 border border-primary/20 rounded-lg px-3 py-1.5">
                  <span className="text-xs font-medium">已选 {selectedIds.size} 项</span>
                    <button className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { if (!can('tasks_delete')) return; batchDelete(); }}><Trash2 size={12} /> 删除</button>
                  <select value={batchStatus} onChange={e => setBatchStatus(e.target.value)} className="border border-border rounded px-1.5 py-1 text-xs bg-card focus:outline-none"><option value="">改状态</option><option value="todo">待处理</option><option value="in_progress">进行中</option><option value="done">已完成</option><option value="blocked">已阻塞</option><option value="cancelled">已取消</option></select>
                  {batchStatus && <button className="text-xs px-2 py-1 rounded bg-primary text-primary-foreground" onClick={() => { batchUpdateStatus(batchStatus); }}>确认</button>}
                  <select value={batchLeader} onChange={e => setBatchLeader(e.target.value)} className="border border-border rounded px-1.5 py-1 text-xs bg-card focus:outline-none"><option value="">分配给</option>{activeMembers.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
                  {batchLeader && <button className="text-xs px-2 py-1 rounded bg-primary text-primary-foreground" onClick={() => { batchAssign(batchLeader); }}>确认</button>}
                  <button className="text-xs px-2 py-1 text-muted-foreground hover:text-foreground" onClick={() => setSelectedIds(new Set())}>清空</button>
    </div>
  ) : null;

  return (
    <div className="h-full flex flex-col" ref={longPressRef}>
      <div className="flex-1 overflow-y-auto">
         <div className={cn(mobileFocus ? 'p-0 space-y-0' : 'p-4 sm:p-6 space-y-4')}>
          {/* 手机端的专注样式下，这些内容收进顶栏的菜单；批量模式下保留「显示已完成」和「全选」 */}
          {!mobileFocus && <ExternalBar tasksMode />}
          {mobileFocus && legacyBatchBar && (
            <div className="px-1" data-testid="mobile-focus-legacy-batch-bar">{legacyBatchBar}</div>
          )}
          {mobileFocus && batchOn && (
            // 与演示相同的一行：左边是「显示已完成」（批量模式下还有「全选」），右边是「批量操作」
            <div className="tq-tools" data-testid="mobile-focus-tools">
              <BatchListControls
                showDone={showDone} onShowDoneChange={setShowDone} hiddenDone={shownTasks.hiddenDone} hiddenCancelled={shownTasks.hiddenCancelled}
                batchMode={batchMode} itemCount={filteredTasks.length}
                allSelected={batchOps.allSelected} someSelected={batchOps.someSelected} onSelectAll={batchOps.selectAll}
              />
              <button type="button" className="tq-btn" data-testid="mobile-focus-batch-toggle" onClick={() => window.dispatchEvent(new CustomEvent('tbh-toggle-batch'))}>
                {batchMode ? '退出批量' : '批量操作'}
              </button>
            </div>
          )}
          {!mobileFocus && (
          <div className="flex items-center justify-between gap-2">
            <div className={cn('flex items-center gap-2 sm:gap-3 min-w-0', batchOn && 'flex-wrap')}>
              <h1 className="text-lg sm:text-xl font-bold whitespace-nowrap">任务中心</h1>
              {onlineUsers.length > 1 && <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"><Users size={12} /> {onlineUsers.length}人在线</span>}
              <span className="text-xs sm:text-sm text-muted-foreground bg-muted px-1.5 sm:px-2 py-0.5 rounded whitespace-nowrap">{filteredTasks.length}/{state.tasks.length}</span>
              {batchOn && (
                <BatchListControls
                  showDone={showDone} onShowDoneChange={setShowDone} hiddenDone={shownTasks.hiddenDone} hiddenCancelled={shownTasks.hiddenCancelled}
                  batchMode={batchMode} itemCount={filteredTasks.length}
                  allSelected={batchOps.allSelected} someSelected={batchOps.someSelected} onSelectAll={batchOps.selectAll}
                />
              )}
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
              {legacyBatchBar}
              <button onClick={() => setBatchMode(!batchMode)} className={cn('inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg text-xs sm:text-sm font-medium border transition-colors', batchMode ? 'bg-primary/10 border-primary text-primary' : 'border-border hover:bg-muted')}><Check size={14} /><span className={isFeatureOn('batchEntry') ? undefined : 'hidden sm:inline'}>{batchMode ? '退出批量' : '批量操作'}</span></button>
              <button onClick={() => setShowMatchPanel(true)} className="inline-flex items-center gap-1.5 px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg text-xs sm:text-sm font-medium border border-purple-200 text-purple-700 hover:bg-purple-50 transition-colors"><Sparkles size={14} /><span className="hidden sm:inline">智能匹配</span></button>
              <button className="flex items-center gap-1.5 bg-primary text-primary-foreground px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg text-xs sm:text-sm font-medium hover:bg-primary/90 transition-colors" onClick={() => setShowCreateDialog(true)}><Plus className="w-4 h-4" /> <span className="hidden sm:inline">新建任务</span></button>
            </div>
          </div>
          )}

      {saveTemplateRoots && <SaveAsTemplateModal roots={saveTemplateRoots} onClose={() => setSaveTemplateRoots(null)} />}
          {batchOps.toolbarVisible && (
            <div className="sticky top-0 z-20 -mx-1 px-1 bg-background py-1" data-testid="batch-toolbar-wrap">
            <BatchToolbar
              kind="task" selected={batchOps.selected} onSaveAsTemplate={isFeatureOn('itemTpl') ? () => setSaveTemplateRoots(batchOps.selected.map(x => ({ kind: 'task', id: x.id }))) : undefined} slice={state} members={activeMembers}
              canEdit={can('tasks_edit')} canDelete={can('tasks_delete')}
              undo={batchOps.undo} notice={batchOps.notice} progress={batchOps.progress} hintWhenEmpty={batchMode}
              onRun={batchOps.run} onUndo={batchOps.undoLast} onClear={batchOps.clearSelection} onNotice={batchOps.showNotice}
            />
            </div>
          )}

          {!mobileFocus && (<>
          <div className={cn('flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1 transition-opacity', viewPending && 'opacity-50')}>
            {viewRegistry.getAll(TASKS_VIEW_NS).filter(v => !isMobile || MOBILE_SUPPORTED_VIEWS.includes(v.id as ViewMode)).map(v => {
              const Icon = v.icon;
              return <button key={v.id} className={cn('px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap flex-shrink-0 flex items-center gap-1.5', (mobileViewFallback ? 'list' : viewMode) === v.id ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-muted/80 text-muted-foreground')} onClick={() => startViewTransition(() => chooseViewMode(v.id as ViewMode))}>{Icon && <Icon size={14} />}{v.label}</button>;
            })}
          </div>
          {/* 手机端四象限和清单视图的范围：今天 / 近 7 天 / 全部，选过的会记住 */}
          {applyQuadRange && (
            <div className="flex items-center gap-1.5 mt-2" role="group" aria-label="显示范围" data-testid="quad-range">
              <span className="text-xs text-muted-foreground">范围</span>
              {QUAD_RANGES.map(r => (
                <button
                  type="button"
                  key={r.key}
                  data-testid={`quad-range-${r.key}`}
                  aria-pressed={quadRange === r.key}
                  onClick={() => { saveQuadRange(r.key); setQuadRangeState(r.key); }}
                  className={cn('px-3 py-1.5 rounded-lg text-xs font-medium min-h-[44px] border transition-colors cursor-pointer', quadRange === r.key ? 'bg-primary text-primary-foreground border-primary' : 'bg-card border-border text-muted-foreground hover:bg-muted')}
                >{r.label}</button>
              ))}
            </div>
          )}

          <div className="bg-card rounded-xl border border-border p-2.5 md:p-3 flex items-center gap-2 flex-wrap">
            <Filter size={14} className="text-muted-foreground flex-shrink-0" />
             <div className="relative flex-1 min-w-[160px] max-w-[260px]"><Search className={cn('absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4', isSearchStale ? 'text-primary animate-pulse' : 'text-muted-foreground')} /><input data-search-input type="text" className="w-full pl-8 pr-3 py-1.5 text-sm border border-input rounded-lg bg-muted/30 focus:outline-none focus:ring-1 focus:ring-ring" placeholder="搜索任务..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />{isSearchStale && <span className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3 h-3 border-2 border-primary border-t-transparent rounded-full animate-spin" />}</div>
            <MultiSelectFilter label="状态" options={[{value:'todo',label:'待处理'},{value:'in_progress',label:'进行中'},{value:'done',label:'已完成'},{value:'blocked',label:'已阻塞'},{value:'cancelled',label:'已取消'}]} selected={selectedStatuses} onToggle={toggleStatus} onClear={() => setSelectedStatuses(new Set())} />
            <MultiSelectFilter label="紧急程度" options={[{value:'urgent',label:'紧急'},{value:'high',label:'高'},{value:'medium',label:'中'},{value:'low',label:'低'}]} selected={selectedPriorities} onToggle={togglePriority} onClear={() => setSelectedPriorities(new Set())} />
            <MultiSelectFilter label="重要程度" options={[{value:'S',label:'S级'},{value:'A',label:'A级'},{value:'B',label:'B级'},{value:'C',label:'C级'}]} selected={selectedLevels} onToggle={toggleLevel} onClear={() => setSelectedLevels(new Set())} />
            <MultiSelectFilter label="分类" options={allCategories.map(c => ({value: c, label: c}))} selected={selectedCategories} onToggle={toggleCategory} onClear={() => setSelectedCategories(new Set())} />
            <MultiSelectFilter label="标签" options={allTags.map(t => ({value: t, label: t}))} selected={selectedTags} onToggle={toggleTag} onClear={() => setSelectedTags(new Set())} />
            <div className="relative" ref={personPickerRef}>
              <button className="text-xs px-2 py-1 rounded-md bg-muted/50 text-muted-foreground hover:text-foreground border border-border flex items-center gap-1" onClick={() => setShowPersonPicker(!showPersonPicker)}>人员筛选 ({selectedPersons.size || '全部'}) <ChevronDown size={12} /></button>
              {showPersonPicker && (
                <div className="absolute z-20 bg-card border rounded-lg shadow-lg p-2 max-h-48 overflow-y-auto min-w-[160px]">
                  <label className="flex items-center gap-2 py-0.5 cursor-pointer text-xs"><input type="checkbox" checked={selectedPersons.size === 0} onChange={() => setSelectedPersons(new Set())} />全部人员</label>
                  {activeMembers.map(m => <label key={m.id} className="flex items-center gap-2 py-0.5 cursor-pointer text-xs"><input type="checkbox" checked={selectedPersons.has(m.id)} onChange={() => togglePerson(m.id)} />{m.name}</label>)}
                </div>
              )}
            </div>
            <select className="border border-border rounded-lg px-2 py-1 text-xs bg-card focus:outline-none focus:ring-1 focus:ring-primary/20" value={timeFilter} onChange={e => { setTimeFilter(e.target.value); if (e.target.value === 'custom') setShowCustomDate(true); else setShowCustomDate(false); }}>{TIME_OPTIONS.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
            {showCustomDate && <input type="date" className="border border-border rounded-lg px-2 py-1 text-xs bg-card" value={customDateFrom} onChange={e => setCustomDateFrom(e.target.value)} />}
            {showCustomDate && <input type="date" className="border border-border rounded-lg px-2 py-1 text-xs bg-card" value={customDateTo} onChange={e => setCustomDateTo(e.target.value)} />}
            {viewMode === 'list' && <button className={cn('text-xs px-2 py-1 rounded-md bg-muted/50 text-muted-foreground hover:text-foreground border border-border flex items-center gap-1', groupByDate && 'bg-primary/10 text-primary border-primary')} onClick={() => setGroupByDate(!groupByDate)}><Calendar className="w-3 h-3" />按日期</button>}
            {activeFilterCount > 0 && <button className="text-xs text-muted-foreground hover:text-foreground underline flex items-center gap-1" onClick={clearFilters}><X size={12} />清除 ({activeFilterCount})</button>}
            <span className="text-xs text-muted-foreground ml-auto">{filteredTasks.length} 条</span>
          </div>
          </>)}

          {!mobileFocus && mobileViewFallback && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground bg-muted/40 border border-border rounded-lg px-3 py-2">
              <MonitorSmartphone size={13} className="shrink-0" />
              <span>「{viewRegistry.get(viewMode, TASKS_VIEW_NS)?.label}」视图为桌面优化，移动端临时以清单呈现（桌面偏好已保留）</span>
            </div>
          )}

          {(() => {
            // 移动端降级：非看板/清单视图临时以清单渲染
            const effectiveMode: ViewMode = mobileViewFallback ? 'list' : viewMode;
            const viewDef = viewRegistry.get(effectiveMode, TASKS_VIEW_NS);
            if (!viewDef) return null;
            const ViewComponent = viewDef.component;
            const commonProps: Record<string, any> = {
              filteredTasks,
              sortedTasks,
              timelineBuckets,
              listGroups,
              groupByDate,
              topTasks,
              childMap,
              expandedTask,
              commentCounts,
              batchProps,
              tags,
              setDetailItem,
              getName,
              getAvatar,
              dispatch,
              setExpandedTask,
              sortField,
              sortDir,
              handleSort,
              getTaskTitle,
              getProjectTitle: (id: string | null) => getProjectTitleFn(id || undefined),
              getMemberName: getName,
              getQuadrantForPriority,
              handleDropToQuadrant,
              // 四象限的新样式、手机端的按住拖动和象限里的加号（两个分项开关打开且在手机上时）
              quadNewStyle: qHomeOn,
              quadGestures: qHomeOn && gestOn && isMobile,
              quadShowAdd: qHomeOn && gestOn && isMobile,
              quadCanEdit: can('tasks_edit'),
              quadCanDelete: can('tasks_delete'),
              todayISO: getTodayStr(),
              onAddToQuadrant: (priority: Task['priority']) => { setQuadPreset({ priority }); setShowCreateDialog(true); },
              onOpenDetail: (task: Task) => setDetailItem({ type: 'task', id: task.id }),
            };
            return (
              <Suspense fallback={null}>
                <ViewComponent {...commonProps} />
              </Suspense>
            );
          })()}
        </div>
      </div>


      {showCreateDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50" onClick={closeCreateDialog} />
          <div className="relative bg-card rounded-xl shadow-xl border border-border w-full max-w-lg animate-slide-up max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="px-5 md:px-6 py-4 border-b border-border flex items-center justify-between flex-shrink-0"><h3 className="font-semibold">新建任务</h3><button className="p-1 rounded hover:bg-accent cursor-pointer" onClick={closeCreateDialog}><X size={16} /></button></div>
            <div className="px-5 md:px-6 py-4 space-y-4 overflow-y-auto flex-1">
              {!fromTemplate ? (
                <div className="space-y-4">
                  <div><label className="text-sm font-medium mb-1.5 block">任务名称 *</label><input type="text" id="new-task-title" className="w-full text-sm border border-input rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-ring" placeholder="输入任务名称" /></div>
                  <div><label className="text-sm font-medium mb-1.5 block">描述</label><textarea id="new-task-desc" className="w-full text-sm border border-input rounded-lg px-3 py-2 min-h-[80px] resize-none focus:outline-none focus:ring-1 focus:ring-ring" placeholder="输入任务描述" /></div>
                  <div className="grid grid-cols-3 gap-3">
                    <div><label className="text-sm font-medium mb-1.5 block">紧急程度</label><select id="new-task-priority" className="w-full text-sm border border-input rounded-lg px-3 py-2 bg-card"><option value="urgent">紧急 (S)</option><option value="high">高 (A)</option><option value="medium" selected>中 (B)</option><option value="low">低 (C)</option></select></div>
                    <div><label className="text-sm font-medium mb-1.5 block">开始日期</label><input type="date" id="new-task-start" className="w-full text-sm border border-input rounded-lg px-3 py-2" /></div>
                    <div><label className="text-sm font-medium mb-1.5 block">截止日期</label><input type="date" id="new-task-due" className="w-full text-sm border border-input rounded-lg px-3 py-2" /></div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className="text-sm font-medium mb-1.5 block">关联目标</label><select id="new-task-goal" className="w-full text-sm border border-input rounded-lg px-3 py-2 bg-card"><option value="">无</option>{state.goals.filter(g => g.status === 'in_progress').map(g => <option key={g.id} value={g.id}>{g.title}</option>)}</select></div>
                    <div><label className="text-sm font-medium mb-1.5 block">所属项目</label><select id="new-task-project" className="w-full text-sm border border-input rounded-lg px-3 py-2 bg-card"><option value="">无</option>{state.projects.filter(p => p.status === 'in_progress').map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</select></div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className="text-sm font-medium mb-1.5 block">主导人</label><select id="new-task-leader" className="w-full text-sm border border-input rounded-lg px-3 py-2 bg-card"><option value="">未指定</option>{activeMembers.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
                    <div><label className="text-sm font-medium mb-1.5 block">父任务</label><select id="new-task-parent" className="w-full text-sm border border-input rounded-lg px-3 py-2 bg-card"><option value="">无</option>{state.tasks.filter(t => t.status !== 'done' && t.status !== 'cancelled').map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select></div>
                  </div>
                  <div><label className="text-sm font-medium mb-1.5 block">分类</label><select id="new-task-category" className="w-full text-sm border border-input rounded-lg px-3 py-2 bg-card"><option value="">未分类</option>{allCategories.map(c => <option key={c} value={c}>{c}</option>)}</select></div>
                  <div><label className="text-sm font-medium mb-1.5 block">标签</label><div className="flex flex-wrap gap-1.5">{tags.map(t => <button key={t.id || t.name} data-new-task-tag={t.name} type="button" className={cn('text-xs px-2.5 py-1 rounded-full border transition-colors cursor-pointer', newTags.has(t.name) ? 'bg-primary/10 border-primary text-primary' : 'bg-card border-border hover:border-primary/50')} onClick={() => setNewTags(prev => { const n = new Set(prev); n.has(t.name) ? n.delete(t.name) : n.add(t.name); return n; })}>{t.name}</button>)}</div></div>
                  {activeMembers.length > 0 && <div><label className="text-sm font-medium mb-1.5 block">协作者</label><div className="flex flex-wrap gap-1.5">{activeMembers.map(m => { const sel = newSupporters.has(m.id); return <button key={m.id} type="button" className={cn('text-xs px-2.5 py-1 rounded-full border transition-colors cursor-pointer flex items-center gap-1', sel ? 'bg-primary/10 border-primary text-primary' : 'bg-card border-border hover:border-primary/50')} onClick={() => setNewSupporters(prev => { const n = new Set(prev); n.has(m.id) ? n.delete(m.id) : n.add(m.id); return n; })}><span className="w-4 h-4 rounded-full bg-gray-200 flex items-center justify-center text-[8px]">{m.name[0]}</span>{m.name}</button>; })}</div></div>}
                  <button className="w-full bg-primary text-primary-foreground py-2.5 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors" onClick={doCreateTask}>创建任务</button>
                  {(taskTemplates.length > 0 || bundle.bundles.length > 0) && <button className="w-full border border-border text-muted-foreground py-2.5 rounded-lg text-sm font-medium hover:bg-accent transition-colors flex items-center justify-center gap-1.5" onClick={() => setFromTemplate(true)}><Copy className="w-4 h-4" />从模板创建</button>}
                </div>
              ) : (
                <div className="space-y-4">
                  <button className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground" onClick={() => { setFromTemplate(false); setSelectedTemplate(''); }}><ChevronRight className="w-4 h-4 rotate-180" />返回手动创建</button>
                  {bundle.bundles.length > 0 && (
                    <div data-testid="bundle-list">
                      <div className="text-sm font-medium mb-1.5">整组模板（一次创建一组任务，或目标、项目和任务）</div>
                      <div className="space-y-2">
                        {bundle.bundles.map(tpl => <button key={`bundle-${tpl.id}`} type="button" className="w-full text-left border rounded-lg p-4 cursor-pointer transition-colors hover:bg-accent/50" onClick={() => bundle.pick(tpl)} data-testid="bundle-template-item"><h4 className="font-medium text-sm mb-1">{tpl.title}</h4><p className="text-xs text-muted-foreground">{bundleSummary(tpl)}</p></button>)}
                        <button type="button" className="text-xs text-primary px-1 py-2 min-h-[36px] cursor-pointer" onClick={() => setShowBundleManager(true)} data-testid="bundle-manage">管理模板</button>
                      </div>
                    </div>
                  )}
                  {bundle.modal}
                  {showBundleManager && <BundleManagerModal templates={bundle.all} onClose={() => setShowBundleManager(false)} onCreated={() => closeCreateDialog()} />}
                  {taskTemplates.length === 0 ? <EmptyState title={bundle.bundles.length > 0 ? '没有单条任务模板，可以用上面的整组模板' : '暂无任务模板'} compact /> : (
                    <div className="space-y-2">
                      {taskTemplates.map(tpl => <div key={tpl.id} className={cn('border rounded-lg p-4 cursor-pointer transition-colors hover:bg-accent/50', selectedTemplate === tpl.id && 'ring-2 ring-primary bg-primary/5')} onClick={() => setSelectedTemplate(tpl.id)}><h4 className="font-medium text-sm mb-1">{tpl.title}</h4><p className="text-xs text-muted-foreground line-clamp-2">{tpl.description}</p>{tpl.category && <span className="text-[10px] px-1.5 py-0.5 bg-accent rounded mt-2 inline-block">{tpl.category}</span>}</div>)}
                      <button className="w-full bg-primary text-primary-foreground py-2.5 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors mt-4" disabled={!selectedTemplate} onClick={handleCreateFromTemplate}>使用模板创建</button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {detailItem && <ItemDetailPanel key={detailItem.id} isOpen={true} onClose={() => setDetailItem(null)} itemType={detailItem.type} itemId={detailItem.id} />}
      {showMatchPanel && <AIMatchPanel onClose={() => setShowMatchPanel(false)} />}
    </div>
  );
}
