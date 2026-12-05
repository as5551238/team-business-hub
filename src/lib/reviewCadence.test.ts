import { describe, it, expect } from 'vitest';
import type { Task, Goal, Project, Member } from '@/types';
import { buildReview, riskRecipients, CADENCE_LABELS, CADENCE_ORDER, type Review, type ReviewData, type Risk } from './reviewCadence';

/** 固定的「现在」：本地时间 2026-12-06（周日）10:00。用本地时间构造，测试在任何时区下结果一致 */
const NOW = new Date(2026, 11, 6, 10, 0, 0);

// ── 构造数据 ──

const mkMember = (o: Partial<Member> = {}): Member => ({
  id: 'u1', name: '成员', nickname: '', wechatId: '', phone: '', email: '', role: 'member', department: '', avatar: '',
  status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__', ...o,
});

const mkTask = (o: Partial<Task> = {}): Task => ({
  id: 't1', title: '任务', description: '', projectId: null, goalId: null, parentId: null, status: 'todo',
  priority: 'medium', leaderId: 'u1', supporterIds: [], tags: [], category: '', appType: 'personal',
  startDate: null, dueDate: null, reminderDate: null, completedAt: null, subtasks: [], attachments: [],
  trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null, teamId: '__default__',
  discussionThreadId: null, summary: '', createdAt: '2026-11-01T09:00:00', updatedAt: '2026-11-01T09:00:00', ...o,
});

const mkGoal = (o: Partial<Goal> = {}): Goal => ({
  id: 'g1', title: '目标', description: '', type: 'okr', status: 'in_progress', priority: 'medium', parentId: null,
  level: 0, category: '', appType: 'personal', startDate: '2026-12-01', endDate: '2026-12-31', leaderId: 'u1',
  supporterIds: [], tags: [], keyResults: [], selectedKRIds: [], attachments: [], trackingRecords: [],
  repeatCycle: 'none', progress: 0, discussionThreadId: null, summary: '', teamId: '__default__',
  createdAt: '2026-11-01T09:00:00', updatedAt: '2026-11-01T09:00:00', ...o,
});

const mkProject = (o: Partial<Project> = {}): Project => ({
  id: 'p1', title: '项目', description: '', goalId: null, parentId: null, status: 'in_progress', priority: 'medium',
  startDate: '2026-12-01', endDate: '2026-12-31', leaderId: 'u1', supporterIds: [], tags: [], category: '',
  appType: 'personal', attachments: [], trackingRecords: [], repeatCycle: 'none', taskCount: 0, progress: 0,
  discussionThreadId: null, summary: '', teamId: '__default__',
  createdAt: '2026-11-01T09:00:00', updatedAt: '2026-11-01T09:00:00', ...o,
});

const ADMIN = mkMember({ id: 'u-admin', name: '管理员甲', role: 'admin' });
const MANAGER = mkMember({ id: 'u-mgr', name: '经理乙', role: 'manager' });
const LEADER = mkMember({ id: 'u-lead', name: '负责人丙', role: 'leader' });
const STAFF = mkMember({ id: 'u-staff', name: '成员丁', role: 'member' });
const MEMBERS = [ADMIN, MANAGER, LEADER, STAFF];

const emptyData = (): ReviewData => ({ tasks: [], goals: [], projects: [], members: [] });
/** 本地时间某一天的时间戳字符串，用来填 completedAt / updatedAt 这类字段 */
const localIso = (month: number, day: number, hour = 10) => new Date(2026, month, day, hour).toISOString();
const texts = (review: Review) => review.items.map(i => i.text);

