import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Goal, Member, Project, Task } from '@/types';
import { HELP_PREFIX } from './interactions';
import { pickFocus } from './todayBoard';
import {
  FOCUS_EXTRA_PREFIX, PARTNER_LOG_KEEP, PARTNER_LOG_PREFIX, PARTNER_LOG_SHOW, REASSIGN_MAX_SUGGESTIONS, TIER_LABELS,
  addFocusExtra, appendPartnerLog, buildSuggestions, buildWeeklyDraft, dayNumberOf, focusExtraKey, loadFocusExtra, loadPartnerLog,
  parseIdList, parsePartnerLog, recentPartnerLog, removeFocusExtra, reassignTaskAction, transferableTasks, weekRangeOf,
} from './suggestions';
import SuggestionCards, { PartnerLogPanel } from '@/components/dashboard/today/SuggestionCards';

// ── 测试数据 ──

/** 固定的「今天」：2026-12-09 是周三，本周从 12 月 7 日（周一）到 12 月 13 日（周日） */
const TODAY = '2026-12-09';
/** 本地时间构造的时间戳，不受运行环境的时区影响 */
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0, 0).toISOString();

const task = (overrides: Partial<Task> = {}): Task => ({
  id: 't1', title: '普通任务', description: '', projectId: null, goalId: null, parentId: null,
  status: 'todo', priority: 'medium', leaderId: 'u1', supporterIds: [], tags: [], category: '',
  appType: 'personal', startDate: null, dueDate: null, reminderDate: null, completedAt: null,
  subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  teamId: '__default__', discussionThreadId: null, summary: '',
  createdAt: '2026-12-01T01:00:00.000Z', updatedAt: '2026-12-01T01:00:00.000Z',
  ...overrides,
});

