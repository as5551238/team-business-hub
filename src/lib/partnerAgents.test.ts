/**
 * 伙伴的计算逻辑（纯函数）+ 伙伴页面的关键规则
 *
 * 页面部分的测试也放在这个文件里（任务约定只新建这一个测试文件）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { createElement } from 'react';
import type { Task, Goal, Project, Member, Comment } from '@/types';
import { METHODS } from '@/lib/methods';
import {
  involves, isHighPriority, weekRangeOf,
  buildTodayBrief, buildTracking, buildWeekStats, tutorPoints, tutorFeedback, buildPersonalReview,
  buildFocus, buildCrossFindings, textSimilarity, isUnclaimedHelp,
  memberSignalsOf, buildFeedbackDrafts, canViewFeedbackDrafts, buildOneOnOneOutlines, oneOnOneText,
  REVIEW_ACTION_KEY_PREFIX, reviewActionKey, parseReviewActions, serializeReviewActions,
  addReviewAction, setReviewActionStatus, removeReviewAction,
  NO_TIME_LOG_TEXT, PARTNER_AUTONOMY_ITEMS, PARTNER_VALUE_ITEMS,
  type PartnerData, type ReviewAction,
} from './partnerAgents';

// ---------- 造数据 ----------

/** 2026-12-08 周二 10:00（本地时间）。本周：12-07 周一 至 12-13 周日 */
const NOW = new Date(2026, 11, 8, 10, 0, 0);
const ME = 'u-zhang';
const OTHER = 'u-li';
const THIRD = 'u-wang';

/** 本地时间的时间戳字符串 */
function at(month: number, day: number, hour = 9, minute = 0): string {
  return new Date(2026, month - 1, day, hour, minute).toISOString();
}

function member(id: string, name: string, extra: Partial<Member> = {}): Member {
  return { id, name, nickname: name, role: 'member', status: 'active', department: '', avatar: name.slice(0, 1), teamId: 'team-1', permissions: [], ...extra } as unknown as Member;
}

function task(id: string, extra: Partial<Task> = {}): Task {
  return { id, title: id, status: 'todo', priority: 'medium', leaderId: ME, supporterIds: [], dueDate: null, completedAt: null, createdAt: '', updatedAt: '', ...extra } as unknown as Task;
}

function project(id: string, extra: Partial<Project> = {}): Project {
  return { id, title: id, status: 'in_progress', priority: 'medium', leaderId: ME, supporterIds: [], endDate: '', description: '', createdAt: '', updatedAt: '', ...extra } as unknown as Project;
}

function goal(id: string, extra: Partial<Goal> = {}): Goal {
  return { id, title: id, status: 'in_progress', priority: 'medium', leaderId: ME, supporterIds: [], endDate: '', description: '', createdAt: '', updatedAt: '', ...extra } as unknown as Goal;
}

function comment(itemId: string, memberId: string, createdAt: string, mentioned: string[] = [], itemType: Comment['itemType'] = 'task'): Comment {
  const author = { [ME]: '张三', [OTHER]: '李四', [THIRD]: '王五' }[memberId] ?? '有人';
  return { id: `${itemId}-${memberId}-${createdAt}`, teamId: 'team-1', itemId, itemType, memberId, memberName: author, content: '内容', mentionedMemberIds: mentioned, isRead: false, followUpRequired: false, followUpStatus: 'none', createdAt } as unknown as Comment;
}

const zhang = member(ME, '张三');
const li = member(OTHER, '李四');
const wang = member(THIRD, '王五');

function emptyData(): PartnerData {
  return { tasks: [], goals: [], projects: [], members: [zhang, li, wang], comments: [] };
}

// ---------- 基础判断 ----------

describe('伙伴：基础判断', () => {
  it('负责或参与都算自己的事', () => {
    expect(involves({ leaderId: ME }, ME)).toBe(true);
    expect(involves({ leaderId: OTHER, supporterIds: [ME] }, ME)).toBe(true);
    expect(involves({ leaderId: OTHER, supporterIds: [THIRD] }, ME)).toBe(false);
    expect(involves({ leaderId: OTHER }, '')).toBe(false);
    expect(involves(undefined, ME)).toBe(false);
    // 参与人字段缺失时不会报错
    expect(involves({ leaderId: OTHER, supporterIds: undefined as unknown as string[] }, ME)).toBe(false);
  });

  it('高优先级 = 高 或 紧急', () => {
    expect(isHighPriority('high')).toBe(true);
    expect(isHighPriority('urgent')).toBe(true);
    expect(isHighPriority('medium')).toBe(false);
    expect(isHighPriority('low')).toBe(false);
    expect(isHighPriority(undefined)).toBe(false);
  });

  it('一周从周一到周日', () => {
    expect(weekRangeOf(NOW)).toEqual({ start: weekRangeOf(NOW).start, end: weekRangeOf(NOW).start + 6 });
    // 周日属于以上周一开始的那一周；下周一开启新的一周
    const sunday = new Date(2026, 11, 13, 23, 30);
    const monday = new Date(2026, 11, 14, 0, 10);
    expect(weekRangeOf(sunday)).toEqual(weekRangeOf(NOW));
    expect(weekRangeOf(monday).start).toBe(weekRangeOf(NOW).end + 1);
  });
});

// ---------- 今日简报 ----------

