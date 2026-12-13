/** 界面分层：可见范围、管理员查看成员界面（不留记录）、团队节奏 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  isTeamTask, isPersonalTask, canViewMember, rangeFromViewing, visibleTasks, clearLegacyMemberViews, isLegacyViewNotice,
  teamRhythm, rhythmMessage, PERSONAL_TAG,
} from './visibility';

const T = '2026-12-05'; // 周六
const task = (id: string, extra: object) => ({ id, title: id, status: 'todo', leaderId: 'u1', ...extra });
const TASKS = [
  task('a', { goalId: 'g1' }),                                   // 团队任务
  task('b', { projectId: 'p1' }),                                // 团队任务
  task('c', {}),                                                 // 个人任务（没有归属）
  task('d', { goalId: 'g1', tags: [PERSONAL_TAG] }),             // 明确标为个人任务
  task('e', { leaderId: 'u2' }),                                 // 别人的个人任务
  task('f', { goalId: 'g1', deletedAt: '2026-12-01' }),          // 已删除
  task('g', { goalId: 'g1', tags: ['__milestone'] }),            // 其他元数据标记不影响判断
];
const admin = { id: 'u1', role: 'admin', name: '张明' };
const member = { id: 'u1', role: 'member', name: '王芳' };
const manager = { id: 'u1', role: 'manager', name: '李华' };

beforeEach(() => { localStorage.clear(); });

describe('团队任务与个人任务的划分', () => {
  it('归属团队目标或项目的是团队任务；没有归属的是个人任务', () => {
    expect(TASKS.map(t => isTeamTask(t))).toEqual([true, true, false, false, false, true, true]); // 已删除的任务是否算团队任务由划分规则决定，显示时另行过滤
    expect(isPersonalTask(TASKS[2])).toBe(true);
  });
  it('明确标为个人任务后，即使关联了目标也算个人任务', () => {
    expect(isTeamTask(TASKS[3])).toBe(false);
    expect(isTeamTask({ id: 'x', goalId: 'g1', tags: ['业务', PERSONAL_TAG] })).toBe(false);
  });
});

describe('谁能查看谁的「我的」', () => {
  it('本人和管理员可以；其他角色不能', () => {
    expect(canViewMember(admin, 'u2')).toBe(true);
    expect(canViewMember(member, 'u1')).toBe(true);
    expect(canViewMember(member, 'u2')).toBe(false);
    expect(canViewMember(manager, 'u2')).toBe(false);
    expect(canViewMember({ id: undefined, role: 'admin' }, 'u2')).toBe(false);
  });
  it('由「查看对象」换算数据范围', () => {
    expect(rangeFromViewing(null, 'u1')).toBe('team');
    expect(rangeFromViewing('u1', 'u1')).toBe('my');
    expect(rangeFromViewing('u2', 'u1')).toBe('member');
  });
});

describe('统一的可见范围判断', () => {
  it('团队整体：只显示团队任务，不含个人任务和已删除的任务', () => {
    expect(visibleTasks(TASKS, member, 'team').map(t => t.id)).toEqual(['a', 'b', 'g']);
  });
  it('我的：显示本人负责或参与的全部任务（团队任务和个人任务）', () => {
    const mine = visibleTasks(TASKS, member, 'my').map(t => t.id);
    expect(mine).toEqual(['a', 'b', 'c', 'd', 'g']);
    expect(visibleTasks([task('x', { leaderId: 'u2', supporterIds: ['u1'] })], member, 'my').map(t => t.id)).toEqual(['x']);
  });
  it('管理员查看成员：显示该成员的全部任务', () => {
    expect(visibleTasks(TASKS, admin, 'member', 'u2').map(t => t.id)).toEqual(['e']);
  });
  it('成员试图查看别人：返回空列表', () => {
    expect(visibleTasks(TASKS, member, 'member', 'u2')).toEqual([]);
  });
  it('没有登录用户时，「我的」为空；损坏的条目被忽略', () => {
    expect(visibleTasks(TASKS, { id: undefined, role: 'member' }, 'my')).toEqual([]);
    expect(visibleTasks([null as never, task('ok', {})], member, 'my').map(t => t.id)).toEqual(['ok']);
  });
});

describe('管理员查看成员界面不留记录', () => {
  it('以前保存在本机的查看记录会被清除；没有记录、内容损坏时都能安全处理', () => {
    expect(clearLegacyMemberViews()).toBeUndefined();
    localStorage.setItem('tbh-member-views', JSON.stringify([{ at: '2026-12-05T00:00:00.000Z', who: 'u9', whoName: 'x', target: 'u2' }]));
    clearLegacyMemberViews();
    expect(localStorage.getItem('tbh-member-views')).toBeNull();
    localStorage.setItem('tbh-member-views', '"坏"');
    clearLegacyMemberViews();
    expect(localStorage.getItem('tbh-member-views')).toBeNull();
  });

  it('浏览器不允许访问存储时不清除，也不报错', () => {
    const spy = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => clearLegacyMemberViews()).not.toThrow();
    spy.mockRestore();
  });

  it('清除时只动查看记录这一项，别的本机数据不受影响', () => {
    localStorage.setItem('tbh-member-views', '[]');
    localStorage.setItem('tbh-reminders-ack', '[]');
    clearLegacyMemberViews();
    expect(localStorage.getItem('tbh-member-views')).toBeNull();
    expect(localStorage.getItem('tbh-reminders-ack')).toBe('[]');
  });
  it('认得出以前查看成员界面时发出的站内通知', () => {
    expect(isLegacyViewNotice('view-abc123')).toBe(true);
    expect(isLegacyViewNotice('talk-abc123')).toBe(false);
    expect(isLegacyViewNotice('ntf-1')).toBe(false);
  });
});

describe('团队节奏与沟通要点', () => {
  const members = [{ id: 'u1', name: '王芳', role: 'member', department: '质量部' }, { id: 'u2', name: '李华', role: 'member', department: '采购部' }];
  it('按人统计逾期、今天到期、本周完成和最重要的事', () => {
    const rows = teamRhythm(members, [
      task('a', { leaderId: 'u1', dueDate: '2026-12-03' }), task('b', { leaderId: 'u1', dueDate: '2026-12-04' }), task('c', { leaderId: 'u1', dueDate: T }),
      task('d', { leaderId: 'u1', status: 'done', completedAt: '2026-12-02T10:00:00' }), task('e', { leaderId: 'u2', dueDate: '2026-12-09' }),
    ], T);
    expect(rows[0]).toMatchObject({ name: '王芳', overdue: 2, dueToday: 1, doneThisWeek: 1, top: 'a', level: 'talk' });
    expect(rows[1]).toMatchObject({ name: '李华', overdue: 0, dueToday: 0, doneThisWeek: 0, top: 'e', level: 'ok' });
  });
  it('沟通要点如实陈述数量并提出建议', () => {
    expect(rhythmMessage({ id: 'u1', name: '王芳', department: '', overdue: 2, dueToday: 1, doneThisWeek: 1, top: '客户审核整改', level: 'talk' })).toBe('本周你有 2 件事已逾期、1 件事今天到期，建议先处理「客户审核整改」；需要我帮你协调哪一件？');
    expect(rhythmMessage({ id: 'u1', name: '王芳', department: '', overdue: 0, dueToday: 1, doneThisWeek: 0, top: '来料检验', level: 'ok' })).toContain('1 件事今天到期');
    expect(rhythmMessage({ id: 'u1', name: '王芳', department: '', overdue: 0, dueToday: 0, doneThisWeek: 0, top: '培训', level: 'ok' })).toContain('没有逾期');
  });
});
