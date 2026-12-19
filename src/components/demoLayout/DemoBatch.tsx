/**
 * 新布局（试用）三个列表页（目标、项目中心、任务中心）的列表批量操作
 *
 * 受「列表批量操作（新）」开关（batch）控制，与现有布局用同一套做法，这里不另写规则：
 * - 标题行里的「显示已完成（N）」和「全选」：BatchListControls
 * - 操作栏，以及完成 / 恢复 / 删除前的确认框、「改负责人和截止日期」「归类移动」两个窗口、撤销：BatchToolbar
 * - 「显示已完成」的选择、勾选、执行和撤销的状态：useShowDonePref、useBatchOps
 * 影响哪些事项、确认文字怎么写、怎样撤销，都来自 lib/batchOps。
 * 开关关闭时，页面不渲染这里的任何内容，列表与改动前一致。
 */
import { useCallback, useMemo, useState } from 'react';
import { useStore } from '@/store/useStore';
import { useAssistantFeatures, isFeatureOn } from '@/lib/assistant/core';
import { applyShowDoneFilter, type BatchKind, type BatchStateSlice } from '@/lib/batchOps';
import { batchRowAriaLabel, batchRowHandler, batchRowState, type RowSelectHandler } from '@/components/batch/batchRow';
import { useRowSelection } from '@/components/batch/useRowSelection';
import { BatchListControls } from '@/components/batch/BatchListControls';
import { BatchToolbar } from '@/components/batch/BatchToolbar';
import { useBatchOps, useShowDonePref, type UseBatchOpsResult } from '@/components/batch/useBatchOps';

/** 列表里的一行：批量操作只用到编号和状态 */
export interface DemoBatchRow {
  id: string;
  status: string;
}

export interface DemoBatch<T extends DemoBatchRow> {
  /** 开关是否打开。关闭时，下面其余内容页面都不渲染 */
  on: boolean;
  kind: BatchKind;
  /** 现在显示在列表里的行。开关打开且没有勾选「显示已完成」时，已经去掉了已完成的；开关关闭时就是传入的列表 */
  rows: T[];
  /** 因为没有勾选「显示已完成」而没有显示出来的已完成事项数量 */
  hiddenDone: number;
  /** 被「显示已完成」藏起来的已取消事项数量 */
  hiddenCancelled: number;
  showDone: boolean;
  setShowDone: (value: boolean) => void;
  batchMode: boolean;
  toggleBatchMode: () => void;
  isSelected: (id: string) => boolean;
  toggleSelect: (id: string) => void;
  /** 批量模式下点击整行时调用（功能开关打开时才有）。没有时点击行仍然是原来的行为 */
  rowSelect?: RowSelectHandler;
  /** 批量模式下点击整行的处理：可以点选时切换选中（按住 Shift 选中一段），否则执行 open */
  rowHandler: (id: string, open: () => void) => (event: React.MouseEvent) => void;
  /** 这一行在批量模式下的样式（已选中有底色）；不能点选时为空字符串 */
  rowClass: (id: string) => string;
  /** 可以选为负责人的成员 */
  members: { id: string; name: string }[];
  canEdit: boolean;
  canDelete: boolean;
  /** 批量操作会用到的完整状态（操作栏选择移动位置时要用到） */
  slice: BatchStateSlice;
  ops: UseBatchOpsResult;
}

/**
 * 一个列表页的批量操作状态。
 * list 是应用了原有筛选条件之后的全部行（例如当前视角下的目标），kind 是这一类事项。
 */