describe('伙伴：今日简报', () => {
  it('显示今天日期', () => {
    expect(buildTodayBrief(emptyData(), ME, NOW).dateText).toBe('2026年12月8日 周二');
  });

  it('最重要的 3 件事：逾期或今天到期的优先，最多 3 件，并写明原因', () => {
    const data: PartnerData = {
      ...emptyData(),
      tasks: [
        task('逾期2天-低', { dueDate: '2026-12-06', priority: 'low' }),
        task('今天到期-中', { dueDate: '2026-12-08' }),
        task('5天后到期-紧急', { dueDate: '2026-12-13', priority: 'urgent' }),
        task('没有截止-紧急', { priority: 'urgent' }),
        task('逾期5天-中', { dueDate: '2026-12-03' }),
        task('我参与的今天到期', { dueDate: '2026-12-08', leaderId: OTHER, supporterIds: [ME], priority: 'low' }),
      ],
    };
    const brief = buildTodayBrief(data, ME, NOW);
    expect(brief.top.map(item => [item.title, item.reason])).toEqual([
      ['逾期5天-中', '已逾期 5 天'],
      ['逾期2天-低', '已逾期 2 天'],
      ['今天到期-中', '今天到期'],
    ]);
  });

  it('没有逾期的日子，按截止日期由近到远列出，并注明还有几天', () => {
    const brief = buildTodayBrief({ ...emptyData(), tasks: [task('三天后', { dueDate: '2026-12-11' }), task('明天', { dueDate: '2026-12-09' }), task('没填日期')] }, ME, NOW);
    expect(brief.top.map(item => [item.title, item.reason])).toEqual([['明天', '1 天后到期'], ['三天后', '3 天后到期'], ['没填日期', '未设截止日期']]);
  });

  it('只算自己的事；已完成、已取消、已删除的不算', () => {
    const brief = buildTodayBrief({
      ...emptyData(),
      tasks: [
        task('别人的逾期', { dueDate: '2026-12-01', leaderId: OTHER }),
        task('已完成的逾期', { dueDate: '2026-12-01', status: 'done' }),
        task('已取消的逾期', { dueDate: '2026-12-01', status: 'cancelled' }),
        task('已删除的逾期', { dueDate: '2026-12-01', deletedAt: '2026-12-07' }),
      ],
    }, ME, NOW);
    expect(brief.top).toEqual([]);
  });

  it('过了截止日或今天截止的目标、项目也算今天要面对的事', () => {
    const brief = buildTodayBrief({
      ...emptyData(),
      goals: [goal('过了截止的目标', { endDate: '2026-12-07' }), goal('还没到期的目标', { endDate: '2026-12-31' })],
      projects: [project('今天截止的项目', { endDate: '2026-12-08', leaderId: OTHER, supporterIds: [ME] })],
    }, ME, NOW);
    expect(brief.top.map(item => [item.kind, item.title, item.reason])).toEqual([
      ['goal', '过了截止的目标', '已过截止日 1 天'],
      ['project', '今天截止的项目', '今天截止'],
    ]);
  });

  it('等你回应：别人在我负责或参与的事项下 @ 了我，且我还没有回复', () => {
    const data: PartnerData = {
      ...emptyData(),
      tasks: [task('甲'), task('乙'), task('丙'), task('丁'), task('戊'), task('己', { leaderId: OTHER, supporterIds: [] })],
      comments: [
        // 乙：@ 我，我没有回复
        comment('乙', OTHER, at(12, 7, 9), [ME]),
        // 丙：别人评论了，但没有 @ 我
        comment('丙', OTHER, at(12, 7, 9)),
        // 丁：我先说过话，之后别人 @ 我
        comment('丁', ME, at(12, 7, 8)),
        comment('丁', OTHER, at(12, 7, 9), [ME]),
        // 戊：别人 @ 我之后，我已经回复
        comment('戊', OTHER, at(12, 7, 9), [ME]),
        comment('戊', ME, at(12, 7, 10)),
        // 己：不是我的事，虽然 @ 我，但不算在「我的事项」里
        comment('己', OTHER, at(12, 7, 9), [ME]),
        // 自己 @ 自己不算
        comment('甲', ME, at(12, 7, 9), [ME]),
      ],
    };
    const brief = buildTodayBrief(data, ME, NOW);
    expect(brief.waiting.map(item => [item.title, item.reason])).toEqual([
      ['丁', '李四 @了你'],
      ['乙', '李四 @了你'],
    ]);
  });

  it('提醒：明天到期的事', () => {
    const brief = buildTodayBrief({
      ...emptyData(),
      tasks: [task('明天到期', { dueDate: '2026-12-09' }), task('后天到期', { dueDate: '2026-12-10' }), task('明天到期但已完成', { dueDate: '2026-12-09', status: 'done' })],
      goals: [goal('明天截止的目标', { endDate: '2026-12-09' })],
    }, ME, NOW);
    expect(brief.tomorrow.map(item => [item.title, item.reason])).toEqual([['明天到期', '明天到期'], ['明天截止的目标', '明天截止']]);
  });

  it('没有当前用户、或数据为空时，各项为空且不报错', () => {
    const brief = buildTodayBrief(emptyData(), '', NOW);
    expect(brief.top).toEqual([]);
    expect(brief.waiting).toEqual([]);
    expect(brief.tomorrow).toEqual([]);
    const broken = { tasks: undefined, goals: null, projects: 'x', members: undefined, comments: undefined } as unknown as PartnerData;
    expect(() => buildTodayBrief(broken, ME, NOW)).not.toThrow();
  });

  it('日期格式不对时不会把任务误判成逾期', () => {
    const brief = buildTodayBrief({ ...emptyData(), tasks: [task('日期写错', { dueDate: '2026-02-30' })] }, ME, NOW);
    expect(brief.top.map(item => item.reason)).toEqual(['未设截止日期']);
  });
});

// ---------- 替你跟踪 ----------

