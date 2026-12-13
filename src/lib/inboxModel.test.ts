import { describe, it, expect, beforeEach } from 'vitest';
import { buildInboxItems, snoozeTargetTs, snoozeItem, getSnoozeMap, getDismissMap, dismissItem, inboxStorage, isDismissed, type InboxItem, type InboxSource } from './inboxModel';
import type { Task, Goal, Comment } from '@/types';
import type { RiskAlert } from '@/lib/ai/aiMorningBriefing';

const NOW = new Date(2026, 11, 3, 10); // 2026-12-03 周四
const TODAY = '2026-12-03';
const task = (o: Partial<Task>): Task => ({ id: 'x', title: '', status: 'todo', leaderId: 'u1', supporterIds: [], blockedBy: [], ...o } as Task);

const base = {
  tasks: [
    task({ id: 't1', title: '逾期任务', dueDate: '2026-12-01' }),
    task({ id: 't2', title: '今日任务', dueDate: TODAY }),
    task({ id: 't3', title: '阻塞任务', status: 'blocked', blockedBy: ['t9'] }),
    task({ id: 't4', title: '别人的', dueDate: '2026-12-01', leaderId: 'u2' }),
    task({ id: 't5', title: '已完成', status: 'done', dueDate: '2026-12-01' }),
  ],
  goals: [
    { id: 'g1', title: '待审批目标', approvalStatus: 'pending', leaderId: 'u2', supporterIds: [] },
    { id: 'g2', title: '草稿目标', approvalStatus: 'draft', leaderId: 'u2', supporterIds: [] },
  ] as unknown as Goal[],
  comments: [
    { id: 'c1', itemId: 't2', itemType: 'task', content: '请看一下', memberName: '姜曼', mentionedMemberIds: ['u1'], isRead: false },
    { id: 'c2', itemId: 't2', itemType: 'task', content: '已读的', memberName: '姜曼', mentionedMemberIds: ['u1'], isRead: true },
    { id: 'c3', itemId: 't2', itemType: 'task', content: '别人的', memberName: '姜曼', mentionedMemberIds: ['u9'], isRead: false },
  ] as unknown as Comment[],
  risks: [
    { itemId: 't1', itemTitle: '逾期任务', riskType: 'overdue', severity: 'critical', description: '已逾期' },
    { itemId: 't4', itemTitle: '别人的', riskType: 'overdue', severity: 'high', description: '' },
  ] satisfies RiskAlert[],
  userId: 'u1',
  isAdmin: true,
  today: TODAY,
};

describe('buildInboxItems', () => {
  it('只聚合与"我"相关的条目，排除别人的与已完成的', () => {
    const items = buildInboxItems(base, {}, {}, NOW.getTime());
    const ids = items.map(i => `${i.kind}:${i.id}`).sort();
    expect(ids).toEqual(expect.arrayContaining(['overdue:t1', 'dueToday:t2', 'blocked:t3', 'mention:c1', 'approval:g1', 'risk:t1']));
    expect(ids.some(x => x.includes('t4'))).toBe(false);
    expect(ids.some(x => x.includes('t5'))).toBe(false);
    expect(ids.some(x => x.includes('c2'))).toBe(false);
    expect(ids.some(x => x.includes('c3'))).toBe(false);
    expect(ids.some(x => x.includes('g2'))).toBe(false);
  });

  it('按优先级排序（逾期/今日/@我/严重风险在前）', () => {
    const items = buildInboxItems(base, {}, {}, NOW.getTime());
    for (let i = 1; i < items.length; i++) expect(items[i].priority).toBeGreaterThanOrEqual(items[i - 1].priority);
    expect(items[0].priority).toBe(1);
  });

  it('非管理员看不到待审批目标', () => {
    const items = buildInboxItems({ ...base, isAdmin: false }, {}, {}, NOW.getTime());
    expect(items.some(i => i.kind === 'approval')).toBe(false);
  });

  it('已忽略 / 已稍后的非任务条目不再出现；任务类不受影响', () => {
    const dismiss = {}; const item: InboxItem = { id: 'c1', kind: 'mention', title: '', detailType: 'task', detailId: 't2', taskId: null, commentId: 'c1', priority: 1, goalId: null, goalTitle: null, goalProgress: null };
    dismissItem(item, {
      getItem: (k: string) => k === 'tbh-inbox-dismiss' ? JSON.stringify(dismiss) : null,
      setItem: (_k: string, v: string) => { Object.assign(dismiss, JSON.parse(v)); },
      removeItem: () => {},
    } as unknown as Storage);
    const items = buildInboxItems(base, {}, dismiss, NOW.getTime());
    expect(items.some(i => i.kind === 'mention')).toBe(false);
    expect(items.some(i => i.kind === 'overdue')).toBe(true);
  });

  it('无用户时为空', () => {
    expect(buildInboxItems({ ...base, userId: undefined }, {}, {}, NOW.getTime())).toEqual([]);
  });
});