describe('buildReview — 公共约定', () => {
  it('五种节奏各自有标题，原样带回传入的节奏', () => {
    expect(CADENCE_ORDER).toEqual(['day', 'week', 'month', 'quarter', 'year']);
    const titles = CADENCE_ORDER.map(c => buildReview(c, emptyData(), NOW).title);
    expect(titles).toEqual(['今日任务回顾', '本周重点推进回顾', '本月指标达成回顾', '本季度回顾', '年度复盘与计划']);
    for (const c of CADENCE_ORDER) expect(buildReview(c, emptyData(), NOW).cadence).toBe(c);
    expect(CADENCE_ORDER.map(c => CADENCE_LABELS[c])).toEqual(['每日', '每周', '每月', '每季度', '每年度']);
  });

  it('数据为空时五种节奏都能给出结果，且没有风险', () => {
    for (const c of CADENCE_ORDER) {
      const r = buildReview(c, emptyData(), NOW);
      expect(r.risks).toEqual([]);
      expect(r.summary).toContain('未发现需要处理的风险');
      expect(r.summary.length).toBeGreaterThan(0);
    }
  });

  it('不修改传入的数据', () => {
    const data: ReviewData = {
      members: MEMBERS,
      tasks: [mkTask({ id: 't-late', dueDate: '2026-11-20', leaderId: 'u-staff' }), mkTask({ id: 't-a', dueDate: '2026-12-06' })],
      goals: [mkGoal({ id: 'g-behind', startDate: '2026-11-26', endDate: '2026-12-16', progress: 10 })],
      projects: [mkProject({ id: 'p-stale', updatedAt: localIso(10, 1) })],
    };
    const before = structuredClone(data);
    for (const c of CADENCE_ORDER) buildReview(c, data, NOW);
    expect(data).toEqual(before);
    expect(data.tasks.map(t => t.id)).toEqual(['t-late', 't-a']);
  });

  it('未知的节奏按每日处理；now 无效时不抛错', () => {
    expect(buildReview('hourly' as never, emptyData(), NOW).cadence).toBe('day');
    expect(() => buildReview('day', emptyData(), new Date('not-a-date'))).not.toThrow();
    expect(() => buildReview('week', undefined as unknown as ReviewData, NOW)).not.toThrow();
  });

  it('每条风险都关联一个具体事项，通知取值都在数据库允许的范围内', () => {
    const data: ReviewData = {
      members: MEMBERS,
      tasks: [mkTask({ id: 't-late', dueDate: '2026-12-03', leaderId: 'u-staff' })],
      goals: [mkGoal({ id: 'g-late', startDate: '2026-11-01', endDate: '2026-11-30', progress: 20 })],
      projects: [mkProject({ id: 'p-stale', updatedAt: localIso(10, 1) })],
    };
    const all = CADENCE_ORDER.flatMap(c => buildReview(c, data, NOW).risks);
    expect(all.length).toBeGreaterThan(0);
    for (const risk of all) {
      expect(['task', 'goal', 'project']).toContain(risk.relatedType);
      expect(risk.relatedId).toMatch(/^(t-late|g-late|p-stale)$/);
      expect(['overdue', 'reminder']).toContain(risk.notifyType);
      expect(['high', 'medium']).toContain(risk.level);
      expect(risk.text.length).toBeGreaterThan(0);
      expect(risk.evidence.length).toBeGreaterThan(0);
      expect(risk.action.length).toBeGreaterThan(0);
    }
  });
});

