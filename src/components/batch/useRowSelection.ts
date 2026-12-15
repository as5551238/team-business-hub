/**
 * 批量模式下的勾选：点击勾选框、点击整行、按住 Shift 点击整行选中一段。
 * 任务、目标、项目三个列表页面和试用布局的三个列表页共用。怎样选中来自 lib/batchOps/range 的纯函数，
 * 这里只保存「上一次点击的是哪一条」，并把结果显示到界面上。
 * 功能开关关闭时不提供「点击整行」，勾选框的用法与原来一致。
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { selectByClick, toggleSelection } from '@/lib/batchOps/range';
import type { RowSelectEvent, RowSelectHandler } from './batchRow';
import { useDragSelect } from './useDragSelect';

export interface UseRowSelectionParams {
  /** 功能开关是否打开 */
  enabled: boolean;
  batchMode: boolean;
  selectedIds: Set<string>;
  setSelectedIds: React.Dispatch<React.SetStateAction<Set<string>>>;
}

export interface UseRowSelectionResult {
  /** 点击行上的勾选框：切换这一条的选中状态 */
  onToggleSelect: (id: string) => void;
  /** 批量模式下点击整行。功能开关关闭时为 undefined，点击行仍然是原来的行为 */
  onRowSelect: RowSelectHandler | undefined;
}

export function useRowSelection({ enabled, batchMode, selectedIds, setSelectedIds }: UseRowSelectionParams): UseRowSelectionResult {
  // 上一次点击的是哪一条：按住 Shift 点击时从这里开始选
  const anchorRef = useRef<string | null>(null);

  // 退出批量模式时选择已经清空，上一次点击也一并忘掉
  useEffect(() => {
    if (!batchMode) anchorRef.current = null;
  }, [batchMode]);

  // 批量模式下按住鼠标划过多行，选中划过的这一段（行需要带 data-batch-row-id）
  useDragSelect({ enabled: enabled && batchMode, selectedIds, setSelectedIds });

  const onToggleSelect = useCallback((id: string) => {
    setSelectedIds(prev => toggleSelection(prev, id));
    // 点勾选框也算一次点击：之后按住 Shift 点击另一行时，从这一条开始选
    anchorRef.current = id;
  }, [setSelectedIds]);

  const onRowSelect = useCallback<RowSelectHandler>((id: string, event: RowSelectEvent) => {
    const result = selectByClick({
      shiftKey: event.shiftKey,
      anchorId: anchorRef.current,
      targetId: id,
      orderedIds: event.orderedIds,
      selectedIds,
    });
    anchorRef.current = result.anchorId;
    setSelectedIds(result.selected);
  }, [selectedIds, setSelectedIds]);

  return useMemo(
    () => ({ onToggleSelect, onRowSelect: enabled ? onRowSelect : undefined }),
    [enabled, onToggleSelect, onRowSelect],
  );
}
