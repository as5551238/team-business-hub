import { describe, it, expect, beforeEach } from 'vitest';
import { rankPriorities, isMainCategory, normalizeCategory, computeAlignment, computeWins, setMainCategories, DEFAULT_MAIN_CATEGORIES } from './priorities';
import { pickQuote, inferContext, shouldShowGreeting, markGreetingSeen, type GreetingSettings, QUOTES, QUOTE_LIBS } from './greeting';
import { getFeatureState, setFeature, setMaster, isFeatureOn, FEATURE_KEYS, FEATURE_LABELS } from './core';

const ALL: GreetingSettings = { libs: QUOTE_LIBS.map(l => l.k), frequency: 'daily' };
const T = '2026-12-04'; // 周五

beforeEach(() => { localStorage.clear(); setMainCategories(DEFAULT_MAIN_CATEGORIES); });

describe('功能开关', () => {
  it('默认全部开启，且有对应的中文说明', () => {
    setMaster(true);
    for (const k of FEATURE_KEYS) { setFeature(k, true); expect(isFeatureOn(k)).toBe(true); expect(FEATURE_LABELS[k].length).toBeGreaterThan(1); }
  });
  it('总开关关闭时，所有新功能都不生效', () => {
    setMaster(false);
    for (const k of FEATURE_KEYS) expect(isFeatureOn(k)).toBe(false);
    setMaster(true);
  });
  it('单个功能可以独立关闭', () => {
    setFeature('greet', false);
    expect(isFeatureOn('greet')).toBe(false);
    expect(isFeatureOn('prio')).toBe(true);
  });
  it('开关设置会被保存', () => {
    setFeature('grow', false);
    expect(getFeatureState().on.grow).toBe(false);
    expect(JSON.parse(localStorage.getItem('tbh-assistant-features') || '{}').grow).toBe(false);
    setFeature('grow', true);
  });
});

describe('主业务分类', () => {
  it('去掉分类前的编号再匹配', () => {
    expect(normalizeCategory('2 公司重点业务')).toBe('公司重点业务');
    expect(isMainCategory('2 公司重点业务')).toBe(true);
    expect(isMainCategory('3 部门重点业务')).toBe(true);
    expect(isMainCategory('4 个人重点业务')).toBe(false);
    expect(isMainCategory('')).toBe(false);
  });
  it('团队可以自己设定哪些分类算主业务', () => {
    setMainCategories(['个人重点业务']);
    expect(isMainCategory('4 个人重点业务')).toBe(true);
    expect(isMainCategory('2 公司重点业务')).toBe(false);
  });
});

describe('优先级排序', () => {
  const base = { kind: 'task' as const, status: 'todo' };
  it('逾期越久越靠前', () => {
    const r = rankPriorities([{ ...base, id: 'a', title: '今天', dueDate: T }, { ...base, id: 'b', title: '逾期 5 天', dueDate: '2026-11-29' }, { ...base, id: 'c', title: '逾期 1 天', dueDate: '2026-12-03' }], T);
    expect(r.map(x => x.id)).toEqual(['b', 'c', 'a']);
  });
  it('写明排序原因', () => {
    const r = rankPriorities([{ ...base, id: 'a', title: 'x', dueDate: '2026-12-01' }, { ...base, id: 'b', title: 'y', dueDate: T, isMain: true }], T);
    expect(r.find(x => x.id === 'a')?.reasons[0]).toBe('逾期 3 天');
    expect(r.find(x => x.id === 'b')?.reasons).toContain('今天到期');
    expect(r.find(x => x.id === 'b')?.reasons).toContain('属于团队主业务');
  });
  it('业务闭环的关键动作排在最前', () => {
    const r = rankPriorities([{ ...base, id: 't', title: '逾期任务', dueDate: '2026-01-01' }, { id: 'l', title: '确认有效性', kind: 'loop' }], T);
    expect(r[0].id).toBe('l');
  });
  it('没有特别原因时给出说明', () => {
    const r = rankPriorities([{ ...base, id: 'a', title: 'x' }], T);
    expect(r[0].reasons).toEqual(['重要不紧急']);
  });
});