describe('每日：今日任务回顾', () => {
  it('统计逾期、今天到期、昨天和今天完成的数量', () => {
    const r = buildReview('day', {
      members: MEMBERS,
      goals: [], projects: [],
      tasks: [
        mkTask({ id: 't-1', dueDate: '2026-12-05', status: 'in_progress' }),
        mkTask({ id: 't-5', dueDate: '2026-12-01' }),
        mkTask({ id: 't-today', dueDate: '2026-12-06' }),
        mkTask({ id: 't-future', dueDate: '2026-12-20' }),
        mkTask({ id: 't-done-y', status: 'done', completedAt: localIso(11, 5, 15) }),
        mkTask({ id: 't-done-t', status: 'done', completedAt: localIso(11, 6, 9) }),
        mkTask({ id: 't-done-old', status: 'done', completedAt: localIso(11, 1) }),
        // 完成时间缺失：退回到最后更新时间（昨天）
        mkTask({ id: 't-done-no-time', status: 'done', completedAt: null, updatedAt: localIso(11, 5, 18) }),
      ],
    }, NOW);
    expect(r.summary).toBe('逾期任务 2 项，今天到期 1 项，昨天和今天共完成 3 项。发现 2 项风险，需通知当事人和经理。');
    expect(texts(r).slice(0, 3)).toEqual([
      '逾期任务 2 项，需要负责人确认完成时间',
      '今天到期 1 项',
      '昨天和今天共完成 3 项（昨天 2 项、今天 1 项）',
    ]);
    expect(r.items[0].status).toBe('warn');
    expect(r.items[1].status).toBe('ok');
  });

  it('已删除、已取消的任务不计入', () => {
    const r = buildReview('day', {
      members: MEMBERS, goals: [], projects: [],
      tasks: [
        mkTask({ id: 't-del', dueDate: '2026-12-01', deletedAt: '2026-12-02T00:00:00Z' }),
        mkTask({ id: 't-cancel', dueDate: '2026-12-01', status: 'cancelled' }),
        mkTask({ id: 't-del-today', dueDate: '2026-12-06', deletedAt: '2026-12-02T00:00:00Z' }),
        mkTask({ id: 't-cancel-done', dueDate: '2026-12-01', status: 'cancelled' }),
      ],
    }, NOW);
    expect(texts(r)[0]).toBe('没有逾期任务');
    expect(r.items[0].status).toBe('ok');
    expect(r.risks).toEqual([]);
  });

  it('逐条列出逾期任务，并各生成一条风险：写明任务名、逾期天数、当事人和建议做法', () => {
    const r = buildReview('day', {
      members: MEMBERS, goals: [], projects: [],
      tasks: [
        mkTask({ id: 't-1', title: '整理周报', dueDate: '2026-12-05', leaderId: 'u-staff', status: 'in_progress' }),
        mkTask({ id: 't-5', title: '客户回访', dueDate: '2026-12-01', leaderId: 'u-lead', priority: 'high' }),
      ],
    }, NOW);
    // 逾期越久的排在越前面
    expect(texts(r).slice(3)).toEqual([
      '任务「客户回访」已逾期 5 天，负责人：负责人丙',
      '任务「整理周报」已逾期 1 天，负责人：成员丁',
    ]);
    expect(r.items[3].status).toBe('warn');
    expect(r.risks).toEqual([
      {
        level: 'high',
        text: '任务「客户回访」已逾期 5 天',
        evidence: '负责人：负责人丙；截止日期：2026-12-01；当前状态：未开始',
        ownerIds: ['u-lead'],
        action: '请负责人确认完成时间',
        relatedType: 'task',
        relatedId: 't-5',
        notifyType: 'overdue',
      },
      {
        level: 'high',
        text: '任务「整理周报」已逾期 1 天',
        evidence: '负责人：成员丁；截止日期：2026-12-05；当前状态：进行中',
        ownerIds: ['u-staff'],
        action: '请负责人确认完成时间',
        relatedType: 'task',
        relatedId: 't-1',
        notifyType: 'overdue',
      },
    ]);
  });

  it('没有负责人或负责人已不在团队里：仍然列出风险，依据里如实说明', () => {
    const r = buildReview('day', {
      members: MEMBERS, goals: [], projects: [],
      tasks: [
        mkTask({ id: 't-none', title: '无人负责', dueDate: '2026-12-04', leaderId: '' }),
        mkTask({ id: 't-gone', title: '负责人已离开', dueDate: '2026-12-04', leaderId: 'u-gone' }),
      ],
    }, NOW);
    expect(r.risks).toHaveLength(2);
    const noOwner = r.risks.find(x => x.relatedId === 't-none')!;
    expect(noOwner.ownerIds).toEqual([]);
    expect(noOwner.evidence).toContain('负责人：未指定');
    expect(texts(r)[4]).toBe('任务「无人负责」已逾期 2 天，负责人：未指定');
    const goneOwner = r.risks.find(x => x.relatedId === 't-gone')!;
    expect(goneOwner.ownerIds).toEqual(['u-gone']);
    expect(goneOwner.evidence).toContain('负责人：未知');
  });

  it('截止日期缺失或无法解析的任务不参与判断', () => {
    const r = buildReview('day', {
      members: MEMBERS, goals: [], projects: [],
      tasks: [
        mkTask({ id: 't-null', dueDate: null }),
        mkTask({ id: 't-empty', dueDate: '' }),
        mkTask({ id: 't-bad', dueDate: '不是日期' }),
        mkTask({ id: 't-obj', dueDate: 20261201 as unknown as string }),
      ],
    }, NOW);
    expect(r.risks).toEqual([]);
    expect(r.summary).toContain('逾期任务 0 项，今天到期 0 项');
  });

  it('纯日期按日历日判断：当天零点半看，当天到期的不算逾期', () => {
    const justAfterMidnight = new Date(2026, 11, 6, 0, 30);
    const r = buildReview('day', {
      members: MEMBERS, goals: [], projects: [],
      tasks: [mkTask({ id: 't-today', dueDate: '2026-12-06' }), mkTask({ id: 't-yesterday', dueDate: '2026-12-05' })],
    }, justAfterMidnight);
    expect(r.summary).toBe('逾期任务 1 项，今天到期 1 项，昨天和今天共完成 0 项。发现 1 项风险，需通知当事人和经理。');
  });
});

