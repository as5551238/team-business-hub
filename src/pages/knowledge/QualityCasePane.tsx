/**
 * 质量问题库 · 主面板（知识库的第三个子模块）
 *
 * 每位员工在这里按 8D 的逻辑记录自己处理的质量问题。
 * 首页是本人的状态总览、快速录入和记录列表；另有新建 / 编辑、详情、汇总与导出、图表分析、分享。
 * 记录只有本人和管理员可见，管理员另外可以看到团队汇总。
 * 这个面板只在功能开关 qcase 打开时显示（判断在 Knowledge.tsx）。
 */
import { Suspense, useMemo, useState } from 'react';
import { AlertTriangle, BarChart3, ChevronDown, ChevronRight, Download, Plus, Search, Share2, X } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { notify } from '@/lib/assistant/feedback';
import {
  buildQualityCaseNote, buildQualityCaseNoteUpdates, canEditQualityCase, countQualityCaseStatuses, distinctQualityCaseValues,
  emptyQualityCase, listQualityCases, nextQualityCaseNo, qualityCaseCustomFieldNames, qualityCaseNumbers, qualityCaseStatus, qualityCaseTitle, qualityCaseToday,
  quickQualityCase, summarizeQualityCaseTeam, validateQualityCase,
  QUALITY_CASE_STATUSES, QUALITY_CASE_STATUS_LABELS,
  type QualityCase, type QualityCaseData, type QualityCaseStatus, type UnreadableQualityCase,
} from '@/lib/qualityCase';
import { downloadQualityCaseCsv } from '@/lib/qualityCaseExport';
import { cn } from '@/lib/utils';
import QualityCaseDetail from './QualityCaseDetail';
import QualityCaseForm from './QualityCaseForm';
import QualityCaseShare from './QualityCaseShare';
import QualityCaseSummary from './QualityCaseSummary';
import ResponsiveTable from './QualityCaseTable';
import { QualityStatusBadge, QualityStatusCounts } from './QualityCaseUi';
import { QC_BUTTON_DANGER, QC_BUTTON_PRIMARY, QC_BUTTON_SECONDARY, QC_CARD, QC_INPUT } from './qualityCaseStyles';
import { lazyLoad } from '@/lib/lazyLoad';
import { KnowledgeFab, PhoneTools } from './mobileSlimUi';
import { useFocusSearchOnRequest, useKnowledgePhone } from './mobileSlim';

/** 图表用到图表库，打开「图表分析」时才加载 */
const QualityCaseCharts = lazyLoad(() => import('./QualityCaseCharts'));

type View = 'list' | 'form' | 'detail' | 'summary' | 'charts' | 'share';

const EMPTY_QUICK = { defect: '', line: '', description: '' };