describe('主业务贴合度', () => {
  it('按任务分类计算百分比（含最近 7 天完成的任务）', () => {
    const tasks = [
      { id: '1', title: 'a', status: 'todo', category: '2 公司重点业务' },
      { id: '2', title: 'b', status: 'todo', category: '3 部门重点业务' },
      { id: '3', title: 'c', status: 'todo', category: '6 公司及部门常规业务' },
      { id: '4', title: 'd', status: 'done', category: '4 个人重点业务', completedAt: '2026-12-03T10:00:00' },
      { id: '5', title: 'e', status: 'done', category: '2 公司重点业务', completedAt: '2026-10-01T10:00:00' }, // 超出 7 天，不计
    ];
    const a = computeAlignment(tasks, DEFAULT_MAIN_CATEGORIES, T);
    expect(a.total).toBe(4); expect(a.main).toBe(2); expect(a.pct).toBe(50);
  });
  it('没有任务时为 0，不报错', () => { expect(computeAlignment([], DEFAULT_MAIN_CATEGORIES, T).pct).toBe(0); });
});

describe('最近做成的事', () => {
  it('只取最近 3 天完成的任务，并按时间倒序', () => {
    const r = computeWins([
      { id: 'a', title: '旧', status: 'done', completedAt: '2026-11-01T10:00:00' },
      { id: 'b', title: '昨', status: 'done', completedAt: '2026-12-03T10:00:00' },
      { id: 'c', title: '今', status: 'done', completedAt: '2026-12-04T09:00:00' },
      { id: 'd', title: '未完成', status: 'todo' },
    ], 3, T);
    expect(r.map(x => x.id)).toEqual(['c', 'b']);
    expect(r[1].when).toBe('昨天');
  });
});

describe('开场问候', () => {
  it('根据当天情况判断语境', () => {
    expect(inferContext({ overdue: 4, winsToday: 0, weekday: 3 })).toBe('busy');
    expect(inferContext({ overdue: 0, winsToday: 2, weekday: 3 })).toBe('smooth');
    expect(inferContext({ weekday: 1 })).toBe('monday');
    expect(inferContext({ weekday: 5 })).toBe('friday');
    expect(inferContext({ weekday: 2 })).toBe('usual');
  });
  it('选出的内容符合当天的语境', () => {
    const q = pickQuote(ALL, 'friday', 0);
    expect(q?.tags).toContain('friday');
  });
  it('内容库全部关闭时不显示', () => {
    expect(pickQuote({ libs: [], frequency: 'daily' }, 'usual')).toBeNull();
  });
  it('换一条会换内容', () => {
    expect(pickQuote(ALL, 'usual', 0)?.text).not.toBe(pickQuote(ALL, 'usual', 1)?.text);
  });
  it('每条内容都不引用真实人物', () => {
    for (const q of QUOTES) expect(q.text).not.toMatch(/[A-Z][a-z]+ [A-Z][a-z]+/); // 不出现英文人名
  });
  it('每天只显示一次；设为关闭后不再显示', () => {
    expect(shouldShowGreeting(ALL, T, 5)).toBe(true);
    markGreetingSeen(T);
    expect(shouldShowGreeting(ALL, T, 5)).toBe(false);
    expect(shouldShowGreeting({ ...ALL, frequency: 'off' }, '2026-12-05', 6)).toBe(false);
  });
  it('仅周一显示时，其他日子不显示', () => {
    expect(shouldShowGreeting({ ...ALL, frequency: 'monday' }, '2026-12-08', 1)).toBe(true);
    expect(shouldShowGreeting({ ...ALL, frequency: 'monday' }, '2026-12-09', 2)).toBe(false);
  });
});