export function useDemoBatch<T extends DemoBatchRow>(kind: BatchKind, list: T[], canEdit: boolean, canDelete: boolean): DemoBatch<T> {
  // 订阅功能开关：管理员切换后，页面立即更新
  useAssistantFeatures();
  const on = isFeatureOn('batch');
  const { state, dispatch } = useStore();
  const [showDone, setShowDone] = useShowDonePref(kind, on);
  // 「显示已完成」没有勾选时，从列表里去掉已完成的。开关关闭时原样返回，与改动前一致
  const shown = useMemo(
    () => applyShowDoneFilter(list, { enabled: on, showDone, doneInStatusFilter: false }),
    [list, on, showDone],
  );
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const members = useMemo(
    () => state.members.filter(member => member.status === 'active').map(member => ({ id: member.id, name: member.name })),
    [state.members],
  );
  const ops = useBatchOps({
    enabled: on, kind,
    // 撤销时要对比操作前后的全部事项（例如完成目标时，下面的项目和任务会被一并完成），所以传入完整的状态
    slice: state, dispatch, canEdit, canDelete,
    batchMode, selectedIds, setSelectedIds, visibleItems: shown.visible,
    ownerId: state.currentUser?.id, teamId: state.currentTeamId,
  });
  const toggleBatchMode = useCallback(() => {
    setBatchMode(prev => !prev);
    setSelectedIds(new Set());
  }, [setSelectedIds]);
  // 勾选：点行上的勾选框、批量模式下点击整行、按住 Shift 点击选中一段。功能开关关闭时与原来的勾选一致
  const rowSelection = useRowSelection({ enabled: on, batchMode, selectedIds, setSelectedIds });
  const toggleSelect = rowSelection.onToggleSelect;
  const rowSelect = rowSelection.onRowSelect;
  const rowHandler = useCallback((id: string, open: () => void) => batchRowHandler({ batchMode, onRowSelect: rowSelect }, id, open, () => shown.visible.map(row => row.id)), [batchMode, rowSelect, shown.visible]);
  const rowClass = useCallback((id: string) => batchRowState({ batchMode, selectedIds, onRowSelect: rowSelect }, id).className, [batchMode, selectedIds, rowSelect]);
  const isSelected = useCallback((id: string) => selectedIds.has(id), [selectedIds]);

  return {
    on, kind, rows: shown.visible, hiddenDone: shown.hiddenDone, hiddenCancelled: shown.hiddenCancelled, showDone, setShowDone,
    batchMode, toggleBatchMode, isSelected, toggleSelect, rowSelect, rowHandler, rowClass, members, canEdit, canDelete, slice: state, ops,
  };
}

/**
 * 标题下方的批量操作行：「显示已完成（N）」「全选」在左，「批量操作」按钮在右。
 * 进入批量模式后才显示「全选」（与现有布局相同）。只在开关打开时由页面渲染。
 */
export function DemoBatchHead<T extends DemoBatchRow>({ batch }: { batch: DemoBatch<T> }) {
  const { ops } = batch;
  return (
    <div className="dl-batch-head" data-testid="demo-batch-head">
      <BatchListControls
        showDone={batch.showDone}
        onShowDoneChange={batch.setShowDone}
        hiddenDone={batch.hiddenDone} hiddenCancelled={batch.hiddenCancelled}
        batchMode={batch.batchMode}
        itemCount={batch.rows.length}
        allSelected={ops.allSelected}
        someSelected={ops.someSelected}
        onSelectAll={ops.selectAll}
      />
      <button
        type="button"
        className={'btn' + (batch.batchMode ? ' pri' : '')}
        aria-pressed={batch.batchMode}
        data-testid="demo-batch-toggle"
        onClick={batch.toggleBatchMode}
      >
        {batch.batchMode ? '退出批量' : '批量操作'}
      </button>
    </div>
  );
}

/**
 * 批量模式下的操作栏：勾选了事项，或者刚做完一次操作（可以撤销、有一条说明）时显示。
 * 「批量操作入口改进」打开时，进入批量模式就显示，没有勾选时带一句提示。
 * 其他时候（包括开关关闭）不渲染任何内容。
 */
export function DemoBatchToolbar<T extends DemoBatchRow>({ batch }: { batch: DemoBatch<T> }) {
  const { ops } = batch;
  if (!(batch.on && ops.toolbarVisible)) return null;
  return (
    // 应用原有的界面：与「打开完整页面」的内容一样放在 .dl-legacy 里，颜色变量才是应用自己的（见 DemoShellBase.css）
    <div className="dl-legacy sticky top-0 z-20 bg-background" style={{ marginBottom: 12 }} data-testid="batch-toolbar-wrap">
      <BatchToolbar
        kind={batch.kind}
        selected={ops.selected}
        slice={batch.slice}
        members={batch.members}
        canEdit={batch.canEdit}
        canDelete={batch.canDelete}
        undo={ops.undo}
        notice={ops.notice}
        hintWhenEmpty={batch.batchMode}
        onRun={ops.run}
        onUndo={ops.undoLast}
        onClear={ops.clearSelection}
        onNotice={ops.showNotice}
      />
    </div>
  );
}

/**
 * 批量模式下列表行上的勾选框。无障碍名称是「选择 + 事项名称」。
 * 点它只改变勾选，不会触发行本身的行为（例如打开项目详情）。
 */
export function DemoRowCheckbox({ title, selected, onToggle }: { title: string; selected: boolean; onToggle: () => void }) {
  return (
    // 外面的一层用来扩大可点范围（样式在 DemoShellBase.css）
    <label className="dl-row-check" onClick={event => event.stopPropagation()}>
      <input type="checkbox" checked={selected} aria-label={batchRowAriaLabel(title)} onChange={onToggle} />
    </label>
  );
}
