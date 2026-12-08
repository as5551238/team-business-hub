import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  listGrowthGoals, addGrowthGoal, updateGrowthGoal, removeGrowthGoal,
  listHabits, addHabit, toggleHabitToday, habitStreak, habitCheckedOn, removeHabit,
  listCountdowns, addCountdown, removeCountdown, daysLeft,
  shouldNudge, dismissNudge, weekDays, addDays, isoToday,
  personalKey, PERSONAL_PREFIX,
  type Habit,
} from './personalSpace';

const U = 'u1';
/** 固定的「今天」（2026-12-06 是周日），测试不依赖真实时钟 */
const T = '2026-12-06';

const mkHabit = (checks: string[]): Habit => ({ id: 'h1', name: '跑步', target: '', checks, createdAt: '' });

beforeEach(() => localStorage.clear());

describe('成长目标', () => {
  it('默认为空；新增后可以读回，进度默认 0、默认不挂接', () => {
    expect(listGrowthGoals(U)).toEqual([]);
    const list = addGrowthGoal(U, { title: '  学完质量统计  ' });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ title: '学完质量统计', progress: 0, on: null });
    expect(list[0].id).toBeTruthy();
    expect(list[0].createdAt).toBeTruthy();
    expect(listGrowthGoals(U)).toEqual(list);
  });

  it('标题必填：空白标题不会被添加', () => {
    expect(addGrowthGoal(U, { title: '   ' })).toEqual([]);
    expect(listGrowthGoals(U)).toEqual([]);
  });

  it('可以修改进度和标题；修改不存在的目标时列表不变', () => {
    const [g] = addGrowthGoal(U, { title: '读书' });
    const list = updateGrowthGoal(U, g.id, { progress: 40, title: ' 每周读书 ' });
    expect(list[0]).toMatchObject({ title: '每周读书', progress: 40 });
    expect(updateGrowthGoal(U, g.id, { progress: 70 })[0].progress).toBe(70);
    expect(updateGrowthGoal(U, 'nope', { progress: 99 })).toEqual(listGrowthGoals(U));
    expect(listGrowthGoals(U)[0].progress).toBe(70);
  });

  it('进度用滑块逐档拖动时，每一档都立即保存，重新打开仍是最后一步的值', () => {
    const [g] = addGrowthGoal(U, { title: '演讲' });
    for (const step of [10, 35, 60, 85]) {
      updateGrowthGoal(U, g.id, { progress: step });
      // 界面显示的值（返回值）与重新从设备读出的值一致
      expect(listGrowthGoals(U)[0].progress).toBe(step);
    }
    expect(JSON.parse(localStorage.getItem(personalKey('goals', U))!)[0].progress).toBe(85);
  });

  it('进度始终在 0–100 之间；无效进度和空白标题不覆盖原值', () => {
    const [g] = addGrowthGoal(U, { title: '写作' });
    updateGrowthGoal(U, g.id, { progress: 60 });
    expect(updateGrowthGoal(U, g.id, { progress: NaN })[0].progress).toBe(60);
    expect(updateGrowthGoal(U, g.id, { progress: 150 })[0].progress).toBe(100);
    expect(updateGrowthGoal(U, g.id, { title: '  ' })[0].title).toBe('写作');
  });

  it('可以挂接、改挂和取消挂接', () => {
    const [g] = addGrowthGoal(U, { title: '沟通', on: 'team-1' });
    expect(g.on).toBe('team-1');
    expect(updateGrowthGoal(U, g.id, { on: 'team-2' })[0].on).toBe('team-2');
    expect(updateGrowthGoal(U, g.id, { on: null })[0].on).toBeNull();
    updateGrowthGoal(U, g.id, { on: 'team-3' });
    expect(updateGrowthGoal(U, g.id, { on: '' })[0].on).toBeNull();
  });

  it('可以删除，其余目标保留', () => {
    const list = addGrowthGoal(U, { title: 'A' });
    const [a] = list;
    const two = addGrowthGoal(U, { title: 'B' });
    expect(removeGrowthGoal(U, a.id)).toEqual(two.slice(1));
    expect(listGrowthGoals(U).map(g => g.title)).toEqual(['B']);
    expect(removeGrowthGoal(U, 'nope')).toEqual(listGrowthGoals(U));
  });

  it('数据按用户 id 分开保存，key 以 tbh-personal- 开头并带用户 id', () => {
    addGrowthGoal(U, { title: '我的' });
    addGrowthGoal('u2', { title: '别人的' });
    expect(listGrowthGoals(U).map(g => g.title)).toEqual(['我的']);
    expect(listGrowthGoals('u2').map(g => g.title)).toEqual(['别人的']);
    expect(PERSONAL_PREFIX).toBe('tbh-personal-');
    expect(personalKey('goals', U)).toBe('tbh-personal-goals-u1');
    expect(localStorage.getItem(personalKey('goals', U))).toContain('我的');
  });
});