const goal = (overrides: Partial<Goal> = {}): Goal => ({
  id: 'g1', title: 'Q1 核心目标', description: '', type: 'okr', status: 'in_progress', priority: 'medium',
  parentId: null, level: 0, category: '', appType: 'personal', startDate: '2026-01-01', endDate: '2027-03-31',
  leaderId: 'u1', supporterIds: [], tags: [], keyResults: [], selectedKRIds: [], attachments: [],
  trackingRecords: [], repeatCycle: 'none', progress: 0, discussionThreadId: null, summary: '',
  teamId: '__default__', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const project = (overrides: Partial<Project> = {}): Project => ({
  id: 'p1', title: '供应商审核项目', description: '', goalId: null, parentId: null, status: 'in_progress',
  priority: 'medium', startDate: '2026-01-01', endDate: '2027-03-31', leaderId: 'u1', supporterIds: [],
  tags: [], category: '', appType: 'personal', attachments: [], trackingRecords: [], repeatCycle: 'none',
  taskCount: 0, progress: 0, discussionThreadId: null, summary: '', teamId: '__default__',
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const member = (overrides: Partial<Member> = {}): Member => ({
  id: 'u1', name: '张三', nickname: '', wechatId: '', phone: '', email: '', role: 'admin',
  department: '', avatar: '', status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
  ...overrides,
});

/** 我（张三）、李四、王五、赵六都在职 */
const ME = member({ role: 'admin' });
const MEMBERS: Member[] = [ME, member({ id: 'u2', name: '李四' }), member({ id: 'u3', name: '王五' }), member({ id: 'u4', name: '赵六' })];
const INACTIVE = member({ id: 'u9', name: '孙七', status: 'inactive' });

const GOALS = [goal()];
const PROJECTS = [project()];

/** 3 条更靠前的任务，把今日焦点（最多 3 条）占满 */
const fillers = ['f1', 'f2', 'f3'].map(id => task({ id, title: `占位 ${id}`, dueDate: '2026-12-01', priority: 'urgent', goalId: 'g1', createdAt: '2026-11-01T01:00:00.000Z' }));

const focusSuggestions = (tasks: Task[], extra: string[] = [], goals: Goal[] = GOALS) =>
  buildSuggestions({ tasks, goals, projects: PROJECTS, members: MEMBERS, extraFocusIds: extra }, 'u1', TODAY).filter(s => s.kind === 'focus');

/** 每位成员名下若干条未完成任务。第 i 条创建于 12 月 (i % 8 + 1) 日 */
function load(counts: Record<string, number>, extra: Task[] = []): Task[] {
  return [
    ...Object.entries(counts).flatMap(([leaderId, count]) => Array.from({ length: count }, (_, i) =>
      task({ id: `${leaderId}-${i}`, title: `${leaderId} 的任务 ${i + 1}`, leaderId, createdAt: `2026-12-0${(i % 8) + 1}T01:00:00.000Z` }))),
    ...extra,
  ];
}

const reassignSuggestions = (tasks: Task[], members: Member[] = MEMBERS) =>
  buildSuggestions({ tasks, goals: [], projects: [], members }, 'u1', TODAY).filter(s => s.kind === 'reassign');

// ── 加入今日焦点 ──

describe('伙伴建议 · 加入今日焦点', () => {
  it('三个档位的名称', () => {
    expect(TIER_LABELS).toEqual({ low: '低风险 · 可撤销', report: '先做后报 · 可撤销', confirm: '需你确认 · 影响他人' });
  });

  it('我负责、已逾期或今天到期、挂在目标或项目上，却不在今日焦点里的任务，建议加入今日焦点', () => {
    const overdue = task({ id: 'overdue', title: '整理新供应商 8D 回复', dueDate: '2026-12-07', priority: 'low', goalId: 'g1' });
    const dueToday = task({ id: 'due-today', title: '核对报价单', dueDate: TODAY, priority: 'low', projectId: 'p1' });
    const [suggestion, ...rest] = focusSuggestions([...fillers, overdue, dueToday]);
    expect(rest).toEqual([]);
    expect(suggestion).toMatchObject({ id: 'focus:overdue', kind: 'focus', tier: 'low', taskId: 'overdue', actionLabel: '加入今日焦点' });
    // 12 月 7 日到期，今天是 9 日，拖了 2 天
    expect(suggestion.text).toBe('「整理新供应商 8D 回复」已经拖了 2 天，它连着「Q1 核心目标」，但不在今天的焦点里。建议今天排进焦点。');
    expect(suggestion.basis).toContain('挂在「Q1 核心目标」上');
    expect(suggestion.basis).toContain('另外还有 1 条类似的任务排在后面');
    expect(suggestion.basis).toContain('可以随时撤销');

    // 今天到期的那条排在后面；没有别的了就不再提「另外还有」
    const [only] = focusSuggestions([...fillers, dueToday]);
    expect(only.text).toContain('「核对报价单」今天到期，它连着「供应商审核项目」');
    expect(only.basis).not.toContain('另外还有');
  });

  it('不触发：任务已经在今日焦点里', () => {
    const tasks = [task({ id: 'in-focus', dueDate: '2026-12-01', goalId: 'g1' })];
    expect(pickFocus(tasks, GOALS, PROJECTS, 'u1', TODAY).map(item => item.task.id)).toEqual(['in-focus']);
    expect(focusSuggestions(tasks)).toEqual([]);
  });

  it('不触发：任务已经在补充清单里', () => {
    const overdue = task({ id: 'overdue', dueDate: '2026-12-01', priority: 'low', goalId: 'g1' });
    expect(focusSuggestions([...fillers, overdue])).toHaveLength(1);
    expect(focusSuggestions([...fillers, overdue], ['overdue'])).toEqual([]);
  });

  it('不触发：没有挂在目标或项目上，或者挂的已经删除', () => {
    const free = task({ id: 'free', dueDate: '2026-12-01', priority: 'low' });
    expect(focusSuggestions([...fillers, free])).toEqual([]);
    const gone = task({ id: 'gone', dueDate: '2026-12-01', priority: 'low', goalId: 'g-gone' });
    const deleted = [goal(), goal({ id: 'g-gone', title: '已删除的目标', deletedAt: '2026-12-01T00:00:00.000Z' })];
    expect(focusSuggestions([...fillers, gone], [], deleted)).toEqual([]);
  });

  it('不触发：还没到期，或者没有截止日期', () => {
    expect(focusSuggestions([...fillers, task({ id: 'later', dueDate: '2026-12-20', priority: 'low', goalId: 'g1' })])).toEqual([]);
    expect(focusSuggestions([...fillers, task({ id: 'no-due', dueDate: null, priority: 'low', goalId: 'g1' })])).toEqual([]);
  });

  it('不触发：不是我负责的（我只是参与人，或者是别人的任务）', () => {
    const support = task({ id: 'support', dueDate: '2026-12-01', priority: 'low', goalId: 'g1', leaderId: 'u2', supporterIds: ['u1'] });
    const others = task({ id: 'others', dueDate: '2026-12-01', priority: 'low', goalId: 'g1', leaderId: 'u2' });
    expect(focusSuggestions([...fillers, support, others])).toEqual([]);
  });

  it('不触发：已经完成、取消或删除的任务', () => {
    const done = task({ id: 'done', dueDate: '2026-12-01', priority: 'low', goalId: 'g1', status: 'done' });
    const cancelled = task({ id: 'cancelled', dueDate: '2026-12-01', priority: 'low', goalId: 'g1', status: 'cancelled' });
    const deleted = task({ id: 'deleted', dueDate: '2026-12-01', priority: 'low', goalId: 'g1', deletedAt: '2026-12-05T00:00:00.000Z' });
    expect(focusSuggestions([...fillers, done, cancelled, deleted])).toEqual([]);
  });
});

// ── 本周周报初稿 ──

describe('伙伴建议 · 本周周报初稿', () => {
  const weekData = (tasks: Task[], goals: Goal[] = []) => ({ tasks, goals, projects: PROJECTS, members: MEMBERS });

  it('一周从周一到周日', () => {
    expect(weekRangeOf('2026-12-09')).toEqual({ start: '2026-12-07', end: '2026-12-13', label: '12月7日 – 12月13日' });
    // 周日属于上一周
    expect(weekRangeOf('2026-12-06')).toEqual({ start: '2026-11-30', end: '2026-12-06', label: '11月30日 – 12月6日' });
    expect(weekRangeOf('不是日期')).toBeNull();
    expect(dayNumberOf('2026-12-09T10:00:00.000Z')).toBe(dayNumberOf('2026-12-09'));
    expect(dayNumberOf('2026-02-30')).toBeNaN();
  });

  it('按本周我完成的任务和进行中的目标进度拼出初稿', () => {
    const tasks = [
      task({ id: 'done-1', title: '核对供应商报价单', status: 'done', completedAt: at(8, 9), projectId: 'p1' }),
      // 我只是参与人，也算我完成的
      task({ id: 'done-2', title: '更新来料检验指导书', status: 'done', completedAt: at(7, 18), leaderId: 'u2', supporterIds: ['u1'] }),
      // 上周完成的不算
      task({ id: 'last-week', title: '上周完成的', status: 'done', completedAt: at(6, 10) }),
      // 还没完成的不算；别人完成的也不算
      task({ id: 'open', title: '还没做完的', status: 'in_progress', completedAt: at(8, 9) }),
      task({ id: 'others', title: '别人完成的', status: 'done', completedAt: at(8, 9), leaderId: 'u2' }),
    ];
    const goals = [
      goal({ progress: 45 }),
      goal({ id: 'g2', title: '别人的目标', leaderId: 'u2' }),
      goal({ id: 'g3', title: '已完成的目标', status: 'done' }),
    ];
    const draft = buildWeeklyDraft(weekData(tasks, goals), 'u1', TODAY);
    expect(draft.emptyReason).toBeNull();
    expect(draft.completedCount).toBe(2);
    expect(draft.goalCount).toBe(1);
    expect(draft.text).toBe([
      '本周周报初稿（12月7日 – 12月13日）',
      '',
      '一、本周完成（2 件）',
      // 完成得晚的排在前面
      '1. 核对供应商报价单（属于：供应商审核项目）',
      '2. 更新来料检验指导书',
      '',
      '二、进行中的目标（1 个）',
      '1. Q1 核心目标：进度 45%',
      '',
      '三、下周计划',
      '（请你补充）',
      '',
      '（伙伴按本周的任务和目标记录拼出的初稿，没有保存；请修改后再使用）',
    ].join('\n'));
  });

  it('本周没有可写的内容时说明原因', () => {
    const draft = buildWeeklyDraft(weekData([task({ id: 'todo', status: 'in_progress' })]), 'u1', TODAY);
    expect(draft).toEqual({
      text: '',
      completedCount: 0,
      goalCount: 0,
      emptyReason: '本周（12月7日 – 12月13日）还没有标记为已完成的任务，也没有进行中的目标，所以暂时没有可以写进周报的内容。做完一件事后把状态改成已完成，再来看看。',
    });
    expect(buildWeeklyDraft(weekData([]), '', TODAY).emptyReason).toContain('还没有登录用户');
    expect(buildWeeklyDraft(weekData([]), 'u1', '不是日期').emptyReason).toContain('今天的日期无法识别');
  });

  it('只有其中一项时，另一项在初稿里写明暂无', () => {
    const onlyTasks = buildWeeklyDraft(weekData([task({ status: 'done', completedAt: at(8, 9) })]), 'u1', TODAY);
    expect(onlyTasks.text).toContain('一、本周完成（1 件）');
    expect(onlyTasks.text).toContain('二、进行中的目标（0 个）\n目前没有进行中的目标。');
    const onlyGoals = buildWeeklyDraft(weekData([], [goal({ progress: 150.4 })]), 'u1', TODAY);
    expect(onlyGoals.text).toContain('一、本周完成（0 件）\n本周还没有标记为已完成的任务。');
    // 进度始终在 0–100 之间
    expect(onlyGoals.text).toContain('Q1 核心目标：进度 100%');
  });

  it('建议卡片带上周报初稿：写出本周的数量，档位是「先做后报 · 可撤销」', () => {
    const [weekly] = buildSuggestions(weekData([task({ status: 'done', completedAt: at(8, 9) })], [goal()]), 'u1', TODAY).filter(s => s.kind === 'weekly');
    expect(weekly).toMatchObject({ id: 'weekly', kind: 'weekly', tier: 'report', actionLabel: '生成周报初稿' });
    expect(weekly.text).toBe('本周你完成了 1 件任务，有 1 个目标在进行中。可以先把周报初稿拼出来，再由你来改。');
    expect(weekly.basis).toContain('不保存到云端');
  });

  it('本周没有可写的内容时，建议只作说明，不提供操作', () => {
    const [weekly] = buildSuggestions(weekData([]), 'u1', TODAY).filter(s => s.kind === 'weekly');
    expect(weekly).toMatchObject({ tier: 'report', actionLabel: '' });
    expect(weekly.text).toBe('本周周报暂时没有可以写的内容。');
    expect(weekly.basis).toContain('暂时没有可以写进周报的内容');
  });
});

// ── 转派任务 ──

describe('伙伴建议 · 转派任务', () => {
  it('某位成员名下未完成任务数超过全组平均的 1.5 倍且不少于 8 项时，建议把最近的一条转给任务最少的人', () => {
    // 共 18 项，平均每人 4.5 项，1.5 倍是 6.75 项：李四 12 项超出；张三（当前用户）只有 1 项，但不会建议转给他自己
    const [suggestion, ...rest] = reassignSuggestions(load({ u2: 12, u3: 3, u4: 2, u1: 1 }));
    expect(rest).toEqual([]);
    expect(suggestion).toMatchObject({
      id: 'reassign:u2', kind: 'reassign', tier: 'confirm', actionLabel: '转派任务',
      fromId: 'u2', fromName: '李四', toId: 'u4', toName: '赵六', fromCount: 12, toCount: 2, average: 4.5,
    });
    // 最近创建的那一条（12 月 8 日创建）
    expect(suggestion.taskId).toBe('u2-7');
    expect(suggestion.taskTitle).toBe('u2 的任务 8');
    expect(suggestion.text).toBe('李四 名下有 12 项未完成任务。建议把最近的「u2 的任务 8」转给任务最少的 赵六（目前 2 项）。');
    expect(suggestion.basis).toContain('超过全组平均（每人 4.5 项）的 1.5 倍，并且不少于 8 项');
    expect(suggestion.basis).toContain('不含你自己');
    expect(suggestion.basis).toContain('先请你确认');
  });

  it('转出的是最近创建、并且可以转出的那一条：求助、子任务、受阻的不转', () => {
    const extra: Task[] = [
      task({ id: 'newest-help', leaderId: 'u2', title: `${HELP_PREFIX}帮我核对`, createdAt: at(9, 8) }),
      task({ id: 'sub', leaderId: 'u2', parentId: 't-parent', createdAt: at(9, 7) }),
      task({ id: 'blocked', leaderId: 'u2', status: 'blocked', createdAt: at(9, 6) }),
      task({ id: 'ok', leaderId: 'u2', title: '整理检验记录', createdAt: at(9, 5) }),
    ];
    expect(transferableTasks(load({ u2: 5 }, extra), 'u2').map(t => t.id)).toEqual(['ok', 'u2-4', 'u2-3', 'u2-2', 'u2-1', 'u2-0']);
    expect(transferableTasks(load({ u2: 5 }, extra), 'u2')[0].createdAt).toBe(at(9, 5));
    const [suggestion] = reassignSuggestions(load({ u2: 5, u3: 2 }, extra));
    expect(suggestion).toMatchObject({ taskId: 'ok', taskTitle: '整理检验记录' });
    expect(transferableTasks([], 'u2')).toEqual([]);
    expect(transferableTasks(load({ u2: 3 }), '')).toEqual([]);
  });

  it('不触发：大家的任务数差不多，没有人超过平均的 1.5 倍', () => {
    expect(reassignSuggestions(load({ u1: 9, u2: 9, u3: 9, u4: 9 }))).toEqual([]);
  });

  it('不触发：超过平均的 1.5 倍，但不到 8 项', () => {
    // 共 9 项，平均 2.25 项，1.5 倍是 3.375 项：李四 7 项超过 1.5 倍，但不到 8 项
    expect(reassignSuggestions(load({ u2: 7, u3: 1, u4: 1 }))).toEqual([]);
  });

  it('不触发：正好等于平均的 1.5 倍（要「超过」才算）', () => {
    // 李四 9 项，其余三人各 5 项：平均 6 项，1.5 倍正好是 9 项
    const tasks = load({ u2: 9, u3: 5, u4: 5, u1: 5 });
    expect(reassignSuggestions(tasks)).toEqual([]);
    // 多一项就触发
    expect(reassignSuggestions(load({ u2: 10, u3: 5, u4: 5, u1: 5 }))).toHaveLength(1);
  });

  it('不触发：除了他之外只有当前用户自己，没有别人可以接手', () => {
    expect(reassignSuggestions(load({ u2: 9 }), [ME, MEMBERS[1]])).toEqual([]);
  });

  it('不触发：他名下的任务都不可以转出', () => {
    const helps = Array.from({ length: 9 }, (_, i) => task({ id: `h${i}`, leaderId: 'u2', title: `${HELP_PREFIX}第 ${i} 条求助`, createdAt: at(9, i) }));
    expect(reassignSuggestions(load({}, helps))).toEqual([]);
    // 已完成、已删除的任务不计数
    const done = Array.from({ length: 9 }, (_, i) => task({ id: `d${i}`, leaderId: 'u2', status: i % 2 ? 'done' : 'cancelled', deletedAt: i % 3 ? '2026-12-01T00:00:00.000Z' : undefined }));
    expect(reassignSuggestions(load({ u3: 1 }, done))).toEqual([]);
  });

  it('已停用的成员不参与统计，也不会成为接手的人', () => {
    // 孙七已停用、名下没有任务：算上他的话平均会被拉低，他也会成为「任务最少的人」
    const tasks = load({ u2: 9, u3: 2, u4: 3, u1: 1 });
    const [suggestion] = reassignSuggestions(tasks, [...MEMBERS, INACTIVE]);
    // 四位在职成员共 15 项，平均 3.75 项
    expect(suggestion).toMatchObject({ toId: 'u3', toName: '王五', toCount: 2, average: 3.75 });
    // 已停用的成员即使名下任务很多，也不会被建议转出
    expect(reassignSuggestions(load({ u9: 20, u3: 1 }), [...MEMBERS, INACTIVE])).toEqual([]);
  });

  it('同时有几位成员超出时，未完成任务多的排在前面，最多 3 条', () => {
    expect(REASSIGN_MAX_SUGGESTIONS).toBe(3);
    const seven = [...MEMBERS, member({ id: 'u5', name: '钱八' }), member({ id: 'u6', name: '周九' }), member({ id: 'u7', name: '吴十' })];
    // 七位在职成员共 40 项，平均 5.71 项，1.5 倍是 8.57 项：张三、李四、王五、赵六四个人都超出，只列前三位
    const list = reassignSuggestions(load({ u1: 12, u2: 10, u3: 9, u4: 9 }), seven);
    expect(list.map(s => [s.fromId, s.fromCount])).toEqual([['u1', 12], ['u2', 10], ['u3', 9]]);
    // 当前用户自己也可以是被建议转出的人；但接手的人永远不会是当前用户自己，也不会是转出的那位本人
    expect(list[0]).toMatchObject({ fromId: 'u1', fromName: '张三', fromCount: 12 });
    expect(list.every(s => s.toId !== 'u1' && s.toId !== s.fromId)).toBe(true);
  });

  it('接手的人任务数相同时，按姓名排序，结果稳定', () => {
    const [suggestion] = reassignSuggestions(load({ u2: 9, u3: 2, u4: 2 }));
    expect(suggestion.toName).toBe('王五');
  });

  it('确认转派后要执行的更新：只改负责人', () => {
    expect(reassignTaskAction('t1', 'u4')).toEqual({ id: 't1', updates: { leaderId: 'u4' } });
  });
});

// ── 建议的整体顺序 ──

describe('buildSuggestions', () => {
  it('按档位从低到高排列：加入今日焦点、本周周报初稿、转派任务；某一类没有符合条件的内容时不出现在里面', () => {
    const tasks = [...fillers, task({ id: 'overdue', dueDate: '2026-12-01', priority: 'low', goalId: 'g1' })];
    const quiet = buildSuggestions({ tasks, goals: GOALS, projects: PROJECTS, members: MEMBERS }, 'u1', TODAY);
    expect(quiet.map(s => s.kind)).toEqual(['focus', 'weekly']);

    const busy = buildSuggestions({ tasks: [...tasks, ...load({ u2: 12, u3: 1 })], goals: GOALS, projects: PROJECTS, members: MEMBERS }, 'u1', TODAY);
    expect(busy.map(s => [s.kind, s.tier])).toEqual([['focus', 'low'], ['weekly', 'report'], ['reassign', 'confirm']]);
    expect(busy.every(s => s.id && s.text && s.basis)).toBe(true);
    // 没有登录用户时没有任何建议
    expect(buildSuggestions({ tasks, goals: GOALS, projects: PROJECTS, members: MEMBERS }, '', TODAY)).toEqual([]);
    expect(buildSuggestions({}, 'u1', TODAY).map(s => s.kind)).toEqual(['weekly']);
  });
});

// ── 本机的两个清单 ──

describe('本机清单：今日焦点补充清单、伙伴做过什么', () => {
  beforeEach(() => localStorage.clear());

  it('存储键分别以 tbh-focus-extra- 和 tbh-partner-log- 开头，并带用户 id', () => {
    expect(FOCUS_EXTRA_PREFIX).toBe('tbh-focus-extra-');
    expect(PARTNER_LOG_PREFIX).toBe('tbh-partner-log-');
    expect(focusExtraKey('u1')).toBe('tbh-focus-extra-u1');
    addFocusExtra('u1', 't1');
    expect(localStorage.getItem('tbh-focus-extra-u1')).toBe(JSON.stringify(['t1']));
    appendPartnerLog('u1', { kind: 'reassign', text: '转了一条任务' });
    expect(localStorage.getItem('tbh-partner-log-u1')).toContain('转了一条任务');
  });

  it('加入今日焦点：写进本机清单，不重复添加；撤销：从清单里去掉', () => {
    expect(loadFocusExtra('u1')).toEqual([]);
    expect(addFocusExtra('u1', 't1')).toEqual(['t1']);
    expect(addFocusExtra('u1', 't2')).toEqual(['t1', 't2']);
    // 已经在清单里的不重复添加
    expect(addFocusExtra('u1', 't1')).toEqual(['t1', 't2']);
    expect(loadFocusExtra('u1')).toEqual(['t1', 't2']);
    // 撤销
    expect(removeFocusExtra('u1', 't1')).toEqual(['t2']);
    expect(loadFocusExtra('u1')).toEqual(['t2']);
    expect(removeFocusExtra('u1', 't9')).toEqual(['t2']);
    expect(removeFocusExtra('u1', 't2')).toEqual([]);
    expect(localStorage.getItem('tbh-focus-extra-u1')).toBe('[]');
    // 不同成员之间互不可见；没有用户 id 时不读写
    expect(loadFocusExtra('u2')).toEqual([]);
    expect(addFocusExtra('', 't1')).toEqual([]);
    expect(removeFocusExtra('', 't1')).toEqual([]);
    expect(localStorage.getItem('tbh-focus-extra-')).toBeNull();
  });

  it('清单内容损坏时当作空清单，不会抛错', () => {
    localStorage.setItem('tbh-focus-extra-u1', '{坏了');
    expect(loadFocusExtra('u1')).toEqual([]);
    localStorage.setItem('tbh-focus-extra-u1', JSON.stringify({ a: 1 }));
    expect(loadFocusExtra('u1')).toEqual([]);
    // 去掉空值、重复的和非文字的
    localStorage.setItem('tbh-focus-extra-u1', JSON.stringify(['t1', '', 't1', 3, null, 't2']));
    expect(loadFocusExtra('u1')).toEqual(['t1', 't2']);
    expect(parseIdList(null)).toEqual([]);
    expect(parseIdList('')).toEqual([]);
  });

  it('伙伴做过什么：新的记在后面，界面取最近 6 条（新的在前）；只保存在本人设备上', () => {
    expect(PARTNER_LOG_SHOW).toBe(6);
    expect(loadPartnerLog('u1')).toEqual([]);
    expect(recentPartnerLog('u1')).toEqual([]);
    const first = appendPartnerLog('u1', { kind: 'focus-add', text: '把「核对报价单」加入了今日焦点' }, new Date(2026, 11, 9, 10, 0));
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ kind: 'focus-add', text: '把「核对报价单」加入了今日焦点', at: at(9, 10) });
    for (let i = 2; i <= 8; i += 1) appendPartnerLog('u1', { kind: 'reassign', text: `第 ${i} 件事` }, new Date(2026, 11, 9, 10, i));
    expect(loadPartnerLog('u1').map(entry => entry.text)).toEqual(['把「核对报价单」加入了今日焦点', '第 2 件事', '第 3 件事', '第 4 件事', '第 5 件事', '第 6 件事', '第 7 件事', '第 8 件事']);
    expect(recentPartnerLog('u1').map(entry => entry.text)).toEqual(['第 8 件事', '第 7 件事', '第 6 件事', '第 5 件事', '第 4 件事', '第 3 件事']);
    // 每一条的 id 都不一样
    expect(new Set(loadPartnerLog('u1').map(entry => entry.id)).size).toBe(8);
    expect(loadPartnerLog('u2')).toEqual([]);
    // 空文字不记录；没有用户 id 时不记录
    expect(appendPartnerLog('u1', { kind: 'reassign', text: '   ' })).toHaveLength(8);
    expect(appendPartnerLog('', { kind: 'reassign', text: '转了一条' })).toEqual([]);
    expect(localStorage.getItem('tbh-partner-log-')).toBeNull();
  });

  it('伙伴做过什么：内容损坏时当作空清单；最多保留 50 条', () => {
    expect(PARTNER_LOG_KEEP).toBe(50);
    localStorage.setItem('tbh-partner-log-u1', 'not json');
    expect(loadPartnerLog('u1')).toEqual([]);
    localStorage.setItem('tbh-partner-log-u1', JSON.stringify({ text: '格式不对' }));
    expect(loadPartnerLog('u1')).toEqual([]);
    // 丢弃没有文字的条目；不认识的类别原样保留
    expect(parsePartnerLog(JSON.stringify([{ kind: 'focus-add', text: '第一件' }, { text: '  ' }, null, { text: '第二件', kind: 'new-kind' }])))
      .toEqual([{ id: 'pl-0', kind: 'focus-add', text: '第一件', at: '' }, { id: 'pl-3', kind: 'new-kind', text: '第二件', at: '' }]);
    for (let i = 0; i < 60; i += 1) appendPartnerLog('u1', { kind: 'weekly-draft', text: `第 ${i} 件` });
    const kept = loadPartnerLog('u1');
    expect(kept).toHaveLength(PARTNER_LOG_KEEP);
    expect(kept[kept.length - 1].text).toBe('第 59 件');
  });
});

// ── 组件：建议卡片 ──

const mocks = vi.hoisted(() => ({ state: {} as Record<string, unknown>, dispatch: vi.fn(), layout: 'optimized' as 'current' | 'optimized' }));

vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }),
}));

