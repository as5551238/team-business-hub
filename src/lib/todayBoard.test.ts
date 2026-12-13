import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Activity, Comment, Goal, Member, Notification, Project, Task, TrackingRecord } from '@/types';
import { HELP_CLAIMED_PREFIX, HELP_PREFIX, buildRecognitionNotifications } from './interactions';
import { addDays, addHabit, habitCheckedOn, isoToday, listHabits, toggleHabitToday } from './personalSpace';
import TodayBoard from '@/components/dashboard/today/TodayBoard';
import HabitStrip from '@/components/dashboard/today/HabitStrip';
import RelatedStream from '@/components/dashboard/today/RelatedStream';
import {
  CAPTURE_TITLE_MAX, FOCUS_LIMIT, MENTION_WINDOW_DAYS, OVERLOAD_HINT, RELATED_SHOW_LIMIT, RELATED_UPDATE_DAYS,
  buildCapturePayload, buildRelatedStream, capturePriority, captureSource, commentMentionsMe, completeTaskAction,
  deriveInbox, dueState, focusCandidates, isPendingHome, mergeFocusExtra, pickFocus, purposeText, recentCaptures, suggestHome,
} from './todayBoard';

// ── 测试数据 ──

const TODAY = '2026-12-08';
const NOW = new Date('2026-12-08T10:00:00+08:00');

const task = (overrides: Partial<Task> = {}): Task => ({
  id: 't1', title: '普通任务', description: '', projectId: null, goalId: null, parentId: null,
  status: 'todo', priority: 'medium', leaderId: 'u1', supporterIds: [], tags: [], category: '',
  appType: 'personal', startDate: null, dueDate: null, reminderDate: null, completedAt: null,
  subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  teamId: '__default__', discussionThreadId: null, summary: '',
  createdAt: '2026-12-01T01:00:00.000Z', updatedAt: '2026-12-01T01:00:00.000Z',
  ...overrides,
});

const helpRequest = (overrides: Partial<Task> = {}): Task => task({ title: `${HELP_PREFIX}帮我核对报价单`, leaderId: 'u3', dueDate: '2026-12-15', ...overrides });