describe('每周：本周重点推进回顾', () => {
  it('列出进行中的目标和项目及其进度，其他状态的不列出', () => {
    const r = buildReview('week', {
      members: MEMBERS,
      goals: [
        mkGoal({ id: 'g-ip', title: '降低客诉', progress: 40, startDate: '2026-11-26', endDate: '2027-01-15' }),
        mkGoal({ id: 'g-done', status: 'done', progress: 100 }),
        mkGoal({ id: 'g-todo', status: 'todo' }),
        mkGoal({ id: 'g-del', deletedAt: '2026-12-01T00:00:00Z' }),
      ],
      projects: [
        mkProject({ id: 'p-ip', title: '新产线导入', progress: 70, updatedAt: localIso(11, 5) }),
        mkProject({ id: 'p-blocked', status: 'blocked' }),
      ],
      tasks: [],
    }, NOW);
    expect(texts(r)).toEqual(['目标「降低客诉」：进度 40%', '项目「新产线导入」：进度 70%']);
    expect(r.items.every(i => i.status === 'ok')).toBe(true);
    expect(r.summary).toBe('进行中的目标 1 个（平均进度 40%）、项目 1 个（平均进度 70%）。未发现需要处理的风险。');
    expect(r.risks).toEqual([]);
  });

  it('超过 7 天没有更新的进行中项目是风险，写明多少天没更新', () => {
    const r = buildReview('week', {
      members: MEMBERS, goals: [], tasks: [],
      projects: [mkProject({ id: 'p-stale', title: '旧系统迁移', progress: 30, updatedAt: localIso(10, 28, 18), leaderId: 'u-lead' })],
    }, NOW);
    expect(texts(r)).toEqual(['项目「旧系统迁移」：进度 30%（有风险，见下方）']);
    expect(r.items[0].status).toBe('warn');
    expect(r.risks).toEqual([{
      level: 'medium',
      text: '项目「旧系统迁移」已有 8 天没有更新',
      evidence: '负责人：负责人丙；最后更新：2026-11-28；当前进度 30%',
      ownerIds: ['u-lead'],
      action: '请负责人更新项目进展',
      relatedType: 'project',
      relatedId: 'p-stale',
      notifyType: 'reminder',
    }]);
  });

  it('恰好 7 天不算超过；更新时间缺失时用创建时间，两者都没有就不判断', () => {
    const r = buildReview('week', {
      members: MEMBERS, goals: [], tasks: [],
      projects: [
        mkProject({ id: 'p-7', updatedAt: '2026-11-29' }),
        mkProject({ id: 'p-future', updatedAt: '2026-12-20' }),
        mkProject({ id: 'p-no-update', updatedAt: '', createdAt: '2026-11-01' }),
        mkProject({ id: 'p-none', updatedAt: null as unknown as string, createdAt: null as unknown as string }),
      ],
    }, NOW);
    expect(r.risks.map(x => x.relatedId)).toEqual(['p-no-update']);
    expect(r.risks[0].text).toBe('项目「项目」已有 35 天没有更新');
    expect(r.risks[0].evidence).toContain('最后更新：2026-11-01');
    expect(r.items.map(i => i.status)).toEqual(['ok', 'ok', 'warn', 'ok']);
  });

  it('目标剩余时间不足计划时长的三分之一、且进度低于 60% 时是风险', () => {
    const base = { startDate: '2026-11-16', endDate: '2026-12-15', leaderId: 'u-staff' };
    const r = buildReview('week', {
      members: MEMBERS, projects: [], tasks: [],
      // 共 29 天，剩余 9 天（不足三分之一），进度 55%
      goals: [mkGoal({ id: 'g-soon', title: '季度冲刺', progress: 55, ...base })],
    }, NOW);
    expect(r.risks).toEqual([{
      level: 'medium',
      text: '目标「季度冲刺」临近截止日（剩余 9 天，不足计划时长的三分之一），进度仅 55%（低于 60%）',
      evidence: '负责人：成员丁；计划周期 2026-11-16 至 2026-12-15，共 29 天；当前进度 55%',
      ownerIds: ['u-staff'],
      action: '请负责人确认能否按期完成，并更新最新进度',
      relatedType: 'goal',
      relatedId: 'g-soon',
      notifyType: 'reminder',
    }]);
    expect(r.items[0].status).toBe('warn');
  });

  it('剩余时间恰好三分之一、进度达到 60%、日期不完整时都不算风险', () => {
    const r = buildReview('week', {
      members: MEMBERS, projects: [], tasks: [],
      goals: [
        // 共 30 天，剩余 10 天，恰好三分之一
        mkGoal({ id: 'g-third', progress: 55, startDate: '2026-11-16', endDate: '2026-12-16' }),
        mkGoal({ id: 'g-60', progress: 60, startDate: '2026-11-16', endDate: '2026-12-15' }),
        mkGoal({ id: 'g-no-start', progress: 10, startDate: '', endDate: '2026-12-10' }),
        mkGoal({ id: 'g-reversed', progress: 10, startDate: '2026-12-10', endDate: '2026-12-01' }),
      ],
    }, NOW);
    expect(r.risks).toEqual([]);
    expect(r.items.every(i => i.status === 'ok')).toBe(true);
  });

  it('已过截止日、进度仍低的目标按高风险和逾期类型提醒', () => {
    const r = buildReview('week', {
      members: MEMBERS, projects: [], tasks: [],
      goals: [mkGoal({ id: 'g-past', title: '双十二活动', progress: 20, startDate: '2026-11-01', endDate: '2026-11-30' })],
    }, NOW);
    expect(r.risks).toHaveLength(1);
    expect(r.risks[0].level).toBe('high');
    expect(r.risks[0].notifyType).toBe('overdue');
    expect(r.risks[0].text).toBe('目标「双十二活动」已过截止日 6 天，进度仅 20%（低于 60%）');
  });
});

