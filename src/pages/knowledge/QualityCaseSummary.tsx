/**
 * 质量问题库 · 汇总与导出
 * 自动生成汇总表，可以下载成表格文件（CSV，可用 Excel 打开）。
 */
import { useState } from 'react';
import { Download } from 'lucide-react';
import {
  countQualityCaseStatuses, qualityCaseCauseText, qualityCaseStatus,
  type QualityCase,
} from '@/lib/qualityCase';
import type { Member } from '@/types';
import { QualityStatusBadge, QualityStatusCounts, QualityViewHeader } from './QualityCaseUi';
import ResponsiveTable, { type QualityTableColumn } from './QualityCaseTable';
import { QC_BUTTON_PRIMARY, QC_CARD } from './qualityCaseStyles';

interface Props {
  cases: ReadonlyArray<QualityCase>;
  members: ReadonlyArray<Pick<Member, 'id' | 'name'>>;
  /** 是否显示「负责人」一栏（管理员查看全团队时显示） */
  showOwner: boolean;
  /** 这次汇总的范围说明，如「本人的记录」 */
  scopeLabel: string;
  today: string;
  onBack: () => void;
  /** 开始下载后返回 true；环境不支持时返回 false */
  onExport: () => boolean;
  onOpen: (id: string) => void;
}

export default function QualityCaseSummary({ cases, members, showOwner, scopeLabel, today, onBack, onExport, onOpen }: Props) {
  const [exportNote, setExportNote] = useState<string | null>(null);
  const counts = countQualityCaseStatuses(cases, today);
  const ownerName = (id: string) => members.find(m => m.id === id)?.name || '未知成员';

  const columns: QualityTableColumn<QualityCase>[] = [
    { key: 'no', label: '编号', render: c => c.data.no || '—' },
    { key: 'date', label: '发生日期', render: c => c.data.occurredOn || '—' },
    { key: 'line', label: '产线', render: c => c.data.line || '—' },
    { key: 'supplier', label: '供应商', render: c => c.data.supplier || '—' },
    { key: 'defect', label: '不良区分', render: c => c.data.defect || '—' },
    { key: 'interim', label: '临时措施', truncate: true, render: c => c.data.interimAction || '—' },
    { key: 'cause', label: '原因分析', truncate: true, render: c => qualityCaseCauseText(c.data) || '—' },
    { key: 'status', label: '状态', render: c => <QualityStatusBadge status={qualityCaseStatus(c.data, today)} /> },
  ];
  if (showOwner) columns.push({ key: 'owner', label: '负责人', render: c => ownerName(c.ownerId) });

  function handleExport() {
    setExportNote(onExport() ? `已导出 ${cases.length} 条记录` : '当前环境无法下载，请换一个浏览器再试');
  }

  return (
    <div className="flex flex-1 flex-col min-h-0 min-w-0">
      <QualityViewHeader title="汇总表" subtitle={`${scopeLabel}，共 ${cases.length} 条`} onBack={onBack} />
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3">
        <QualityStatusCounts title="状态统计" counts={counts} />

        <div className={QC_CARD} data-testid="qcase-summary">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <button type="button" className={QC_BUTTON_PRIMARY} onClick={handleExport} data-testid="qcase-export"><Download size={14} />导出表格</button>
            {exportNote && <span className="text-xs text-muted-foreground" data-testid="qcase-export-note" role="status">{exportNote}</span>}
          </div>
          <div className="mb-3 text-xs text-muted-foreground">可以下载到手机或电脑（表格文件，可用 Excel 打开）。点某一条可以查看详情。</div>
          <ResponsiveTable
            columns={columns}
            rows={cases}
            rowKey={c => c.id}
            onRowClick={c => onOpen(c.id)}
            emptyText="还没有记录"
            minWidth={showOwner ? 980 : 900}
            testIdPrefix="qcase-sum-row"
            mobileCard={c => (
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium truncate flex-1">{c.data.no} {c.data.defect}</span>
                  <QualityStatusBadge status={qualityCaseStatus(c.data, today)} />
                </div>
                <div className="text-xs text-muted-foreground">{[c.data.occurredOn, c.data.line, c.data.supplier].filter(Boolean).join(' · ') || '未填写产线和供应商'}</div>
                {showOwner && <div className="text-xs text-muted-foreground">负责人：{ownerName(c.ownerId)}</div>}
              </div>
            )}
          />
        </div>
      </div>
    </div>
  );
}
