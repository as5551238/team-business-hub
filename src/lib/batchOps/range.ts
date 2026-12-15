/**
 * 批量模式下怎样勾选：点击一条切换选中、按住 Shift 点击选中一段。
 * 这里只做计算，不依赖界面。上一次点击的编号、本次点击的编号、当前的显示顺序和已经选中的编号都由调用方传入。
 */

export interface RangeSelectInput {
  /** 上一次点击（没有按住 Shift 的那一次，或者点了行上的勾选框）的记录编号；没有则为 null */
  anchorId: string | null;
  /** 本次点击的记录编号 */
  targetId: string;
  /** 当前显示出来的记录编号，按视图的显示顺序排列 */
  orderedIds: readonly string[];
  /** 现在已经选中的记录编号 */
  selectedIds: ReadonlySet<string>;
}

export interface RangeSelectResult {
  /** 这次操作之后应该选中的全部记录编号 */
  selected: Set<string>;
  /** 是否选中了一段：上一次点击和本次点击都显示在列表里。否则只处理被点击的那一条 */
  ranged: boolean;
}

/** 点击一条（没有按住 Shift）：切换这一条的选中状态，返回新的选中集合。不改动传入的集合 */
export function toggleSelection(selectedIds: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selectedIds);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/**
 * 按住 Shift 点击：选中从上一次点击到本次点击的一段（含两端），原来已经选中的保持选中。
 * 顺序可以反过来：先点后面一条，再按住 Shift 点前面一条，选中的是同一段。
 * 上一次点击不存在，或者两条记录里有一条不在显示顺序里（例如这个视图没有精确的显示顺序）时，
 * 退化为只选中被点击的那一条。按住 Shift 点击只负责选中，不会取消任何选中。
 */
export function selectRange(input: RangeSelectInput): RangeSelectResult {
  const { anchorId, targetId, orderedIds, selectedIds } = input;
  const start = anchorId === null ? -1 : orderedIds.indexOf(anchorId);
  const end = orderedIds.indexOf(targetId);
  const selected = new Set(selectedIds);
  if (start < 0 || end < 0) {
    selected.add(targetId);
    return { selected, ranged: false };
  }
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  for (let index = from; index <= to; index += 1) selected.add(orderedIds[index]);
  return { selected, ranged: true };
}

export interface SelectClickInput extends RangeSelectInput {
  /** 本次点击时是否按住了 Shift */
  shiftKey: boolean;
}

export interface SelectClickResult {
  /** 这次操作之后应该选中的全部记录编号 */
  selected: Set<string>;
  /**
   * 这次操作之后「上一次点击」的编号：
   * 普通点击是本次点击的记录；选中了一段时沿用原来的（这样可以一段一段地接着选）；退化为只选一条时是本次点击的记录
   */
  anchorId: string | null;
}

/** 批量模式下点击一条记录：按住 Shift 时选中一段，否则切换这一条的选中状态 */
export function selectByClick(input: SelectClickInput): SelectClickResult {
  if (!input.shiftKey) {
    return { selected: toggleSelection(input.selectedIds, input.targetId), anchorId: input.targetId };
  }
  const range = selectRange(input);
  return { selected: range.selected, anchorId: range.ranged ? input.anchorId : input.targetId };
}