describe('已删除的事项不再出现在清单里', () => {
  const DELETED = { deletedAt: '2026-12-02T08:00:00.000Z' };
  const goal = (o: Partial<Goal>): Goal => ({
    id: 'g0', title: '', description: '', type: 'okr', status: 'in_progress', priority: 'medium', parentId: null, level: 0,
    category: '', appType: 'personal', startDate: '', endDate: '', leaderId: 'u2', supporterIds: [], tags: [], keyResults: [],
    selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', progress: 0, discussionThreadId: null,
    summary: '', teamId: '__default__', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', ...o,
  });
  const comment = (o: Partial<Comment>): Comment => ({
    id: 'c0', teamId: '__default__', itemId: 't1', itemType: 'task', memberId: 'u2', memberName: '姜曼', content: '请看一下',
    mentionedMemberIds: ['u1'], isRead: false, followUpRequired: false, followUpStatus: 'none', createdAt: '2026-12-03T01:00:00.000Z', ...o,
  });
  /** 在 base 上替换一部分数据；risks 默认为空，需要时单独传入 */
  const source = (patch: Partial<InboxSource> = {}): InboxSource => ({ ...base, ...patch, risks: patch.risks ?? [] });
  const kindsOf = (src: InboxSource) => buildInboxItems(src, {}, {}, NOW.getTime()).map(i => `${i.kind}:${i.id}`);

  it('已删除的任务不生成条目（逾期、今日到期、阻塞都不生成），其他任务照常', () => {
    const ids = kindsOf(source({ tasks: [
      task({ id: 'd1', title: '已删除的逾期任务', dueDate: '2026-12-01', ...DELETED }),
      task({ id: 'd2', title: '已删除的今日任务', dueDate: TODAY, ...DELETED }),
      task({ id: 'd3', title: '已删除的阻塞任务', status: 'blocked', blockedBy: ['t9'], ...DELETED }),
      task({ id: 't1', title: '逾期任务', dueDate: '2026-12-01' }),
      task({ id: 't2', title: '今日任务', dueDate: TODAY }),
      task({ id: 't3', title: '阻塞任务', status: 'blocked', blockedBy: ['t9'] }),
    ] }));
    expect(ids).toEqual(expect.arrayContaining(['overdue:t1', 'dueToday:t2', 'blocked:t3']));
    expect(ids.some(x => x.includes('d1'))).toBe(false);
    expect(ids.some(x => x.includes('d2'))).toBe(false);
    expect(ids.some(x => x.includes('d3'))).toBe(false);
  });

  it('已删除的目标不出现在待审批里', () => {
    const ids = kindsOf(source({ goals: [
      goal({ id: 'g1', title: '待审批目标', approvalStatus: 'pending' }),
      goal({ id: 'g9', title: '已删除的待审批目标', approvalStatus: 'pending', ...DELETED }),
    ] }));
    expect(ids).toContain('approval:g1');
    expect(ids.some(x => x.includes('g9'))).toBe(false);
  });

  it('任务关联的目标已删除时，任务条目照常显示，但不再带着这个目标', () => {
    const items = buildInboxItems(source({
      goals: [goal({ id: 'g9', title: '已删除的目标', progress: 40, ...DELETED })],
      tasks: [task({ id: 't1', title: '逾期任务', dueDate: '2026-12-01', goalId: 'g9' })],
    }), {}, {}, NOW.getTime());
    expect(items.find(i => i.id === 't1')).toMatchObject({ kind: 'overdue', id: 't1', goalId: null, goalTitle: null, goalProgress: null });
    expect(items.some(i => i.goalId === 'g9')).toBe(false);
  });

  const risk = (itemId: string, itemTitle: string): RiskAlert => ({ itemId, itemTitle, riskType: 'overdue', severity: 'critical', description: '已逾期' });

  it('已删除的任务上的风险和 @我 不再收进来', () => {
    const ids = kindsOf(source({
      tasks: [task({ id: 'd1', title: '已删除的任务', dueDate: '2026-12-01', ...DELETED }), task({ id: 't1', title: '逾期任务', dueDate: '2026-12-01' })],
      risks: [risk('d1', '已删除的任务'), risk('t1', '逾期任务')],
      comments: [comment({ id: 'c9', itemId: 'd1', content: '已删除任务上的评论' }), comment({ id: 'c1', itemId: 't1' })],
    }));
    expect(ids).toEqual(expect.arrayContaining(['risk:t1', 'mention:c1']));
    expect(ids).not.toContain('risk:d1');
    expect(ids).not.toContain('mention:c9');
  });

  it('评论所在的目标已删除时，这条 @我 同样不再显示', () => {
    const ids = kindsOf(source({
      goals: [goal({ id: 'g9', ...DELETED })],
      comments: [comment({ id: 'c9', itemId: 'g9', itemType: 'goal' })],
    }));
    expect(ids).not.toContain('mention:c9');
  });

  it('没有删除标记的事项与原来完全一样', () => {
    expect(kindsOf(source({ risks: [risk('t1', '逾期任务')] }))).toEqual(
      expect.arrayContaining(['overdue:t1', 'dueToday:t2', 'blocked:t3', 'mention:c1', 'approval:g1', 'risk:t1']),
    );
  });
});

