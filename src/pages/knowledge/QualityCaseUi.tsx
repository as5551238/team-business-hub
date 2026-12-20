/**
 * 质量问题库 · 共用的小组件
 */
import { useId, type ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { QUALITY_CASE_STATUSES, QUALITY_CASE_STATUS_LABELS, type QualityCaseStatus, type QualityCaseStatusCounts } from '@/lib/qualityCase';
import { cn } from '@/lib/utils';
import { QC_BUTTON_SECONDARY, QC_CARD, QC_LABEL, QC_STATUS_CLASS } from './qualityCaseStyles';

/** 状态标记：处理中 / 跟踪中 / 待跟进 / 已关闭 */
export function QualityStatusBadge({ status, className }: { status: QualityCaseStatus; className?: string }) {
  return (
    <span className={cn('inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap', QC_STATUS_CLASS[status], className)}>
      {QUALITY_CASE_STATUS_LABELS[status]}
    </span>
  );
}

/** 8D 环节的标题条 */
export function QualitySection({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('text-xs font-medium rounded-lg bg-primary/10 text-primary px-3 py-1.5', className)}>{children}</div>;
}

/**
 * 带标签的输入项。children 收到输入框的 id，用它把标签和输入框关联起来。
 */
export function QualityField({ label, required, hint, children, className }: {
  label: string;
  required?: boolean;
  hint?: ReactNode;
  children: (id: string) => ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn('min-w-0', className)}>
      <label htmlFor={id} className={QC_LABEL}>
        {label}
        {required && <span className="text-red-500 ml-0.5" aria-label="必填">※</span>}
      </label>
      {children(id)}
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

/**
 * 状态总览：处理中、跟踪中、待跟进、已关闭各多少条。
 * 传入 onSelect 后每一项可以点击，用来筛选列表。
 */
export function QualityStatusCounts({ title, counts, active, onSelect }: {
  title: string;
  counts: QualityCaseStatusCounts;
  active?: 'all' | QualityCaseStatus;
  onSelect?: (status: 'all' | QualityCaseStatus) => void;
}) {
  const selectable = typeof onSelect === 'function';
  return (
    <div className={QC_CARD} data-testid="qcase-overview">
      <div className="mb-2 text-sm font-semibold">{title}</div>
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
        {QUALITY_CASE_STATUSES.map(s => {
          const isActive = selectable && active === s;
          const chip = (
            <>
              <span className={cn('inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap', QC_STATUS_CLASS[s])}>{QUALITY_CASE_STATUS_LABELS[s]}</span>
              <span className="font-semibold tabular-nums">{counts[s]}</span>
            </>
          );
          return selectable ? (
            <button
              key={s}
              type="button"
              aria-pressed={isActive}
              onClick={() => onSelect(s)}
              className={cn('inline-flex min-h-[44px] items-center gap-2 px-3 py-1.5 rounded-lg border text-sm transition-colors md:min-h-9', isActive ? 'border-primary ring-2 ring-primary/20' : 'border-border hover:bg-muted')}
              data-testid={`qcase-status-${s}`}
            >{chip}</button>
          ) : (
            <div key={s} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border text-sm">{chip}</div>
          );
        })}
      </div>
    </div>
  );
}

/** 各个页面共用的标题栏：左侧返回，中间标题，右侧可以放操作 */
export function QualityViewHeader({ title, subtitle, onBack, backLabel = '返回列表', extra }: {
  title: ReactNode;
  subtitle?: ReactNode;
  onBack: () => void;
  backLabel?: string;
  extra?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 sm:px-4 py-3 border-b border-border flex-shrink-0">
      <button type="button" onClick={onBack} className={QC_BUTTON_SECONDARY}>
        <ChevronLeft size={16} />{backLabel}
      </button>
      <div className="min-w-0 flex-1">
        <h2 className="text-base sm:text-sm font-semibold truncate">{title}</h2>
        {subtitle && <div className="text-xs text-muted-foreground truncate">{subtitle}</div>}
      </div>
      {extra && <div className="flex flex-wrap items-center gap-2">{extra}</div>}
    </div>
  );
}
