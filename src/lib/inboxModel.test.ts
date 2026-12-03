import { describe, it, expect } from 'vitest';
import { buildInboxItems, snoozeTargetTs, snoozeItem, getSnoozeMap, dismissItem, isDismissed, type InboxItem } from './inboxModel';
import type { Task, Goal, Comment } from '@/types';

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
  ],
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
