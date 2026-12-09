/**
 * 质量问题库 · 记录详情
 * 顶部是 8D 各环节的完成情况，下面按环节列出内容；本人可以直接在跟踪点后面填写结果。
 */
import { useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Download, Pencil, Share2, Trash2, X } from 'lucide-react';
import {
  dueTrackPoints, qualityCaseCauseText, qualityCaseStatus, qualityCaseSteps,
  type QualityCase,
} from '@/lib/qualityCase';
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

      {preview && (
        <div className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="查看照片" onClick={() => setPreview(null)}>
          <img src={preview} alt="照片" className="max-w-full max-h-full object-contain" />
          <button type="button" aria-label="关闭照片" className="absolute top-3 right-3 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center" onClick={() => setPreview(null)}><X size={20} /></button>
        </div>
      )}
    </div>
  );
}
