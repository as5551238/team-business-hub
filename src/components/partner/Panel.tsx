/**
 * 伙伴页面各面板共用的外壳和按钮样式
 */
import type { ReactNode } from 'react';

interface PartnerPanelProps {
  title: string;
  /** 标题旁的说明 */
  hint?: string;
  /** 右上角的操作，例如「生成」按钮 */
  actions?: ReactNode;
  children: ReactNode;
  testId?: string;
}

export function PartnerPanel({ title, hint, actions, children, testId }: PartnerPanelProps) {
  return (
    <section className="bg-card border border-border rounded-xl p-4 md:p-5 space-y-3" data-testid={testId}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <h2 className="text-sm font-semibold flex items-center gap-2 flex-wrap">
          <span>{title}</span>
          {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
        </h2>
        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

/** 小标签，例如「等你回应 2 件」 */
export function Chip({ tone = 'neutral', children }: { tone?: 'neutral' | 'warn' | 'danger'; children: ReactNode }) {
  const toneClass = tone === 'danger' ? 'bg-red-50 text-red-700 border-red-200' : tone === 'warn' ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-muted text-muted-foreground border-border';
  return <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs whitespace-nowrap ${toneClass}`}>{children}</span>;
}

/** 一条事项：左边是状态或原因，右边是标题 */
export function ItemLine({ label, title, detail, tone = 'neutral' }: { label: string; title: string; detail?: string; tone?: 'neutral' | 'warn' | 'danger' }) {
  return (
    <li className="flex items-start gap-2 text-sm py-1.5 border-b border-border/50 last:border-b-0">
      <Chip tone={tone}>{label}</Chip>
      <span className="flex-1 min-w-0">
        <span className="break-words">{title}</span>
        {detail && <span className="block text-xs text-muted-foreground mt-0.5">{detail}</span>}
      </span>
    </li>
  );
}

/** 统计数字块 */
export function StatTile({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="rounded-lg border border-border bg-background/50 p-3 text-center">
      <div className="text-xl font-bold">{value}</div>
      <div className="text-xs text-muted-foreground mt-0.5">{label}</div>
    </div>
  );
}