describe('伙伴：替你跟踪', () => {
  it('我负责且已逾期的任务：逾期越久越靠前，并显示状态和截止日期', () => {
    const list = buildTracking({
      ...emptyData(),
      tasks: [
        task('逾期1天', { dueDate: '2026-12-07', status: 'in_progress' }),
        task('逾期3天', { dueDate: '2026-12-05', status: 'blocked' }),
        task('我只是参与', { dueDate: '2026-12-01', leaderId: OTHER, supporterIds: [ME] }),
      ],
    }, ME, NOW);
    expect(list.overdue).toEqual([
      { id: '逾期3天', kind: 'task', title: '逾期3天', status: '已逾期 3 天', detail: '受阻 · 截止 2026-12-05' },
      { id: '逾期1天', kind: 'task', title: '逾期1天', status: '已逾期 1 天', detail: '进行中 · 截止 2026-12-07' },
    ]);
  });

  it('有参与人且今天到期的任务：负责人和参与人合计不少于 2 人，并显示参与人', () => {
    const list = buildTracking({
      ...emptyData(),
      tasks: [
        task('我负责、有人参与', { dueDate: '2026-12-08', supporterIds: [OTHER] }),
        task('我一个人负责', { dueDate: '2026-12-08' }),
        task('我参与的别人的任务', { dueDate: '2026-12-08', leaderId: OTHER, supporterIds: [ME, THIRD] }),
        task('已完成', { dueDate: '2026-12-08', status: 'done', supporterIds: [OTHER] }),
        task('别人的任务', { dueDate: '2026-12-08', leaderId: OTHER, supporterIds: [THIRD] }),
      ],
    }, ME, NOW);
    expect(list.dueToday).toEqual([
      { id: '我参与的别人的任务', kind: 'task', title: '我参与的别人的任务', status: '今天到期', detail: '参与：李四、张三、王五' },
      { id: '我负责、有人参与', kind: 'task', title: '我负责、有人参与', status: '今天到期', detail: '参与：张三、李四' },
    ]);
  });

  it('我负责且超过 7 天没有更新的项目：正好 7 天不算，缺少更新时间时按创建时间', () => {
    const list = buildTracking({
      ...emptyData(),
      projects: [
        project('8天没更新', { updatedAt: at(11, 30), progress: 40 }),
        project('正好7天', { updatedAt: at(12, 1) }),
        project('已完成的项目', { updatedAt: at(11, 20), status: 'done' }),
        project('我参与的项目', { updatedAt: at(11, 20), leaderId: OTHER, supporterIds: [ME] }),
        project('没有更新时间', { updatedAt: '', createdAt: at(11, 20) }),
        project('两个时间都没有', { updatedAt: '', createdAt: '' }),
      ],
    }, ME, NOW);
    expect(list.staleProjects).toEqual([
      { id: '没有更新时间', kind: 'project', title: '没有更新时间', status: '18 天没有更新', detail: '进度 0%' },
      { id: '8天没更新', kind: 'project', title: '8天没更新', status: '8 天没有更新', detail: '进度 40%' },
    ]);
  });

  it('没有需要留意的事时三张清单都为空', () => {
    expect(buildTracking(emptyData(), ME, NOW)).toEqual({ overdue: [], dueToday: [], staleProjects: [] });
  });
});

// ---------- 本周替你处理的事 ----------

describe('伙伴：本周替你处理的事', () => {
  it('统计本周完成的任务、参与的评论、完成的目标和项目', () => {
    const stats = buildWeekStats({
      ...emptyData(),
      tasks: [
        task('任务甲'),
        task('周一完成', { status: 'done', completedAt: at(12, 7, 0, 10) }),
        task('周日晚上完成', { status: 'done', completedAt: at(12, 6, 23, 50) }),
        task('没有完成时间', { status: 'done', completedAt: null, updatedAt: at(12, 8) }),
        task('别人完成的', { status: 'done', completedAt: at(12, 8), leaderId: OTHER }),
        task('还没完成', { status: 'in_progress', updatedAt: at(12, 8) }),
      ],
      goals: [goal('本周完成的目标', { status: 'done', updatedAt: at(12, 7) }), goal('上周完成的目标', { status: 'done', updatedAt: at(12, 6) })],
      projects: [project('我参与的完成项目', { status: 'done', updatedAt: at(12, 8), leaderId: OTHER, supporterIds: [ME] })],
      comments: [
        comment('x', ME, at(12, 7)),
        comment('x', OTHER, at(12, 7), [ME]),
        comment('任务甲', OTHER, at(12, 8)),
        comment('y', OTHER, at(12, 8)),
        comment('y', OTHER, at(12, 6), [ME]),
        // 类型是知识库的评论：即使事项 id 相同，也不算在我的任务下
        comment('任务甲', OTHER, at(12, 8), [], 'knowledge'),
      ],
    }, ME, NOW);
    expect(stats).toEqual({ completedTasks: 2, commentsInvolved: 3, goalsDone: 1, projectsDone: 1, timeNote: NO_TIME_LOG_TEXT });
  });

  it('不虚构节省的时间：没有耗时数据时如实说明', () => {
    expect(NO_TIME_LOG_TEXT).toBe('暂无耗时记录，上线后按实际耗时统计');
    expect(buildWeekStats(emptyData(), ME, NOW).timeNote).toBe(NO_TIME_LOG_TEXT);
  });
});

// ---------- 老师 ----------

describe('伙伴：老师', () => {
  it('方法要点取自「8D 问题解决」的第 2、4、6 步', () => {
    const points = tutorPoints();
    expect(points.map(point => point.code)).toEqual(['D2', 'D4', 'D6']);
    expect(points.map(point => point.title)).toEqual(['描述问题', '根因分析', '实施并确认']);
    const method = METHODS.find(m => m.name === '8D 问题解决');
    expect(method).toBeTruthy();
    expect(points[1].criteria).toBe(method?.steps[3].criteria);
  });

  it('练习提交后的反馈是固定文字，由完成条件拼出来', () => {
    const points = tutorPoints();
    const feedback = tutorFeedback(points);
    expect(feedback.startsWith('练习已收到。')).toBe(true);
    for (const point of points) expect(feedback).toContain(`${point.code} ${point.title}：${point.criteria}`);
    // 同样的输入每次得到同样的文字
    expect(tutorFeedback()).toBe(feedback);
  });
});

