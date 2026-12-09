/** 风险分析（按规则判断，不依赖 AI 服务） */
import { describe, it, expect } from 'vitest';
import { detectRuleRisks, overloadLimit, DEFAULT_STALLED_AFTER_DAYS, DEFAULT_OVERLOAD_THRESHOLD, type RuleRiskTask } from './ruleRisks';

const TODAY = '2026-12-09';
const task = (id: string, extra: Partial<RuleRiskTask> = {}): RuleRiskTask => ({
  id, title: id, status: 'todo', leaderId: 'u1', updatedAt: '2026-12-08T09:00:00Z', ...extra,
});
/** 按类别取出风险，便于断言 */
const of = (kind: string) => (list: ReturnType<typeof detectRuleRisks>) => list.filter(r => r.kind === kind);

describe('任务逾期', () => {
  it('截止日期早于今天的未完成任务算逾期，并写明天数', () => {
    const risks = detectRuleRisks({ tasks: [task('a', { dueDate: '2026-12-06' })], today: TODAY });
    expect(risks).toHaveLength(1);
    expect(risks[0]).toMatchObject({ kind: 'overdue', itemId: 'a', days: 3, text: '「a」已逾期 3 天' });
  });
  it('已完成、已取消、已删除的任务不算；截止日期是今天的不算', () => {
    const risks = detectRuleRisks({
      tasks: [
        task('done', { dueDate: '2026-12-01', status: 'done' }),
        task('cancelled', { dueDate: '2026-12-01', status: 'cancelled' }),
        task('deleted', { dueDate: '2026-12-01', deletedAt: '2026-12-02T00:00:00Z' }),
        task('today', { dueDate: TODAY }),
      ],
      today: TODAY,
    });
    expect(of('overdue')(risks)).toEqual([]);
  });
  it('逾期超过 7 天或紧急任务记为高严重程度，其余为中', () => {
    const risks = detectRuleRisks({
      tasks: [task('old', { dueDate: '2026-12-01' }), task('urgent', { dueDate: '2026-12-08', priority: 'urgent' }), task('recent', { dueDate: '2026-12-08' })],
      today: TODAY,
    });
    const byId = Object.fromEntries(risks.filter(r => r.kind === 'overdue').map(r => [r.itemId, r.severity]));
    expect(byId).toEqual({ old: 'high', urgent: 'high', recent: 'medium' });
  });
});

describe('被阻塞', () => {
  it('状态是阻塞，或者设有前置任务', () => {
    const risks = detectRuleRisks({
      tasks: [task('blocked', { status: 'blocked' }), task('dep', { blockedBy: ['x', 'y'] })],
      today: TODAY,
      stalledAfterDays: 100,
    });
    expect(of('blocked')(risks).map(r => r.text)).toEqual(['「blocked」处于阻塞状态', '「dep」被 2 个任务阻塞']);
  });
});

describe('长期没有进展', () => {
  it('距离上一次更新超过设定天数（默认 14 天）的未完成任务', () => {
    const risks = detectRuleRisks({
      tasks: [task('stale', { updatedAt: '2026-11-25T09:00:00Z' }), task('fresh', { updatedAt: '2026-12-08T09:00:00Z' })],
      today: TODAY,
    });
    expect(of('stalled')(risks)).toMatchObject([{ itemId: 'stale', days: 14, text: '「stale」已 14 天没有进展' }]);
    // 第 13 天还没有超过默认的 14 天
    expect(detectRuleRisks({ tasks: [task('almost', { updatedAt: '2026-11-26T09:00:00Z' })], today: TODAY })).toEqual([]);
  });
  it('没有更新时间时按创建时间算；两个时间都没有的不算', () => {
    const risks = detectRuleRisks({
      tasks: [task('created', { updatedAt: null, createdAt: '2026-11-20T08:00:00Z' }), task('none', { updatedAt: null, createdAt: null })],
      today: TODAY,
    });
    expect(of('stalled')(risks).map(r => r.itemId)).toEqual(['created']);
  });
  it('已经列为逾期的任务不再重复列为没有进展', () => {
    const risks = detectRuleRisks({ tasks: [task('both', { dueDate: '2026-11-01', updatedAt: '2026-11-01T08:00:00Z' })], today: TODAY });
    expect(risks.map(r => r.kind)).toEqual(['overdue']);
  });
  it('超过两倍设定天数的记为高严重程度', () => {
    const risks = detectRuleRisks({ tasks: [task('very', { updatedAt: '2026-10-01T08:00:00Z' })], today: TODAY });
    expect(of('stalled')(risks)[0].severity).toBe('high');
    expect(DEFAULT_STALLED_AFTER_DAYS).toBe(14);
  });
});

describe('负责人任务过多', () => {
  const many = (leaderId: string, n: number) => Array.from({ length: n }, (_, i) => task(`${leaderId}-${i}`, { leaderId }));

  it('未完成任务明显多于团队平均的负责人会被列出，并显示姓名', () => {
    const risks = detectRuleRisks({
      tasks: [...many('u1', 2), ...many('u2', 12)],
      today: TODAY,
      memberName: id => (id === 'u2' ? '刘玉含' : id),
    });
    expect(of('overload')(risks)).toEqual([
      { id: 'overload:u2', kind: 'overload', severity: 'medium', itemId: null, title: '刘玉含', text: '刘玉含有 12 项未完成的任务，任务过多', days: 0 },
    ]);
  });
  it('每个人的任务数差不多时不算过多', () => {
    const risks = detectRuleRisks({ tasks: [...many('u1', 9), ...many('u2', 9)], today: TODAY });
    expect(of('overload')(risks)).toEqual([]);
  });
  it('「过多」的起点不低于默认值，也不低于团队平均的 1.5 倍', () => {
    expect(overloadLimit([])).toBe(DEFAULT_OVERLOAD_THRESHOLD);
    expect(overloadLimit([2, 12])).toBe(11);
    expect(overloadLimit([2, 2])).toBe(DEFAULT_OVERLOAD_THRESHOLD);
  });
});

describe('排列与边界', () => {
  it('先按严重程度，再按类别（逾期、阻塞、没有进展、任务过多），同类里天数多的在前', () => {
    const risks = detectRuleRisks({
      tasks: [
        task('stalled-old', { leaderId: 'x1', updatedAt: '2026-09-01T08:00:00Z' }),
        task('overdue-short', { leaderId: 'x2', dueDate: '2026-12-08' }),
        task('overdue-long', { leaderId: 'x3', dueDate: '2026-12-01' }),
        task('blocked', { leaderId: 'x4', status: 'blocked' }),
        ...Array.from({ length: 4 }, (_, i) => task(`b-${i}`, { leaderId: 'busy' })),
      ],
      today: TODAY,
      overloadThreshold: 3,
    });
    expect(risks.map(r => r.itemId ?? r.kind)).toEqual(['overdue-long', 'stalled-old', 'overdue-short', 'blocked', 'overload']);
  });
  it('没有任务时返回空列表；只做判断，不改动传入的任务', () => {
    const tasks = [task('a', { dueDate: '2026-12-01' })];
    const copy = JSON.parse(JSON.stringify(tasks));
    expect(detectRuleRisks({ tasks: [], today: TODAY })).toEqual([]);
    detectRuleRisks({ tasks, today: TODAY });
    expect(tasks).toEqual(copy);
  });
});
