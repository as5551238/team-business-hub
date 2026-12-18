import { describe, it, expect, beforeEach } from 'vitest';
import { taskInQuadRange, loadQuadRange, saveQuadRange, todayDueCount, QUAD_RANGES } from './quadrantRange';

const T = '2026-12-18';

beforeEach(() => localStorage.clear());

describe('四象限的范围', () => {
  it('今天：今天到期、已逾期和没有截止日期的任务在范围内；以后到期的不在', () => {
    expect(taskInQuadRange({ dueDate: T }, 'today', T)).toBe(true);
    expect(taskInQuadRange({ dueDate: '2026-12-10' }, 'today', T)).toBe(true);
    expect(taskInQuadRange({ dueDate: null }, 'today', T)).toBe(true);
    expect(taskInQuadRange({ dueDate: '2026-12-19' }, 'today', T)).toBe(false);
  });

  it('近 7 天：从今天起七天之内到期的都在范围内（含今天和逾期），第八天不在', () => {
    expect(taskInQuadRange({ dueDate: '2026-12-24' }, 'week', T)).toBe(true);
    expect(taskInQuadRange({ dueDate: '2026-12-25' }, 'week', T)).toBe(false);
    expect(taskInQuadRange({ dueDate: null }, 'week', T)).toBe(true);
  });

  it('全部：所有任务都在范围内；跨月、跨年时七天后的日期也计算正确', () => {
    expect(taskInQuadRange({ dueDate: '2027-05-01' }, 'all', T)).toBe(true);
    expect(taskInQuadRange({ dueDate: '2027-01-03' }, 'week', '2026-12-28')).toBe(true);
    expect(taskInQuadRange({ dueDate: '2027-01-04' }, 'week', '2026-12-28')).toBe(false);
  });

  it('范围会记住：只接受已知的三个值，其他内容按「今天」处理', () => {
    expect(loadQuadRange()).toBe('today');
    saveQuadRange('week');
    expect(loadQuadRange()).toBe('week');
    localStorage.setItem('tbh-tasks-quad-range', 'something-else');
    expect(loadQuadRange()).toBe('today');
  });

  it('三个范围的名称依次是今天、近 7 天、全部（不叫「本周」，避免与筛选条件里的「本周」混淆）', () => {
    expect(QUAD_RANGES.map(r => r.label)).toEqual(['今天', '近 7 天', '全部']);
  });
});

describe('底部「任务」入口的数字', () => {
  it('统计今天到期和已逾期的待办任务；不含已完成、已取消和没有截止日期的任务', () => {
    const tasks = [
      { dueDate: T, status: 'todo' },
      { dueDate: '2026-12-01', status: 'in_progress' },
      { dueDate: '2026-12-20', status: 'todo' },
      { dueDate: null, status: 'todo' },
      { dueDate: T, status: 'done' },
      { dueDate: T, status: 'cancelled' },
    ];
    expect(todayDueCount(tasks as never[], T)).toBe(2);
    expect(todayDueCount([], T)).toBe(0);
  });
});