// ---------- 本周个人复盘 ----------

describe('伙伴：本周个人复盘', () => {
  const done = (id: string, priority: string, when: string) => task(id, { status: 'done', priority: priority as Task['priority'], completedAt: when });

  it('本周完成数和高优先级占比（高 和 紧急 都算高优先级）', () => {
    const review = buildPersonalReview({
      ...emptyData(),
      tasks: [
        done('高', 'high', at(12, 7)), done('紧急', 'urgent', at(12, 8)), done('中', 'medium', at(12, 8)), done('低', 'low', at(12, 8)),
        done('上周完成的', 'urgent', at(12, 6, 23)),
      ],
    }, ME, NOW);
    expect(review.completed).toBe(4);
    expect(review.highPriorityCount).toBe(2);
    expect(review.highPriorityRate).toBe(50);
    expect(review.suggestion).toContain('保持这个节奏');
  });

  it('有逾期任务时，建议先处理逾期的事', () => {
    const review = buildPersonalReview({ ...emptyData(), tasks: [done('a', 'high', at(12, 7)), task('逾期', { dueDate: '2026-12-07' })] }, ME, NOW);
    expect(review.overdue).toBe(1);
    expect(review.suggestion).toBe('先处理 1 件已逾期的任务，再开始新的事；完成后记得更新状态。');
  });

  it('本周没有完成记录时如实说明，并给出下一步', () => {
    const none = buildPersonalReview(emptyData(), ME, NOW);
    expect(none.completed).toBe(0);
    expect(none.highPriorityRate).toBe(0);
    expect(none.suggestion).toContain('本周还没有完成记录');

    const withHigh = buildPersonalReview({ ...emptyData(), tasks: [task('重要', { priority: 'high' })] }, ME, NOW);
    expect(withHigh.openHighPriority).toBe(1);
    expect(withHigh.suggestion).toContain('从 1 件高优先级的任务里挑一件先完成');
  });

  it('完成的事里高优先级不到一半时，建议先排高优先级', () => {
    const review = buildPersonalReview({ ...emptyData(), tasks: [done('a', 'medium', at(12, 7)), done('b', 'low', at(12, 8)), task('重要', { priority: 'urgent' })] }, ME, NOW);
    expect(review.highPriorityRate).toBe(0);
    expect(review.suggestion).toContain('不到一半');
  });
});

// ---------- 精力分布 ----------

describe('伙伴：精力分布', () => {
  it('每位在职成员：高优先级任务占未完成任务的比例，比例高的在前，没有未完成任务的在最后', () => {
    const zhao = member('u-zhao', '赵六');
    const rows = buildFocus({
      ...emptyData(),
      members: [zhang, li, { ...wang, status: 'inactive' }, zhao],
      tasks: [
        task('1', { priority: 'high' }), task('2'), task('3', { priority: 'low' }), task('4', { priority: 'urgent', status: 'done' }),
        task('5', { leaderId: OTHER, priority: 'high' }), task('6', { leaderId: OTHER }),
        task('7', { leaderId: THIRD, priority: 'urgent' }),
      ],
    });
    expect(rows).toEqual([
      { memberId: OTHER, name: '李四', open: 2, high: 1, rate: 50 },
      { memberId: ME, name: '张三', open: 3, high: 1, rate: 33 },
      { memberId: 'u-zhao', name: '赵六', open: 0, high: 0, rate: null },
    ]);
  });
});

// ---------- 跨目标、跨项目的发现 ----------

describe('伙伴：跨目标、跨项目的发现', () => {
  it('两个文字的相似程度', () => {
    expect(textSimilarity('官网改版', '官网 改版！')).toBe(1);
    expect(textSimilarity('官网改版', '官网改版项目')).toBe(1);
    expect(textSimilarity('新员工入职培训计划', '新员工入职培训方案')).toBeGreaterThanOrEqual(0.7);
    expect(textSimilarity('供应商审核', '客户回访')).toBeLessThan(0.7);
    // 太短的文字不做相似判断
    expect(textSimilarity('周报', '周报')).toBe(0);
    expect(textSimilarity('', '官网改版')).toBe(0);
  });

  it('名称或描述明显相似的两个项目，提示可能重复', () => {
    const findings = buildCrossFindings({
      ...emptyData(),
      projects: [
        project('官网改版'), project('官网改版项目'),
        project('新员工入职培训计划'), project('新员工入职培训方案'),
        project('供应商审核'), project('客户回访'),
        project('周报'), project('周报'),
        project('描述相同甲', { description: '把客户投诉的处理流程整理成一份操作手册' }), project('名字不同', { description: '把客户投诉的处理流程整理成一份操作手册' }),
        project('完成的官网改版', { status: 'done' }),
      ],
    });
    const duplicates = findings.filter(finding => finding.kind === 'duplicate');
    expect(duplicates.map(finding => finding.ids)).toEqual([
      ['官网改版', '官网改版项目'],
      ['新员工入职培训计划', '新员工入职培训方案'],
      ['描述相同甲', '名字不同'],
    ]);
    expect(duplicates[0].title).toBe('「官网改版」和「官网改版项目」很相似');
    expect(duplicates[0].detail).toContain('可能是重复建立的项目');
  });

  it('被 3 项以上任务依赖的同一个参与人，提示可能成为瓶颈', () => {
    const findings = buildCrossFindings({
      ...emptyData(),
      tasks: [
        task('t1', { leaderId: ME, supporterIds: [THIRD] }),
        task('t2', { leaderId: ME, supporterIds: [THIRD] }),
        task('t3', { leaderId: ME, supporterIds: [THIRD, OTHER] }),
        task('t4', { leaderId: ME, supporterIds: [OTHER] }),
        task('t5', { leaderId: ME, supporterIds: [OTHER], status: 'done' }),
        task('t6', { leaderId: OTHER, supporterIds: [OTHER] }),
      ],
    });
    expect(findings.filter(finding => finding.kind === 'bottleneck')).toEqual([{
      kind: 'bottleneck',
      title: '王五 同时参与 3 项未完成任务',
      detail: '任务：t1、t2、t3。多件事都依赖同一个人，可能成为瓶颈，建议看看能不能分给其他人。',
      ids: ['t1', 't2', 't3'],
    }]);
  });

  it('没有发现时返回空列表；数据为空或损坏时不报错', () => {
    expect(buildCrossFindings(emptyData())).toEqual([]);
    expect(() => buildCrossFindings({ tasks: null, goals: [], projects: null, members: null } as unknown as PartnerData)).not.toThrow();
  });
});

