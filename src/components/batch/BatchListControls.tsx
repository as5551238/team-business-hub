/**
 * 列表标题行里的两个复选框：「显示已完成（N）」和批量模式下的「全选本列表（N）」。
 * 任务、目标、项目三个列表共用；功能开关打开时才由页面渲染。
 */
interface BatchListControlsProps {
  showDone: boolean;
  onShowDoneChange: (value: boolean) => void;
  /** 当前被「显示已完成」藏起来的已完成事项数量 */
  hiddenDone: number;
  batchMode: boolean;
  /** 列表里当前显示出来的事项数量（各个视图通用：换视图不影响这个数量） */
  itemCount: number;
  allSelected: boolean;
  someSelected: boolean;
  onSelectAll: () => void;
}

export function BatchListControls({ showDone, onShowDoneChange, hiddenDone, batchMode, itemCount, allSelected, someSelected, onSelectAll }: BatchListControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-muted-foreground">
      <label className="inline-flex items-center gap-1.5 cursor-pointer min-h-[36px] -my-2" data-testid="batch-show-done">
        <input type="checkbox" checked={showDone} onChange={e => onShowDoneChange(e.target.checked)} className="w-4 h-4 rounded" />
        <span>显示已完成（{hiddenDone}）</span>
      </label>
      {batchMode && (
        <label className="inline-flex items-center gap-1.5 cursor-pointer min-h-[36px] -my-2" data-testid="batch-select-all">
          <input
            type="checkbox"
            checked={allSelected}
            disabled={itemCount === 0}
            // 部分勾选时显示为半选
            ref={el => { if (el) el.indeterminate = someSelected && !allSelected; }}
            onChange={onSelectAll}
            className="w-4 h-4 rounded"
          />
          {/* 写明选中的是当前显示出来的这些事项，以及有多少条；全部选中后变成取消全选 */}
          <span>{allSelected ? '取消全选' : '全选本列表'}（{itemCount}）</span>
        </label>
      )}
    </div>
  );
}
