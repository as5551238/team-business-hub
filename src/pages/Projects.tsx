import { useState, useMemo, useCallback, useRef, useEffect, Suspense, useTransition, useSyncExternalStore } from 'react';
import { useStore } from '@/store/useStore';
import { openPendingDetail } from '@/lib/openDetail';
import { useTags, useViewingMember, usePermissions } from '@/store/hooks';
import { ItemDetailPanel } from '@/components/ItemDetailPanel';
import type { Project, ProjectStatus, TaskPriority, Comment } from '@/types';
import { singleTemplates, bundleSummary } from '@/lib/bundleTemplateStore';
import { useBundleCreate, BundleManagerModal, SaveAsTemplateModal } from '@/components/bundle/BundleEntry';
import type { BundleRef } from '@/lib/bundleTemplate';
import { Plus, FolderKanban, Search, Check, Users, Trash2, X, Filter, ChevronDown, MonitorSmartphone } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { AiActionButton } from '@/components/AiActionButton';
import { AIItemFlow } from '@/components/AIItemFlow';
import { useCollabPresence } from '@/lib/collab';
import { useDraftSave } from '@/hooks/useDraftSave';
import { MultiSelectFilter } from '@/components/MultiSelectFilter';
import { useDeferredSearch } from '@/hooks/useDeferredSearch';
import { cn } from '@/lib/utils';
import ViewModeSwitch from '@/components/ViewModeSwitch';
import { viewRegistry } from '@/lib/viewRegistry';
import '@/pages/projects/projectViewRegistry';
import { PROJECTS_VIEW_NS } from '@/pages/projects/projectViewRegistry';
import { statusOptions, priorityOptions, bpOptions, timeOptions, priorityFromBp } from './projects/constants';
import type { ViewMode, BatchProps } from './projects/constants';
import { useNavLayout } from '@/lib/navLayout';
import { METHODS, getMethod } from '@/lib/methods';
import { applyMethod } from '@/lib/projectMethods';
import { MethodPanelDock } from '@/components/projects/MethodPanel';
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