describe('目标锚点', () => {
  it('任务条目携带关联目标的标题与进度；无关联则为 null', () => {
    const src = {
      ...base,
      goals: [{ id: 'g9', title: 'Team & Leadership', progress: 40, status: 'in_progress', leaderId: 'u1', supporterIds: [] }] as unknown as Goal[],
      tasks: [task({ id: 't1', title: '逾期任务', dueDate: '2026-12-01', goalId: 'g9' }), task({ id: 't2', title: '今日任务', dueDate: TODAY })],
    };
    const items = buildInboxItems(src, {}, {}, NOW.getTime());
    const t1 = items.find(i => i.id === 't1')!;
    const t2 = items.find(i => i.id === 't2')!;
    expect(t1).toMatchObject({ goalId: 'g9', goalTitle: 'Team & Leadership', goalProgress: 40 });
    expect(t2).toMatchObject({ goalId: null, goalTitle: null, goalProgress: null });
  });
});

describe('snooze', () => {
  it('各选项的目标时间', () => {
    expect(snoozeTargetTs('3h', NOW)).toBe(new Date(2026, 11, 3, 13).getTime());
    expect(snoozeTargetTs('tonight', NOW)).toBe(new Date(2026, 11, 3, 20).getTime());
    expect(snoozeTargetTs('tomorrow', NOW)).toBe(new Date(2026, 11, 4, 9).getTime());
    expect(snoozeTargetTs('nextweek', NOW)).toBe(new Date(2026, 11, 7, 9).getTime()); // 下周一
  });

  it('snoozeItem 写入 map', () => {
    const store: Record<string, string> = {};
    const s = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
    const item: InboxItem = { id: 'r1', kind: 'risk', title: '', detailType: 'task', detailId: 'r1', taskId: null, commentId: null, priority: 2, goalId: null, goalTitle: null, goalProgress: null };
    snoozeItem(item, 'tonight', s, NOW);
    expect(getSnoozeMap(s).r1).toBe(new Date(2026, 11, 3, 20).getTime());
  });
});

describe('稍后提醒、忽略的记录按账号保存', () => {
  const item: InboxItem = { id: 't1', kind: 'overdue', title: '', detailType: 'task', detailId: 't1', taskId: 't1', commentId: null, priority: 1, goalId: null, goalTitle: null, goalProgress: null };
  beforeEach(() => { localStorage.clear(); });

  it('各个账号的记录互不影响', () => {
    dismissItem(item, inboxStorage('a'));
    expect(Object.keys(getDismissMap(inboxStorage('a')))).toEqual(['overdue:t1']);
    expect(getDismissMap(inboxStorage('b'))).toEqual({});
    expect(localStorage.getItem('tbh-inbox-dismiss:u:a')).not.toBeNull();
    expect(localStorage.getItem('tbh-inbox-dismiss')).toBeNull();
  });

  it('没有给出账号时，与原来一样按浏览器保存', () => {
    dismissItem(item, inboxStorage());
    expect(Object.keys(getDismissMap(inboxStorage()))).toEqual(['overdue:t1']);
    expect(localStorage.getItem('tbh-inbox-dismiss')).not.toBeNull();
  });

  it('以前按浏览器保存的记录仍然有效：这个账号还没有自己的记录时沿用；第一次写入时以旧记录为基础', () => {
    localStorage.setItem('tbh-inbox-dismiss', JSON.stringify({ 'mention:c1': 1700000000000 }));
    expect(getDismissMap(inboxStorage('a'))).toEqual({ 'mention:c1': 1700000000000 });
    dismissItem(item, inboxStorage('a'));
    expect(getDismissMap(inboxStorage('a'))).toEqual({ 'mention:c1': 1700000000000, 'overdue:t1': expect.any(Number) });
    // 旧记录原样保留，留给这台电脑上的其他账号
    expect(localStorage.getItem('tbh-inbox-dismiss')).toBe(JSON.stringify({ 'mention:c1': 1700000000000 }));
    expect(Object.keys(getDismissMap(inboxStorage('b')))).toEqual(['mention:c1']);
  });

  it('旧记录读不出来时直接用新的记录', () => {
    localStorage.setItem('tbh-inbox-snooze', '不是一份记录');
    snoozeItem(item, 'tonight', inboxStorage('a'), NOW);
    const until = getSnoozeMap(inboxStorage('a')).t1;
    expect(until).toBe(new Date(2026, 11, 3, 20).getTime());
    expect(JSON.parse(localStorage.getItem('tbh-inbox-snooze:u:a') || '{}')).toEqual({ t1: until });
  });
});
