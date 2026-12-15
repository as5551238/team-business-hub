/**
 * 批量模式下的勾选规则（按住 Shift 选中一段）。这里不渲染界面，也不经过状态管理。
 */
import { describe, it, expect } from 'vitest';
import { selectByClick, selectRange, toggleSelection } from './range';

const ORDER = ['a', 'b', 'c', 'd', 'e'];
const range = (anchorId: string | null, targetId: string, selected: string[] = [], orderedIds: readonly string[] = ORDER) =>
  selectRange({ anchorId, targetId, orderedIds, selectedIds: new Set(selected) });

describe('按住 Shift 点击：选中一段', () => {
  it('正向：先点第一条，再按住 Shift 点第三条，选中前三条', () => {
    expect(range('a', 'c').selected).toEqual(new Set(['a', 'b', 'c']));
    expect(range('a', 'c').ranged).toBe(true);
  });

  it('反向：先点第三条，再按住 Shift 点第一条，选中的是同一段', () => {
    const result = range('c', 'a');
    expect(result.selected).toEqual(new Set(['a', 'b', 'c']));
    expect(result.ranged).toBe(true);
  });

  it('相邻的两条：只选中这两条；两次点的是同一条时只有这一条', () => {
    expect(range('b', 'c').selected).toEqual(new Set(['b', 'c']));
    expect(range('b', 'b').selected).toEqual(new Set(['b']));
  });

  it('原来已经选中的保持选中：这一段之外的选中不会被取消', () => {
    expect(range('b', 'd', ['a', 'e']).selected).toEqual(new Set(['a', 'b', 'c', 'd', 'e']));
    expect(range('b', 'd', ['c']).selected).toEqual(new Set(['b', 'c', 'd']));
  });

  it('再次按住 Shift 点击同一范围不取消：这一段已经全部选中时保持不变', () => {
    const first = range('a', 'c');
    const again = range('a', 'c', [...first.selected]);
    expect(again.selected).toEqual(first.selected);
    // 两次点击的方向反过来，范围相同，同样不取消
    expect(range('c', 'a', [...first.selected]).selected).toEqual(first.selected);
  });

  it('不改动传入的选中集合', () => {
    const selected = new Set(['a']);
    range('a', 'd', ['a']);
    expect([...selected]).toEqual(['a']);
    expect(selected.size).toBe(1);
  });
});

describe('按住 Shift 点击：做不到精确的一段时，退化为只选被点击的那一条', () => {
  it('上一次点击不存在：只选中被点击的那一条', () => {
    const result = range(null, 'c', ['a']);
    expect(result.selected).toEqual(new Set(['a', 'c']));
    expect(result.ranged).toBe(false);
  });

  it('上一次点击的编号不在显示顺序里：只选中被点击的那一条', () => {
    const result = range('x', 'c', ['a']);
    expect(result.selected).toEqual(new Set(['a', 'c']));
    expect(result.ranged).toBe(false);
  });

  it('本次点击的编号不在显示顺序里：其他选中不变，只多选被点击的那一条', () => {
    const result = range('a', 'x', ['b']);
    expect(result.selected).toEqual(new Set(['b', 'x']));
    expect(result.ranged).toBe(false);
  });

  it('视图没有提供显示顺序：只选中被点击的那一条', () => {
    const result = range('a', 'd', ['b'], []);
    expect(result.selected).toEqual(new Set(['b', 'd']));
    expect(result.ranged).toBe(false);
  });

  it('退化的情况按住 Shift 点击已经选中的那一条，也不会取消它', () => {
    const result = range(null, 'c', ['c']);
    expect(result.selected).toEqual(new Set(['c']));
  });

  it('显示顺序由调用方提供：顺序不同，选中的一段也不同', () => {
    // 按页面显示顺序 a、b、c 时，a 到 c 是 a、b、c
    expect(range('a', 'c').selected).toEqual(new Set(['a', 'b', 'c']));
    // 换成另一种显示顺序后，a 到 c 之间换成 a、e、b
    expect(range('a', 'c', [], ['a', 'e', 'b', 'c']).selected).toEqual(new Set(['a', 'e', 'b', 'c']));
  });
});

describe('点击一条（没有按住 Shift）：切换选中', () => {
  it('没有选中时选中；已经选中时取消', () => {
    expect([...toggleSelection(new Set(), 'a')]).toEqual(['a']);
    expect([...toggleSelection(new Set(['a', 'b']), 'a')]).toEqual(['b']);
    expect([...toggleSelection(new Set(['a']), 'b')].sort()).toEqual(['a', 'b']);
  });

  it('不改动传入的集合', () => {
    const selected = new Set(['a']);
    toggleSelection(selected, 'a');
    expect([...selected]).toEqual(['a']);
  });
});

describe('批量模式下点击一条记录', () => {
  const click = (shiftKey: boolean, anchorId: string | null, targetId: string, selected: string[] = []) =>
    selectByClick({ shiftKey, anchorId, targetId, orderedIds: ORDER, selectedIds: new Set(selected) });

  it('普通点击：切换这一条，并把这一条记为上一次点击', () => {
    expect(click(false, null, 'b').selected).toEqual(new Set(['b']));
    expect(click(false, null, 'b').anchorId).toBe('b');
    expect(click(false, 'a', 'b', ['a', 'b']).selected).toEqual(new Set(['a']));
    expect(click(false, 'a', 'b', ['a', 'b']).anchorId).toBe('b');
  });

  it('按住 Shift 点击选中一段：上一次点击保持不变，可以一段一段地接着选', () => {
    const first = click(true, 'a', 'b');
    expect(first.selected).toEqual(new Set(['a', 'b']));
    expect(first.anchorId).toBe('a');
    // 接着按住 Shift 点更后面的一条：从原来的起点到这一条
    const second = click(true, first.anchorId, 'd', [...first.selected]);
    expect(second.selected).toEqual(new Set(['a', 'b', 'c', 'd']));
    expect(second.anchorId).toBe('a');
  });

  it('按住 Shift 点击但做不到精确的一段：只选被点击的那一条，并把它记为上一次点击', () => {
    const result = click(true, null, 'c', ['a']);
    expect(result.selected).toEqual(new Set(['a', 'c']));
    expect(result.anchorId).toBe('c');
  });

  it('按住 Shift 点击已经选中的一段：不取消', () => {
    const selected = ['a', 'b', 'c'];
    expect(click(true, 'a', 'c', selected).selected).toEqual(new Set(selected));
  });
});
