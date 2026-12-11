/**
 * 列表标题行里的两个复选框：「显示已完成（N）」和批量模式下的「全选」。
 * 任务、目标、项目三个列表共用；功能开关打开时才由页面渲染。
 */
interface BatchListControlsProps {
  showDone: boolean;
  onShowDoneChange: (value: boolean) => void;
  /** 当前被「显示已完成」藏起来的已完成事项数量 */
  hiddenDone: number;
  batchMode: boolean;
  /** 列表里是否有显示出来的事项 */
  hasItems: boolean;
  allSelected: boolean;
  someSelected: boolean;
  onSelectAll: () => void;
}

export function BatchListControls({ showDone, onShowDoneChange, hiddenDone, batchMode, hasItems, allSelected, someSelected, onSelectAll }: BatchListControlsProps) {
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
            disabled={!hasItems}
            // 部分勾选时显示为半选
            ref={el => { if (el) el.indeterminate = someSelected && !allSelected; }}
            onChange={onSelectAll}
            className="w-4 h-4 rounded"
          />
          <span>全选</span>
        </label>
      )}
    </div>
  );
}
