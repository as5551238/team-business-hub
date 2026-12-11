/**
 * 质量问题库 · 记录详情
 * 顶部是 8D 各环节的完成情况，下面按环节列出内容；本人可以直接在跟踪点后面填写结果。
 * 本人还可以生成供应商链接；打开记录时，供应商通过链接提交的内容会按合并规则填进记录。
 */
import { useState, useEffect, useRef, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Download, Link2, Pencil, Share2, Trash2, X } from 'lucide-react';
import {
  buildQualityCaseNoteUpdates, dueTrackPoints, qualityCaseCauseText, qualityCaseStatus, qualityCaseSteps,
  type QualityCase, type QualityCaseData,
} from '@/lib/qualityCase';
import { isFeatureOn } from '@/lib/assistant/core';
import { notify } from '@/lib/assistant/feedback';
import {
  SUPPLIER_FIELD_LABELS, hasSupplierContent, listMyQualityShares, loadSeenShares, markShareSeen, mergeSupplierSubmissions,
  type KeptItem, type QualityShareLink, type SupplierDataKey,
} from '@/lib/qualityShare';
import { useStore } from '@/store/useStore';
import QualityCaseShareLink from '@/components/quality/QualityCaseShareLink';
import { cn } from '@/lib/utils';
import { QualityStatusBadge, QualityViewHeader } from './QualityCaseUi';
import ResponsiveTable from './QualityCaseTable';
import { QC_BUTTON_DANGER, QC_BUTTON_PRIMARY, QC_BUTTON_SECONDARY, QC_CARD, QC_INPUT, QC_NOTE_INFO } from './qualityCaseStyles';

interface Props {
  record: QualityCase;
  ownerName: string;
  /** 是否可以修改这条记录（只有本人可以） */
  canEdit: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  today: string;
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onShare: () => void;
  onExport: () => void;
  onPrev: () => void;
  onNext: () => void;
  onFillTrack: (index: number, result: string) => void;
}

interface FieldRow { label: string; value: string }

/** 打开记录时合并供应商提交内容的结果：自动填入了哪些方面，还有哪些项目等本人决定 */
interface MergeReport {
  applied: SupplierDataKey[];
  kept: KeptItem[];
  /** 供应商提交过内容的链接（本人决定采用时要用） */
  shares: QualityShareLink[];
}

