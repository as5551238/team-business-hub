/** 个人聚焦与可见范围：集中规则的单元测试 */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { setFeature, setMaster } from './core';
import {
  canUseTeamFeatures, canOpenPage, visibleNavPages,
  canUseDashboardTab, resolveDashboardTab, defaultDashboardTab, canUseReportTab,
  resolveViewingMemberId, isPersonalScope, itemsInScope, itemsVisibleTo, visibleOptions, canViewItem,
  isNoteVisibleTo, visibleNotes, canSeeAllNotes,
} from './scope';

const admin = { id: 'a1', role: 'admin' };
const manager = { id: 'm1', role: 'manager' };
const leader = { id: 'l1', role: 'leader' };
const member = { id: 'e1', role: 'member' };
const OTHERS = [admin, manager, leader, member];

beforeEach(() => { setMaster(true); setFeature('focus', true); });
afterEach(() => { setFeature('focus', true); });

describe('谁能使用团队层面的功能', () => {
  it('开关打开：只有管理员；员工和经理相同', () => {
    expect(canUseTeamFeatures(admin)).toBe(true);
    expect(canUseTeamFeatures(manager)).toBe(false);
    expect(canUseTeamFeatures(leader)).toBe(false);
    expect(canUseTeamFeatures(member)).toBe(false);
    expect(canUseTeamFeatures(null)).toBe(false);
  });
  it('开关关闭：所有人都可以，与原来一致', () => {
    setFeature('focus', false);
    for (const who of [...OTHERS, null, undefined]) expect(canUseTeamFeatures(who)).toBe(true);
  });
  it('总开关关闭时等同于「个人聚焦」开关关闭', () => {
    setMaster(false);
    expect(canUseTeamFeatures(member)).toBe(true);
    setMaster(true);
  });
});

describe('只有管理员才能打开的页面', () => {
  it('管理中心、整体业务、Agent 协作：非管理员不能打开，管理员和开关关闭时可以', () => {
    for (const page of ['admin', 'biz', 'agents']) {
      expect(canOpenPage(member, page)).toBe(false);
      expect(canOpenPage(manager, page)).toBe(false);
      expect(canOpenPage(admin, page)).toBe(true);
      setFeature('focus', false);
      expect(canOpenPage(member, page)).toBe(true);
      setFeature('focus', true);
    }
  });
  it('其他页面不受影响', () => {
    for (const page of ['dashboard', 'goals', 'tasks', 'knowledge', 'insight', 'privacy']) {
      expect(canOpenPage(member, page)).toBe(true);
      expect(canOpenPage(null, page)).toBe(true);
    }
  });
  it('导航入口：去掉不能打开的，其余保持原来的顺序', () => {
    const pages = ['dashboard', 'tasks', 'admin', 'biz', 'agents', 'insight'] as const;
    expect(visibleNavPages(member, pages)).toEqual(['dashboard', 'tasks', 'insight']);
    expect(visibleNavPages(admin, pages)).toEqual([...pages]);
    setFeature('focus', false);
    expect(visibleNavPages(member, pages)).toEqual([...pages]);
  });
});

describe('帮助与更新说明只对管理员开放', () => {
  it('员工、经理和没有登录的人不能打开；管理员可以。不受「个人聚焦」开关和总开关影响', () => {
    expect(canOpenPage(admin, 'help')).toBe(true);
    expect(canOpenPage(member, 'help')).toBe(false);
    expect(canOpenPage(manager, 'help')).toBe(false);
    expect(canOpenPage(leader, 'help')).toBe(false);
    expect(canOpenPage(null, 'help')).toBe(false);
    setFeature('focus', false);
    expect(canOpenPage(member, 'help')).toBe(false);
    expect(canOpenPage(admin, 'help')).toBe(true);
    setFeature('focus', true);
    setMaster(false);
    expect(canOpenPage(member, 'help')).toBe(false);
    setMaster(true);
  });

  it('导航入口：非管理员看不到它，管理员看得到', () => {
    expect(visibleNavPages(member, ['tasks', 'help', 'goals'])).toEqual(['tasks', 'goals']);
    expect(visibleNavPages(admin, ['tasks', 'help', 'goals'])).toEqual(['tasks', 'help', 'goals']);
  });
});