// ---------- 成员情况、反馈草稿、一对一提纲 ----------

describe('伙伴：成员情况与反馈草稿', () => {
  const zhao = member('u-zhao', '赵六', { status: 'inactive' });

  function data(): PartnerData {
    return {
      members: [{ ...zhang, role: 'manager' }, li, wang, zhao],
      tasks: [
        task('逾期', { leaderId: OTHER, dueDate: '2026-12-07' }),
        task('今天', { leaderId: OTHER, dueDate: '2026-12-08' }),
        task('受阻', { leaderId: OTHER, status: 'blocked' }),
        task('求助：测试环境登录不了', { leaderId: OTHER }),
        task('求助：已经有人接', { leaderId: OTHER, supporterIds: [THIRD] }),
        task('求助：已经完成', { leaderId: OTHER, status: 'done' }),
        task('普通的任务', { leaderId: OTHER }),
      ],
      goals: [],
      projects: [],
      comments: [comment('受阻', THIRD, at(12, 7)), comment('受阻', ME, at(12, 8)), comment('逾期', ME, at(12, 7))],
    };
  }

  it('求助任务：标题以「求助：」开头；没有人接的才算未认领', () => {
    expect(isUnclaimedHelp(task('求助：需要帮忙', { leaderId: OTHER }))).toBe(true);
    expect(isUnclaimedHelp(task('求助: 半角冒号', { leaderId: OTHER }))).toBe(true);
    expect(isUnclaimedHelp(task('求助：有人接了', { leaderId: OTHER, supporterIds: [THIRD] }))).toBe(false);
    expect(isUnclaimedHelp(task('求助：已完成', { leaderId: OTHER, status: 'done' }))).toBe(false);
    expect(isUnclaimedHelp(task('普通任务', { leaderId: OTHER }))).toBe(false);
  });

  it('每位成员的情况：逾期、今天到期、未认领的求助、受阻的任务', () => {
    const signals = memberSignalsOf(data(), OTHER, NOW);
    expect(signals).toMatchObject({
      memberId: OTHER, name: '李四', overdue: 1, dueToday: 1, unclaimedHelp: 1, doneThisWeek: 0,
      blockedTitles: ['受阻'], supportingOpen: 0,
    });
    expect(memberSignalsOf(data(), THIRD, NOW).supportingOpen).toBe(1);
  });

  it('反馈草稿的可见性：只有管理员、经理、负责人能看', () => {
    expect(canViewFeedbackDrafts('admin')).toBe(true);
    expect(canViewFeedbackDrafts('manager')).toBe(true);
    expect(canViewFeedbackDrafts('leader')).toBe(true);
    expect(canViewFeedbackDrafts('member')).toBe(false);
    expect(canViewFeedbackDrafts(undefined)).toBe(false);
  });

  it('为每位成员生成一句观察和一条建议话题，不含自己和非在职成员', () => {
    const drafts = buildFeedbackDrafts(data(), ME, NOW);
    expect(drafts).toEqual([
      { memberId: OTHER, name: '李四', observation: '本周还没有完成的任务，1 件已逾期，1 件今天到期，1 条求助还没有人接。', topic: '先确认求助的事由谁来接' },
      { memberId: THIRD, name: '王五', observation: '本周还没有完成的任务，没有逾期或今天到期的事。', topic: '下一步最想推进的事，以及需要什么支持' },
    ]);
  });

  it('建议话题按 未认领的求助 → 逾期 → 今天到期 → 下一步 的顺序选择', () => {
    const overdueOnly = { ...emptyData(), tasks: [task('逾期', { leaderId: OTHER, dueDate: '2026-12-07' }), task('今天', { leaderId: OTHER, dueDate: '2026-12-08' })] };
    expect(buildFeedbackDrafts(overdueOnly, ME, NOW)[0].topic).toBe('聊聊 1 件已逾期的事：调整完成时间，还是减少范围');
    const dueTodayOnly = { ...emptyData(), tasks: [task('今天', { leaderId: OTHER, dueDate: '2026-12-08' })] };
    expect(buildFeedbackDrafts(dueTodayOnly, ME, NOW)[0].topic).toBe('今天到期的 1 件事需不需要搭把手');
  });

  it('一对一提纲：每位成员三条', () => {
    const qian = member('u-qian', '钱七');
    const sun = member('u-sun', '孙八');
    const zhou = member('u-zhou', '周九');
    const outlines = buildOneOnOneOutlines({
      ...data(),
      members: [{ ...zhang, role: 'manager' }, li, wang, zhao, qian, sun, zhou],
      tasks: [
        ...data().tasks,
        task('进行中甲', { leaderId: THIRD, status: 'in_progress' }),
        task('依赖甲', { leaderId: ME, supporterIds: ['u-sun'] }),
        task('依赖乙', { leaderId: ME, supporterIds: ['u-sun'] }),
        task('依赖丙', { leaderId: ME, supporterIds: ['u-sun'] }),
        task('周九逾期的事', { leaderId: 'u-zhou', dueDate: '2026-12-01' }),
      ],
    }, ME, NOW);
    // 按姓名排序
    expect(outlines.map(outline => outline.name)).toEqual(['李四', '钱七', '孙八', '王五', '周九']);

    const byName = Object.fromEntries(outlines.map(outline => [outline.name, outline]));
    // 讨论最多的事项作为「最花精力」的参考
    expect(byName['李四'].focus).toBe('本周讨论最多的是「受阻」（2 条评论），可以请他确认是不是最花精力的一件');
    // 受阻 → 可以帮忙移开
    expect(byName['李四'].help).toBe('「受阻」处于受阻状态，问问他卡在哪里、需要谁出面');
    // 没有讨论记录时，列出进行中的任务
    expect(byName['王五'].focus).toBe('进行中的任务有「进行中甲」，请他说说哪件最花精力');
    // 什么都没有时如实说明
    expect(byName['钱七'].focus).toBe('暂无进行中的任务，可以直接问他本周的精力主要花在哪里');
    expect(byName['钱七'].help).toBe('问问他手上有没有可以推迟、简化或者交给别人的事');
    // 同时参与多件事 → 可以分出去
    expect(byName['孙八'].help).toBe('他同时参与 3 项未完成任务，问问哪一件可以转给别人');
    // 逾期 → 调整时间或分出去
    expect(byName['周九'].help).toBe('已逾期的事，问问他需不需要调整完成时间，或者分一部分出去');
  });

  it('复制用的提纲文字包含三条', () => {
    const [outline] = buildOneOnOneOutlines(data(), ME, NOW);
    expect(oneOnOneText(outline).split('\n')).toEqual([
      '与 李四 的一对一提纲',
      '建议话题：先确认求助的事由谁来接',
      `本周哪件事最花精力：${outline.focus}`,
      '有什么可以帮忙移开：「受阻」处于受阻状态，问问他卡在哪里、需要谁出面',
    ]);
  });
});