describe('每月：本月指标达成回顾', () => {
  // 11-16 至 12-16 共 30 天，到 12-06 时间进度 66.67%
  const span = { startDate: '2026-11-16', endDate: '2026-12-16' };

  it('逐个目标对比实际进度与时间进度', () => {
    const r = buildReview('month', {
      members: MEMBERS, projects: [], tasks: [],
      goals: [
        mkGoal({ id: 'g-behind', title: '交付准时率', progress: 20, leaderId: 'u-staff', ...span }),
        mkGoal({ id: 'g-ahead', title: '来客数', progress: 60, ...span }),
      ],
    }, NOW);
    expect(texts(r)).toEqual([
      '目标「交付准时率」：进度 20%，时间进度 67%，落后 47 个百分点',
      '目标「来客数」：进度 60%，时间进度 67%，持平或领先',
    ]);
    expect(r.items.map(i => i.status)).toEqual(['warn', 'ok']);
    expect(r.summary).toBe('回顾了 2 个目标：1 个进度落后，1 个持平或领先（其中已完成 0 个）。发现 1 项风险，需通知当事人和经理。');
    expect(r.risks).toEqual([{
      level: 'medium',
      text: '目标「交付准时率」进度落后：实际进度 20%，时间进度已到 67%，落后 47 个百分点',
      evidence: '负责人：成员丁；计划周期 2026-11-16 至 2026-12-16；当前状态：进行中',
      ownerIds: ['u-staff'],
      action: '请负责人说明落后原因，并确认追赶计划',
      relatedType: 'goal',
      relatedId: 'g-behind',
      notifyType: 'reminder',
    }]);
  });

  it('落后达到 15 个百分点才算风险，不足 15 个不算', () => {
    // 11-26 至 12-16 共 20 天，到 12-06 时间进度正好 50%
    const even = { startDate: '2026-11-26', endDate: '2026-12-16' };
    const r = buildReview('month', {
      members: MEMBERS, projects: [], tasks: [],
      goals: [
        mkGoal({ id: 'g-15', progress: 35, ...even }),
        mkGoal({ id: 'g-14', progress: 36, ...even }),
      ],
    }, NOW);
    expect(r.risks.map(x => x.relatedId)).toEqual(['g-15']);
    expect(r.risks[0].text).toContain('落后 15 个百分点');
    expect(texts(r)[1]).toBe('目标「目标」：进度 36%，时间进度 50%，持平或领先');
  });

  it('已完成的目标不产生风险；已取消和已删除的目标不参与', () => {
    const r = buildReview('month', {
      members: MEMBERS, projects: [], tasks: [],
      goals: [
        mkGoal({ id: 'g-done', title: '旧目标', status: 'done', progress: 10, startDate: '2026-11-01', endDate: '2026-11-30' }),
        mkGoal({ id: 'g-cancel', status: 'cancelled', progress: 0, startDate: '2026-11-01', endDate: '2026-11-30' }),
        mkGoal({ id: 'g-deleted', progress: 0, startDate: '2026-11-01', endDate: '2026-11-30', deletedAt: '2026-12-01T00:00:00Z' }),
      ],
    }, NOW);
    expect(texts(r)).toEqual(['目标「旧目标」：已完成']);
    expect(r.risks).toEqual([]);
    expect(r.summary).toContain('其中已完成 1 个');
  });

  it('计划周期不完整时只列进度，不产生风险', () => {
    const r = buildReview('month', {
      members: MEMBERS, projects: [], tasks: [],
      goals: [mkGoal({ id: 'g-no-date', title: '临时目标', progress: 30, startDate: '', endDate: '' })],
    }, NOW);
    expect(texts(r)).toEqual(['目标「临时目标」：进度 30%（计划周期不完整，无法对比时间进度）']);
    expect(r.risks).toEqual([]);
  });

  it('已过截止日仍未完成的目标是高风险，按逾期类型提醒', () => {
    const r = buildReview('month', {
      members: MEMBERS, projects: [], tasks: [],
      goals: [mkGoal({ id: 'g-past', title: '十一月冲刺', progress: 50, startDate: '2026-11-01', endDate: '2026-11-30' })],
    }, NOW);
    expect(r.risks).toHaveLength(1);
    expect(r.risks[0].level).toBe('high');
    expect(r.risks[0].notifyType).toBe('overdue');
    expect(r.risks[0].text).toContain('时间进度已到 100%，落后 50 个百分点');
  });
});