describe('工作台页签', () => {
  it('业务现况、风险智能：非管理员不能使用', () => {
    for (const tab of ['business', 'riskAI']) {
      expect(canUseDashboardTab(member, tab)).toBe(false);
      expect(canUseDashboardTab(manager, tab)).toBe(false);
      expect(canUseDashboardTab(admin, tab)).toBe(true);
    }
    for (const tab of ['conversational', 'myToday', 'plans', 'gantt', 'other']) {
      expect(canUseDashboardTab(member, tab)).toBe(true);
    }
  });
  it('默认页签：非管理员打开「我的今日」；管理员沿用原来的默认值', () => {
    expect(defaultDashboardTab(member, 'conversational')).toBe('myToday');
    expect(defaultDashboardTab(manager, 'myToday')).toBe('myToday');
    expect(defaultDashboardTab(admin, 'conversational')).toBe('conversational');
    expect(defaultDashboardTab(admin, 'myToday')).toBe('myToday');
  });
  it('请求的页签不可用时改用默认页签；可用时保持请求的页签', () => {
    const personalDefault = defaultDashboardTab(member, 'conversational');
    expect(resolveDashboardTab(member, 'business', personalDefault)).toBe('myToday');
    expect(resolveDashboardTab(member, 'gantt', personalDefault)).toBe('gantt');
    expect(resolveDashboardTab(admin, 'riskAI', 'conversational')).toBe('riskAI');
    expect(resolveDashboardTab(admin, 'business', defaultDashboardTab(admin, 'conversational'))).toBe('business');
  });
  it('开关关闭：所有页签可用，默认值不变', () => {
    setFeature('focus', false);
    expect(canUseDashboardTab(member, 'business')).toBe(true);
    expect(defaultDashboardTab(member, 'conversational')).toBe('conversational');
    expect(resolveDashboardTab(member, 'riskAI', defaultDashboardTab(member, 'conversational'))).toBe('riskAI');
  });
});

describe('报告页页签', () => {
  it('成员对比只有管理员可以；数据看板、改进复盘、AI 洞察对所有人开放', () => {
    expect(canUseReportTab(member, 'compare')).toBe(false);
    expect(canUseReportTab(manager, 'compare')).toBe(false);
    expect(canUseReportTab(admin, 'compare')).toBe(true);
    for (const tab of ['dashboard', 'review', 'ai']) expect(canUseReportTab(member, tab)).toBe(true);
    setFeature('focus', false);
    expect(canUseReportTab(member, 'compare')).toBe(true);
  });
});

describe('查看对象', () => {
  it('开关打开：非管理员的查看对象始终是本人，不管原来设置的是什么', () => {
    for (const who of [manager, leader, member]) {
      expect(resolveViewingMemberId(who, null)).toBe(who.id);
      expect(resolveViewingMemberId(who, 'someone-else')).toBe(who.id);
      expect(resolveViewingMemberId(who, who.id)).toBe(who.id);
    }
  });
  it('管理员不变；没有登录用户时不处理', () => {
    expect(resolveViewingMemberId(admin, null)).toBeNull();
    expect(resolveViewingMemberId(admin, 'e1')).toBe('e1');
    expect(resolveViewingMemberId(null, 'e1')).toBe('e1');
    expect(resolveViewingMemberId({ id: undefined, role: 'member' }, null)).toBeNull();
  });
  it('开关关闭：保持原来的查看对象', () => {
    setFeature('focus', false);
    expect(resolveViewingMemberId(manager, null)).toBeNull();
    expect(resolveViewingMemberId(member, 'e1')).toBe('e1');
  });
  it('是否处于个人范围', () => {
    expect(isPersonalScope(member, null)).toBe(true);
    expect(isPersonalScope(admin, null)).toBe(false);
    expect(isPersonalScope(admin, 'e1')).toBe(true);
  });
});