const goal = (overrides: Partial<Goal> = {}): Goal => ({
  id: 'g1', title: 'Q1 核心目标', description: '', type: 'okr', status: 'in_progress', priority: 'medium',
  parentId: null, level: 0, category: '', appType: 'personal', startDate: '2026-01-01', endDate: '2026-03-31',
  leaderId: 'u1', supporterIds: [], tags: [], keyResults: [], selectedKRIds: [], attachments: [],
  trackingRecords: [], repeatCycle: 'none', progress: 0, discussionThreadId: null, summary: '',
  teamId: '__default__', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const project = (overrides: Partial<Project> = {}): Project => ({
  id: 'p1', title: '供应商审核项目', description: '', goalId: null, parentId: null, status: 'in_progress',
  priority: 'medium', startDate: '2026-01-01', endDate: '2026-03-31', leaderId: 'u1', supporterIds: [],
  tags: [], category: '', appType: 'personal', attachments: [], trackingRecords: [], repeatCycle: 'none',
  taskCount: 0, progress: 0, discussionThreadId: null, summary: '', teamId: '__default__',
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const comment = (overrides: Partial<Comment> = {}): Comment => ({
  id: 'c1', teamId: '__default__', itemId: 't1', itemType: 'task', memberId: 'u2', memberName: '李四',
  content: '@张三 你看一下这份报告', mentionedMemberIds: [], isRead: false, followUpRequired: false,
  followUpStatus: 'none', createdAt: '2026-12-08T01:00:00.000Z',
  ...overrides,
});

const member = (overrides: Partial<Member> = {}): Member => ({
  id: 'u1', name: '张三', nickname: '三哥', wechatId: '', phone: '', email: '', role: 'member',
  department: '', avatar: '', status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
  ...overrides,
});

const ME = member({ role: 'admin' });
const MEMBERS: Member[] = [ME, member({ id: 'u2', name: '李四', nickname: '' }), member({ id: 'u3', name: '王五' })];

describe('今日焦点：挑哪几条', () => {
  it('先挑已逾期或今天到期的，再挑以后的', () => {
    const tasks = [
      task({ id: 'later-urgent', dueDate: '2026-12-20', priority: 'urgent' }),
      task({ id: 'today-low', dueDate: TODAY, priority: 'low' }),
      task({ id: 'overdue-low', dueDate: '2026-12-01', priority: 'low' }),
    ];
    expect(pickFocus(tasks, [], [], 'u1', TODAY).map(item => [item.task.id, item.due])).toEqual([
      ['overdue-low', 'overdue'], ['today-low', 'today'], ['later-urgent', 'later'],
    ]);
  });

  it('同一截止情况下按优先级排；优先级相同时，挂在目标或项目上的排前面', () => {
    const tasks = [
      task({ id: 'attached-medium', dueDate: '2026-12-20', priority: 'medium', projectId: 'p1' }),
      task({ id: 'free-high', dueDate: '2026-12-20', priority: 'high' }),
      task({ id: 'free-medium', dueDate: '2026-12-20', priority: 'medium' }),
      task({ id: 'attached-low', dueDate: '2026-12-20', priority: 'low', goalId: 'g1' }),
      task({ id: 'free-low', dueDate: '2026-12-20', priority: 'low' }),
      task({ id: 'free-urgent', dueDate: '2026-12-20', priority: 'urgent' }),
    ];
    expect(focusCandidates(tasks, [], [], 'u1', TODAY).map(item => item.task.id)).toEqual([
      'free-urgent', 'free-high', 'attached-medium', 'free-medium', 'attached-low', 'free-low',
    ]);
  });

  it('只看我负责或参与的、还没有完成的任务', () => {
    const tasks = [
      task({ id: 'leader', createdAt: '2026-12-03T01:00:00.000Z' }),
      task({ id: 'supporter', leaderId: 'u2', supporterIds: ['u1'], createdAt: '2026-12-02T01:00:00.000Z' }),
      task({ id: 'blocked', status: 'blocked', createdAt: '2026-12-01T01:00:00.000Z' }),
      task({ id: 'done', status: 'done' }),
      task({ id: 'cancelled', status: 'cancelled' }),
      task({ id: 'deleted', deletedAt: '2026-12-05T00:00:00.000Z' }),
      task({ id: 'others', leaderId: 'u2' }),
      task({ id: 'others-support', leaderId: 'u2', supporterIds: ['u3'] }),
    ];
    // 档位相同：创建早的在前
    expect(focusCandidates(tasks, [], [], 'u1', TODAY).map(item => item.task.id)).toEqual(['blocked', 'supporter', 'leader']);
    expect(pickFocus(tasks, [], [], '', TODAY)).toEqual([]);
  });

  it('最多 3 条，超过 3 条候选时需要提醒；正好 3 条时不提醒', () => {
    const five = ['a', 'b', 'c', 'd', 'e'].map((id, index) => task({ id, createdAt: `2026-12-0${index + 1}T01:00:00.000Z` }));
    const candidates = focusCandidates(five, [], [], 'u1', TODAY);
    expect(candidates).toHaveLength(5);
    expect(candidates.length > FOCUS_LIMIT).toBe(true);
    expect(pickFocus(five, [], [], 'u1', TODAY).map(item => item.task.id)).toEqual(['a', 'b', 'c']);
    expect(OVERLOAD_HINT).toBe('今天的事超过 3 件了，专注更少，完成更多');
    expect(focusCandidates(five.slice(0, 3), [], [], 'u1', TODAY).length > FOCUS_LIMIT).toBe(false);
  });

  it('每条写出「为了：某目标 · 某项目」', () => {
    expect(purposeText(task({ goalId: 'g1', projectId: 'p1' }), [goal()], [project()])).toBe('为了：Q1 核心目标 · 供应商审核项目');
    expect(purposeText(task({ goalId: 'g1' }), [goal()], [])).toBe('为了：Q1 核心目标');
    expect(purposeText(task({ projectId: 'p1' }), [], [project()])).toBe('为了：供应商审核项目');
    // 没有挂、挂的目标已删除或找不到时，不写这一行
    expect(purposeText(task(), [goal()], [project()])).toBe('');
    expect(purposeText(task({ goalId: 'g9' }), [goal()], [])).toBe('');
    expect(purposeText(task({ goalId: 'g1' }), [goal({ deletedAt: '2026-12-01T00:00:00.000Z' })], [])).toBe('');
    const [item] = pickFocus([task({ goalId: 'g1', projectId: 'p1', dueDate: TODAY })], [goal()], [project()], 'u1', TODAY);
    expect(item.purpose).toBe('为了：Q1 核心目标 · 供应商审核项目');
  });

  it('截止情况和勾选完成', () => {
    expect(dueState(task({ dueDate: '2026-12-07' }), TODAY)).toBe('overdue');
    expect(dueState(task({ dueDate: '2026-12-08T10:00:00.000Z' }), TODAY)).toBe('today');
    expect(dueState(task({ dueDate: '2026-12-09' }), TODAY)).toBe('later');
    expect(dueState(task({ dueDate: null }), TODAY)).toBe('later');
    expect(completeTaskAction('t9')).toEqual({ id: 't9', updates: { status: 'done' } });
  });
});

describe('收进任何东西', () => {
  it('内容含「急、今天、尽快、马上」时优先级为高，否则为中', () => {
    for (const text of ['这件事很急', '今天要交报告', '尽快回复客户', '马上处理']) expect(capturePriority(text)).toBe('high');
    for (const text of ['买一杯咖啡', '整理桌面', '']) expect(capturePriority(text)).toBe('medium');
  });

  const goals = [
    goal({ id: 'g1', title: 'Q1 核心目标', description: '本季度最重要的目标' }),
    goal({ id: 'g2', title: 'CNAS 认可申请' }),
    goal({ id: 'g-done', title: '已完成的目标', status: 'done' }),
    goal({ id: 'g-deleted', title: '已删除的目标', deletedAt: '2026-12-01T00:00:00.000Z' }),
  ];
  const projects = [
    project({ id: 'p1', title: '供应商审核项目', description: '客户来访前的准备工作' }),
    project({ id: 'p2', title: '新供应商导入流程' }),
  ];

  it('名称整句出现在内容里，就归到它上面（不分大小写）', () => {
    expect(suggestHome('推进 Q1 核心目标的评审', goals, projects)).toEqual({ kind: 'goal', id: 'g1', title: 'Q1 核心目标' });
    expect(suggestHome('整理 cnas 认可申请的材料', goals, projects)).toEqual({ kind: 'goal', id: 'g2', title: 'CNAS 认可申请' });
    expect(suggestHome('继续做供应商审核项目', goals, projects)).toEqual({ kind: 'project', id: 'p1', title: '供应商审核项目' });
  });

  it('名称或描述里的词出现在内容里，也算对上', () => {
    // 名称较长时，其中连续的 4 个字对上即可
    expect(suggestHome('整理新供应商导入的资料', goals, projects)).toEqual({ kind: 'project', id: 'p2', title: '新供应商导入流程' });
    // 描述里的词
    expect(suggestHome('准备客户来访前的准备工作', goals, projects)).toEqual({ kind: 'project', id: 'p1', title: '供应商审核项目' });
    // 名称里按空格分开的词
    expect(suggestHome('把核心目标再对一遍', goals, projects)).toEqual({ kind: 'goal', id: 'g1', title: 'Q1 核心目标' });
  });

  it('多个都对得上时，选对上得最多的那个', () => {
    // 「q1」只对上目标名称里的一个词；「供应商审核项目」整个名称都对上了
    expect(suggestHome('供应商审核项目 q1 目标', goals, projects)).toEqual({ kind: 'project', id: 'p1', title: '供应商审核项目' });
  });

  it('都对不上时返回 null；已完成、已删除的目标和项目不参与', () => {
    expect(suggestHome('买一杯咖啡', goals, projects)).toBeNull();
    expect(suggestHome('   ', goals, projects)).toBeNull();
    expect(suggestHome('已完成的目标和已删除的目标都要跟进', goals, projects)).toBeNull();
    expect(suggestHome('买一杯咖啡', undefined, undefined)).toBeNull();
  });

  it('创建的任务：标题是输入内容，负责人是我，今天截止，来源记在描述里，能归位就挂上', () => {
    const { payload, home } = buildCapturePayload({ text: '  今天整理供应商审核项目的材料  ', source: '微信', userId: 'u1', today: TODAY, teamId: 'team-1' }, goals, projects);
    expect(home).toEqual({ kind: 'project', id: 'p1', title: '供应商审核项目' });
    expect(payload.title).toBe('今天整理供应商审核项目的材料');
    expect(payload.leaderId).toBe('u1');
    expect(payload.supporterIds).toEqual([]);
    expect(payload.status).toBe('todo');
    expect(payload.dueDate).toBe(TODAY);
    expect(payload.startDate).toBe(TODAY);
    // 内容里有「今天」
    expect(payload.priority).toBe('high');
    expect(payload.description).toBe('来源：微信');
    expect(payload.projectId).toBe('p1');
    expect(payload.goalId).toBeNull();
    expect(payload.teamId).toBe('team-1');
    expect(payload.subtasks).toEqual([]);
  });

  it('归不到任何目标或项目时不挂，留给界面上显示「待归位」', () => {
    const { payload, home } = buildCapturePayload({ text: '买一杯咖啡', source: '手动', userId: 'u1', today: TODAY, teamId: '' }, goals, projects);
    expect(home).toBeNull();
    expect(payload.goalId).toBeNull();
    expect(payload.projectId).toBeNull();
    expect(payload.priority).toBe('medium');
    expect(payload.description).toBe('来源：手动');
    expect(payload.teamId).toBe('');
  });

  it('对上的是目标时挂在目标上', () => {
    const { payload, home } = buildCapturePayload({ text: '推进 Q1 核心目标的评审', source: '邮件', userId: 'u1', today: TODAY, teamId: '' }, goals, projects);
    expect(home?.kind).toBe('goal');
    expect(payload.goalId).toBe('g1');
    expect(payload.projectId).toBeNull();
  });

  it('标题最多 60 个字，不会把一个字符截成两半；优先级按完整内容判断', () => {
    const text = `${'填'.repeat(CAPTURE_TITLE_MAX)}这一条很急`;
    const long = buildCapturePayload({ text, source: '文档', userId: 'u1', today: TODAY, teamId: '' }, [], []);
    expect(long.payload.title).toHaveLength(CAPTURE_TITLE_MAX);
    expect(long.payload.priority).toBe('high');
    const emoji = buildCapturePayload({ text: '😀'.repeat(70), source: '图片', userId: 'u1', today: TODAY, teamId: '' }, [], []);
    expect(Array.from(emoji.payload.title)).toHaveLength(CAPTURE_TITLE_MAX);
    expect(emoji.payload.title).toBe('😀'.repeat(60));
  });

  it('分辨收进来的任务，以及哪些还没有归位', () => {
    expect(captureSource(task({ description: '来源：图片' }))).toBe('图片');
    expect(captureSource(task({ description: '来源：图片\n\n后来补充的说明' }))).toBe('图片');
    expect(captureSource(task())).toBeNull();
    expect(captureSource(null)).toBeNull();
    expect(isPendingHome(task({ description: '来源：微信' }))).toBe(true);
    expect(isPendingHome(task({ description: '来源：微信', projectId: 'p1' }))).toBe(false);
    expect(isPendingHome(task({ description: '来源：微信', goalId: 'g1' }))).toBe(false);
    expect(isPendingHome(task())).toBe(false);
  });

  it('最近收进：只列我负责的、还没有完成的收进任务，新的在前，最多 5 条', () => {
    const captured = (id: string, day: string, overrides: Partial<Task> = {}) => task({ id, description: '来源：微信', createdAt: `2026-12-${day}T01:00:00.000Z`, ...overrides });
    const list = recentCaptures([
      captured('c1', '01'), captured('c2', '07'), captured('c3', '06'),
      captured('c4', '05'), captured('c5', '04'), captured('c6', '03'),
      captured('done', '08', { status: 'done' }),
      captured('others', '08', { leaderId: 'u2' }),
      captured('deleted', '08', { deletedAt: '2026-12-08T00:00:00.000Z' }),
      task({ id: 'normal', createdAt: '2026-12-08T01:00:00.000Z' }),
    ], 'u1');
    expect(list.map(t => t.id)).toEqual(['c2', 'c3', 'c4', 'c5', 'c6']);
    expect(recentCaptures([], '')).toEqual([]);
  });
});

describe('需要我回应', () => {
  it('评论里有「@」加我的姓名或昵称，才算 @ 到我', () => {
    expect(commentMentionsMe(comment({ content: '@张三 你看一下' }), ME, 'u1')).toBe(true);
    expect(commentMentionsMe(comment({ content: '这件事@三哥来定' }), ME, 'u1')).toBe(true);
    expect(commentMentionsMe(comment({ content: '@李四 你看一下' }), ME, 'u1')).toBe(false);
    expect(commentMentionsMe(comment({ content: '随便说说' }), ME, 'u1')).toBe(false);
    // 姓名和昵称都是空的成员，不能因为内容里有「@」就算被 @ 到
    expect(commentMentionsMe(comment({ content: '随便@一下' }), member({ name: '', nickname: '' }), 'u9')).toBe(false);
    expect(commentMentionsMe(comment(), undefined, 'u1')).toBe(false);
    // 评论的提及名单里有我，也算（即使内容里没有写出我的名字）
    expect(commentMentionsMe(comment({ content: '请你确认一下', mentionedMemberIds: ['u1'] }), ME, 'u1')).toBe(true);
  });

  it('两类都列出来：@ 到我的评论，和别人发起、还没有人认领的求助', () => {
    const inbox = deriveInbox([comment()], [helpRequest({ id: 'h1', createdAt: '2026-12-07T01:00:00.000Z' })], MEMBERS, 'u1', NOW);
    expect(inbox).toEqual([
      {
        id: 'c1', kind: 'mention', fromId: 'u2', fromName: '李四', content: '@张三 你看一下这份报告',
        itemType: 'task', itemId: 't1', createdAt: '2026-12-08T01:00:00.000Z', taskId: null,
      },
      {
        id: 'h1', kind: 'help', fromId: 'u3', fromName: '王五', content: '帮我核对报价单',
        itemType: 'task', itemId: 'h1', createdAt: '2026-12-07T01:00:00.000Z', taskId: 'h1',
      },
    ]);
  });

  it('评论 @ 我：不算我自己发的、已经回复过的、30 天以前的', () => {
    const comments = [
      comment(),
      comment({ id: 'own', memberId: 'u1', memberName: '张三', content: '@张三 自己说的' }),
      // 在同一条目下，这条评论之后我回复过了
      comment({ id: 'c2', itemId: 't2', createdAt: '2026-12-06T01:00:00.000Z' }),
      comment({ id: 'reply-2', itemId: 't2', memberId: 'u1', memberName: '张三', content: '好的，我来看', createdAt: '2026-12-07T01:00:00.000Z' }),
      // 我只在另一个条目下回复过，不算
      comment({ id: 'c3', itemId: 't3', createdAt: '2026-12-06T01:00:00.000Z' }),
      comment({ id: 'reply-other', itemId: 't4', memberId: 'u1', memberName: '张三', content: '收到', createdAt: '2026-12-07T01:00:00.000Z' }),
      // 超过 30 天
      comment({ id: 'old', itemId: 't5', createdAt: '2026-10-01T01:00:00.000Z' }),
    ];
    expect(deriveInbox(comments, [], MEMBERS, 'u1', NOW).map(entry => entry.id)).toEqual(['c1', 'c3']);
  });

  it('我在这条评论之前说过话，不算已经回应', () => {
    const comments = [
      comment({ id: 'mine-before', memberId: 'u1', memberName: '张三', content: '我先说说想法', createdAt: '2026-12-05T01:00:00.000Z' }),
      comment({ id: 'ask-me', createdAt: '2026-12-06T01:00:00.000Z' }),
    ];
    expect(deriveInbox(comments, [], MEMBERS, 'u1', NOW).map(entry => entry.id)).toEqual(['ask-me']);
  });

  it('评论只要在最近 30 天内就算：正好 30 天前算，再早一分钟不算', () => {
    expect(MENTION_WINDOW_DAYS).toBe(30);
    const edge = new Date(NOW.getTime() - MENTION_WINDOW_DAYS * 86400000).toISOString();
    expect(deriveInbox([comment({ id: 'edge', createdAt: edge })], [], MEMBERS, 'u1', NOW)).toHaveLength(1);
    const before = new Date(new Date(edge).getTime() - 60000).toISOString();
    expect(deriveInbox([comment({ id: 'before', createdAt: before })], [], MEMBERS, 'u1', NOW)).toHaveLength(0);
  });

  it('求助：只列别人发起的、还没有人认领的', () => {
    const tasks = [
      helpRequest({ id: 'open' }),
      helpRequest({ id: 'mine', leaderId: 'u1' }),
      helpRequest({ id: 'claimed', supporterIds: ['u2'] }),
      helpRequest({ id: 'claimed-title', title: `${HELP_CLAIMED_PREFIX}帮我核对报价单` }),
      helpRequest({ id: 'done', status: 'done' }),
      helpRequest({ id: 'deleted', deletedAt: '2026-12-05T00:00:00.000Z' }),
      task({ id: 'normal', leaderId: 'u2', title: '张三帮我看看这个' }),
    ];
    const inbox = deriveInbox([], tasks, MEMBERS, 'u1', NOW);
    expect(inbox.map(entry => entry.id)).toEqual(['open']);
    expect(inbox[0]).toMatchObject({ kind: 'help', fromName: '王五', content: '帮我核对报价单', taskId: 'open' });
  });

  it('新的排在前面；没有登录用户时为空', () => {
    const inbox = deriveInbox(
      [comment({ id: 'older', createdAt: '2026-12-02T01:00:00.000Z' }), comment({ id: 'newer', createdAt: '2026-12-07T01:00:00.000Z' })],
      [helpRequest({ id: 'middle', createdAt: '2026-12-05T01:00:00.000Z' })],
      MEMBERS, 'u1', NOW,
    );
    expect(inbox.map(entry => entry.id)).toEqual(['newer', 'middle', 'older']);
    expect(deriveInbox([comment()], [helpRequest()], MEMBERS, '', NOW)).toEqual([]);
    expect(deriveInbox(undefined, undefined, undefined, 'u1', NOW)).toEqual([]);
  });
});

describe('今日焦点的补充清单', () => {
  const five = ['a', 'b', 'c', 'd', 'e'].map((id, index) => task({ id, createdAt: `2026-12-0${index + 1}T01:00:00.000Z` }));

  it('加进来的任务排在自动挑出的几条后面，按加入的先后排列，并标明是加进来的', () => {
    const candidates = focusCandidates(five, [], [], 'u1', TODAY);
    const merged = mergeFocusExtra(candidates, ['e', 'd']);
    expect(merged.map(item => item.task.id)).toEqual(['a', 'b', 'c', 'e', 'd']);
    expect(merged.map(item => item.pinned)).toEqual([false, false, false, true, true]);
    // 加进来的任务带上和自动挑选时一样的截止情况与「为了」
    expect(merged[3]).toMatchObject({ due: 'later', purpose: '', pinned: true });
  });

  it('清单是空的时候，只有自动挑出的几条', () => {
    const candidates = focusCandidates(five, [], [], 'u1', TODAY);
    expect(mergeFocusExtra(candidates, []).map(item => item.task.id)).toEqual(['a', 'b', 'c']);
    expect(mergeFocusExtra(candidates, undefined)).toEqual(candidates.slice(0, FOCUS_LIMIT).map(item => ({ ...item, pinned: false })));
    expect(mergeFocusExtra([], ['a'])).toEqual([]);
  });

  it('已经在焦点里的、已经完成或删除的、找不到的任务不会被重复加进来', () => {
    const tasks = [
      task({ id: 'a' }),
      task({ id: 'b' }),
      task({ id: 'done', status: 'done' }),
      task({ id: 'cancelled', status: 'cancelled' }),
      task({ id: 'deleted', deletedAt: '2026-12-05T00:00:00.000Z' }),
    ];
    const candidates = focusCandidates(tasks, [], [], 'u1', TODAY);
    expect(mergeFocusExtra(candidates, ['a', 'done', 'cancelled', 'deleted', 'nope', '', 'b']).map(item => item.task.id)).toEqual(['a', 'b']);
    // 不再是我负责或参与的，也不再显示
    expect(focusCandidates([{ ...task({ id: 'gone' }), leaderId: 'u2', supporterIds: [] }], [], [], 'u1', TODAY)).toEqual([]);
  });
});

describe('与我相关', () => {
  /** 固定的「现在」：2026-12-09（周三）上午 10 点，按本地时间构造，不受运行环境的时区影响 */
  const NOW = new Date(2026, 11, 9, 10, 0, 0);
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0, 0).toISOString();

  const tracking = (overrides: Partial<TrackingRecord> = {}): TrackingRecord => ({
    id: 'r1', date: TODAY, content: '已核对一半', result: '', recordedBy: 'u2', createdAt: at(8, 15), ...overrides,
  });

  const activity = (overrides: Partial<Activity> = {}): Activity => ({
    id: 'a1', memberId: 'u2', action: '创建', targetType: 'task', targetId: 't9', targetTitle: '新任务', details: '', createdAt: at(9, 8), ...overrides,
  });

  /** 用 interactions.ts 里的真实格式生成一条认可通知。role = received 是别人送给我的，sent 是我送给别人的 */
  const recognition = (role: 'received' | 'sent', createdAt: string, context?: { type: 'project' | 'goal'; id: string; title: string }): Notification => {
    const pair = buildRecognitionNotifications({
      recipientId: role === 'received' ? 'u1' : 'u3',
      recipientName: role === 'received' ? '张三' : '王五',
      senderId: role === 'received' ? 'u2' : 'u1',
      senderName: role === 'received' ? '李四' : '张三',
      type: '帮了大忙',
      note: '帮我及时改好了报告',
      context: context ?? null,
      today: '2026-12-09',
      createdAt,
    });
    // 生成的是「新增通知」用的数据，补上默认的未读状态后就是一条通知
    return { ...(role === 'received' ? pair[0] : pair[1]), read: false };
  };

  it('评论、别人对我负责的任务做过的更新、认可合在一起，新的在前；每条写明谁、做了什么、针对哪条事项、什么时候', () => {
    const tasks = [
      task({ id: 't1', title: '核对报价单' }),
      task({ id: 't2', title: '整理检验记录', trackingRecords: [tracking()] }),
      task({ id: 't9', title: '新任务' }),
    ];
    const goals = [goal({ id: 'g1', title: 'Q1 核心目标' })];
    const projects = [project({ id: 'p1', title: '供应商审核项目' })];
    const comments = [
      comment({ id: 'c1', itemId: 't1', itemType: 'task', createdAt: at(9, 8) }),
      comment({ id: 'c2', itemId: 'g1', itemType: 'goal', memberId: 'u3', memberName: '王五', content: '目标方向想再对一下', createdAt: at(7, 9) }),
    ];
    const notifications = [
      recognition('received', at(8, 16), { type: 'project', id: 'p1', title: '供应商审核项目' }),
      recognition('sent', at(6, 10)),
    ];
    const items = buildRelatedStream({ tasks, goals, projects, comments, notifications, members: MEMBERS, activities: [activity()] }, 'u1', NOW);

    expect(items.map(item => [item.kind, item.id])).toEqual([
      ['comment', 'comment:c1'],
      ['task-update', 'activity:a1'],
      ['recognition', `recognition:${notifications[0].id}`],
      ['task-update', 'tracking:r1'],
      ['comment', 'comment:c2'],
      ['recognition', `recognition:${notifications[1].id}`],
    ]);
    expect(items[0]).toEqual({
      id: 'comment:c1', kind: 'comment', at: at(9, 8), whoId: 'u2', who: '李四', mine: false, what: '发表了评论',
      itemType: 'task', itemId: 't1', itemTitle: '核对报价单', detail: '@张三 你看一下这份报告',
    });
    // 别人创建的任务交给了我负责
    expect(items[1]).toMatchObject({ who: '李四', what: '创建了任务并交给你负责', itemType: 'task', itemId: 't9', itemTitle: '新任务' });
    // 别人添加的跟进记录
    expect(items[3]).toMatchObject({ who: '李四', what: '添加了跟进记录', itemId: 't2', itemTitle: '整理检验记录', detail: '已核对一半' });
    // 我收到的认可：事项取自通知指向的项目
    expect(items[2]).toMatchObject({
      who: '李四', mine: false, what: '送给你一份认可', itemType: 'project', itemId: 'p1', itemTitle: '供应商审核项目', detail: '帮了大忙：帮我及时改好了报告',
    });
    // 我送出的认可：谁是「我」，没有关联事项
    expect(items[5]).toMatchObject({ who: '张三', mine: true, what: '认可了 王五', itemType: null, itemId: null, itemTitle: '' });
    expect(items.every(item => item.at)).toBe(true);
  });

  it('评论：只列别人在我的任务或目标下发表的；我自己发的、别人事项下的、已删除事项下的、项目下的都不算', () => {
    const tasks = [task({ id: 'mine', title: '我负责的' }), task({ id: 'support', title: '我参与的', leaderId: 'u2', supporterIds: ['u1'] }), task({ id: 'others', title: '别人的', leaderId: 'u2' }), task({ id: 'gone', title: '已删除的', deletedAt: '2026-12-01T00:00:00.000Z' })];
    const goals = [goal({ id: 'g-others', title: '别人的目标', leaderId: 'u2' })];
    const comments = [
      comment({ id: 'ok-mine', itemId: 'mine' }),
      comment({ id: 'ok-support', itemId: 'support' }),
      comment({ id: 'own', itemId: 'mine', memberId: 'u1', memberName: '张三' }),
      comment({ id: 'others-item', itemId: 'others' }),
      comment({ id: 'others-goal', itemId: 'g-others', itemType: 'goal' }),
      comment({ id: 'deleted-item', itemId: 'gone' }),
      comment({ id: 'project-item', itemId: 'p1', itemType: 'project' }),
    ];
    const items = buildRelatedStream({ tasks, goals, projects: [project()], comments, members: MEMBERS }, 'u1', NOW);
    expect(items.map(item => item.id)).toEqual(['comment:ok-mine', 'comment:ok-support']);
    // 评论里没有写姓名时，用成员列表里的名字
    expect(buildRelatedStream({ tasks, comments: [comment({ id: 'c', itemId: 'mine', memberName: '' })], members: MEMBERS }, 'u1', NOW)[0].who).toBe('李四');
  });

  it('任务更新：只列最近 7 天内、有记录可查的更新——别人添加的跟进记录、上传的附件、操作日志、认领我发起的求助', () => {
    const tasks = [
      task({
        id: 't1',
        title: '核对报价单',
        trackingRecords: [tracking({ id: 'in', recordedBy: 'u3', createdAt: at(2, 11) })],
        attachments: [{ id: 'f1', name: '检验记录.pdf', type: 'application/pdf', size: 1, url: '', uploadedBy: 'u3', uploadedAt: at(9, 7) }],
      }),
      task({ id: 'h1', title: `${HELP_CLAIMED_PREFIX}帮我核对报价单`, leaderId: 'u1', supporterIds: ['u2', 'u3'], updatedAt: at(8, 20) }),
    ];
    const items = buildRelatedStream({ tasks, comments: [], notifications: [], members: MEMBERS, activities: [activity({ targetId: 't1', action: 'done', details: '标记任务为已完成' })] }, 'u1', NOW);
    expect(items.map(item => [item.what, item.who, item.itemId, item.detail])).toEqual([
      ['把任务标记为已完成', '李四', 't1', ''],
      ['上传了附件', '王五', 't1', '检验记录.pdf'],
      ['认领了你发起的求助', '李四、王五', 'h1', ''],
      ['添加了跟进记录', '王五', 't1', '已核对一半'],
    ]);
  });

  it('任务更新：我自己做的、超过 7 天的、别人负责的任务上的、以及不能确认是谁改的记录，都不算', () => {
    expect(RELATED_UPDATE_DAYS).toBe(7);
    const tasks = [
      task({
        id: 't1',
        trackingRecords: [tracking({ id: 'mine', recordedBy: 'u1' }), tracking({ id: 'old', recordedBy: 'u2', createdAt: at(2, 9) })],
        attachments: [{ id: 'f-old', name: '旧文件', type: '', size: 1, url: '', uploadedBy: 'u2', uploadedAt: at(1, 12) }],
      }),
      task({ id: 't2', title: '别人负责的', leaderId: 'u2', trackingRecords: [tracking({ id: 'others', recordedBy: 'u3' })] }),
    ];
    // 跟进记录只有日期、没有记录时间时，按那一天算
    const onlyDate = task({ id: 't3', trackingRecords: [tracking({ id: 'date-only', createdAt: '', date: '2026-12-08' })] });
    const activities = [
      activity({ id: 'mine', memberId: 'u1' }),
      activity({ id: 'old', createdAt: at(2, 9) }),
      activity({ id: 'overwrite', action: 'sync_overwrite', details: '数据已被其他设备更新' }),
      activity({ id: 'goal-type', targetType: 'goal' }),
      activity({ id: 'cn-type', targetId: 't1', action: '更新', targetType: '任务' as unknown as Activity['targetType'], details: '修改了截止日期' }),
    ];
    const items = buildRelatedStream({ tasks: [...tasks, onlyDate], members: MEMBERS, activities }, 'u1', NOW);
    // 只剩下：操作日志里用中文写「任务」的那一条，和只有日期的跟进记录
    expect(items.map(item => item.id)).toEqual(['activity:cn-type', 'tracking:date-only']);
    expect(items[0]).toMatchObject({ what: '更新了任务', detail: '修改了截止日期', itemId: 't1' });
  });

  it('任务更新：时间无法识别、或者晚于当前时间的记录不算', () => {
    const tasks = [task({ id: 't1', trackingRecords: [tracking({ id: 'bad', createdAt: '不是时间', date: '' }), tracking({ id: 'future', createdAt: at(20, 9) })] })];
    expect(buildRelatedStream({ tasks, members: MEMBERS }, 'u1', NOW)).toEqual([]);
  });

  it('认可：只列我收到和我送出的；别人之间的认可、普通通知都不算', () => {
    const betweenOthers = buildRecognitionNotifications({ recipientId: 'u2', recipientName: '李四', senderId: 'u3', senderName: '王五', type: '谢谢', today: '2026-12-09', createdAt: at(8, 9) })
      .map(notification => ({ ...notification, read: false }));
    const notifications: Notification[] = [
      recognition('received', at(8, 16)),
      recognition('sent', at(8, 10)),
      ...betweenOthers,
      { id: 'n1', type: 'mentioned', title: '有人@了你', message: '李四 在「核对报价单」中提及了你', relatedId: 't1', relatedType: 'task', memberId: 'u1', read: false, createdAt: at(9, 9) },
    ];
    const items = buildRelatedStream({ notifications, members: MEMBERS }, 'u1', NOW);
    expect(items.map(item => item.what)).toEqual(['送给你一份认可', '认可了 王五']);
    // 认可内容不是约定格式时，仍然列出来，只是取不出各类文字
    const odd: Notification[] = [{ ...notifications[0], id: 'nrcv_odd', message: '认可 · 谢谢：张三' }];
    expect(buildRelatedStream({ notifications: odd, members: MEMBERS }, 'u1', NOW)[0]).toMatchObject({ who: '团队成员', what: '送给你一份认可', detail: '' });
  });

  it('认可所关于的事项：通知没有指向事项时，按内容里写的事项名称去找目标或项目', () => {
    const withGoal = recognition('received', at(8, 16), { type: 'goal', id: 'g1', title: 'Q1 核心目标' });
    const byTitle: Notification = { ...withGoal, id: 'nrcv_by_title', relatedId: '', relatedType: 'task' };
    const goals = [goal({ id: 'g1', title: 'Q1 核心目标' })];
    // 通知指向了这个目标
    expect(buildRelatedStream({ notifications: [withGoal], goals, members: MEMBERS }, 'u1', NOW)[0]).toMatchObject({ itemType: 'goal', itemId: 'g1', itemTitle: 'Q1 核心目标' });
    // 通知没有指向事项（或者指向的事项不在数据里）时，按内容里写的事项名称去找
    expect(buildRelatedStream({ notifications: [withGoal], members: MEMBERS }, 'u1', NOW)[0]).toMatchObject({ itemType: null, itemTitle: '' });
    expect(buildRelatedStream({ notifications: [byTitle], goals, members: MEMBERS }, 'u1', NOW)[0]).toMatchObject({ itemType: 'goal', itemId: 'g1', itemTitle: 'Q1 核心目标' });
    // 按名称找不到也没关系
    expect(buildRelatedStream({ notifications: [byTitle], members: MEMBERS }, 'u1', NOW)[0]).toMatchObject({ itemType: null, itemTitle: '' });
    // 指向的事项已经删除时，当作没有关联事项
    expect(buildRelatedStream({ notifications: [withGoal], goals: [goal({ id: 'g1', deletedAt: '2026-12-01T00:00:00.000Z' })], members: MEMBERS }, 'u1', NOW)[0]).toMatchObject({ itemType: null, itemTitle: '' });
  });

  it('没有登录用户、或者什么都没有时为空；界面一开始显示的条数是 6', () => {
    expect(RELATED_SHOW_LIMIT).toBe(6);
    expect(buildRelatedStream({}, 'u1', NOW)).toEqual([]);
    expect(buildRelatedStream({ comments: [comment()], notifications: [recognition('received', at(8, 16))] }, '', NOW)).toEqual([]);
    expect(buildRelatedStream(undefined, 'u1', NOW)).toEqual([]);
  });
});

// ── 界面：今日看板、习惯打卡、与我相关 ──

const mocks = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  dispatch: vi.fn(),
  layout: 'current' as 'current' | 'optimized',
}));

vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }),
}));

// 新增的界面只在优化布局下渲染：测试里可以切换两种布局
vi.mock('@/lib/navLayout', () => ({
  useNavLayout: () => [mocks.layout, () => {}],
}));

function setStore(partial: Record<string, unknown> = {}) {
  mocks.state = {
    currentUser: ME, viewingMemberId: null, currentTeamId: null, teamMembers: [],
    members: MEMBERS, goals: [goal()], projects: [project()], tasks: [], comments: [], notifications: [], activities: [],
    ...partial,
  };
}

const renderBoard = () => render(createElement(TodayBoard, { onPageChange: () => {} }));

describe('今日看板（界面）', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.dispatch.mockReset();
    mocks.layout = 'optimized';
    setStore();
  });

  it('现有布局下不渲染任何内容，优化布局下才渲染', () => {
    mocks.layout = 'current';
    renderBoard();
    expect(screen.queryByTestId('today-board')).toBeNull();
    cleanup();

    mocks.layout = 'optimized';
    renderBoard();
    expect(screen.getByTestId('today-board')).toBeTruthy();
  });

  it('没有登录用户，或者管理员切到查看别的成员时，不显示', () => {
    setStore({ currentUser: null });
    renderBoard();
    expect(screen.queryByTestId('today-board')).toBeNull();
    cleanup();

    setStore({ viewingMemberId: 'u2' });
    renderBoard();
    expect(screen.queryByTestId('today-board')).toBeNull();
  });

  it('伙伴建议紧跟在今日焦点后面；底部是习惯打卡；「与我相关」和习惯打卡也在看板里', () => {
    setStore({ tasks: [task({ id: 't1', title: '核对报价单' })], comments: [comment({ id: 'c1', createdAt: '2026-12-08T01:00:00.000Z' })] });
    renderBoard();
    const grid = screen.getByTestId('today-board').querySelector(':scope > div');
    if (!grid) throw new Error('没有找到看板的网格');
    expect(Array.from(grid.children).map(child => child.getAttribute('data-testid'))).toEqual([
      'today-focus', 'today-inbox', 'today-suggestions', 'today-related', 'today-capture', 'today-recognition',
    ]);
    expect(screen.getByTestId('habit-strip').textContent).toContain('仅本人可见');
    // 与我相关里能看到别人的那条评论
    expect(screen.getAllByTestId('related-item')[0].textContent).toContain('李四 发表了评论');
  });

  it('在伙伴建议里点「加入今日焦点」：任务出现在今日焦点里并标注「你加进来的」，点「撤销」移出', () => {
    const fillers = ['f1', 'f2', 'f3'].map(id => task({ id, title: `占位 ${id}`, dueDate: '2026-12-01', priority: 'urgent', goalId: 'g1', createdAt: '2026-11-01T01:00:00.000Z' }));
    setStore({ tasks: [...fillers, task({ id: 'overdue', title: '整理新供应商 8D 回复', dueDate: '2026-12-01', priority: 'low', goalId: 'g1' })] });
    renderBoard();
    expect(screen.getAllByTestId('focus-item')).toHaveLength(3);

    const focusCard = screen.getAllByTestId('suggestion-card').find(element => element.getAttribute('data-kind') === 'focus');
    if (!focusCard) throw new Error('没有找到「加入今日焦点」的建议');
    fireEvent.click(within(focusCard).getByTestId('suggestion-action'));

    const items = screen.getAllByTestId('focus-item');
    expect(items).toHaveLength(4);
    expect(items[3].textContent).toContain('整理新供应商 8D 回复');
    expect(items[3].textContent).toContain('你加进来的');
    expect(items[3].getAttribute('data-pinned')).toBe('true');
    expect(localStorage.getItem('tbh-focus-extra-u1')).toBe(JSON.stringify(['overdue']));
    expect(mocks.dispatch).not.toHaveBeenCalled();

    fireEvent.click(within(items[3]).getByTestId('focus-extra-undo'));
    expect(screen.getAllByTestId('focus-item')).toHaveLength(3);
    expect(localStorage.getItem('tbh-focus-extra-u1')).toBe('[]');
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('候选超过 3 条时提示还有几件排在后面', () => {
    const five = ['a', 'b', 'c', 'd', 'e'].map((id, index) => task({ id, goalId: 'g1', createdAt: `2026-12-0${index + 1}T01:00:00.000Z` }));
    setStore({ tasks: five });
    renderBoard();
    expect(screen.getByTestId('focus-overload').textContent).toContain('今天还有 2 件排在后面');
    expect(screen.getAllByTestId('focus-item')).toHaveLength(3);
  });
});