describe('每季度：本季度回顾', () => {
  const data = (): ReviewData => ({
    members: MEMBERS, tasks: [],
    goals: [
      mkGoal({ id: 'g-done-1', status: 'done' }),
      mkGoal({ id: 'g-done-2', status: 'done', endDate: '2026-10-31' }),
      mkGoal({ id: 'g-ip-ok', endDate: '2026-12-31' }),
      mkGoal({ id: 'g-ip-late', title: '逾期目标', endDate: '2026-12-01', leaderId: 'u-staff' }),
      mkGoal({ id: 'g-todo-late', title: '迟迟未启动', status: 'todo', endDate: '2026-11-15' }),
      mkGoal({ id: 'g-blocked', status: 'blocked', endDate: '2027-01-31' }),
      mkGoal({ id: 'g-cancel', status: 'cancelled', endDate: '2026-11-01' }),
      mkGoal({ id: 'g-deleted', endDate: '2026-11-01', deletedAt: '2026-12-01T00:00:00Z' }),
    ],
    projects: [
      mkProject({ id: 'p-done', status: 'done', endDate: '2026-10-31' }),
      mkProject({ id: 'p-ip', endDate: '2026-12-31' }),
      mkProject({ id: 'p-today', status: 'todo', endDate: '2026-12-06' }),
    ],
  });

  it('统计目标和项目各自的已完成、进行中、有风险数量', () => {
    const r = buildReview('quarter', data(), NOW);
    expect(texts(r)).toEqual([
      '目标：已完成 2 个，进行中 2 个，有风险 2 个（已过截止日仍未完成）',
      '项目：已完成 1 个，进行中 1 个，有风险 0 个（已过截止日仍未完成）',
    ]);
    expect(r.items.map(i => i.status)).toEqual(['warn', 'ok']);
    expect(r.summary).toBe('目标：已完成 2 个，进行中 2 个，有风险 2 个（已过截止日仍未完成）；项目：已完成 1 个，进行中 1 个，有风险 0 个（已过截止日仍未完成）。发现 2 项风险，需通知当事人和经理。');
  });

  it('已过截止日仍未完成的目标和项目各生成一条高风险风险；已完成的不算，截止日是今天的不算', () => {
    const r = buildReview('quarter', data(), NOW);
    // 逾期越久的排在越前面
    expect(r.risks.map(x => x.text)).toEqual([
      '目标「迟迟未启动」已过截止日 21 天，仍未完成',
      '目标「逾期目标」已过截止日 5 天，仍未完成',
    ]);
    expect(r.risks[1]).toEqual({
      level: 'high',
      text: '目标「逾期目标」已过截止日 5 天，仍未完成',
      evidence: '负责人：成员丁；截止日期：2026-12-01；当前状态：进行中；进度 0%',
      ownerIds: ['u-staff'],
      action: '请负责人说明原因，并确认新的完成时间',
      relatedType: 'goal',
      relatedId: 'g-ip-late',
      notifyType: 'overdue',
    });
    // 项目也有同样的一条（把一个项目改成已过截止日来验证）
    const withLateProject = data();
    withLateProject.projects.push(mkProject({ id: 'p-late', title: '旧线改造', status: 'blocked', endDate: '2026-12-03', leaderId: 'u-lead' }));
    const r2 = buildReview('quarter', withLateProject, NOW);
    const projectRisk = r2.risks.find(x => x.relatedId === 'p-late');
    expect(projectRisk).toEqual({
      level: 'high',
      text: '项目「旧线改造」已过截止日 3 天，仍未完成',
      evidence: '负责人：负责人丙；截止日期：2026-12-03；当前状态：受阻；进度 0%',
      ownerIds: ['u-lead'],
      action: '请负责人说明原因，并确认新的完成时间',
      relatedType: 'project',
      relatedId: 'p-late',
      notifyType: 'overdue',
    });
    expect(texts(r2)[1]).toBe('项目：已完成 1 个，进行中 1 个，有风险 1 个（已过截止日仍未完成）');
  });
});