describe('界面上的目标、项目、任务', () => {
  const rows = [
    { id: 'a', leaderId: 'e1', supporterIds: [] },
    { id: 'b', leaderId: 'a1', supporterIds: ['e1'] },
    { id: 'c', leaderId: 'a1', supporterIds: [] },
    { id: 'd', leaderId: 'e1', supporterIds: [], deletedAt: '2026-12-01T00:00:00Z' },
  ];
  it('个人范围：只保留与本人有关的（负责或参与），已删除的不算', () => {
    expect(itemsInScope(rows, member, null).map(r => r.id)).toEqual(['a', 'b']);
    expect(itemsInScope(rows, member, 'a1').map(r => r.id)).toEqual(['a', 'b']);
  });
  it('团队范围：保留全部（管理员的整体视图）', () => {
    expect(itemsInScope(rows, admin, null).map(r => r.id)).toEqual(['a', 'b', 'c']);
  });
  it('管理员查看某位成员：只保留与那位成员有关的', () => {
    expect(itemsInScope(rows, admin, 'a1').map(r => r.id)).toEqual(['b', 'c']);
  });
  it('没有数据时返回空列表', () => {
    expect(itemsInScope(null, member, null)).toEqual([]);
    expect(itemsInScope(undefined, admin, null)).toEqual([]);
  });
});

describe('搜索结果、下拉框、图谱里看到的目标、项目、任务', () => {
  const rows = [
    { id: 'a', leaderId: 'e1', supporterIds: [] },
    { id: 'b', leaderId: 'a1', supporterIds: ['e1'] },
    { id: 'c', leaderId: 'a1', supporterIds: [] },
    { id: 'm', leaderId: 'm1', supporterIds: ['l1'] },
    { id: 'd', leaderId: 'e1', supporterIds: [], deletedAt: '2026-12-01T00:00:00Z' },
  ];
  it('员工、负责人和经理相同：只看本人负责或参与的，已删除的不出现', () => {
    expect(itemsVisibleTo(rows, member).map(r => r.id)).toEqual(['a', 'b']);
    expect(itemsVisibleTo(rows, manager).map(r => r.id)).toEqual(['m']);
    expect(itemsVisibleTo(rows, leader).map(r => r.id)).toEqual(['m']);
  });
  it('管理员看全部（已删除的除外）', () => {
    expect(itemsVisibleTo(rows, admin).map(r => r.id)).toEqual(['a', 'b', 'c', 'm']);
  });
  it('开关关闭：所有人看全部，与原来一致', () => {
    setFeature('focus', false);
    expect(itemsVisibleTo(rows, member).map(r => r.id)).toEqual(['a', 'b', 'c', 'm']);
  });
  it('没有登录用户时，开关打开的情况下一条也不显示', () => {
    expect(itemsVisibleTo(rows, null)).toEqual([]);
    expect(itemsVisibleTo(rows, undefined)).toEqual([]);
    expect(itemsVisibleTo(rows, { id: undefined, role: 'member' })).toEqual([]);
  });
  it('没有数据时返回空列表', () => {
    expect(itemsVisibleTo(null, admin)).toEqual([]);
    expect(itemsVisibleTo(undefined, member)).toEqual([]);
  });
});

describe('下拉框的选项', () => {
  const rows = [
    { id: 'a', leaderId: 'e1', supporterIds: [] },
    { id: 'b', leaderId: 'a1', supporterIds: ['e1'] },
    { id: 'c', leaderId: 'a1', supporterIds: [] },
    { id: 'd', leaderId: 'e1', supporterIds: [], deletedAt: '2026-12-01T00:00:00Z' },
  ];
  it('只列本人看得到的，顺序不变；已经选中的那一项在列表里时不重复', () => {
    expect(visibleOptions(rows, member, null).map(r => r.id)).toEqual(['a', 'b']);
    expect(visibleOptions(rows, member, 'a').map(r => r.id)).toEqual(['a', 'b']);
  });
  it('已经选中、但本人看不到的那一项也保留在选项里（放在最后）', () => {
    expect(visibleOptions(rows, member, 'c').map(r => r.id)).toEqual(['a', 'b', 'c']);
  });
  it('已经选中的那一项已删除时同样保留；编号找不到的不加', () => {
    expect(visibleOptions(rows, member, 'd').map(r => r.id)).toEqual(['a', 'b', 'd']);
    expect(visibleOptions(rows, member, 'zzz').map(r => r.id)).toEqual(['a', 'b']);
  });
  it('只从传进来的选项里找已选中的那一项：传进来的已经去掉的（如下级）不会加回来', () => {
    const candidates = rows.filter(r => r.id !== 'c');
    expect(visibleOptions(candidates, member, 'c').map(r => r.id)).toEqual(['a', 'b']);
  });
  it('管理员和开关关闭时：列出全部（已删除的除外）', () => {
    expect(visibleOptions(rows, admin, null).map(r => r.id)).toEqual(['a', 'b', 'c']);
    setFeature('focus', false);
    expect(visibleOptions(rows, member, null).map(r => r.id)).toEqual(['a', 'b', 'c']);
  });
  it('没有数据时返回空列表', () => {
    expect(visibleOptions(null, member, 'a')).toEqual([]);
  });
});