// 今日看板只在优化布局下挂载建议卡片；测试里可以切换两种布局
vi.mock('@/lib/navLayout', () => ({
  useNavLayout: () => [mocks.layout, () => {}],
}));

function setStore(partial: Record<string, unknown>) {
  mocks.state = {
    currentUser: ME, members: MEMBERS, goals: GOALS, projects: PROJECTS, tasks: [], comments: [], notifications: [], activities: [],
    teamMembers: [], currentTeamId: null,
    ...partial,
  };
}

function renderCards(extraFocusIds: string[] = []) {
  const onExtraFocusChange = vi.fn();
  render(createElement(SuggestionCards, { userId: 'u1', today: TODAY, extraFocusIds, onExtraFocusChange }));
  return onExtraFocusChange;
}

/** 某一类建议的卡片 */
function cardOf(kind: string): HTMLElement {
  const card = screen.getAllByTestId('suggestion-card').find(element => element.getAttribute('data-kind') === kind);
  if (!card) throw new Error(`没有 ${kind} 类的建议卡片`);
  return card;
}

describe('建议卡片（界面）', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.dispatch.mockReset();
    mocks.layout = 'optimized';
    setStore({ tasks: [...fillers, task({ id: 'overdue', title: '整理新供应商 8D 回复', dueDate: '2026-12-01', priority: 'low', goalId: 'g1' })] });
  });

  it('现有布局下不渲染任何内容（建议卡片只在优化布局的今日看板里出现）', () => {
    mocks.layout = 'current';
    renderCards();
    expect(screen.queryByTestId('today-suggestions')).toBeNull();
    cleanup();

    render(createElement(PartnerLogPanel));
    expect(screen.queryByTestId('partner-log')).toBeNull();
  });

  it('每条建议写明文字、依据、档位，并注明「按规则生成的建议，做不做由你决定」', () => {
    renderCards();
    expect(screen.getByTestId('today-suggestions').textContent).toContain('按规则生成的建议，做不做由你决定');
    const focus = cardOf('focus');
    expect(focus.textContent).toContain('低风险 · 可撤销');
    expect(focus.textContent).toContain('「整理新供应商 8D 回复」已经拖了 8 天');
    expect(focus.textContent).toContain('依据：');
    expect(within(focus).getByTestId('suggestion-action').textContent).toBe('加入今日焦点');
    expect(within(focus).getByTestId('suggestion-dismiss').textContent).toBe('暂不');
    const weekly = cardOf('weekly');
    expect(weekly.textContent).toContain('先做后报 · 可撤销');
    expect(within(weekly).getByTestId('suggestion-action').textContent).toBe('生成周报初稿');
  });

  it('建议里的任务名称可以点开查看详情', () => {
    const onOpenDetail = vi.fn();
    render(createElement(SuggestionCards, { userId: 'u1', today: TODAY, extraFocusIds: [], onExtraFocusChange: vi.fn(), onOpenDetail }));
    fireEvent.click(within(cardOf('focus')).getByTestId('suggestion-task-link'));
    expect(onOpenDetail).toHaveBeenCalledWith('overdue', 'task');
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('点「加入今日焦点」：只写本机的补充清单，不改团队数据；可以撤销', () => {
    const onExtraFocusChange = renderCards();
    fireEvent.click(within(cardOf('focus')).getByTestId('suggestion-action'));
    expect(localStorage.getItem('tbh-focus-extra-u1')).toBe(JSON.stringify(['overdue']));
    expect(onExtraFocusChange).toHaveBeenCalledTimes(1);
    expect(onExtraFocusChange).toHaveBeenCalledWith(['overdue']);
    // 不调用任何修改团队数据的 action
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(screen.getByTestId('suggestion-notice').textContent).toContain('已把「整理新供应商 8D 回复」加入今日焦点');
    // 已经加入的那条不再建议
    expect(screen.queryAllByTestId('suggestion-card').some(element => element.getAttribute('data-kind') === 'focus')).toBe(false);
    // 撤销
    fireEvent.click(screen.getByTestId('suggestion-undo'));
    expect(localStorage.getItem('tbh-focus-extra-u1')).toBe('[]');
    expect(onExtraFocusChange).toHaveBeenLastCalledWith([]);
    expect(mocks.dispatch).not.toHaveBeenCalled();
    // 伙伴做过什么：记下做了什么、又撤销了
    expect(recentPartnerLog('u1').map(entry => entry.kind)).toEqual(['focus-undo', 'focus-add']);
  });

  it('点「暂不」：这条建议本次不再显示，别的建议不受影响', () => {
    renderCards();
    expect(screen.getAllByTestId('suggestion-card')).toHaveLength(2);
    fireEvent.click(within(cardOf('focus')).getByTestId('suggestion-dismiss'));
    expect(screen.getAllByTestId('suggestion-card')).toHaveLength(1);
    expect(screen.getAllByTestId('suggestion-card')[0].getAttribute('data-kind')).toBe('weekly');
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('全部点过「暂不」后显示「今天的建议都处理完了」', () => {
    setStore({ tasks: [], goals: [] });
    renderCards();
    fireEvent.click(within(cardOf('weekly')).getByTestId('suggestion-dismiss'));
    expect(screen.getByTestId('suggestion-empty').textContent).toBe('今天的建议都处理完了。');
  });

  it('点「生成周报初稿」：在弹层里显示本周的周报文字，可以复制；不保存，也不修改任何数据', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    try {
      setStore({ tasks: [...fillers, task({ id: 'done-1', title: '核对供应商报价单', status: 'done', completedAt: at(8, 9) })] });
      renderCards();
      fireEvent.click(within(cardOf('weekly')).getByTestId('suggestion-action'));
      const dialog = screen.getByRole('dialog', { name: '本周周报初稿' });
      expect(dialog.textContent).toContain('没有保存');
      const text = within(dialog).getByTestId('weekly-text').textContent ?? '';
      expect(text).toContain('一、本周完成（1 件）');
      expect(text).toContain('1. 核对供应商报价单');
      expect(text).toContain('三、下周计划');
      fireEvent.click(within(dialog).getByTestId('weekly-copy'));
      await waitFor(() => expect(writeText).toHaveBeenCalledWith(text));
      expect(within(dialog).getByTestId('weekly-copy-state').textContent).toBe('已复制');
      // 关掉弹层（「不用了」）：初稿随之丢弃，什么都没有保存
      fireEvent.click(within(dialog).getByTestId('weekly-close'));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(mocks.dispatch).not.toHaveBeenCalled();
      expect(recentPartnerLog('u1').map(entry => entry.kind)).toEqual(['weekly-draft']);
    } finally {
      delete (navigator as unknown as { clipboard?: unknown }).clipboard;
    }
  });

  it('本周没有可写的内容时，卡片上说明原因，不提供操作', () => {
    setStore({ tasks: [], goals: [] });
    renderCards();
    const weekly = cardOf('weekly');
    expect(weekly.textContent).toContain('本周周报暂时没有可以写的内容。');
    expect(weekly.textContent).toContain('暂时没有可以写进周报的内容');
    expect(within(weekly).queryByTestId('suggestion-action')).toBeNull();
    // 只作说明的建议同样可以点「暂不」
    expect(within(weekly).getByTestId('suggestion-dismiss').textContent).toBe('暂不');
  });

  it('转派任务：先弹出确认框，写明影响哪两个人、转哪条任务；点「再想想」不做任何修改', () => {
    setStore({ tasks: load({ u2: 12, u3: 3, u4: 2, u1: 1 }) });
    renderCards();
    expect(cardOf('reassign').textContent).toContain('需你确认 · 影响他人');
    fireEvent.click(within(cardOf('reassign')).getByTestId('suggestion-action'));
    const dialog = screen.getByRole('dialog', { name: '确认转派' });
    expect(dialog.textContent).toContain('李四');
    expect(dialog.textContent).toContain('名下未完成任务 12 项，转出后 11 项');
    expect(dialog.textContent).toContain('赵六');
    expect(dialog.textContent).toContain('名下未完成任务 2 项，接手后 3 项');
    expect(dialog.textContent).toContain('转派的任务：「u2 的任务 8」');
    // 打开确认框本身不修改任何东西
    expect(mocks.dispatch).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByTestId('reassign-cancel'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.dispatch).not.toHaveBeenCalled();
    expect(loadPartnerLog('u1')).toEqual([]);
  });

  it('转派任务：只有点「确认转派」才修改这条任务的负责人', () => {
    setStore({ tasks: load({ u2: 12, u3: 3, u4: 2, u1: 1 }) });
    renderCards();
    fireEvent.click(within(cardOf('reassign')).getByTestId('suggestion-action'));
    fireEvent.click(within(screen.getByRole('dialog', { name: '确认转派' })).getByTestId('reassign-confirm'));
    expect(mocks.dispatch).toHaveBeenCalledTimes(1);
    expect(mocks.dispatch).toHaveBeenCalledWith({ type: 'UPDATE_TASK', payload: { id: 'u2-7', updates: { leaderId: 'u4' } } });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('suggestion-notice').textContent).toContain('已把「u2 的任务 8」从 李四 转给 赵六');
    expect(loadPartnerLog('u1').map(entry => entry.kind)).toEqual(['reassign']);
  });

  it('没有编辑任务的权限时，不能转派', () => {
    const limited = member({ role: 'member', permissions: ['tasks_view'] });
    setStore({ currentUser: limited, members: [limited, ...MEMBERS.slice(1)], tasks: load({ u2: 12, u3: 3, u4: 2 }) });
    renderCards();
    const action = within(cardOf('reassign')).getByTestId('suggestion-action') as HTMLButtonElement;
    expect(action.disabled).toBe(true);
    fireEvent.click(action);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('伙伴页的「伙伴做过什么」：显示本机清单里最近的 6 条；还没有记录时说明', () => {
    setStore({});
    render(createElement(PartnerLogPanel));
    expect(screen.getByTestId('partner-log-empty').textContent).toContain('伙伴还没有动手');
    cleanup();

    for (let i = 1; i <= 7; i += 1) appendPartnerLog('u1', { kind: 'flow-tasks', text: `第 ${i} 件事` }, new Date(2026, 11, 9, 10, i));
    render(createElement(PartnerLogPanel));
    const items = screen.getAllByTestId('partner-log-item');
    expect(items).toHaveLength(6);
    expect(items[0].textContent).toContain('第 7 件事');
    expect(items[5].textContent).toContain('第 2 件事');
  });
});
