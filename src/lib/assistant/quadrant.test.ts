/** 我的四象限：按任务中心的划分方法把本人任务分到四个象限 */
import { describe, it, expect } from 'vitest';
import { buildQuadrants, QUADRANTS } from './quadrant';

const task = (id: string, extra: object = {}) => ({ id, title: id, status: 'todo', priority: 'medium', ...extra });

describe('我的四象限', () => {
  it('四个象限的顺序和名称是固定的，没有任务的象限也在', () => {
    const groups = buildQuadrants([]);
    expect(groups.map(g => [g.key, g.label, g.tasks.length])).toEqual([
      ['紧急重要', '重要且紧急', 0], ['重要不紧急', '重要不紧急', 0], ['紧急不重要', '紧急不重要', 0], ['不紧急不重要', '不重要不紧急', 0],
    ]);
    expect(QUADRANTS).toHaveLength(4);
  });

  it('按紧急程度分到四个象限，与任务中心的四象限一致', () => {
    const groups = buildQuadrants([task('u', { priority: 'urgent' }), task('h', { priority: 'high' }), task('m', { priority: 'medium' }), task('l', { priority: 'low' })]);
    expect(groups.map(g => g.tasks.map(t => t.id))).toEqual([['u'], ['h'], ['m'], ['l']]);
  });

  it('只统计未完成的任务：已完成、已取消、已删除的不出现', () => {
    const groups = buildQuadrants([
      task('done', { status: 'done' }), task('cancelled', { status: 'cancelled' }), task('deleted', { deletedAt: '2026-12-01T00:00:00Z' }), task('open'),
    ]);
    expect(groups.flatMap(g => g.tasks.map(t => t.id))).toEqual(['open']);
  });

  it('同一象限里，已逾期的排在最前，其余按截止日期从早到晚，没有截止日期的排在最后', () => {
    const groups = buildQuadrants([
      task('none'), task('later', { dueDate: '2026-12-20' }), task('sooner', { dueDate: '2026-12-12' }), task('late', { dueDate: '2026-12-05' }),
    ], '2026-12-09');
    expect(groups[2].tasks.map(t => t.id)).toEqual(['late', 'sooner', 'later', 'none']);
  });

  it('没有提供紧急程度的任务按「中」处理', () => {
    const groups = buildQuadrants([{ id: 'x', title: 'x', status: 'todo' }]);
    expect(groups.map(g => g.tasks.length)).toEqual([0, 0, 1, 0]);
  });
});
