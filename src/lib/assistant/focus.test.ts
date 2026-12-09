/**
 * 个人聚焦：几条规则的单元测试
 * - 贴合度的构成明细（每个任务是否属于团队主业务）
 * - 逾期提示点开的那一条任务
 * - 开场问候里的喜讯（个人界面不显示团队喜讯）
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setFeature, setMaster } from './core';
import { alignmentRows, alignmentScope, computeAlignment, mostUrgentOverdue, setMainCategories, DEFAULT_MAIN_CATEGORIES, type AssistantTask, type WinItem } from './priorities';
import { greetingNews, winsNewsLine, gardenNewsLine, teamNewsLine, quoteLibsFor, quoteLibsForPick } from './greeting';
import { mergeWins } from './feedback';

const T = '2026-12-09';
const task = (id: string, extra: Partial<AssistantTask> = {}): AssistantTask => ({ id, title: `任务${id}`, status: 'todo', leaderId: 'u1', updatedAt: '2026-12-08T08:00:00Z', ...extra });
const win = (id: string, title: string): WinItem => ({ id, title, when: '刚才', goalId: null, kind: 'task' });

beforeEach(() => { localStorage.clear(); setMainCategories(DEFAULT_MAIN_CATEGORIES); setMaster(true); });
afterEach(() => { setFeature('focus', true); });

describe('贴合度的构成明细', () => {
  const tasks = [
    task('a', { category: '公司重点业务' }),                                   // 主业务，未完成
    task('b', { category: '日常事务' }),                                       // 不属于主业务，未完成
    task('c', { category: '2 部门重点业务', status: 'done', completedAt: '2026-12-07T08:00:00Z' }), // 主业务，本周完成
    task('d', { status: 'done', completedAt: '2026-11-01T08:00:00Z' }),        // 很久以前完成的，不在统计范围内
    task('e', { status: 'cancelled' }),                                        // 已取消的不算
  ];

  it('统计范围内的每个任务都有一行，写明是否属于团队主业务', () => {
    const rows = alignmentRows(tasks, DEFAULT_MAIN_CATEGORIES, T);
    expect(rows.map(r => [r.id, r.isMain, r.category])).toEqual([
      ['a', true, '公司重点业务'],
      ['b', false, '日常事务'],
      ['c', true, '部门重点业务'],
    ]);
  });

  it('明细的行数和属于主业务的行数，与贴合度的数字对得上', () => {
    const rows = alignmentRows(tasks, DEFAULT_MAIN_CATEGORIES, T);
    const alignment = computeAlignment(tasks, DEFAULT_MAIN_CATEGORIES, T);
    expect(rows.length).toBe(alignment.total);
    expect(rows.filter(r => r.isMain).length).toBe(alignment.main);
    expect(alignment.pct).toBe(67);
  });

  it('没有分类的任务归为「未分类」，不算主业务', () => {
    const rows = alignmentRows([task('x')], DEFAULT_MAIN_CATEGORIES, T);
    expect(rows).toEqual([{ id: 'x', title: '任务x', category: '未分类', isMain: false, status: 'todo' }]);
  });

  it('统计范围与原来的算法相同：未完成的任务 + 最近 7 天完成的任务', () => {
    expect(alignmentScope(tasks, T).map(t => t.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('逾期提示点开的那一条任务', () => {
  it('在已逾期的未完成任务里，选截止日期最早的一件', () => {
    const picked = mostUrgentOverdue([
      task('later', { dueDate: '2026-12-07' }),
      task('earlier', { dueDate: '2026-12-01' }),
      task('middle', { dueDate: '2026-12-05' }),
    ], T);
    expect(picked?.id).toBe('earlier');
  });

  it('截止日期相同时，更紧急的在前', () => {
    const picked = mostUrgentOverdue([
      task('low', { dueDate: '2026-12-01', priority: 'low' }),
      task('urgent', { dueDate: '2026-12-01', priority: 'urgent' }),
    ], T);
    expect(picked?.id).toBe('urgent');
  });

  it('已完成、已取消、没有截止日期、今天才到期的都不算', () => {
    const picked = mostUrgentOverdue([
      task('done', { dueDate: '2026-12-01', status: 'done' }),
      task('cancelled', { dueDate: '2026-12-01', status: 'cancelled' }),
      task('nodate'),
      task('today', { dueDate: T }),
    ], T);
    expect(picked).toBeNull();
    expect(mostUrgentOverdue([], T)).toBeNull();
  });
});

describe('开场问候里的喜讯', () => {
  const wins = [win('t1', '交方案')];

  it('可以使用团队内容时：本人选择了「团队喜讯」才显示，内容与原来相同', () => {
    expect(greetingNews({ showTeamNews: true, teamNewsWanted: true, gardenNow: 3, gardenGoal: 12, wins })).toBe(teamNewsLine(3, 12, wins));
    expect(greetingNews({ showTeamNews: true, teamNewsWanted: false, gardenNow: 3, gardenGoal: 12, wins })).toBe('');
    expect(teamNewsLine(3, 12, [])).toBe(gardenNewsLine(3, 12));
  });

  it('只使用个人界面时：不显示团队花园，改为本人今天做成的事', () => {
    expect(greetingNews({ showTeamNews: false, teamNewsWanted: true, gardenNow: 9, gardenGoal: 12, wins })).toBe(winsNewsLine(wins));
    expect(winsNewsLine(wins)).toBe('今天已经做成了 1 件事，最近的一件是「交方案」。');
  });

  it('只使用个人界面且今天还没有做成的事：不显示喜讯，由界面显示所选内容库里的一句话', () => {
    expect(greetingNews({ showTeamNews: false, teamNewsWanted: true, gardenNow: 9, gardenGoal: 12, wins: [] })).toBe('');
    expect(winsNewsLine([])).toBe('');
  });

  it('个人界面的问候设置里没有「团队喜讯」这一项', () => {
    expect(quoteLibsFor(true).some(l => l.k === 'team')).toBe(true);
    expect(quoteLibsFor(false).some(l => l.k === 'team')).toBe(false);
    expect(quoteLibsFor(false).length).toBe(quoteLibsFor(true).length - 1);
  });

  it('个人界面里「团队喜讯」不参与轮换；本人只选了它时，改用默认的几类', () => {
    expect(quoteLibsForPick(['team', 'fun'], false)).toEqual(['fun']);
    expect(quoteLibsForPick(['team'], false)).toEqual(['quality', 'peer', 'fun', 'classic']);
    expect(quoteLibsForPick(['team', 'fun'], true)).toEqual(['team', 'fun']);
  });
});

describe('「做成的事」里可以点开的任务', () => {
  it('由任务推算出来的条目带任务编号；已记录的条目在记录了任务编号时也带上', () => {
    const list = mergeWins(
      [{ ts: 1, title: '已记录', when: '刚才', goalId: null, taskId: 'r1' }, { ts: 2, title: '旧记录', when: '刚才', goalId: null }],
      [{ id: 't1', title: '完成任务', goalId: null, when: '今天' }],
      1000,
    );
    expect(list.map(w => [w.kind, w.taskId ?? null])).toEqual([['record', 'r1'], ['record', null], ['task', null]]);
    // 推算出来的条目，编号就是任务编号
    expect(list[2].id).toBe('t1');
  });
});