export default function Projects() {
  const { state, dispatch } = useStore();
  const { can } = usePermissions();
  // 列表批量操作（新）：受开关 batch 控制；开关关闭时，页面与原来完全一致
  useAssistantFeatures();
  const batchOn = isFeatureOn('batch');
  const [showDone, setShowDone] = useShowDonePref('project', batchOn);
  const { tags } = useTags();
  const { isTeamView, viewingMember, setViewingMember, viewingMemberId } = useViewingMember();
  const { onlineUsers } = useCollabPresence(state.currentUser?.id || '', state.currentUser?.name || '');
  const currentUser = state.currentUser;
  const [detailItem, setDetailItem] = useState<{ type: 'project'; id: string } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  // 手机端壳层顶栏的「搜索」：展开工具栏后发来通知，这里把输入焦点放进搜索框（见 MobileShell）
  useEffect(() => {
    const onFocusFilter = () => { const input = searchInputRef.current ?? document.querySelector<HTMLInputElement>('input[data-search-input]'); input?.focus(); };
    window.addEventListener('tbh-focus-filter', onFocusFilter);
    return () => window.removeEventListener('tbh-focus-filter', onFocusFilter);
  }, []);
  useEffect(() => { const h = (e: Event) => { const d = (e as CustomEvent).detail; if (d && d.itemType === 'project') setDetailItem({ type: 'project', id: d.itemId }); }; window.addEventListener('tbh-open-detail', h); openPendingDetail('project', id => setDetailItem({ type: 'project', id })); return () => window.removeEventListener('tbh-open-detail', h); }, []);
  useEffect(() => { const h = (e: Event) => { const d = (e as CustomEvent).detail; if (!d || d.page !== 'projects') return; if (d.statuses) setSelectedStatuses(new Set(d.statuses as string[])); }; window.addEventListener('tbh-nav-filter', h); return () => window.removeEventListener('tbh-nav-filter', h); }, []);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showAIFlow, setShowAIFlow] = useState(false);
  // 优化布局专属：「方法」面板与新建项目时的「做事方法」。现有布局（current）下这些都不渲染，页面与原来完全一致
  const [layout] = useNavLayout();
  const [createMethodId, setCreateMethodId] = useState('');
  // 新建项目时选了做事方法：新项目的 id 由 store 生成，这里先记下创建前有哪些项目，等新项目出现在状态里再为它应用方法
  const pendingMethodRef = useRef<{ methodId: string; knownIds: Set<string>; at: number } | null>(null);
  useEffect(() => {
    const pending = pendingMethodRef.current;
    if (!pending) return;
    // 新项目 = 状态里新出现的项目；超过 5 秒还没出现就放弃，避免误用到之后才出现的项目上
    if (Date.now() - pending.at > 5000) { pendingMethodRef.current = null; return; }
    const created = state.projects.filter(p => !pending.knownIds.has(p.id));
    if (created.length === 0) return;
    pendingMethodRef.current = null;
    applyMethod(created[created.length - 1].id, pending.methodId);
  }, [state.projects]);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  // 默认用清单视图（已确认的默认值）；仍然可以切换到其他视图
  const [viewMode, setViewMode] = useState<ViewMode>(DEFAULT_VIEW_MODE);
  // 移动端视图降级（与任务中心同模式）：全量宽表桌面优化，移动端保留详细/清单
  const isMobile = useSyncExternalStore(
    useCallback(cb => { const mql = window.matchMedia('(max-width: 767px)'); mql.addEventListener('change', cb); return () => mql.removeEventListener('change', cb); }, []),
    () => window.innerWidth < 768,
    () => false,
  );
  const MOBILE_SUPPORTED_VIEWS: ViewMode[] = ['detail', 'list'];
  const mobileViewFallback = isMobile && !MOBILE_SUPPORTED_VIEWS.includes(viewMode);
  const [selectedStatuses, setSelectedStatuses] = useState<Set<string>>(new Set());
  const [selectedPriorities, setSelectedPriorities] = useState<Set<string>>(new Set());
  const [selectedLevels, setSelectedLevels] = useState<Set<string>>(new Set());
  const [selectedCategories, setSelectedCategories] = useState<Set<string>>(new Set());
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [personFilter, setPersonFilter] = useState<string[]>([]);
  const [timeFilter, setTimeFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showPersonPicker, setShowPersonPicker] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  // 通知手机端壳层：批量模式下暂时隐藏悬浮的新建按钮（「手机端快捷操作」打开时）
  useEffect(() => { setBatchModeActive(batchMode && isFeatureOn('mGest')); return () => setBatchModeActive(false); }, [batchMode]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchStatus, setBatchStatus] = useState('');
  const [batchLeader, setBatchLeader] = useState('');
  const [viewPending, startViewTransition] = useTransition();

  // All users default to team view — no auto-switch to personal view

  const toggleExpand = useCallback((id: string) => { setExpandedIds(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; }); }, []);

  const activeMembers = useMemo(() => state.members.filter(m => m.status === 'active'), [state.members]);
  const categories = useMemo(() => { const cats = new Set<string>(); state.projects.forEach(p => { if (p.category) cats.add(p.category); }); return Array.from(cats).sort(); }, [state.projects]);
  const projectTags = useMemo(() => { const tgs = new Set<string>(); state.projects.forEach(p => (p.tags || []).forEach(t => tgs.add(t))); return Array.from(tgs).sort(); }, [state.projects]);

  const todayDate = useMemo(() => new Date(), []); // stable Date reference, recalculated on mount only
  const todayStr = useMemo(() => toLocalDateISO(todayDate), [todayDate]);

  const commentCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    (state.comments || []).forEach((c: Comment) => { if (c.itemType === 'project') counts[c.itemId] = (counts[c.itemId] || 0) + 1; });
    return counts;
  }, [state.comments]);

  const baseFilteredProjects = useMemo(() => {
    let result = state.projects.filter(p => !p.deletedAt);
    if (selectedStatuses.size > 0) result = result.filter(p => selectedStatuses.has(p.status));
    if (selectedPriorities.size > 0) result = result.filter(p => selectedPriorities.has(p.priority));
    if (selectedLevels.size > 0) result = result.filter(p => { const bp = bpOptions.find(o => o.value !== 'all' && priorityFromBp(o.value) === p.priority)?.value; return bp && selectedLevels.has(bp); });
    if (selectedCategories.size > 0) result = result.filter(p => selectedCategories.has(p.category));
    if (selectedTags.size > 0) result = result.filter(p => (p.tags || []).some(t => selectedTags.has(t)));
    if (personFilter.length > 0) result = result.filter(p => personFilter.some(pid => p.leaderId === pid || (p.supporterIds || []).includes(pid)));
    if (timeFilter === 'today') {
      result = result.filter(p => p.startDate <= todayStr && p.endDate >= todayStr);
    } else if (timeFilter === 'this_week') {
      const dow = todayDate.getDay() || 7;
      const ws = toLocalDateISO(new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate() - dow + 1));
      const we = toLocalDateISO(new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate() - dow + 7));
      result = result.filter(p => p.endDate >= ws && p.endDate <= we);
    } else if (timeFilter === 'this_month') {
      const ms = toLocalDateISO(new Date(todayDate.getFullYear(), todayDate.getMonth(), 1));
      const me = toLocalDateISO(new Date(todayDate.getFullYear(), todayDate.getMonth() + 1, 0));
      result = result.filter(p => p.startDate <= me && p.endDate >= ms);
    } else if (timeFilter === 'this_quarter') {
      const qi = Math.floor(todayDate.getMonth() / 3);
      const qs = toLocalDateISO(new Date(todayDate.getFullYear(), qi * 3, 1));
      const qe = toLocalDateISO(new Date(todayDate.getFullYear(), qi * 3 + 3, 0));
      result = result.filter(p => p.startDate <= qe && p.endDate >= qs);
    }
    if (!isTeamView && viewingMember) {
      result = result.filter(p => p.leaderId === viewingMember.id || (p.supporterIds || []).includes(viewingMember.id));
    }
    return result;
  }, [state.projects, selectedStatuses, selectedPriorities, selectedLevels, selectedCategories, selectedTags, personFilter, timeFilter, todayStr, todayDate, isTeamView, viewingMember]);

  // Deferred search: input responds immediately, search results render deferred
  const projectSearchFilterFn = useCallback(
    (p: Project, q: string) => {
      if (!q.trim()) return true;
      const lower = q.trim().toLowerCase();
      return p.title.toLowerCase().includes(lower) || (p.description || '').toLowerCase().includes(lower);
    },
    [],
  );
  const { filteredItems: searchFilteredProjects, isStale: isSearchStale } = useDeferredSearch(
    baseFilteredProjects,
    searchQuery,
    projectSearchFilterFn,
  );
  // 「显示已完成」没有勾选时，不显示已完成的项目；状态筛选里明确选了「已完成」时照常显示。功能开关关闭时原样返回
  const shownProjects = useMemo(
    () => applyShowDoneFilter(searchFilteredProjects, { enabled: batchOn, showDone, doneInStatusFilter: selectedStatuses.has('done'), cancelledInStatusFilter: selectedStatuses.has('cancelled') }),
    [searchFilteredProjects, batchOn, showDone, selectedStatuses],
  );
  const filteredProjects = shownProjects.visible;

  const topProjects = useMemo(() => filteredProjects.filter(p => !p.parentId), [filteredProjects]);
  const activeFilterCount = (selectedStatuses.size > 0 ? 1 : 0) + (selectedPriorities.size > 0 ? 1 : 0) + (selectedLevels.size > 0 ? 1 : 0) + (selectedCategories.size > 0 ? 1 : 0) + (selectedTags.size > 0 ? 1 : 0) + (personFilter.length > 0 ? 1 : 0) + (timeFilter !== 'all' ? 1 : 0) + (searchQuery.trim().length > 0 ? 1 : 0);
  const clearFilters = () => { setSelectedStatuses(new Set()); setSelectedPriorities(new Set()); setSelectedLevels(new Set()); setSelectedCategories(new Set()); setSelectedTags(new Set()); setPersonFilter([]); setTimeFilter('all'); setSearchQuery(''); };

  // 单条模板里不含整组模板；整组模板在同一个区域里单独列出
  const projectTemplates = useMemo(() => singleTemplates(state.templates, 'project'), [state.templates]);
  const bundle = useBundleCreate('project', state.templates, () => setShowCreateDialog(false));
  const [showBundleManager, setShowBundleManager] = useState(false);
  // 批量工具栏里点「存为模板」时记下选中的事项
  const [saveTemplateRoots, setSaveTemplateRoots] = useState<BundleRef[] | null>(null);
  const [useTemplate, setUseTemplate] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [formData, setFormData] = useState({
    title: '', description: '', goalId: '', parentId: '',
    startDate: todayISO(),
    endDate: toLocalDateISO(new Date(Date.now() + 30 * 86400000)),
    leaderId: '', supporterIds: [] as string[], tags: [] as string[], category: '', priority: 'medium' as TaskPriority,
  });

  // 创建对话框草稿自动保存。
  // 恢复草稿只在对话框打开时执行一次：依赖里必须放稳定的函数，不能放每次渲染都会新建的对象，
  // 否则每输入一个字页面重新渲染，就会把上一次保存的草稿填回来，把刚输入的内容冲掉（2026-12-14 反馈的“项目名称无法输入”）
  const projectDraft = useDraftSave('project-create', formData);
  const { loadDraft: loadProjectDraft, saveDraft: saveProjectDraft } = projectDraft;
  useEffect(() => { if (!showCreateDialog) return; const draft = loadProjectDraft(); if (draft) setFormData(f => ({ ...f, ...draft })); }, [showCreateDialog, loadProjectDraft]);
  useEffect(() => { if (showCreateDialog && formData.title) saveProjectDraft(formData); }, [showCreateDialog, formData, saveProjectDraft]);

  // 勾选：点行上的勾选框、批量模式下点击整行、按住 Shift 点击选中一段。功能开关关闭时与原来的勾选一致
  const rowSelection = useRowSelection({ enabled: batchOn, batchMode, selectedIds, setSelectedIds });
  const batchProps = useMemo((): BatchProps => ({ batchMode, selectedIds, onToggleSelect: rowSelection.onToggleSelect, onRowSelect: rowSelection.onRowSelect }), [batchMode, selectedIds, rowSelection.onToggleSelect, rowSelection.onRowSelect]);

  const batchOps = useBatchOps({
    enabled: batchOn, kind: 'project', slice: state, dispatch,
    canEdit: can('projects_edit'), canDelete: can('projects_delete'),
    batchMode, selectedIds, setSelectedIds, visibleItems: filteredProjects,
    ownerId: state.currentUser?.id, teamId: state.currentTeamId,
  });
  // 手机上长按一个项目：进入批量模式并选中这一条（「批量操作入口改进」打开时）
  const longPressRef = useBatchLongPress(id => { setBatchMode(true); setSelectedIds(new Set([id])); }, batchOn && isFeatureOn('batchEntry'));

  const toggleSelectAll = useCallback(() => {
    if (selectedIds.size === filteredProjects.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(filteredProjects.map(p => p.id)));
  }, [selectedIds.size, filteredProjects]);

  const batchDelete = useCallback(() => { if (!can('projects_delete')) return; if (!confirm(`确认删除选中的 ${selectedIds.size} 个项目？`)) return; selectedIds.forEach(id => dispatch({ type: 'DELETE_PROJECT', payload: id })); setSelectedIds(new Set()); setBatchMode(false); }, [selectedIds, dispatch]);
  const batchUpdateStatus = useCallback((status: string) => { if (!can('projects_edit')) return; if (!status) return; selectedIds.forEach(id => dispatch({ type: 'UPDATE_PROJECT', payload: { id, updates: { status: status as ProjectStatus } } })); setSelectedIds(new Set()); setBatchStatus(''); }, [selectedIds, dispatch]);
  const batchAssign = useCallback((leaderId: string) => { if (!can('projects_edit')) return; if (!leaderId) return; selectedIds.forEach(id => dispatch({ type: 'UPDATE_PROJECT', payload: { id, updates: { leaderId } } })); setSelectedIds(new Set()); setBatchLeader(''); }, [selectedIds, dispatch]);

  function handleCreate() {
    if (!formData.title.trim()) return;
    // 优化布局专属：选了做事方法时，创建成功后为新项目应用这个方法（见上方 pendingMethodRef 的处理）
    const method = layout === 'optimized' ? getMethod(createMethodId) : undefined;
    if (method) pendingMethodRef.current = { methodId: method.id, knownIds: new Set(state.projects.map(p => p.id)), at: Date.now() };
    dispatch({ type: 'ADD_PROJECT', payload: { title: formData.title, description: formData.description, goalId: formData.goalId || null, parentId: formData.parentId || null, status: 'todo', priority: formData.priority, startDate: formData.startDate, endDate: formData.endDate, leaderId: formData.leaderId || state.currentUser?.id || '', supporterIds: formData.supporterIds, tags: formData.tags, category: formData.category, taskCount: 0, appType: 'personal', discussionThreadId: null, summary: '', teamId: '__default__', attachments: [], trackingRecords: [], repeatCycle: 'none' } });
    setShowCreateDialog(false);
    projectDraft.clearDraft();
    setFormData({ title: '', description: '', goalId: '', parentId: '', startDate: todayISO(), endDate: toLocalDateISO(new Date(Date.now() + 30 * 86400000)), leaderId: '', supporterIds: [], tags: [], category: '', priority: 'medium' });
    setUseTemplate(false); setSelectedTemplateId('');
    setCreateMethodId('');
  }

  function applyTemplate(tplId: string) {
    const tpl = projectTemplates.find(t => t.id === tplId);
    if (!tpl) return;
    try { const parsed = JSON.parse(tpl.content); setFormData(f => ({ ...f, title: parsed.title || tpl.title, description: parsed.description || tpl.description || '', tags: parsed.tags || [], category: parsed.category || '', priority: parsed.priority || 'medium' })); }
    catch { setFormData(f => ({ ...f, title: tpl.title, description: tpl.description })); }
  }

  function togglePersonFilter(pid: string) { setPersonFilter(prev => prev.includes(pid) ? prev.filter(id => id !== pid) : [...prev, pid]); }
  const emptyMessage = activeFilterCount > 0 ? '没有匹配的项目，试试调整筛选条件' : '暂无项目';
  const emptyAction = activeFilterCount > 0 ? undefined : '新建项目';
  const emptyDesc = activeFilterCount > 0 ? undefined : '创建项目，推进目标落地执行';
  // 手机上筛选行里的按钮、下拉框的可点区域不小于 44 像素；电脑端高度不变
  const touch = 'min-h-[44px] md:min-h-0';
  // 「方法」面板只跟随仍然存在的项目（已删除的不显示）
  const detailProject = detailItem ? state.projects.find(p => p.id === detailItem.id && !p.deletedAt) : undefined;
  const createMethod = layout === 'optimized' ? getMethod(createMethodId) : undefined;

  return (
    <div ref={longPressRef} className="p-4 md:p-6 max-w-7xl mx-auto flex flex-col gap-6 animate-fade-in">
      <div className="page-chrome flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold">项目中心</h2>
          {onlineUsers.length > 1 && <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground ml-2"><Users size={12} /> {onlineUsers.length}人在线</span>}
          <EmptyState title="管理团队项目，推进目标落地执行" compact />
          {batchOn && (
            <BatchListControls
              showDone={showDone} onShowDoneChange={setShowDone} hiddenDone={shownProjects.hiddenDone} hiddenCancelled={shownProjects.hiddenCancelled}
              batchMode={batchMode} itemCount={filteredProjects.length}
              allSelected={batchOps.allSelected} someSelected={batchOps.someSelected} onSelectAll={batchOps.selectAll}
            />
          )}
        </div>
        <div className="flex items-center gap-2">
          {!batchOn && batchMode && selectedIds.size > 0 && (
            <div className="flex items-center gap-2 bg-primary/5 border border-primary/20 rounded-lg px-3 py-1.5 mr-2">
              <span className="text-xs font-medium">已选 {selectedIds.size} 项</span>
               <button className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { if (!can('projects_delete')) return; batchDelete(); }}>
                 <Trash2 size={12} /> 删除
               </button>
              <select value={batchStatus} onChange={e => setBatchStatus(e.target.value)} className="border border-border rounded px-1.5 py-1 text-xs bg-card focus:outline-none">
                <option value="">改状态</option><option value="todo">待办</option><option value="in_progress">进行中</option><option value="done">已完成</option><option value="blocked">已阻塞</option><option value="cancelled">已取消</option>
              </select>
              {batchStatus && <button className="text-xs px-2 py-1 rounded bg-primary text-primary-foreground" onClick={() => { batchUpdateStatus(batchStatus); }}>确认</button>}
              <select value={batchLeader} onChange={e => setBatchLeader(e.target.value)} className="border border-border rounded px-1.5 py-1 text-xs bg-card focus:outline-none">
                <option value="">分配给</option>{activeMembers.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              {batchLeader && <button className="text-xs px-2 py-1 rounded bg-primary text-primary-foreground" onClick={() => { batchAssign(batchLeader); }}>确认</button>}
              <button className="text-xs px-2 py-1 text-muted-foreground hover:text-foreground" onClick={() => setSelectedIds(new Set())}>清空</button>
            </div>
          )}
          <button onClick={() => { setBatchMode(!batchMode); setSelectedIds(new Set()); setBatchStatus(''); setBatchLeader(''); }} className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium border transition-colors ${batchMode ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-muted'}`}><Check size={14} /><span className={isFeatureOn('batchEntry') ? undefined : 'hidden sm:inline'}>{batchMode ? '退出批量' : '批量操作'}</span></button>
          <button onClick={() => setShowCreateDialog(true)} className="inline-flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors"><Plus size={16} /> 新建项目</button>
          <AiActionButton label="AI项目规划" onClick={() => setShowAIFlow(true)} />
        </div>
      </div>

      {saveTemplateRoots && <SaveAsTemplateModal roots={saveTemplateRoots} onClose={() => setSaveTemplateRoots(null)} />}
      {batchOps.toolbarVisible && (
        <div className="sticky top-0 z-20 -mx-1 px-1 bg-background py-1" data-testid="batch-toolbar-wrap">
        <BatchToolbar
          kind="project" selected={batchOps.selected} onSaveAsTemplate={isFeatureOn('itemTpl') ? () => setSaveTemplateRoots(batchOps.selected.map(x => ({ kind: 'project', id: x.id }))) : undefined} slice={state} members={activeMembers}
          canEdit={can('projects_edit')} canDelete={can('projects_delete')}
          undo={batchOps.undo} notice={batchOps.notice} progress={batchOps.progress} hintWhenEmpty={batchMode}
          onRun={batchOps.run} onUndo={batchOps.undoLast} onClear={batchOps.clearSelection} onNotice={batchOps.showNotice}
        />
        </div>
      )}

      {/* 手机上这块内容默认收起，从顶栏的菜单里打开（见 MobileShell）。页面用 gap 排列，收起后上面不留空白 */}
      <div className="page-chrome space-y-3">
        <ViewModeSwitch items={viewRegistry.getAll(PROJECTS_VIEW_NS).filter(v => !isMobile || MOBILE_SUPPORTED_VIEWS.includes(v.id as ViewMode)).map(v => ({ value: v.id, label: v.label, icon: v.icon }))} value={mobileViewFallback ? 'list' : viewMode} onChange={v => startViewTransition(() => setViewMode(v as ViewMode))} />

          <div className={cn('bg-card rounded-xl border p-2.5 md:p-3 flex items-center gap-2 flex-wrap transition-opacity', viewPending && 'opacity-50')}>
          <Filter size={14} className="text-muted-foreground flex-shrink-0" />
          <div className="relative flex-1 min-w-[160px] max-w-[260px]"><Search size={14} className={cn('absolute left-2.5 top-1/2 -translate-y-1/2', isSearchStale ? 'text-primary animate-pulse' : 'text-muted-foreground')} /><input ref={searchInputRef} data-search-input type="text" className="w-full pl-8 pr-3 py-1 text-xs border border-input rounded-lg bg-muted/30 focus:outline-none focus:ring-1 focus:ring-primary/20 min-h-[44px] md:min-h-0" placeholder="搜索项目..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />{isSearchStale && <span className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3 h-3 border-2 border-primary border-t-transparent rounded-full animate-spin" />}</div>
          <MultiSelectFilter label="状态" className={touch} options={statusOptions.filter(o => o.value !== 'all')} selected={selectedStatuses} onToggle={v => setSelectedStatuses(p => { const n = new Set(p); n.has(v) ? n.delete(v) : n.add(v); return n; })} onClear={() => setSelectedStatuses(new Set())} />
          <MultiSelectFilter label="紧急程度" className={touch} options={priorityOptions.filter(o => o.value !== 'all')} selected={selectedPriorities} onToggle={v => setSelectedPriorities(p => { const n = new Set(p); n.has(v) ? n.delete(v) : n.add(v); return n; })} onClear={() => setSelectedPriorities(new Set())} />
          <MultiSelectFilter label="重要程度" className={touch} options={bpOptions.filter(o => o.value !== 'all')} selected={selectedLevels} onToggle={v => setSelectedLevels(p => { const n = new Set(p); n.has(v) ? n.delete(v) : n.add(v); return n; })} onClear={() => setSelectedLevels(new Set())} />
          <MultiSelectFilter label="分类" className={touch} options={categories.map(c => ({value: c, label: c}))} selected={selectedCategories} onToggle={v => setSelectedCategories(p => { const n = new Set(p); n.has(v) ? n.delete(v) : n.add(v); return n; })} onClear={() => setSelectedCategories(new Set())} />
          <MultiSelectFilter label="标签" className={touch} options={projectTags.map(t => ({value: t, label: t}))} selected={selectedTags} onToggle={v => setSelectedTags(p => { const n = new Set(p); n.has(v) ? n.delete(v) : n.add(v); return n; })} onClear={() => setSelectedTags(new Set())} />
          <div className="relative">
            <button className={`text-xs px-2 py-1 rounded-md bg-muted/50 ${touch} text-muted-foreground hover:text-foreground border border-border flex items-center gap-1`} onClick={() => setShowPersonPicker(!showPersonPicker)}>人员筛选 ({personFilter.length || '全部'}) <ChevronDown size={12} /></button>
            {showPersonPicker && (
              <div className="absolute z-20 bg-card border rounded-lg shadow-lg p-2 max-h-48 overflow-y-auto min-w-[160px]">
                <label className="flex items-center gap-2 py-0.5 cursor-pointer text-xs"><input type="checkbox" checked={personFilter.length === 0} onChange={() => setPersonFilter([])} />全部人员</label>
                {activeMembers.map(m => <label key={m.id} className="flex items-center gap-2 py-0.5 cursor-pointer text-xs"><input type="checkbox" checked={personFilter.includes(m.id)} onChange={() => togglePersonFilter(m.id)} />{m.name}</label>)}
              </div>
            )}
          </div>
          <select className={`border border-border rounded-lg px-2 py-1 text-xs bg-card focus:outline-none focus:ring-1 focus:ring-primary/20 ${touch}`} value={timeFilter} onChange={e => setTimeFilter(e.target.value)}>{timeOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          {activeFilterCount > 0 && <button className={`text-xs text-muted-foreground hover:text-foreground underline flex items-center gap-1 ${touch}`} onClick={clearFilters}><X size={12} />清除 ({activeFilterCount})</button>}
          <span className="text-xs text-muted-foreground ml-auto">{filteredProjects.length} 条</span>
        </div>
      </div>

      {mobileViewFallback && (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground bg-muted/40 border border-border rounded-lg px-3 py-2">
          <MonitorSmartphone size={13} className="shrink-0" />
          <span>「{viewRegistry.get(viewMode, PROJECTS_VIEW_NS)?.label}」视图为桌面优化，移动端临时以清单呈现（桌面偏好已保留）</span>
        </div>
      )}

      {(() => {
        const effectiveMode: ViewMode = mobileViewFallback ? 'list' : viewMode;
        const viewDef = viewRegistry.get(effectiveMode, PROJECTS_VIEW_NS);
        if (!viewDef) return null;
        const ViewComponent = viewDef.component;
        const viewProps: Record<string, any> = {
          projects: filteredProjects,
          members: state.members,
          setDetailItem,
          commentCounts,
          batchProps,
          tags,
          topProjects,
          filteredProjects,
          expandedIds,
          toggleExpand,
          depth: 0,
        };
        const emptyContent = filteredProjects.length === 0 ? (
          <div className="bg-card rounded-xl border border-border"><EmptyState icon={FolderKanban} title={emptyMessage} description={emptyDesc} actionLabel={emptyAction} onAction={emptyAction ? () => setShowCreateDialog(true) : undefined} /></div>
        ) : null;
        return (
          <>
            {filteredProjects.length > 0 ? (
              <Suspense fallback={null}>
                <ViewComponent {...viewProps} />
              </Suspense>
            ) : emptyContent}
          </>
        );
      })()}


      {showCreateDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/50" onClick={() => setShowCreateDialog(false)} />
          <div className="relative bg-card rounded-xl shadow-xl border border-border w-full max-w-lg animate-slide-up">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between">
              <h3 className="font-semibold">新建项目</h3>
              <button className="p-1 rounded hover:bg-muted" onClick={() => setShowCreateDialog(false)}><X size={16} /></button>
            </div>
            <div className="px-6 py-4 space-y-4 max-h-[70vh] overflow-y-auto">
              <div><label className="block text-sm font-medium mb-1">项目名称 *</label><input className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary" placeholder="例：Q2产品迭代" value={formData.title} onChange={e => setFormData(f => ({ ...f, title: e.target.value }))} /></div>
              {(projectTemplates.length > 0 || bundle.bundles.length > 0) && <div className="flex items-center gap-2"><button className={`text-sm px-3 py-1.5 rounded-lg border transition-colors ${useTemplate ? 'bg-primary/10 border-primary/40 text-primary' : 'border-border hover:bg-muted'}`} onClick={() => setUseTemplate(!useTemplate)}>从模板创建</button></div>}
              {useTemplate && projectTemplates.length > 0 && (
                <div>
                  <label className="block text-sm font-medium mb-1">选择模板</label>
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {projectTemplates.map(tpl => <button key={tpl.id} className={`w-full text-left px-3 py-2 rounded-lg border text-sm transition-colors ${selectedTemplateId === tpl.id ? 'bg-primary/10 border-primary/40' : 'border-border hover:bg-muted'}`} onClick={() => { setSelectedTemplateId(tpl.id); applyTemplate(tpl.id); }}><div className="font-medium">{tpl.title}</div>{tpl.description && <div className="text-xs text-muted-foreground mt-0.5 truncate">{tpl.description}</div>}</button>)}
                  </div>
                </div>
              )}
              {useTemplate && bundle.bundles.length > 0 && (
                <div data-testid="bundle-list">
                  <label className="block text-sm font-medium mb-1">整组模板（一次创建目标、项目和任务）</label>
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {bundle.bundles.map(tpl => <button key={`bundle-${tpl.id}`} type="button" className="w-full text-left px-3 py-2 rounded-lg border border-border text-sm hover:bg-muted transition-colors cursor-pointer" onClick={() => bundle.pick(tpl)} data-testid="bundle-template-item"><div className="font-medium">{tpl.title}</div><div className="text-xs text-muted-foreground">{bundleSummary(tpl)}</div></button>)}
                    <button type="button" className="text-xs text-primary px-1 py-2 min-h-[36px] cursor-pointer" onClick={() => setShowBundleManager(true)} data-testid="bundle-manage">管理模板</button>
                  </div>
                </div>
              )}
              {bundle.modal}
              {showBundleManager && <BundleManagerModal templates={bundle.all} onClose={() => setShowBundleManager(false)} onCreated={() => setShowCreateDialog(false)} />}
              <div><label className="block text-sm font-medium mb-1">描述</label><textarea className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary resize-none" rows={2} placeholder="项目描述..." value={formData.description} onChange={e => setFormData(f => ({ ...f, description: e.target.value }))} /></div>
              {/* 优化布局专属：新建项目时可以选一种做事方法。现有布局下不显示 */}
              {layout === 'optimized' && (
                <div>
                  <label htmlFor="project-create-method" className="block text-sm font-medium mb-1">做事方法（可选）</label>
                  <select id="project-create-method" className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={createMethodId} onChange={e => setCreateMethodId(e.target.value)}>
                    <option value="">不使用方法</option>
                    {METHODS.map(method => <option key={method.id} value={method.id}>{method.name}</option>)}
                  </select>
                  {createMethod && <div className="mt-1.5 text-xs text-muted-foreground">适用场景：{createMethod.when} · 约需 {createMethod.about}</div>}
                </div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <div><label className="block text-sm font-medium mb-1">紧急程度</label><select className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={formData.priority} onChange={e => setFormData(f => ({ ...f, priority: e.target.value as TaskPriority }))}><option value="urgent">紧急 (S)</option><option value="high">高 (A)</option><option value="medium">中 (B)</option><option value="low">低 (C)</option></select></div>
                <div><label className="block text-sm font-medium mb-1">开始日期</label><input type="date" className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={formData.startDate} onChange={e => setFormData(f => ({ ...f, startDate: e.target.value }))} /></div>
                <div><label className="block text-sm font-medium mb-1">截止日期</label><input type="date" className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={formData.endDate} onChange={e => setFormData(f => ({ ...f, endDate: e.target.value }))} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="block text-sm font-medium mb-1">关联目标</label><select className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={formData.goalId} onChange={e => setFormData(f => ({ ...f, goalId: e.target.value }))}><option value="">无</option>{state.goals.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}</select></div>
                <div><label className="block text-sm font-medium mb-1">父项目</label><select className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={formData.parentId} onChange={e => setFormData(f => ({ ...f, parentId: e.target.value }))}><option value="">无（顶级项目）</option>{state.projects.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</select></div>
              </div>
              <div><label className="block text-sm font-medium mb-1">主导人</label><select className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={formData.leaderId} onChange={e => setFormData(f => ({ ...f, leaderId: e.target.value }))}><option value="">未指定</option>{activeMembers.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
              <div><label className="block text-sm font-medium mb-1">分类</label><select className="w-full border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" value={formData.category} onChange={e => setFormData(f => ({ ...f, category: e.target.value }))}><option value="">未分类</option>{categories.map(c => <option key={c} value={c}>{c}</option>)}</select></div>
              <div>
                <label className="block text-sm font-medium mb-1">标签</label>
                <div className="flex flex-wrap gap-1.5">{tags.map(t => <button key={t.id} type="button" className={`px-2 py-0.5 rounded text-xs transition-opacity ${formData.tags.includes(t.name) ? 'opacity-100 ring-1 ring-primary' : 'opacity-60'}`} style={{ backgroundColor: t.color + '22', color: t.color }} onClick={() => setFormData(f => ({ ...f, tags: f.tags.includes(t.name) ? f.tags.filter(x => x !== t.name) : [...f.tags, t.name] }))}>{t.name}</button>)}</div>
              </div>
            </div>
            <div className="px-6 py-4 border-t border-border flex justify-end gap-3">
              <button className="px-4 py-2 rounded-lg text-sm font-medium hover:bg-muted transition-colors" onClick={() => setShowCreateDialog(false)}>关闭</button>
              <button className="px-4 py-2 rounded-lg text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors" onClick={handleCreate}>创建项目</button>
            </div>
          </div>
        </div>
      )}

      {detailItem && <ItemDetailPanel key={detailItem.id} isOpen={!!detailItem} onClose={() => setDetailItem(null)} itemType={detailItem.type} itemId={detailItem.id} />}

      {/* 优化布局专属：项目详情打开时，在详情抽屉左侧显示「方法」面板。现有布局下不渲染 */}
      {layout === 'optimized' && detailProject && <MethodPanelDock key={detailProject.id} projectId={detailProject.id} />}

      {showAIFlow && <AIItemFlow onClose={() => setShowAIFlow(false)} />}
    </div>
  );
}