export default function QualityCasePane() {
  const { state, dispatch } = useStore();
  const currentUser = state.currentUser;
  const isAdmin = currentUser?.role === 'admin';
  const today = qualityCaseToday();

  const [view, setView] = useState<View>('list');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [formTarget, setFormTarget] = useState<{ id: string | null; data: QualityCaseData } | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | QualityCaseStatus>('all');
  const [keyword, setKeyword] = useState('');
  const [ownerFilter, setOwnerFilter] = useState<string>('all');
  const [scope, setScope] = useState<'all' | 'mine'>('all');
  const [quick, setQuick] = useState(EMPTY_QUICK);
  const [quickError, setQuickError] = useState<string | null>(null);
  // 快速录入默认收起：手机上主屏只留一个主要操作（右下角的「新建记录」，2026-12-19 减负），点标题展开
  const [quickOpen, setQuickOpen] = useState(false);
  const isPhone = useKnowledgePhone();
  useFocusSearchOnRequest(isPhone);

  const notes = state.notes;
  // 当前用户能看到的记录：本人的记录；管理员还能看到团队成员的记录
  const { cases: visible, unreadable } = useMemo(() => listQualityCases(notes, currentUser), [notes, currentUser]);
  const mine = useMemo(() => visible.filter(c => c.ownerId === currentUser?.id), [visible, currentUser?.id]);

  const scoped = useMemo(() => {
    if (ownerFilter === 'mine') return mine;
    if (ownerFilter !== 'all') return visible.filter(c => c.ownerId === ownerFilter);
    return isAdmin ? visible : mine;
  }, [visible, mine, ownerFilter, isAdmin]);

  const shown = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    const byKeyword = q
      ? scoped.filter(c => [c.data.no, c.data.defect, c.data.description, c.data.line, c.data.supplier].some(v => (v || '').toLowerCase().includes(q)))
      : scoped;
    return statusFilter === 'all' ? byKeyword : byKeyword.filter(c => qualityCaseStatus(c.data, today) === statusFilter);
  }, [scoped, keyword, statusFilter, today]);

  const scopedUnreadable = useMemo(() => {
    if (ownerFilter === 'mine') return unreadable.filter(u => u.ownerId === currentUser?.id);
    if (ownerFilter !== 'all') return unreadable.filter(u => u.ownerId === ownerFilter);
    return unreadable;
  }, [unreadable, ownerFilter, currentUser?.id]);

  const suggestionBase = isAdmin ? visible : mine;
  const suggestions = useMemo(() => ({
    lines: distinctQualityCaseValues(suggestionBase, 'line').slice(0, 30),
    suppliers: distinctQualityCaseValues(suggestionBase, 'supplier').slice(0, 30),
    customFieldNames: qualityCaseCustomFieldNames(mine).slice(0, 12),
  }), [suggestionBase, mine]);

  const teamRows = useMemo(() => (isAdmin ? summarizeQualityCaseTeam(visible, state.members, today) : []), [isAdmin, visible, state.members, today]);
  const myCounts = useMemo(() => countQualityCaseStatuses(mine, today), [mine, today]);

  const memberName = (id: string) => state.members.find(m => m.id === id)?.name || '未知成员';
  const selected = selectedId ? visible.find(c => c.id === selectedId) ?? null : null;
  const selectedIndex = shown.findIndex(c => c.id === selectedId);
  const scopeCases = scope === 'mine' ? mine : visible;
  const scopeLabel = isAdmin && scope === 'all' ? '全部可见的记录（本人和团队成员）' : '本人的记录';

  /* ==================== 操作 ==================== */

  function handleSave(data: QualityCaseData) {
    if (!currentUser) return;
    if (formTarget?.id) {
      const note = notes.find(n => n.id === formTarget.id);
      dispatch({ type: 'UPDATE_NOTE', payload: { id: formTarget.id, updates: buildQualityCaseNoteUpdates(data, note?.tags, currentUser.id) } });
      setSelectedId(formTarget.id);
      setView('detail');
    } else {
      const no = nextQualityCaseNo(qualityCaseNumbers(notes, currentUser.id), today);
      dispatch({ type: 'ADD_NOTE', payload: buildQualityCaseNote({ ...data, no }, currentUser.id) });
      setSelectedId(null);
      setView('list');
    }
    setFormTarget(null);
    notify('已保存到质量问题库');
  }

  function openCreate() {
    setFormTarget({ id: null, data: emptyQualityCase(today) });
    setView('form');
  }

  function openEdit(c: QualityCase) {
    if (!canEditQualityCase(currentUser, c.ownerId)) return;
    setFormTarget({ id: c.id, data: c.data });
    setView('form');
  }

  /** 无法读取的记录：由本人重新填写，保存时覆盖原来的内容 */
  function refill(u: UnreadableQualityCase) {
    setFormTarget({ id: u.id, data: emptyQualityCase(today) });
    setView('form');
  }

  function handleDelete(c: QualityCase) {
    if (!canEditQualityCase(currentUser, c.ownerId)) return;
    if (!window.confirm(`确定删除「${qualityCaseTitle(c.data)}」吗？`)) return;
    dispatch({ type: 'DELETE_NOTE', payload: c.id });
    setSelectedId(null);
    setView('list');
  }

  function handleDeleteUnreadable(u: UnreadableQualityCase) {
    if (!canEditQualityCase(currentUser, u.ownerId)) return;
    if (!window.confirm('确定删除这条无法读取的记录吗？')) return;
    dispatch({ type: 'DELETE_NOTE', payload: u.id });
  }

  function handleFillTrack(id: string, index: number, result: string) {
    const c = visible.find(x => x.id === id);
    if (!c || !currentUser || !canEditQualityCase(currentUser, c.ownerId)) return;
    const trackPoints = c.data.trackPoints.map((p, i) => (i === index ? { ...p, result } : p));
    const note = notes.find(n => n.id === id);
    dispatch({ type: 'UPDATE_NOTE', payload: { id, updates: buildQualityCaseNoteUpdates({ ...c.data, trackPoints }, note?.tags, currentUser.id) } });
    notify('已记录跟踪结果');
  }

  function handleQuickSave() {
    if (!currentUser) return;
    const data = quickQualityCase(quick, today);
    const missing = validateQualityCase(data);
    if (missing.length > 0) { setQuickError(`请填写${missing.join('、')}`); return; }
    const no = nextQualityCaseNo(qualityCaseNumbers(notes, currentUser.id), today);
    dispatch({ type: 'ADD_NOTE', payload: buildQualityCaseNote({ ...data, no }, currentUser.id) });
    setQuick(EMPTY_QUICK);
    setQuickError(null);
    setStatusFilter('all');
    setKeyword('');
    setOwnerFilter('all');
    notify('已保存到质量问题库，可以点开这条记录继续补充');
  }

  function exportCases(list: ReadonlyArray<QualityCase>) {
    return downloadQualityCaseCsv(list, { members: state.members, today });
  }

  function openDetail(id: string) { setSelectedId(id); setView('detail'); }

  /* ==================== 渲染 ==================== */

  if (!currentUser) {
    return <div className="p-6 text-sm text-muted-foreground">请先登录，再使用质量问题库。</div>;
  }

  // 选中的记录被删除后自动回到列表
  const currentView: View = view === 'detail' && !selected ? 'list' : view;

  if (currentView === 'form' && formTarget) {
    return (
      <QualityCaseForm
        initial={formTarget.data}
        editingNumber={formTarget.id ? visible.find(c => c.id === formTarget.id)?.data.no ?? null : null}
        suggestions={suggestions}
        onSave={handleSave}
        onCancel={() => { setFormTarget(null); setView('list'); }}
      />
    );
  }

  if (currentView === 'detail' && selected) {
    return (
      <QualityCaseDetail
        record={selected}
        ownerName={memberName(selected.ownerId)}
        canEdit={canEditQualityCase(currentUser, selected.ownerId)}
        hasPrev={selectedIndex > 0}
        hasNext={selectedIndex >= 0 && selectedIndex < shown.length - 1}
        today={today}
        onBack={() => setView('list')}
        onEdit={() => openEdit(selected)}
        onDelete={() => handleDelete(selected)}
        onShare={() => setView('share')}
        onExport={() => { if (!exportCases([selected])) notify('当前环境无法下载，请换一个浏览器再试'); }}
        onPrev={() => { if (selectedIndex > 0) setSelectedId(shown[selectedIndex - 1].id); }}
        onNext={() => { if (selectedIndex >= 0 && selectedIndex < shown.length - 1) setSelectedId(shown[selectedIndex + 1].id); }}
        onFillTrack={(index, result) => handleFillTrack(selected.id, index, result)}
      />
    );
  }

  if (currentView === 'summary') {
    return (
      <QualityCaseSummary
        cases={scopeCases}
        members={state.members}
        showOwner={isAdmin && scope === 'all'}
        scopeLabel={scopeLabel}
        today={today}
        onBack={() => setView('list')}
        onExport={() => exportCases(scopeCases)}
        onOpen={openDetail}
      />
    );
  }

  if (currentView === 'charts') {
    return (
      <Suspense fallback={<div className="p-4 text-sm text-muted-foreground">正在加载图表…</div>}>
        <QualityCaseCharts cases={scopeCases} scopeLabel={scopeLabel} today={today} onBack={() => setView('list')} />
      </Suspense>
    );
  }

  if (currentView === 'share') {
    return <QualityCaseShare cases={scopeCases} initialId={selectedId} onBack={() => setView('list')} />;
  }

  const showOwner = isAdmin && ownerFilter === 'all';
  const filtersOn = keyword.trim() !== '' || statusFilter !== 'all' || ownerFilter !== 'all';
  const listColumns = [
    { key: 'no', label: '编号', render: (c: QualityCase) => c.data.no || '—' },
    { key: 'date', label: '发生日期', render: (c: QualityCase) => c.data.occurredOn || '—' },
    { key: 'line', label: '产线', render: (c: QualityCase) => c.data.line || '—' },
    { key: 'supplier', label: '供应商', render: (c: QualityCase) => c.data.supplier || '—' },
    { key: 'defect', label: '不良区分', render: (c: QualityCase) => <span className="font-medium">{c.data.defect || '—'}</span> },
    { key: 'status', label: '状态', render: (c: QualityCase) => <QualityStatusBadge status={qualityCaseStatus(c.data, today)} /> },
  ];
  if (showOwner) listColumns.push({ key: 'owner', label: '负责人', render: (c: QualityCase) => memberName(c.ownerId) });

  /* 下面几块在电脑和手机上的位置不同，先各自写好，电脑上从上到下依次排列。
     手机上（见 mobileSlim.ts）：新建记录在右下角的悬浮按钮上，汇总与导出、图表分析、分享、团队汇总、状态总览、查看范围、
     搜索和状态筛选放进默认收起的工具栏块，主屏只留快速录入（默认收起）和记录列表 */
  const newButton = <button type="button" className={QC_BUTTON_PRIMARY} onClick={openCreate} data-testid="qcase-new"><Plus size={14} />新建记录</button>;
  const secondaryButtons = (
    <>
        <button type="button" className={QC_BUTTON_SECONDARY} onClick={() => setView('summary')} data-testid="qcase-summary-entry"><Download size={14} />汇总与导出</button>
        <button type="button" className={QC_BUTTON_SECONDARY} onClick={() => setView('charts')} data-testid="qcase-charts"><BarChart3 size={14} />图表分析</button>
        <button type="button" className={QC_BUTTON_SECONDARY} onClick={() => setView('share')} data-testid="qcase-share-entry"><Share2 size={14} />分享</button>
    </>
  );
  const teamAndOverview = (
    <>
        {isAdmin && (
          <div className={QC_CARD} data-testid="qcase-team">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">团队汇总</span>
              <span className="text-xs text-muted-foreground">仅管理员可见。点某位成员可以只看他的记录。</span>
            </div>
            <ResponsiveTable
              columns={[
                { key: 'name', label: '成员', render: (r: { ownerId: string; name: string }) => r.name },
                ...QUALITY_CASE_STATUSES.map(s => ({ key: s, label: QUALITY_CASE_STATUS_LABELS[s], render: (r: { counts: Record<QualityCaseStatus, number> }) => r.counts[s] })),
                { key: 'total', label: '合计', render: (r: { counts: { total: number } }) => <span className="font-semibold">{r.counts.total}</span> },
              ]}
              rows={teamRows}
              rowKey={r => r.ownerId}
              onRowClick={r => setOwnerFilter(r.ownerId)}
              emptyText="团队里还没有记录"
              minWidth={560}
              testIdPrefix="qcase-team-row"
            />
          </div>
        )}

        <QualityStatusCounts title="我的状态总览" counts={myCounts} active={statusFilter} onSelect={s => setStatusFilter(s)} />
    </>
  );
  const quickCard = (
        <div className={QC_CARD}>
          <button type="button" className={cn('w-full flex items-center gap-2 text-left', isPhone ? 'min-h-[44px]' : 'min-h-9')} onClick={() => setQuickOpen(o => !o)} aria-expanded={quickOpen} data-testid="qcase-quick-toggle">
            <span className="text-sm font-semibold">快速录入</span>
            <span className="text-xs text-muted-foreground hidden sm:inline">只填三项，保存后可以再补充其他内容</span>
            <span className="ml-auto text-muted-foreground">{quickOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
          </button>
          {quickOpen && (
            <div className="mt-3 space-y-2" data-testid="qcase-quick">
              <div className="text-xs text-muted-foreground sm:hidden">只填三项，保存后进入质量问题库，之后可以再补充。</div>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_2fr_auto] gap-2">
                <input className={QC_INPUT} placeholder="不良区分" aria-label="不良区分" maxLength={100} value={quick.defect} onChange={e => { setQuick({ ...quick, defect: e.target.value }); setQuickError(null); }} />
                <input className={QC_INPUT} placeholder="产线（可不填）" aria-label="产线" maxLength={50} value={quick.line} onChange={e => setQuick({ ...quick, line: e.target.value })} />
                <input className={QC_INPUT} placeholder="问题描述" aria-label="问题描述" maxLength={2000} value={quick.description} onChange={e => { setQuick({ ...quick, description: e.target.value }); setQuickError(null); }} />
                <button type="button" className={QC_BUTTON_PRIMARY} onClick={handleQuickSave} data-testid="qcase-quick-save">保存到质量问题库</button>
              </div>
              {quickError && <div className="text-xs text-red-600" role="alert">{quickError}</div>}
            </div>
          )}
        </div>
  );
  const filters = (
    <>
        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted-foreground">查看范围</span>
            <select className={cn(QC_INPUT, 'w-auto')} aria-label="查看范围" value={ownerFilter} onChange={e => setOwnerFilter(e.target.value)} data-testid="qcase-owner-filter">
              <option value="all">全部成员（{visible.length} 条）</option>
              <option value="mine">只看本人（{mine.length} 条）</option>
              {teamRows.map(r => <option key={r.ownerId} value={r.ownerId}>{r.name}（{r.counts.total} 条）</option>)}
            </select>
            <span className="text-muted-foreground sm:ml-4">汇总、图表和分享的范围</span>
            <select className={cn(QC_INPUT, 'w-auto')} aria-label="汇总、图表和分享的范围" value={scope} onChange={e => setScope(e.target.value as 'all' | 'mine')} data-testid="qcase-scope">
              <option value="all">全部可见的记录</option>
              <option value="mine">只看本人</option>
            </select>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[150px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <input data-search-input={isPhone || undefined} className={cn(QC_INPUT, 'pl-9')} placeholder="搜索编号、不良区分、描述、产线、供应商" aria-label="搜索记录" value={keyword} onChange={e => setKeyword(e.target.value)} />
          </div>
          <select className={cn(QC_INPUT, 'w-auto')} aria-label="按状态筛选" value={statusFilter} onChange={e => setStatusFilter(e.target.value as 'all' | QualityCaseStatus)} data-testid="qcase-status-filter">
            <option value="all">全部状态</option>
            {QUALITY_CASE_STATUSES.map(s => <option key={s} value={s}>{QUALITY_CASE_STATUS_LABELS[s]}</option>)}
          </select>
          {filtersOn && (
            <button type="button" className={QC_BUTTON_SECONDARY} onClick={() => { setKeyword(''); setStatusFilter('all'); setOwnerFilter('all'); }} data-testid="qcase-clear-filters"><X size={14} />清除筛选</button>
          )}
        </div>
    </>
  );
  const listPart = (
    <>
        <div className="text-xs text-muted-foreground" data-testid="qcase-count">
          共 {shown.length} 条{showOwner && visible.length !== mine.length ? `（本人 ${mine.length} 条，团队其他成员 ${visible.length - mine.length} 条）` : ''}
        </div>

        {scopedUnreadable.length > 0 && (
          <div className={QC_CARD} data-testid="qcase-unreadable">
            <div className="mb-1 text-sm font-semibold">无法读取的记录（{scopedUnreadable.length} 条）</div>
            <div className="mb-1 text-xs text-muted-foreground">这些记录的内容不是有效的质量问题数据，不影响其他记录。本人的记录可以重新填写或删除。</div>
            {scopedUnreadable.map(u => (
              <div key={u.id} className="flex flex-wrap items-center gap-2 py-2 border-b border-border/60 last:border-b-0" data-testid={`qcase-unreadable-${u.id}`}>
                <AlertTriangle size={16} className="text-amber-500 shrink-0" />
                <div className="flex-1 min-w-[140px]">
                  <div className="text-sm truncate">{u.title || '无标题'}</div>
                  <div className="text-xs text-muted-foreground truncate">{showOwner ? `${memberName(u.ownerId)} · ` : ''}{u.reason}</div>
                </div>
                {canEditQualityCase(currentUser, u.ownerId) && (
                  <div className="flex items-center gap-2">
                    <button type="button" className={QC_BUTTON_SECONDARY} onClick={() => refill(u)}>重新填写</button>
                    <button type="button" className={QC_BUTTON_DANGER} onClick={() => handleDeleteUnreadable(u)}>删除</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <div className={QC_CARD}>
          {shown.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground" data-testid="qcase-empty">
              {visible.length === 0 ? '还没有质量问题记录。可以点「新建记录」按 8D 的结构填写，或用「快速录入」先记下三项。' : '没有符合筛选条件的记录。'}
            </div>
          ) : (
            <ResponsiveTable
              columns={listColumns}
              rows={shown}
              rowKey={c => c.id}
              onRowClick={c => openDetail(c.id)}
              emptyText="没有符合筛选条件的记录"
              minWidth={showOwner ? 860 : 780}
              testIdPrefix="qcase-row"
              mobileCard={c => (
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium truncate flex-1">{c.data.no} {c.data.defect}</span>
                    <QualityStatusBadge status={qualityCaseStatus(c.data, today)} />
                  </div>
                  <div className="text-xs text-muted-foreground truncate">{[c.data.occurredOn, c.data.line, c.data.supplier].filter(Boolean).join(' · ') || '产线、供应商未填写'}</div>
                  {c.data.description && <div className="text-xs text-muted-foreground line-clamp-2 break-words">{c.data.description}</div>}
                  {showOwner && <div className="text-xs text-muted-foreground">负责人：{memberName(c.ownerId)}</div>}
                </div>
              )}
            />
          )}
        </div>
    </>
  );

  if (isPhone) {
    return (
      <div className="flex flex-1 flex-col min-h-0 min-w-0" data-testid="qcase-pane">
        <PhoneTools testId="qcase-tools" className="max-h-[60vh] overflow-y-auto">
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2">{secondaryButtons}</div>
            {teamAndOverview}
            {filters}
          </div>
        </PhoneTools>
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
          {quickCard}
          {listPart}
        </div>
        <KnowledgeFab label="新建记录" icon={<Plus size={18} />} testId="qcase-new" onClick={openCreate} />
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col min-h-0 min-w-0" data-testid="qcase-pane">
      <div className="px-3 sm:px-4 pt-3 flex-shrink-0 grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
        {newButton}
        {secondaryButtons}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3">
        {teamAndOverview}

        {quickCard}

        {filters}

        {listPart}
      </div>
    </div>
  );
}
