/**
 * 列表标题行里的控件：「显示已完成（N）」，以及批量模式下的全选。
 * 任务、目标、项目三个列表共用；「列表批量操作（新）」开关打开时才由页面渲染。
 *
 * 「批量操作入口改进」开关打开时，全选是一个带文字的醒目按钮（整个标签都可以点，不小于 44 像素，手机上也看得清）；
 * 开关关闭时是标题旁的小复选框，与原来一致。
 */
import { isFeatureOn } from '@/lib/assistant/core';

interface BatchListControlsProps {
  showDone: boolean;
  onShowDoneChange: (value: boolean) => void;
  /** 当前被「显示已完成」藏起来的已完成事项数量 */
  hiddenDone: number;
  /** 当前被「显示已完成」藏起来的已取消事项数量；不传时按 0 处理 */
  hiddenCancelled?: number;
  batchMode: boolean;
  /** 列表里当前显示出来的事项数量（各个视图通用：换视图不影响这个数量） */
  itemCount: number;
  allSelected: boolean;
  someSelected: boolean;
  onSelectAll: () => void;
}

export function BatchListControls({ showDone, onShowDoneChange, hiddenDone, hiddenCancelled = 0, batchMode, itemCount, allSelected, someSelected, onSelectAll }: BatchListControlsProps) {
  const prominent = isFeatureOn('batchEntry');
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-muted-foreground">
      <label className="inline-flex items-center gap-1.5 cursor-pointer min-h-[44px] -my-3" data-testid="batch-show-done">
        <input type="checkbox" checked={showDone} onChange={e => onShowDoneChange(e.target.checked)} className="w-4 h-4 rounded" />
        {/* 勾选后已完成和已取消的事项都显示；有已取消的事项被藏起来时，在文字里说明 */}
        <span>显示已完成{hiddenCancelled > 0 ? '和已取消' : ''}（{hiddenDone + hiddenCancelled}）</span>
      </label>
      {batchMode && (
        <label
          data-testid="batch-select-all"
          className={prominent
            ? 'inline-flex items-center gap-2 rounded-lg border border-primary bg-primary/10 text-primary px-3 py-1.5 min-h-[44px] text-sm font-semibold cursor-pointer disabled:opacity-50'
            : 'inline-flex items-center gap-1.5 cursor-pointer min-h-[36px] -my-2'}
        >
          <input
            type="checkbox"
            checked={allSelected}
            disabled={itemCount === 0}
            // 部分勾选时显示为半选
            ref={el => { if (el) el.indeterminate = someSelected && !allSelected; }}
            onChange={onSelectAll}
            className={prominent ? 'w-4 h-4 rounded accent-primary' : 'w-4 h-4 rounded'}
          />
          {/* 写明选中的是当前显示出来的这些事项，以及有多少条；全部选中后变成取消全选 */}
          <span>{allSelected ? '取消全选' : prominent ? '全选' : '全选本列表'}（{itemCount}）</span>
        </label>
      )}
    </div>
  );
}