describe('习惯打卡（界面）', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.layout = 'optimized';
    setStore();
  });

  it('显示每个习惯的名称、目标和最近 7 天的打卡圆点、连续天数，并标注「仅本人可见」', () => {
    const [habit] = addHabit('u1', { name: '阅读', target: '每天 20 分钟' });
    // 昨天打过卡：今天还没打，连续 1 天
    toggleHabitToday('u1', habit.id, addDays(isoToday(), -1));
    render(createElement(HabitStrip));

    const item = screen.getByTestId('habit-item');
    expect(item.textContent).toContain('阅读');
    expect(item.textContent).toContain('每天 20 分钟');
    expect(item.textContent).toContain('连续 1 天');
    expect(screen.getByTestId('habit-strip').textContent).toContain('仅本人可见');
    // 最近 7 天共 7 个圆点，其中只有今天是可以点的按钮
    const dots = item.querySelectorAll('[role="group"] > div');
    expect(dots).toHaveLength(7);
    expect(item.querySelectorAll('button')).toHaveLength(1);
    // 将来的日子是灰掉的（没有打卡、也还不能点）。
    // 最近 7 天是今天所在的这一周（周一到周日），所以灰掉的个数取决于今天是周几：周一有 6 个，周日一个也没有
    const future = Array.from(dots).filter(dot => dot.querySelector('[role="img"]')?.getAttribute('aria-label')?.endsWith('还没到'));
    const weekdayIndex = (new Date().getDay() + 6) % 7; // 周一为 0，周日为 6
    expect(future.length).toBe(6 - weekdayIndex);
    // 已经过去的、今天之前的圆点都不是按钮，也都不是「还没到」
    const past = Array.from(dots).filter(dot => dot.querySelector('[role="img"]')?.getAttribute('aria-label')?.endsWith('未打卡'));
    // 昨天已打卡，不算在「未打卡」里；周一时这一周还没有今天之前的日子
    expect(past.length).toBe(Math.max(0, weekdayIndex - 1));
  });

  it('今天的圆点：点一下打卡，再点一下取消；打卡记录只写进本机的个人空间', () => {
    addHabit('u1', { name: '跑步', target: '' });
    render(createElement(HabitStrip));
    const today = screen.getByTestId('habit-check-today');
    expect(today.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(today);
    expect(today.getAttribute('aria-pressed')).toBe('true');
    expect(habitCheckedOn(listHabits('u1')[0], isoToday())).toBe(true);
    expect(screen.getByTestId('habit-streak').textContent).toContain('连续 1 天');

    fireEvent.click(today);
    expect(today.getAttribute('aria-pressed')).toBe('false');
    expect(habitCheckedOn(listHabits('u1')[0], isoToday())).toBe(false);
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('还没有习惯时提示到哪里添加；现有布局下、没有登录用户、或者查看别的成员时不显示', () => {
    render(createElement(HabitStrip));
    expect(screen.getByTestId('habit-empty').textContent).toContain('目标');
    cleanup();

    mocks.layout = 'current';
    render(createElement(HabitStrip));
    expect(screen.queryByTestId('habit-strip')).toBeNull();
    cleanup();

    mocks.layout = 'optimized';
    setStore({ currentUser: null });
    render(createElement(HabitStrip));
    expect(screen.queryByTestId('habit-strip')).toBeNull();
    cleanup();

    setStore({ viewingMemberId: 'u2' });
    render(createElement(HabitStrip));
    expect(screen.queryByTestId('habit-strip')).toBeNull();
  });
});

describe('与我相关（界面）', () => {
  beforeEach(() => {
    mocks.layout = 'optimized';
  });

  it('按时间倒序显示，每条写明谁、做了什么、针对哪条事项、什么时候；默认 6 条，可以展开', () => {
    // 用真实的三天前：界面把今天显示为时刻、昨天显示为「昨天」，所以取更早的日期；
    // 不写死具体日期，避免测试恰好在当天运行时失败
    const earlier = new Date();
    earlier.setDate(earlier.getDate() - 3);
    const comments = Array.from({ length: 8 }, (_, index) =>
      comment({ id: `c${index}`, itemId: 't1', content: `第 ${index + 1} 条评论`, createdAt: new Date(earlier.getFullYear(), earlier.getMonth(), earlier.getDate(), 8, index).toISOString() }));
    setStore({ tasks: [task({ id: 't1', title: '核对报价单' })], comments });
    render(createElement(RelatedStream));

    let items = screen.getAllByTestId('related-item');
    expect(items).toHaveLength(6);
    expect(items[0].textContent).toContain('李四 发表了评论');
    expect(items[0].textContent).toContain('任务「核对报价单」');
    expect(items[0].textContent).toContain('第 8 条评论');
    // 时间的写法只到日期（这一天不是今天）
    expect(items[0].textContent).toContain(`${earlier.getMonth() + 1}月${earlier.getDate()}日`);

    fireEvent.click(screen.getByTestId('related-toggle'));
    items = screen.getAllByTestId('related-item');
    expect(items).toHaveLength(8);
    expect(items[7].textContent).toContain('第 1 条评论');
  });

  it('没有内容时提示最近没有新动态；现有布局下不渲染', () => {
    setStore();
    render(createElement(RelatedStream));
    expect(screen.getByTestId('related-empty').textContent).toContain('最近没有与你相关的新动态');
    cleanup();

    mocks.layout = 'current';
    render(createElement(RelatedStream));
    expect(screen.queryByTestId('today-related')).toBeNull();
  });
});
