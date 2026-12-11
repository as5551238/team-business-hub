import { describe, it, expect } from 'vitest';
import { isItemDeleted } from './deletedItems';

describe('isItemDeleted：判断事项是否已删除', () => {
  it('没有删除时间的事项没有删除', () => {
    expect(isItemDeleted({ id: 't1' })).toBe(false);
    expect(isItemDeleted({ id: 't1', deletedAt: undefined })).toBe(false);
    expect(isItemDeleted({ id: 't1', deletedAt: null })).toBe(false);
  });

  it('带有删除时间的事项已删除', () => {
    expect(isItemDeleted({ id: 't1', deletedAt: '2026-12-10T02:00:00.000Z' })).toBe(true);
  });

  it('删除时间是空字符串时，按没有删除处理', () => {
    expect(isItemDeleted({ id: 't1', deletedAt: '' })).toBe(false);
  });

  it('事项本身不存在时，按没有删除处理（是否需要判断“不存在”由调用方决定）', () => {
    expect(isItemDeleted(null)).toBe(false);
    expect(isItemDeleted(undefined)).toBe(false);
  });

  it('类型上没有删除时间字段的对象（例如知识库条目）也可以直接判断', () => {
    const entry = { id: 'kb1', title: '知识条目', status: 'active' };
    expect(isItemDeleted(entry)).toBe(false);
    expect(isItemDeleted({ ...entry, deletedAt: '2026-12-10T02:00:00.000Z' })).toBe(true);
  });
});