describe('能否查看某一条目标、项目、任务', () => {
  const mine = { leaderId: 'e1', supporterIds: [] };
  const joined = { leaderId: 'a1', supporterIds: ['e1'] };
  const others = { leaderId: 'a1', supporterIds: [] };
  it('非管理员只能查看本人负责或参与的（员工、负责人、经理相同）', () => {
    expect(canViewItem(member, mine)).toBe(true);
    expect(canViewItem(member, joined)).toBe(true);
    expect(canViewItem(member, others)).toBe(false);
    for (const who of [manager, leader]) {
      expect(canViewItem(who, mine)).toBe(false);
      expect(canViewItem(who, { leaderId: who.id, supporterIds: [] })).toBe(true);
      expect(canViewItem(who, { leaderId: 'a1', supporterIds: [who.id] })).toBe(true);
      expect(canViewItem(who, others)).toBe(false);
    }
  });
  it('管理员可以查看任何一条', () => {
    expect(canViewItem(admin, mine)).toBe(true);
    expect(canViewItem(admin, others)).toBe(true);
  });
  it('没有登录用户时不能查看', () => {
    expect(canViewItem(null, mine)).toBe(false);
    expect(canViewItem(undefined, others)).toBe(false);
  });
  it('开关关闭：所有人都可以查看，与原来一致', () => {
    setFeature('focus', false);
    expect(canViewItem(member, others)).toBe(true);
    expect(canViewItem(null, others)).toBe(true);
  });
});

describe('笔记的可见范围', () => {
  const notes = [
    { id: 'w1', folder: '工作', createdBy: 'a1' },
    { id: 'w2', folder: '工作', createdBy: 'e2' },
    { id: 'p1', folder: '个人', createdBy: 'e1' },
    { id: 'p2', folder: '个人', createdBy: 'e2' },
    { id: 's1', folder: '学习', createdBy: 'e1' },
    { id: 'o1', folder: '其他', createdBy: null },
    { id: 'd1', folder: '文档', createdBy: 'a1' },
  ];
  it('「工作」文件夹的笔记对所有成员可见', () => {
    for (const uid of ['e1', 'e2', 'a1', undefined]) {
      expect(isNoteVisibleTo(notes[0], uid)).toBe(true);
      expect(isNoteVisibleTo(notes[1], uid)).toBe(true);
    }
  });
  it('其他文件夹的笔记只有创建者本人可见', () => {
    expect(isNoteVisibleTo(notes[2], 'e1')).toBe(true);
    expect(isNoteVisibleTo(notes[2], 'e2')).toBe(false);
    expect(isNoteVisibleTo(notes[2], undefined)).toBe(false);
  });
  it('管理员也不能查看他人的私人笔记，但能看到自己的', () => {
    expect(visibleNotes(notes, 'a1').map(n => n.id)).toEqual(['w1', 'w2', 'd1']);
    expect(visibleNotes(notes, 'e1').map(n => n.id)).toEqual(['w1', 'w2', 'p1', 's1']);
  });
  it('没有创建者记录的私人笔记，不对任何人显示', () => {
    expect(visibleNotes(notes, 'e2').some(n => n.id === 'o1')).toBe(false);
    expect(visibleNotes(notes, 'a1').some(n => n.id === 'o1')).toBe(false);
  });
  it('开关打开后不再允许查看全部笔记；关闭时管理员可以', () => {
    expect(canSeeAllNotes(admin)).toBe(false);
    expect(canSeeAllNotes(member)).toBe(false);
    setFeature('focus', false);
    expect(canSeeAllNotes(admin)).toBe(true);
    expect(canSeeAllNotes(member)).toBe(false);
  });
});