describe('习惯与连续天数', () => {
  it('新增习惯默认没有打卡记录；名称必填', () => {
    const list = addHabit(U, { name: ' 阅读 ', target: ' 每天 20 分钟 ' });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: '阅读', target: '每天 20 分钟', checks: [] });
    expect(addHabit(U, { name: '  ', target: '' })).toHaveLength(1);
    expect(listHabits(U)).toEqual(list);
  });

  it('可以删除习惯：其余习惯和它们的打卡记录保留；删除不存在的习惯时列表不变', () => {
    const [running] = addHabit(U, { name: '跑步', target: '' });
    const two = addHabit(U, { name: '阅读', target: '' });
    toggleHabitToday(U, two[1].id, T);
    const after = removeHabit(U, running.id);
    expect(after.map(h => h.name)).toEqual(['阅读']);
    expect(after[0].checks).toEqual([T]);
    expect(listHabits(U)).toEqual(after);
    expect(removeHabit(U, 'nope')).toEqual(after);
  });

  it('删除习惯后重新打开不会恢复；损坏的存储里删除不会写入数据', () => {
    const [h] = addHabit(U, { name: '跑步', target: '' });
    toggleHabitToday(U, h.id, T);
    removeHabit(U, h.id);
    expect(listHabits(U)).toEqual([]);
    localStorage.setItem(personalKey('habits', U), '{坏的');
    expect(removeHabit(U, 'h1')).toEqual([]);
    expect(localStorage.getItem(personalKey('habits', U))).toBe('{坏的');
  });

  it('今天打卡后再点一次会取消', () => {
    const [h] = addHabit(U, { name: '跑步', target: '每周 3 次' });
    expect(habitCheckedOn(h, T)).toBe(false);
    let list = toggleHabitToday(U, h.id, T);
    expect(list[0].checks).toEqual([T]);
    expect(habitCheckedOn(list[0], T)).toBe(true);
    list = toggleHabitToday(U, h.id, T);
    expect(list[0].checks).toEqual([]);
    expect(listHabits(U)[0].checks).toEqual([]);
  });

  it('打卡只影响指定的习惯；日期无效时什么都不做', () => {
    addHabit(U, { name: '跑步', target: '' });
    const list = addHabit(U, { name: '阅读', target: '' });
    const after = toggleHabitToday(U, list[0].id, T);
    expect(after[0].checks).toEqual([T]);
    expect(after[1].checks).toEqual([]);
    expect(toggleHabitToday(U, list[0].id, '不是日期')).toEqual(after);
    expect(toggleHabitToday(U, 'nope', T)).toEqual(after);
  });

  it('连续天数：今天打了卡，从今天往前数', () => {
    expect(habitStreak(mkHabit(['2026-12-06', '2026-12-05', '2026-12-04']), T)).toBe(3);
  });

  it('连续天数：今天还没打卡，从昨天往前数', () => {
    expect(habitStreak(mkHabit(['2026-12-05', '2026-12-04']), T)).toBe(2);
  });

  it('连续天数：中断后只数到中断处', () => {
    const habit = mkHabit(['2026-12-05', '2026-12-04', '2026-12-02', '2026-12-01', '2026-11-30']);
    expect(habitStreak(habit, T)).toBe(2);
    // 乱序、重复都不影响
    expect(habitStreak(mkHabit(['2026-12-05', '2026-12-04', '2026-12-05']), T)).toBe(2);
  });

  it('连续天数：今天和昨天都没打卡时为 0', () => {
    expect(habitStreak(mkHabit([]), T)).toBe(0);
    expect(habitStreak(mkHabit(['2026-12-04']), T)).toBe(0);
  });

  it('连续天数：跨月、跨年按日历计算', () => {
    expect(habitStreak(mkHabit(['2026-01-01', '2025-12-31', '2025-12-30']), '2026-01-01')).toBe(3);
    expect(habitStreak(mkHabit(['2024-03-01', '2024-02-29', '2024-02-28']), '2024-03-01')).toBe(3);
  });

  it('日期换算：加减天数与所在周的 7 天（周一到周日）', () => {
    expect(addDays('2026-12-06', -1)).toBe('2026-12-05');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('坏', 1)).toBe('');
    expect(weekDays('2026-12-06')).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(weekDays('2026-12-07')).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
    expect(weekDays('坏')).toEqual([]);
  });

  it('isoToday 用本地日历日：早上 7 点也算今天', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 6, 7, 30, 0));
      expect(isoToday()).toBe('2026-12-06');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('倒数日', () => {
  it('daysLeft：未来为正、当天为 0、过去为负', () => {
    expect(daysLeft('2026-12-26', T)).toBe(20);
    expect(daysLeft('2026-12-06', T)).toBe(0);
    expect(daysLeft('2026-12-01', T)).toBe(-5);
    expect(daysLeft('2027-01-01', T)).toBe(26);
  });

  it('daysLeft：日期无效时返回 NaN', () => {
    expect(daysLeft('2026-02-30', T)).toBeNaN();
    expect(daysLeft('', T)).toBeNaN();
    expect(daysLeft('2026-12-26', '坏')).toBeNaN();
  });

  it('可以新增和删除，按日期排序展示不影响存储', () => {
    const list = addCountdown(U, { name: '  年会  ', date: '2027-01-15' });
    expect(list[0]).toMatchObject({ name: '年会', date: '2027-01-15' });
    const two = addCountdown(U, { name: '发布', date: '2026-12-20' });
    expect(two.map(c => c.name)).toEqual(['年会', '发布']);
    expect(listCountdowns(U)).toEqual(two);
    expect(removeCountdown(U, two[0].id).map(c => c.name)).toEqual(['发布']);
    expect(removeCountdown(U, 'nope').map(c => c.name)).toEqual(['发布']);
  });

  it('名称或日期无效时不会被添加', () => {
    expect(addCountdown(U, { name: '  ', date: T })).toEqual([]);
    expect(addCountdown(U, { name: '年会', date: '' })).toEqual([]);
    expect(addCountdown(U, { name: '年会', date: '2026-02-30' })).toEqual([]);
    expect(localStorage.length).toBe(0);
  });
});