// ---------- 行动效果跟踪 ----------

describe('伙伴：行动效果跟踪（本地清单）', () => {
  it('存储键以 tbh-review-actions- 开头', () => {
    expect(REVIEW_ACTION_KEY_PREFIX).toBe('tbh-review-actions-');
    expect(reviewActionKey('team-1/u-zhang')).toBe('tbh-review-actions-team-1_u-zhang');
  });

  it('解析存储内容：损坏、格式不对或缺少行动的条目都被忽略', () => {
    expect(parseReviewActions(null)).toEqual([]);
    expect(parseReviewActions('不是 JSON')).toEqual([]);
    expect(parseReviewActions('{"title":"甲"}')).toEqual([]);
    expect(parseReviewActions('[null, "x", {"title":"  "}]')).toEqual([]);
    expect(parseReviewActions(JSON.stringify([
      { title: '甲', owner: '乙', status: 'effective' },
      { id: 'keep', title: '丙', status: '不认识的状态', createdAt: '2026-12-08T00:00:00.000Z' },
    ]))).toEqual([
      { id: 'act-0', title: '甲', owner: '乙', status: 'effective', createdAt: '', updatedAt: '' },
      { id: 'keep', title: '丙', owner: '', status: 'doing', createdAt: '2026-12-08T00:00:00.000Z', updatedAt: '2026-12-08T00:00:00.000Z' },
    ]);
  });

  it('添加、标记状态、删除，以及保存后再读取', () => {
    const base: ReviewAction[] = [];
    expect(addReviewAction(base, { title: '   ' }, NOW)).toEqual([]);
    const added = addReviewAction(base, { title: ' 缩短周会 ', owner: '张三' }, NOW);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ title: '缩短周会', owner: '张三', status: 'doing', createdAt: NOW.toISOString(), updatedAt: NOW.toISOString() });
    // 不修改原来的数组
    expect(base).toEqual([]);

    const later = new Date(2026, 11, 9, 9);
    const marked = setReviewActionStatus(added, added[0].id, 'effective', later);
    expect(marked[0]).toMatchObject({ status: 'effective', updatedAt: later.toISOString() });
    expect(added[0].status).toBe('doing');

    expect(removeReviewAction(marked, '不存在')).toHaveLength(1);
    expect(removeReviewAction(marked, added[0].id)).toEqual([]);

    // 保存后再读取，内容一致
    expect(parseReviewActions(serializeReviewActions(marked))).toEqual(marked);
  });
});

// ---------- 固定说明 ----------

describe('伙伴：固定说明卡片', () => {
  it('「伙伴能自己做多少」按约定的文字显示', () => {
    expect(PARTNER_AUTONOMY_ITEMS).toEqual([
      { title: '只读', text: '看信息、整理、提醒' },
      { title: '低风险', text: '只影响自己的事先做后报、可撤销' },
      { title: '影响他人', text: '先确认' },
    ]);
  });

  it('「伙伴对业务的帮助」不写任何研究数字', () => {
    expect(PARTNER_VALUE_ITEMS).toEqual([
      { title: '多', text: '同样的人手处理更多的项目' },
      { title: '快', text: '找信息、写初稿从小时变成分钟' },
      { title: '好', text: '像多了一位资深同事随时在旁边' },
      { title: '省', text: '减少重复问题和无效会议' },
    ]);
    for (const item of [...PARTNER_VALUE_ITEMS, ...PARTNER_AUTONOMY_ITEMS]) expect(item.text).not.toMatch(/\d/);
  });
});