describe('每年度：年度复盘与计划', () => {
  it('统计今年完成的目标和项目数量，以及完成率', () => {
    const r = buildReview('year', {
      members: MEMBERS, tasks: [],
      goals: [
        mkGoal({ id: 'g-done-a', status: 'done', updatedAt: localIso(2, 1) }),
        mkGoal({ id: 'g-done-b', status: 'done', updatedAt: '2026-06-01' }),
        // 去年完成的：不算今年完成，也不算未完成
        mkGoal({ id: 'g-done-old', status: 'done', updatedAt: '2025-12-20' }),
        mkGoal({ id: 'g-open-1', title: '开放目标一', progress: 80, endDate: '2026-12-31' }),
        mkGoal({ id: 'g-open-2', title: '开放目标二', endDate: '2027-03-31' }),
      ],
      projects: [
        mkProject({ id: 'p-done', status: 'done', updatedAt: '2026-05-01' }),
        mkProject({ id: 'p-open', title: '开放项目', progress: 10, endDate: '' }),
      ],
    }, NOW);
    expect(texts(r).slice(0, 3)).toEqual([
      '今年完成目标 2 个、项目 1 个',
      '目标完成率：50%（今年完成 2 个，另有 2 个未完成）',
      '项目完成率：50%（今年完成 1 个，另有 1 个未完成）',
    ]);
    expect(r.summary).toBe('今年完成目标 2 个、项目 1 个，未完成事项 3 项。未发现需要处理的风险。');
  });

  it('未完成事项清单包含未完成的目标和项目，按截止日从早到晚排列，不含任务、已取消和已删除的事项', () => {
    const r = buildReview('year', {
      members: MEMBERS,
      tasks: [mkTask({ id: 't-open', title: '未完成任务', dueDate: '2026-12-31' })],
      goals: [
        mkGoal({ id: 'g-later', title: '较晚截止', endDate: '2027-03-31' }),
        mkGoal({ id: 'g-sooner', title: '较早截止', progress: 45, endDate: '2026-12-31' }),
        mkGoal({ id: 'g-cancel', title: '已取消', status: 'cancelled' }),
        mkGoal({ id: 'g-deleted', title: '已删除', deletedAt: '2026-12-01T00:00:00Z' }),
      ],
      projects: [mkProject({ id: 'p-none', title: '没有截止日', endDate: '' })],
    }, NOW);
    expect(texts(r).slice(3)).toEqual([
      '未完成事项 3 项（目标 2 个、项目 1 个），可作为明年计划的输入',
      '目标「较早截止」未完成：进度 45%，截止 2026-12-31',
      '目标「较晚截止」未完成：进度 0%，截止 2027-03-31',
      '项目「没有截止日」未完成：进度 0%，截止 未填写',
    ]);
    expect(r.items.slice(3).every(i => i.status === 'warn')).toBe(true);
    expect(texts(r).some(t => t.includes('未完成任务'))).toBe(false);
  });

  it('没有可统计的事项时，完成率显示暂无', () => {
    const r = buildReview('year', {
      members: MEMBERS, tasks: [], goals: [], projects: [],
    }, NOW);
    expect(texts(r)).toEqual([
      '今年完成目标 0 个、项目 0 个',
      '目标完成率：暂无可统计的事项',
      '项目完成率：暂无可统计的事项',
    ]);
  });

  it('最后更新时间缺失时，用创建时间所在年份判断是否今年完成', () => {
    const r = buildReview('year', {
      members: MEMBERS, tasks: [], projects: [],
      goals: [
        mkGoal({ id: 'g-created', status: 'done', updatedAt: '', createdAt: '2026-08-01' }),
        mkGoal({ id: 'g-unknown', status: 'done', updatedAt: '', createdAt: '' }),
      ],
    }, NOW);
    expect(texts(r)[0]).toBe('今年完成目标 1 个、项目 0 个');
    // 年份无法判断的已完成目标不计入任何一边
    expect(texts(r)[1]).toBe('目标完成率：100%（今年完成 1 个，另有 0 个未完成）');
  });
});

