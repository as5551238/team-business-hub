/**
 * 质量问题库 · 宽屏显示表格、窄屏显示卡片的列表
 * 表格放在可以横向滚动的容器里，卡片里的文字允许折行，所以 375 像素宽度下不会把页面撑宽。
 */
import { Fragment, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface QualityTableColumn<T> {
  key: string;
  label: string;
  render: (row: T) => ReactNode;
  /** 内容太长时截断显示（鼠标悬停或点开记录可以看到全文） */
  truncate?: boolean;
}

interface Props<T> {
  columns: ReadonlyArray<QualityTableColumn<T>>;
  rows: ReadonlyArray<T>;
  rowKey: (row: T) => string;
  /** 传入后每一行可以点击 */
  onRowClick?: (row: T) => void;
  emptyText: string;
  /** 宽屏下表格的最小宽度；超出时在表格内部横向滚动 */
  minWidth: number;
  /** 窄屏下每条记录的卡片内容；不传时按「列名：内容」逐行列出 */
  mobileCard?: (row: T) => ReactNode;
  /** labelValue：窄屏下把第一列当作字段名放在左边、其余内容放在右边（适合「项目 / 内容」这种两列的表） */
  mobileLayout?: 'columns' | 'labelValue';
  testIdPrefix?: string;
}

export default function ResponsiveTable<T>({ columns, rows, rowKey, onRowClick, emptyText, minWidth, mobileCard, mobileLayout = 'columns', testIdPrefix }: Props<T>) {
  const clickable = typeof onRowClick === 'function';
  const activate = (row: T) => { if (onRowClick) onRowClick(row); };

  return (
    <div className="min-w-0">
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full text-sm border-collapse" style={{ minWidth }}>
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              {columns.map(col => (
                <th key={col.key} scope="col" className="px-2 py-2 font-medium whitespace-nowrap">{col.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr
                key={rowKey(row)}
                onClick={clickable ? () => activate(row) : undefined}
                className={cn('border-b border-border/60 align-top last:border-b-0', clickable && 'cursor-pointer hover:bg-muted/40')}
                data-testid={testIdPrefix ? `${testIdPrefix}-${rowKey(row)}` : undefined}
              >
                {columns.map(col => (
                  <td key={col.key} className="px-2 py-2">
                    <div className={cn('min-w-0', col.truncate && 'truncate')}>{col.render(row)}</div>
                  </td>
                ))}
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={columns.length} className="px-2 py-8 text-center text-sm text-muted-foreground">{emptyText}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="sm:hidden divide-y divide-border">
        {rows.length === 0 && <div className="py-8 text-center text-sm text-muted-foreground">{emptyText}</div>}
        {rows.map(row => (
          <div
            key={rowKey(row)}
            role={clickable ? 'button' : undefined}
            tabIndex={clickable ? 0 : undefined}
            onClick={clickable ? () => activate(row) : undefined}
            onKeyDown={clickable ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(row); } } : undefined}
            className={cn('py-2.5 min-w-0', clickable && 'cursor-pointer active:bg-muted/40 -mx-1 px-1 rounded-lg')}
            data-testid={testIdPrefix ? `${testIdPrefix}-mobile-${rowKey(row)}` : undefined}
          >
            {mobileCard
              ? mobileCard(row)
              : mobileLayout === 'labelValue' ? (
                <div className="flex gap-3 py-1.5 text-sm min-w-0">
                  <span className="w-[92px] shrink-0 text-xs leading-5 text-muted-foreground break-words">{columns[0]?.render(row)}</span>
                  <span className="min-w-0 flex-1 break-words">
                    {columns.slice(1).map(col => <Fragment key={col.key}>{col.render(row)}</Fragment>)}
                  </span>
                </div>
              ) : columns.map(col => (
                <div key={col.key} className="flex gap-2 py-0.5 text-sm min-w-0">
                  <span className="w-[76px] shrink-0 text-xs leading-5 text-muted-foreground">{col.label}</span>
                  <span className="min-w-0 flex-1 break-words">{col.render(row)}</span>
                </div>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}