describe('挂接提示的 7 天规则', () => {
  it('没有任何目标时不提示', () => {
    expect(shouldNudge(U, T)).toBe(false);
  });

  it('有未挂接的目标且从未关闭过 → 提示', () => {
    addGrowthGoal(U, { title: '学习', on: 'team-1' });
    expect(shouldNudge(U, T)).toBe(false);
    addGrowthGoal(U, { title: '写作' });
    expect(shouldNudge(U, T)).toBe(true);
  });

  it('关闭后 7 天内不再提示，超过 7 天（第 8 天）重新提示', () => {
    addGrowthGoal(U, { title: '学习' });
    dismissNudge(U, T);
    expect(shouldNudge(U, T)).toBe(false);
    expect(shouldNudge(U, '2026-12-12')).toBe(false);
    expect(shouldNudge(U, '2026-12-13')).toBe(false); // 第 7 天
    expect(shouldNudge(U, '2026-12-14')).toBe(true); // 第 8 天
  });

  it('全部挂接后不再提示，不需要关闭', () => {
    addGrowthGoal(U, { title: '学习' });
    expect(shouldNudge(U, T)).toBe(true);
    const [g] = listGrowthGoals(U);
    updateGrowthGoal(U, g.id, { on: 'team-1' });
    expect(shouldNudge(U, T)).toBe(false);
  });

  it('关闭记录按用户分开', () => {
    addGrowthGoal(U, { title: '学习' });
    addGrowthGoal('u2', { title: '学习' });
    dismissNudge(U, T);
    expect(shouldNudge(U, T)).toBe(false);
    expect(shouldNudge('u2', T)).toBe(true);
  });
});