export default function QualityCaseDetail({
  record, ownerName, canEdit, hasPrev, hasNext, today,
  onBack, onEdit, onDelete, onShare, onExport, onPrev, onNext, onFillTrack,
}: Props) {
  const [preview, setPreview] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const c = record.data;
  const orDash = (s: string) => (s.trim() ? s : '—');
  const status = qualityCaseStatus(c, today);
  const steps = qualityCaseSteps(c);
  const due = dueTrackPoints(c, today);
  const isMine = canEdit;

  /* ==================== 供应商链接 ==================== */
  // 生成链接、合并供应商提交的内容：只有本人可以，并且受「供应商链接」开关控制
  const shareEnabled = isMine && isFeatureOn('qshare');
  const { state, dispatch } = useStore();
  const [shareOpen, setShareOpen] = useState(false);
  const [mergeReport, setMergeReport] = useState<MergeReport | null>(null);
  // 查询链接期间记录内容可能变化，所以每次都取最新的记录和笔记
  const latest = useRef({ record, notes: state.notes });
  latest.current = { record, notes: state.notes };

  /** 保存合并结果的动作：与编辑记录、填写跟踪结果用同一种保存方式（更新这条记录对应的笔记） */
  function buildSaveAction(id: string, ownerId: string, data: QualityCaseData) {
    const note = latest.current.notes.find(n => n.id === id);
    return { type: 'UPDATE_NOTE', payload: { id, updates: buildQualityCaseNoteUpdates(data, note?.tags, ownerId) } } as const;
  }

  // 打开记录时：查询本人的链接，把属于这条记录、供应商提交过内容的链接按合并规则填进记录
  useEffect(() => {
    if (!shareEnabled) return;
    setMergeReport(null); // 换了一条记录：上一条记录的提示不再显示
    const current = latest.current.record;
    let cancelled = false;
    (async () => {
      const r = await listMyQualityShares(current.ownerId);
      if (cancelled || !r.ok) return; // 暂时读不到链接：不合并，下次打开时再试
      const submitted = r.shares.filter(s => s.noteId === current.id && hasSupplierContent(s.supplierData));
      if (submitted.length === 0) return;
      const outcome = mergeSupplierSubmissions(current.data, current.updatedAt, submitted);
      if (cancelled) return;
      if (outcome.applied.length > 0) dispatch(buildSaveAction(current.id, current.ownerId, outcome.data));
      // 本人已经看过的供应商提交不再提示
      const seen = loadSeenShares();
      setMergeReport({ applied: outcome.applied, kept: outcome.kept.filter(k => seen[k.shareId] !== k.submittedAt), shares: submitted });
    })();
    return () => { cancelled = true; };
    // 只在打开这条记录时查询一次；查询期间用到的记录和笔记通过 latest 取最新的
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record.id, shareEnabled]);

  /** 本人决定采用：不再比较时间，直接用这条链接上供应商提交的内容更新记录 */
  function adoptSubmitted(share: QualityShareLink) {
    const current = latest.current.record;
    const outcome = mergeSupplierSubmissions(current.data, current.updatedAt, [share], { force: true });
    markShareSeen(share.id, share.updatedAt);
    setMergeReport(r => (r ? { ...r, kept: r.kept.filter(k => k.shareId !== share.id) } : r));
    if (outcome.applied.length > 0) {
      dispatch(buildSaveAction(current.id, current.ownerId, outcome.data));
      notify('已采用供应商提交的内容');
    }
  }

  /** 本人已经了解这些供应商提交的内容：以后打开这条记录不再提示（供应商再次提交后才会再提示） */
  function dismissMergeReport() {
    if (mergeReport) for (const k of mergeReport.kept) markShareSeen(k.shareId, k.submittedAt);
    setMergeReport(null);
  }

  const fieldRows: FieldRow[] = [
    { label: '不良区分', value: orDash(c.defect) },
    { label: '发生日期', value: orDash(c.occurredOn) },
    { label: '产线', value: orDash(c.line) },
    { label: '供应商', value: orDash(c.supplier) },
    { label: '问题具体描述', value: orDash(c.description) },
    { label: '临时措施', value: orDash(c.interimAction) },
    { label: '实施日期', value: orDash(c.interimDate) },
    { label: '原因分析', value: orDash(qualityCaseCauseText(c)) },
    { label: '长期措施', value: orDash(c.permanentAction) },
    { label: '责任人', value: orDash(c.actionOwner) },
    { label: '完成日期', value: orDash(c.actionDueDate) },
    { label: '水平展开结果', value: orDash(c.horizontalSpread) },
    { label: '关闭日期', value: orDash(c.closeDate) },
    { label: '关闭结论', value: orDash(c.closeConclusion) },
    ...c.customFields.map(f => ({ label: f.name, value: orDash(f.value) })),
  ];

  const renderValue = (row: FieldRow) => <span className="whitespace-pre-wrap break-words">{row.value}</span>;
  const fieldColumns = [
    { key: 'label', label: '项目', render: (row: FieldRow) => <span className="text-muted-foreground">{row.label}</span> },
    { key: 'value', label: '内容', render: renderValue },
  ];

  const section = (key: string, title: string, body: ReactNode) => {
    const index = steps.findIndex(s => s.label === title);
    const step = steps[index];
    return (
      <section className={QC_CARD} data-testid={`qcase-section-${key}`}>
        <div className="flex items-center gap-2 mb-2">
          <span className="text-sm font-semibold">{index + 1}. {title}</span>
          {step && <span className={cn('text-xs', step.done ? 'text-emerald-600' : 'text-muted-foreground')}>{step.doneText}</span>}
        </div>
        {body}
      </section>
    );
  };

  return (
    <div className="flex flex-1 flex-col min-h-0 min-w-0">
      <QualityViewHeader
        title={`${c.no ? `${c.no} · ` : ''}${c.defect || '质量问题记录'}`}
        subtitle={ownerName ? `负责人：${ownerName}` : undefined}
        onBack={onBack}
        extra={<QualityStatusBadge status={status} />}
      />

      <div className="flex flex-wrap items-center gap-2 px-3 sm:px-4 py-2 border-b border-border flex-shrink-0">
        {isMine && <button type="button" className={QC_BUTTON_PRIMARY} onClick={onEdit}><Pencil size={14} />编辑</button>}
        <button type="button" className={QC_BUTTON_SECONDARY} onClick={onExport}><Download size={14} />导出本条</button>
        <button type="button" className={QC_BUTTON_SECONDARY} onClick={onShare}><Share2 size={14} />分享</button>
        {shareEnabled && <button type="button" className={QC_BUTTON_SECONDARY} onClick={() => setShareOpen(true)} data-testid="qcase-share-link-open"><Link2 size={14} />生成供应商链接</button>}
        {isMine && <button type="button" className={QC_BUTTON_DANGER} onClick={onDelete}><Trash2 size={14} />删除</button>}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2" data-testid="qcase-steps">
          {steps.map((s, i) => (
            <div key={s.key} className={cn('min-w-0 rounded-lg border px-2 py-1.5', s.done ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40' : 'border-border')} title={s.doneText}>
              <div className="text-xs font-medium truncate">{i + 1}. {s.label}</div>
              <div className={cn('text-xs', s.done ? 'text-emerald-600' : 'text-muted-foreground')}>{s.doneText}</div>
            </div>
          ))}
        </div>

        {mergeReport && (mergeReport.applied.length > 0 || mergeReport.kept.length > 0) && (
          <div className={QC_NOTE_INFO} data-testid="qcase-share-merged">
            {mergeReport.applied.length > 0 && (
              <div data-testid="qcase-share-applied">已把供应商通过链接提交的内容填入这条记录：{mergeReport.applied.map(k => SUPPLIER_FIELD_LABELS[k]).join('、')}。</div>
            )}
            {mergeReport.kept.length > 0 && (
              <div className="space-y-1.5">
                <div>供应商还提交了下面 {mergeReport.kept.length} 项内容，没有自动填入，因为你在供应商提交之后修改过对应的栏目。需要的话可以采用。</div>
                {mergeReport.kept.map(k => (
                  <div key={`${k.shareId}-${k.key}`} className="flex items-start gap-2" data-testid="qcase-share-kept">
                    <div className="flex-1 min-w-0 whitespace-pre-wrap break-words">
                      <span className="font-medium">{SUPPLIER_FIELD_LABELS[k.key]}：</span>{k.value}
                    </div>
                    <button type="button" className={QC_BUTTON_SECONDARY} onClick={() => { const s = mergeReport.shares.find(x => x.id === k.shareId); if (s) adoptSubmitted(s); }}>采用</button>
                  </div>
                ))}
              </div>
            )}
            <div><button type="button" className={QC_BUTTON_SECONDARY} onClick={dismissMergeReport}>知道了</button></div>
          </div>
        )}

        {due.length > 0 && (
          <div className={QC_NOTE_INFO}>有 {due.length} 个跟踪点已经到了日期，还没有填写结果。{isMine ? '可以在下面的「有效性跟踪」里直接填写。' : ''}</div>
        )}

        {section('basic', '基本情况', (
          <>
            <ResponsiveTable columns={fieldColumns} rows={fieldRows.filter(r => ['不良区分', '发生日期', '产线', '供应商', '问题具体描述'].includes(r.label))} rowKey={r => r.label} emptyText="" minWidth={360} mobileLayout="labelValue" />
            {c.photos.length > 0 && (
              <div className="mt-3">
                <div className="mb-1.5 text-xs text-muted-foreground">照片（{c.photos.length} 张），点击可以放大</div>
                <div className="flex flex-wrap gap-2">
                  {c.photos.map((p, i) => (
                    <button key={`${i}-${p.length}`} type="button" className="w-24 h-24 sm:w-28 sm:h-28 shrink-0 rounded-lg border border-border overflow-hidden p-0 bg-muted" aria-label={`放大照片 ${i + 1}`} onClick={() => setPreview(p)}>
                      <img src={p} alt={`照片 ${i + 1}`} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        ))}

        {section('interim', '临时措施', <ResponsiveTable columns={fieldColumns} rows={fieldRows.filter(r => ['临时措施', '实施日期'].includes(r.label))} rowKey={r => r.label} emptyText="" minWidth={360} mobileLayout="labelValue" />)}
        {section('cause', '原因分析', <ResponsiveTable columns={fieldColumns} rows={fieldRows.filter(r => r.label === '原因分析')} rowKey={r => r.label} emptyText="" minWidth={360} mobileLayout="labelValue" />)}
        {section('action', '长期措施', <ResponsiveTable columns={fieldColumns} rows={fieldRows.filter(r => ['长期措施', '责任人', '完成日期'].includes(r.label))} rowKey={r => r.label} emptyText="" minWidth={360} mobileLayout="labelValue" />)}
        {section('spread', '水平展开', <ResponsiveTable columns={fieldColumns} rows={fieldRows.filter(r => r.label === '水平展开结果')} rowKey={r => r.label} emptyText="" minWidth={360} mobileLayout="labelValue" />)}

        {section('track', '有效性跟踪', c.trackPoints.length === 0
          ? <div className="text-sm text-muted-foreground">还没有设置跟踪点。{isMine ? '点「编辑」可以添加。' : ''}</div>
          : c.trackPoints.map((p, i) => {
            const overdue = !p.result.trim() && !!p.date && p.date <= today;
            return (
              <div key={i} className="flex flex-col sm:flex-row sm:items-center gap-2 py-2 border-b border-border/60 last:border-b-0 last:pb-0" data-testid={`qcase-track-${i}`}>
                <div className="sm:w-44 shrink-0 text-sm">
                  <span className={cn(overdue && 'text-red-600 font-medium')}>{p.date || '未填日期'}</span>
                  {overdue && <span className="ml-2 text-xs text-red-600">已到日期，待跟进</span>}
                </div>
                {p.result.trim() || !isMine ? (
                  <div className={cn('flex-1 min-w-0 text-sm whitespace-pre-wrap break-words', !p.result.trim() && 'text-muted-foreground')}>{p.result.trim() || '还没有结果'}</div>
                ) : (
                  <div className="flex-1 min-w-0 flex gap-2">
                    <input className={QC_INPUT} placeholder="填写跟踪结果" aria-label={`第 ${i + 1} 个跟踪点的结果`} maxLength={500} value={drafts[i] || ''} onChange={e => setDrafts(d => ({ ...d, [i]: e.target.value }))} />
                    <button type="button" className={QC_BUTTON_PRIMARY} disabled={!(drafts[i] || '').trim()} onClick={() => { onFillTrack(i, (drafts[i] || '').trim()); setDrafts(d => ({ ...d, [i]: '' })); }}>保存</button>
                  </div>
                )}
              </div>
            );
          }))}

        {section('close', '关闭', <ResponsiveTable columns={fieldColumns} rows={fieldRows.filter(r => ['关闭日期', '关闭结论'].includes(r.label))} rowKey={r => r.label} emptyText="" minWidth={360} mobileLayout="labelValue" />)}

        {c.customFields.length > 0 && (
          <section className={QC_CARD} data-testid="qcase-section-custom">
            <div className="text-sm font-semibold mb-2">自定义字段</div>
            <ResponsiveTable columns={fieldColumns} rows={fieldRows.filter(r => c.customFields.some(f => f.name === r.label))} rowKey={r => r.label} emptyText="" minWidth={360} mobileLayout="labelValue" />
          </section>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button type="button" className={QC_BUTTON_SECONDARY} disabled={!hasPrev} onClick={onPrev}><ChevronLeft size={16} />上一条</button>
          <button type="button" className={QC_BUTTON_SECONDARY} disabled={!hasNext} onClick={onNext}>下一条<ChevronRight size={16} /></button>
        </div>
      </div>

      {shareOpen && (
        <QualityCaseShareLink
          record={record}
          teamId={state.notes.find(n => n.id === record.id)?.teamId ?? state.currentTeamId ?? ''}
          onAdopt={adoptSubmitted}
          onClose={() => setShareOpen(false)}
        />
      )}

      {preview && (
        <div className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="查看照片" onClick={() => setPreview(null)}>
          <img src={preview} alt="照片" className="max-w-full max-h-full object-contain" />
          <button type="button" aria-label="关闭照片" className="absolute top-3 right-3 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center" onClick={() => setPreview(null)}><X size={20} /></button>
        </div>
      )}
    </div>
  );
}