describe('riskRecipients — 风险的收件人', () => {
  const risk = (ownerIds: string[]): Risk => ({ level: 'high', text: '风险', evidence: '依据', ownerIds, action: '建议' });
  const ids = (list: Member[]) => list.map(m => m.id);

  it('当事人来自 ownerIds，经理是角色为 admin / manager / leader 的成员', () => {
    const r = riskRecipients(risk(['u-staff']), MEMBERS);
    expect(ids(r.owners)).toEqual(['u-staff']);
    expect(ids(r.managers)).toEqual(['u-admin', 'u-mgr', 'u-lead']);
  });

  it('普通成员只有在是当事人时才会收到', () => {
    const r = riskRecipients(risk(['u-lead']), MEMBERS);
    expect(r.owners.map(m => m.name)).toEqual(['负责人丙']);
    expect(ids(r.managers)).toEqual(['u-admin', 'u-mgr']);
    expect(ids(riskRecipients(risk([]), MEMBERS).owners)).toEqual([]);
  });

  it('既是当事人又是经理的人只归入当事人，不重复', () => {
    const r = riskRecipients(risk(['u-admin', 'u-staff', 'u-mgr']), MEMBERS);
    // 收件人按成员列表的顺序返回
    expect(ids(r.owners)).toEqual(['u-admin', 'u-mgr', 'u-staff']);
    expect(ids(r.managers)).toEqual(['u-lead']);
    const everyone = [...r.owners, ...r.managers].map(m => m.id);
    expect(new Set(everyone).size).toBe(everyone.length);
  });

  it('对不上成员的 ownerId 会被忽略；成员列表里有重复时只算一次', () => {
    const r = riskRecipients(risk(['u-gone', 'u-staff', 'u-staff']), [...MEMBERS, STAFF, MANAGER]);
    expect(ids(r.owners)).toEqual(['u-staff']);
    expect(ids(r.managers)).toEqual(['u-admin', 'u-mgr', 'u-lead']);
  });

  it('没有当事人时只通知经理；成员列表为空时两组都为空', () => {
    expect(ids(riskRecipients(risk([]), MEMBERS).managers)).toEqual(['u-admin', 'u-mgr', 'u-lead']);
    expect(riskRecipients(risk(['u-staff']), [])).toEqual({ owners: [], managers: [] });
  });

  it('风险对象缺少 ownerIds 时不抛错', () => {
    expect(ids(riskRecipients({} as Risk, MEMBERS).managers)).toEqual(['u-admin', 'u-mgr', 'u-lead']);
    expect(riskRecipients({} as Risk, MEMBERS).owners).toEqual([]);
  });
});