describe('损坏数据容错', () => {
  it('JSON 解析失败时当作空数据', () => {
    localStorage.setItem(personalKey('goals', U), '{坏的');
    localStorage.setItem(personalKey('habits', U), '{坏的');
    localStorage.setItem(personalKey('countdowns', U), '{坏的');
    expect(listGrowthGoals(U)).toEqual([]);
    expect(listHabits(U)).toEqual([]);
    expect(listCountdowns(U)).toEqual([]);
  });

  it('存的内容不是数组时当作空数据', () => {
    localStorage.setItem(personalKey('goals', U), JSON.stringify({ title: '不是数组' }));
    localStorage.setItem(personalKey('habits', U), '"坏"');
    localStorage.setItem(personalKey('countdowns', U), 'null');
    expect(listGrowthGoals(U)).toEqual([]);
    expect(listHabits(U)).toEqual([]);
    expect(listCountdowns(U)).toEqual([]);
  });

  it('列表里有坏项时：丢弃坏项、修复其余字段', () => {
    localStorage.setItem(personalKey('goals', U), JSON.stringify([
      null, '坏', { id: 'g1' }, { title: '没有 id' },
      { id: 'g2', title: '有效', progress: 'x', on: 5 },
      { id: 'g3', title: '越界', progress: 999 },
    ]));
    expect(listGrowthGoals(U)).toEqual([
      expect.objectContaining({ id: 'g2', title: '有效', progress: 0, on: null, createdAt: '' }),
      expect.objectContaining({ id: 'g3', title: '越界', progress: 100 }),
    ]);
  });

  it('习惯的打卡记录损坏时，按没有打卡处理', () => {
    localStorage.setItem(personalKey('habits', U), JSON.stringify([
      { id: 'h1', name: '跑步', checks: '坏' },
      { id: 'h2', name: '阅读', checks: [T, 5, null] },
    ]));
    const habits = listHabits(U);
    expect(habits).toHaveLength(2);
    expect(habits[0].checks).toEqual([]);
    expect(habits[1].checks).toEqual([T]);
    expect(habitStreak(habits[1], T)).toBe(1);
  });

  it('提示的关闭记录损坏时，视为从未关闭', () => {
    addGrowthGoal(U, { title: '学习' });
    localStorage.setItem(personalKey('nudge', U), '{坏的');
    expect(shouldNudge(U, T)).toBe(true);
    localStorage.setItem(personalKey('nudge', U), JSON.stringify({ dismissedOn: '坏' }));
    expect(shouldNudge(U, T)).toBe(true);
    localStorage.setItem(personalKey('nudge', U), '"坏"');
    expect(shouldNudge(U, T)).toBe(true);
  });

  it('写入坏数据后可以恢复：新增会用正常数据替换坏数据', () => {
    localStorage.setItem(personalKey('goals', U), '{坏的');
    const list = addGrowthGoal(U, { title: '重新开始' });
    expect(listGrowthGoals(U)).toEqual(list);
  });

  it('未登录（没有用户 id）时不读也不写', () => {
    expect(listGrowthGoals('')).toEqual([]);
    expect(listHabits('')).toEqual([]);
    expect(listCountdowns('')).toEqual([]);
    expect(addGrowthGoal('', { title: 'x' })).toEqual([]);
    expect(addHabit('', { name: 'x', target: '' })).toEqual([]);
    expect(toggleHabitToday('', 'h1', T)).toEqual([]);
    expect(removeHabit('', 'h1')).toEqual([]);
    expect(addCountdown('', { name: 'x', date: T })).toEqual([]);
    expect(removeCountdown('', 'c1')).toEqual([]);
    dismissNudge('', T);
    expect(shouldNudge('', T)).toBe(false);
    expect(localStorage.length).toBe(0);
  });
});