// ---------- 伙伴页面 ----------
// 这个测试文件是 .ts，所以用 createElement 代替 JSX。

const pageMocks = vi.hoisted(() => ({
  layout: 'current' as 'current' | 'optimized',
  state: {} as Record<string, unknown>,
}));

vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: pageMocks.state, dispatch: vi.fn() }),
}));

vi.mock('@/lib/navLayout', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/navLayout')>();
  return {
    ...actual,
    getNavLayout: () => pageMocks.layout,
    useNavLayout: () => [pageMocks.layout, vi.fn()],
  };
});

// 对话区依赖整套 AI 对话模块，这里用一个占位组件代替，只验证它被放在了页面上
vi.mock('@/components/ConversationalDashboard', async () => {
  const React = await import('react');
  return { ConversationalDashboard: () => React.createElement('div', { 'data-testid': 'chat-stub' }) };
});

import Partner from '@/pages/Partner';
import { AdminRelocationGuide } from '@/components/partner/AdminRelocationGuide';

function two(n: number): string {
  return String(n).padStart(2, '0');
}

/** 本地日期 YYYY-MM-DD */
function isoDay(date: Date): string {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

function pageState(role: 'member' | 'manager' = 'manager'): Record<string, unknown> {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const me = member(ME, '张三', { role });
  return {
    members: [me, li, wang],
    tasks: [
      task('昨天的任务', { dueDate: isoDay(yesterday), status: 'in_progress' }),
      task('今天的任务', { dueDate: isoDay(today), supporterIds: [OTHER] }),
      task('李四逾期的任务', { leaderId: OTHER, dueDate: isoDay(yesterday) }),
    ],
    goals: [],
    projects: [],
    comments: [],
    notifications: [],
    currentUser: me,
    currentTeamId: 'team-1',
  };
}

function renderPartner() {
  return render(createElement(Partner));
}

describe('伙伴页面', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    pageMocks.layout = 'current';
    pageMocks.state = pageState();
  });

  it('现有布局下不渲染任何内容', () => {
    const view = renderPartner();
    expect(screen.queryByTestId('partner-page')).toBeNull();
    expect(screen.queryByText('个人伙伴')).toBeNull();
    expect(screen.queryByTestId('chat-stub')).toBeNull();
    view.unmount();
  });

  it('优化布局下显示两个页签和对话区（与工作台「AI对话」是同一个组件）', async () => {
    pageMocks.layout = 'optimized';
    const view = renderPartner();
    expect(screen.getByRole('button', { name: '个人伙伴' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '团队伙伴' })).toBeInTheDocument();
    expect(await screen.findByTestId('chat-stub')).toBeInTheDocument();
    expect(screen.getByText('伙伴', { selector: 'h1' })).toBeInTheDocument();
    view.unmount();
  });

  it('对话区可以收起和展开', async () => {
    pageMocks.layout = 'optimized';
    const view = renderPartner();
    await screen.findByTestId('chat-stub');
    fireEvent.click(screen.getByRole('button', { name: /对话区/ }));
    expect(screen.queryByTestId('chat-stub')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /对话区/ }));
    expect(await screen.findByTestId('chat-stub')).toBeInTheDocument();
    view.unmount();
  });

  it('个人伙伴：注明仅本人可见；今日简报点「生成」后才显示', () => {
    pageMocks.layout = 'optimized';
    const view = renderPartner();
    expect(screen.getByText(/仅本人可见/)).toBeInTheDocument();
    expect(screen.queryByTestId('partner-brief-result')).toBeNull();
    fireEvent.click(screen.getByTestId('partner-brief-generate'));
    const result = screen.getByTestId('partner-brief-result');
    expect(result).toBeInTheDocument();
    expect(within(result).getByText('昨天的任务')).toBeInTheDocument();
    expect(within(result).getByText('已逾期 1 天')).toBeInTheDocument();
    // 替你跟踪直接显示
    expect(within(screen.getByTestId('partner-tracking')).getByText('昨天的任务')).toBeInTheDocument();
    expect(screen.getByText(NO_TIME_LOG_TEXT)).toBeInTheDocument();
    view.unmount();
  });

  it('个人伙伴：本周复盘点「生成」后才显示；老师提交练习后显示固定反馈', () => {
    pageMocks.layout = 'optimized';
    const view = renderPartner();
    expect(screen.queryByTestId('partner-review-result')).toBeNull();
    fireEvent.click(screen.getByTestId('partner-review-generate'));
    expect(screen.getByTestId('partner-review-result')).toBeInTheDocument();

    const submit = screen.getByTestId('partner-tutor-submit');
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByTestId('partner-tutor-input'), { target: { value: '订单发货延迟' } });
    fireEvent.click(screen.getByTestId('partner-tutor-submit'));
    const feedback = screen.getByTestId('partner-tutor-feedback');
    expect(feedback.textContent).toContain('练习已收到。');
    expect(feedback.textContent).toContain('D2 描述问题：');
    expect(feedback.textContent).toContain('D6 实施并确认：');
    view.unmount();
  });

  it('团队伙伴：显示周度回顾、精力分布、跨目标发现和两张说明卡片', async () => {
    pageMocks.layout = 'optimized';
    const view = renderPartner();
    fireEvent.click(screen.getByRole('button', { name: '团队伙伴' }));
    expect(await screen.findByTestId('review-panel')).toBeInTheDocument();
    expect(screen.getAllByTestId('partner-focus-row')).toHaveLength(3);
    expect(screen.getByText(/只用于帮助调整，不用于评价/)).toBeInTheDocument();
    expect(screen.getByTestId('partner-cross-findings')).toBeInTheDocument();
    expect(screen.getAllByTestId('partner-value-card')).toHaveLength(2);
    expect(screen.getByText('伙伴能自己做多少')).toBeInTheDocument();
    expect(screen.getByText('伙伴对业务的帮助')).toBeInTheDocument();
    expect(screen.getByText('像多了一位资深同事随时在旁边')).toBeInTheDocument();
    view.unmount();
  });

  it('反馈草稿：普通成员只看到「只有管理者能看到」', () => {
    pageMocks.layout = 'optimized';
    pageMocks.state = pageState('member');
    const view = renderPartner();
    fireEvent.click(screen.getByRole('button', { name: '团队伙伴' }));
    const feedback = screen.getByTestId('partner-feedback');
    expect(within(feedback).getByText('只有管理者能看到')).toBeInTheDocument();
    expect(screen.queryByTestId('partner-feedback-item')).toBeNull();
    view.unmount();
  });

  it('反馈草稿：管理者能看到每位成员的草稿（不含自己）', () => {
    pageMocks.layout = 'optimized';
    const view = renderPartner();
    fireEvent.click(screen.getByRole('button', { name: '团队伙伴' }));
    const items = screen.getAllByTestId('partner-feedback-item');
    expect(items.map(item => item.querySelector('.font-medium')?.textContent)).toEqual(['李四', '王五']);
    expect(within(items[0]).getAllByText(/1 件已逾期/)).toHaveLength(2);
    expect(screen.queryByText('只有管理者能看到')).toBeNull();
    view.unmount();
  });

  it('一对一提纲：每位成员一张，复制按钮复制三条内容', async () => {
    pageMocks.layout = 'optimized';
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const view = renderPartner();
    fireEvent.click(screen.getByRole('button', { name: '团队伙伴' }));
    const cards = screen.getAllByTestId('partner-one-on-one-item');
    expect(cards).toHaveLength(2);
    for (const label of ['建议话题：', '本周哪件事最花精力：', '有什么可以帮忙移开：']) {
      expect(cards[0].textContent).toContain(label);
    }
    fireEvent.click(within(cards[0]).getByTestId('partner-one-on-one-copy'));
    expect(await within(cards[0]).findByText('已复制')).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = String(writeText.mock.calls[0][0]);
    expect(copied.split('\n')).toHaveLength(4);
    expect(copied).toContain('与 李四 的一对一提纲');
    expect(copied).toContain('建议话题：');
    view.unmount();
  });

  it('行动效果跟踪：添加后保存到以 tbh-review-actions- 开头的本地存储，并可标记为已见效', async () => {
    pageMocks.layout = 'optimized';
    const view = renderPartner();
    fireEvent.click(screen.getByRole('button', { name: '团队伙伴' }));
    expect(screen.queryByTestId('partner-action-item')).toBeNull();

    fireEvent.change(screen.getByTestId('partner-action-title'), { target: { value: '把周会缩短到 30 分钟' } });
    fireEvent.change(screen.getByTestId('partner-action-owner'), { target: { value: '李四' } });
    fireEvent.click(screen.getByTestId('partner-action-add'));

    const item = await screen.findByTestId('partner-action-item');
    expect(item.getAttribute('data-status')).toBe('doing');
    expect(within(item).getByText(/负责人：李四/)).toBeInTheDocument();

    const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? '');
    expect(keys).toHaveLength(1);
    expect(keys[0].startsWith('tbh-review-actions-')).toBe(true);
    expect(parseReviewActions(localStorage.getItem(keys[0]))[0]).toMatchObject({ title: '把周会缩短到 30 分钟', owner: '李四', status: 'doing' });

    fireEvent.click(within(item).getByTestId('partner-action-effective'));
    expect(screen.getByTestId('partner-action-item').getAttribute('data-status')).toBe('effective');
    expect(parseReviewActions(localStorage.getItem(keys[0]))[0].status).toBe('effective');
    view.unmount();
  });

  it('对照表：展开时列出原来管理中心的页签现在在哪里', () => {
    const view = render(createElement(AdminRelocationGuide));
    expect(screen.getByTestId('admin-tab-location-guide')).toBeInTheDocument();
    for (const name of ['KPI', '团队', '风险雷达', '日程', '实时协作', '团队负载', 'MCP工具', 'Agent审计', 'Agent市场', '自主执行', '自动化', '流程配置', '集成', '部署', '订阅计费', '隐私政策', '设置', '等保合规', '模板市场', '工具箱', '复盘跟踪']) {
      expect(screen.getByText(name)).toBeInTheDocument();
    }
    expect(screen.getByText('→ 目标页的「指标」')).toBeInTheDocument();
    expect(screen.getByText('→ 工作台的「团队」标签')).toBeInTheDocument();
    expect(screen.getByText('→ 「伙伴」')).toBeInTheDocument();
    expect(screen.getByText('→ 本页（设置）')).toBeInTheDocument();
    expect(screen.getByText('→ 项目中心新建项目时')).toBeInTheDocument();
    expect(screen.getByText('→ 本页')).toBeInTheDocument();
    expect(screen.getByText('→ 工作台「团队」标签里的回顾')).toBeInTheDocument();
    expect(screen.getAllByText(/本页本身保持不变/).length).toBeGreaterThan(0);
    // 可以收起
    fireEvent.click(screen.getByRole('button', { name: /原来管理中心的页签现在在哪里/ }));
    expect(screen.queryByText('→ 目标页的「指标」')).toBeNull();
    view.unmount();
  });
});
