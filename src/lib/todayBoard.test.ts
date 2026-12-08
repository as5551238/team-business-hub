import { describe, it, expect } from 'vitest';
import type { Comment, Goal, Member, Project, Task } from '@/types';
import { HELP_CLAIMED_PREFIX, HELP_PREFIX } from './interactions';
import {
  CAPTURE_TITLE_MAX, FOCUS_LIMIT, MENTION_WINDOW_DAYS, OVERLOAD_HINT,
  buildCapturePayload, capturePriority, captureSource, commentMentionsMe, completeTaskAction,
  deriveInbox, dueState, focusCandidates, isPendingHome, pickFocus, purposeText, recentCaptures, suggestHome,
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
