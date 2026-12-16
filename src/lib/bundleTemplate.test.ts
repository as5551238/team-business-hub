/** 事项模板（整组模板）的规则测试：从事项生成模板、校验模板、生成创建计划 */
import { describe, it, expect } from 'vitest';
import type { Goal, Project, Task } from '@/types';
import {
  breakCycles, shiftDay, collectBundleCandidates, toggleBundleCandidate, checkWithChildren, makeBundle,
  readBundle, writeBundle, isBundleTemplate, describeBundle, bundleTopKinds, planBundleCreation, BUNDLE_MAX_ITEMS,
  type BundleRef, type BundleSource,
} from './bundleTemplate';

const ADMIN = { id: 'boss', role: 'admin' };
const MEMBER = { id: 'u1', role: 'member' };
const day = (offset: number) => shiftDay('2026-12-01', offset) as string;

function goal(o: Partial<Goal> & { id: string }): Goal {
  return { title: o.id, description: '', type: 'okr', status: 'in_progress', priority: 'medium', parentId: null, level: 0, category: '', appType: 'personal', startDate: day(0), endDate: day(90), leaderId: 'u1', supporterIds: [], tags: [], keyResults: [], selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', discussionThreadId: null, summary: '', teamId: 't', createdAt: '', updatedAt: '', ...o } as Goal;
}
function project(o: Partial<Project> & { id: string }): Project {
  return { title: o.id, description: '', goalId: null, parentId: null, status: 'in_progress', priority: 'medium', startDate: day(0), endDate: day(30), leaderId: 'u1', supporterIds: [], tags: [], category: '', appType: 'personal', attachments: [], trackingRecords: [], repeatCycle: 'none', taskCount: 0, discussionThreadId: null, summary: '', teamId: 't', createdAt: '', updatedAt: '', ...o } as Project;
}
function task(o: Partial<Task> & { id: string }): Task {
  return { title: o.id, description: '', projectId: null, goalId: null, parentId: null, status: 'in_progress', priority: 'medium', leaderId: 'u1', supporterIds: [], tags: [], category: '', appType: 'personal', startDate: day(0), dueDate: day(7), reminderDate: null, completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null, teamId: 't', discussionThreadId: null, summary: '', createdAt: '', updatedAt: '', ...o } as Task;
}

/** 一个常用的样例：目标 g1 下有项目 p1（任务 t1、t2，t2 的子任务 t3）和直接挂在目标下的任务 t4；g1 的上级是 g0 */
function sample(currentUser = ADMIN): BundleSource {
  return {
    currentUser,
    goals: [goal({ id: 'g0' }), goal({ id: 'g1', parentId: 'g0', type: 'kpi', keyResults: [{ id: 'kr1', title: '合格率', targetValue: 99, currentValue: 10, unit: '%', selected: false }] })],
    projects: [project({ id: 'p1', goalId: 'g1' })],
    tasks: [task({ id: 't1', projectId: 'p1', goalId: 'g1', blockedBy: ['t2'] }), task({ id: 't2', projectId: 'p1', goalId: 'g1', subtasks: [{ id: 's1', title: '检查', completed: true } as Task['subtasks'][number]], dueDate: null, startDate: null }), task({ id: 't3', projectId: 'p1', parentId: 't2', blockedBy: ['tx'] }), task({ id: 't4', goalId: 'g1' })],
  };
}
const checkedAll = (scope: ReturnType<typeof collectBundleCandidates>) => new Set(scope.candidates.map(c => c.id));
/** 只勾选默认带上的事项（不含可选的上级） */
const checkedDefault = (scope: ReturnType<typeof collectBundleCandidates>) => new Set(scope.candidates.filter(c => c.defaultChecked).map(c => c.id));

describe('前置关系的成环检查', () => {
  it('逐条加入，加入后会成环的那一条去掉', () => {
    expect(breakCycles([['a', 'b'], ['b', 'c'], ['c', 'a']])).toEqual({ edges: [['a', 'b'], ['b', 'c']], dropped: 1 });
    expect(breakCycles([['a', 'a']]).dropped).toBe(1);
    expect(breakCycles([['a', 'b'], ['a', 'b']]).dropped).toBe(1);
  });
});

describe('日期顺延', () => {
  it('从开始日期起顺延；原来没有日期的保持为空', () => {
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('2026-12-01', -3)).toBe('2026-11-28');
    expect(shiftDay('2026-12-01', null)).toBeNull();
  });
});

describe('保存窗口里列出的候选事项', () => {
  it('选中目标：下级目标、所属项目、项目下的任务、直接挂在目标下的任务默认勾选，上级目标默认不带', () => {
    const scope = collectBundleCandidates(sample(), [{ kind: 'goal', id: 'g1' }]);
    const ids = scope.candidates.filter(c => c.defaultChecked).map(c => c.id).sort();
    expect(ids).toEqual(['g1', 'p1', 't1', 't2', 't3', 't4']);
    expect(scope.candidates.find(c => c.id === 'g0')).toMatchObject({ origin: 'optional', defaultChecked: false });
    expect(scope.hiddenCount).toBe(0);
  });
  it('选中项目：带上项目下的任务和子任务，所属目标默认不带', () => {
    const scope = collectBundleCandidates(sample(), [{ kind: 'project', id: 'p1' }]);
    expect(scope.candidates.filter(c => c.defaultChecked).map(c => c.id).sort()).toEqual(['p1', 't1', 't2', 't3']);
    // t4 属于可选的上级目标：列在窗口里，但默认不勾选
    expect(scope.candidates.find(c => c.id === 't4')).toMatchObject({ origin: 'auto', defaultChecked: false });
  });
  it('选中任务：子任务默认带上；所属项目（连同同项目的其他任务）和目标默认不带', () => {
    const scope = collectBundleCandidates(sample(), [{ kind: 'task', id: 't2' }]);
    expect(scope.candidates.filter(c => c.defaultChecked).map(c => c.id).sort()).toEqual(['t2', 't3']);
    expect(scope.candidates.find(c => c.id === 'p1')).toMatchObject({ origin: 'optional' });
    // 勾选所属项目时，同一项目下的其他任务也在候选里
    expect(scope.candidates.some(c => c.id === 't1')).toBe(true);
  });
  it('没有权限查看的下级不列出，并计数', () => {
    const src = sample(MEMBER);
    src.tasks[0] = task({ id: 't1', projectId: 'p1', goalId: 'g1', leaderId: 'u9' }); // 别人负责、u1 没有参与
    const scope = collectBundleCandidates(src, [{ kind: 'goal', id: 'g1' }]);
    expect(scope.candidates.some(c => c.id === 't1')).toBe(false);
    expect(scope.hiddenCount).toBe(1);
  });
  it('已删除的事项不列出', () => {
    const src = sample();
    src.tasks[3] = { ...task({ id: 't4', goalId: 'g1' }), deletedAt: '2026-12-01T00:00:00Z' } as Task;
    expect(collectBundleCandidates(src, [{ kind: 'goal', id: 'g1' }]).candidates.some(c => c.id === 't4')).toBe(false);
  });
});

describe('保存窗口里的勾选规则', () => {
  it('取消上级目标：因它自动带上的下级一起取消；直接选中的事项保持勾选', () => {
    const src = sample();
    const scope = collectBundleCandidates(src, [{ kind: 'task', id: 't2' }]);
    let checked = checkWithChildren(scope, new Set(['t2', 't3']), 'g1');
    // p1 自己也是一个可选的上级，不会被越过它去勾选
    expect([...checked].sort()).toEqual(['g1', 't2', 't3', 't4']);
    checked = toggleBundleCandidate(scope, checked, 'g1', false);
    expect([...checked].sort()).toEqual(['t2', 't3']);
  });
  it('取消直接选中的事项本身：它的下级保持勾选', () => {
    const scope = collectBundleCandidates(sample(), [{ kind: 'task', id: 't2' }]);
    const checked = toggleBundleCandidate(scope, new Set(['t2', 't3']), 't2', false);
    expect([...checked]).toEqual(['t3']);
  });
  it('可以单独取消某一项下级', () => {
    const scope = collectBundleCandidates(sample(), [{ kind: 'goal', id: 'g1' }]);
    const checked = toggleBundleCandidate(scope, checkedAll(scope), 't3', false);
    expect(checked.has('t3')).toBe(false);
    expect(checked.has('t2')).toBe(true);
  });
});

describe('从事项生成模板', () => {
  it('保存层级与关联；日期变成相对最早一天的间隔；不保存负责人、状态和进度', () => {
    const src = sample();
    const scope = collectBundleCandidates(src, [{ kind: 'goal', id: 'g1' }]);
    const { data, droppedBlockedBy } = makeBundle(src, scope, checkedDefault(scope));
    // 上级目标 g0 没有勾选，所以不会保存
    expect(scope.candidates.find(c => c.id === 'g0')?.defaultChecked).toBe(false);
    // t3 的前置 tx 不在保存范围内
    expect(droppedBlockedBy).toBe(1);
    expect(data?.items.map(i => i.key).sort()).toEqual(['g1', 'p1', 't1', 't2', 't3', 't4']);
    const byKey = Object.fromEntries((data?.items ?? []).map(i => [i.key, i]));
    expect(byKey.p1).toMatchObject({ kind: 'project', goalKey: 'g1', root: false });
    expect(byKey.t3).toMatchObject({ parentTaskKey: 't2', projectKey: 'p1', goalKey: null });
    expect(byKey.t4).toMatchObject({ projectKey: null, parentTaskKey: null, goalKey: 'g1' });
    expect(byKey.g1).toMatchObject({ root: true, parentGoalKey: null, goalType: 'kpi', keyResults: [{ title: '合格率', targetValue: 99, unit: '%' }] });
    // t2 原来没有日期：保存为空；t1 的截止日是第 7 天
    expect(byKey.t2).toMatchObject({ startOffset: null, endOffset: null });
    expect(byKey.t1).toMatchObject({ endOffset: 7 });
    expect(byKey.t2.checklist).toEqual([{ title: '检查' }]);
    expect('leaderId' in byKey.t1).toBe(false);
    expect(data?.blockedBy).toEqual([['t1', 't2']]);
  });
  it('勾选范围之外的前置关系不保存，并计数', () => {
    const src = sample();
    const scope = collectBundleCandidates(src, [{ kind: 'goal', id: 'g1' }]);
    const { droppedBlockedBy } = makeBundle(src, scope, checkedDefault(scope));
    // t3 的前置 tx 不在勾选范围内
    expect(droppedBlockedBy).toBe(1);
  });
  it('前置关系成环时去掉成环的那一条，并在数量里说明', () => {
    const src = sample();
    src.tasks[0] = task({ id: 't1', projectId: 'p1', goalId: 'g1', blockedBy: ['t2'] });
    src.tasks[1] = task({ id: 't2', projectId: 'p1', goalId: 'g1', blockedBy: ['t1'] });
    const scope = collectBundleCandidates(src, [{ kind: 'project', id: 'p1' }]);
    const { data, droppedBlockedBy } = makeBundle(src, scope, checkedDefault(scope));
    expect(data?.blockedBy).toHaveLength(1);
    expect(droppedBlockedBy).toBeGreaterThanOrEqual(1);
  });
  it('没有勾选任何事项、或超过数量上限时给出提示', () => {
    const src = sample();
    const scope = collectBundleCandidates(src, [{ kind: 'goal', id: 'g1' }]);
    expect(makeBundle(src, scope, new Set()).error).toContain('至少选择一项');
    const many = { ...src, tasks: Array.from({ length: BUNDLE_MAX_ITEMS + 1 }, (_, i) => task({ id: `x${i}`, goalId: 'g1' })) };
    const bigScope = collectBundleCandidates(many, [{ kind: 'goal', id: 'g1' }]);
    expect(makeBundle(many, bigScope, checkedAll(bigScope)).error).toContain('最多保存');
  });
});

describe('模板内容的读取与识别', () => {
  it('写入后能读回；不是整组模板的内容返回空', () => {
    const src = sample();
    const scope = collectBundleCandidates(src, [{ kind: 'goal', id: 'g1' }]);
    const data = makeBundle(src, scope, checkedDefault(scope)).data as NonNullable<ReturnType<typeof makeBundle>['data']>;
    const text = writeBundle(data);
    expect(isBundleTemplate({ content: text })).toBe(true);
    expect(readBundle(text)?.items.map(i => i.key).sort()).toEqual(data.items.map(i => i.key).sort());
    expect(isBundleTemplate({ content: JSON.stringify({ title: '周报' }) })).toBe(false);
    expect(isBundleTemplate({ content: '普通文字说明' })).toBe(false);
    // 有些环境读回来已经是对象（例如表结构是 jsonb）：同样能识别
    expect(readBundle(JSON.parse(text))?.items.map(i => i.key).sort()).toEqual(data.items.map(i => i.key).sort());
    expect(readBundle({ title: '周报' })).toBeNull();
    expect(readBundle(null)).toBeNull();
    expect(readBundle('{"bundle":true,"items":"坏"}')).toBeNull();
  });
  it('读回时修正损坏的关联：指向不存在的 key 按「没有关联」处理', () => {
    const bad = JSON.stringify({ v: 1, bundle: true, items: [{ key: 't1', kind: 'task', title: 'a', goalKey: 'g9' }, { key: 't2', kind: 'task', title: 'b', parentTaskKey: 'zz' }], blockedBy: [['t1', 'nope'], ['t2', 't1']] });
    const data = readBundle(bad);
    expect(data?.items[0].goalKey).toBeNull();
    expect(data?.items[1].parentTaskKey).toBeNull();
    expect(data?.blockedBy).toEqual([['t2', 't1']]);
  });
  it('数量说明与出现位置', () => {
    const src = sample();
    const scope = collectBundleCandidates(src, [{ kind: 'goal', id: 'g1' }]);
    const data = makeBundle(src, scope, checkedDefault(scope)).data as NonNullable<ReturnType<typeof makeBundle>['data']>;
    expect(describeBundle(data)).toBe('1 个目标、1 个项目、4 项任务');
    expect(bundleTopKinds(data)).toEqual(['goal', 'project']);
    const onlyTasks = makeBundle(src, scope, new Set(['t1', 't4'])).data as NonNullable<ReturnType<typeof makeBundle>['data']>;
    expect(describeBundle(onlyTasks)).toBe('2 项任务');
    expect(bundleTopKinds(onlyTasks)).toEqual(['task']);
  });
});

describe('生成创建计划', () => {
  const plan = (data: NonNullable<ReturnType<typeof makeBundle>['data']>, suffix = '', start = '2027-01-01') => {
    let n = 0;
    const counter = () => `n${++n}`;
    return planBundleCreation(data, { suffix, startDate: start, leaderId: 'me', teamId: 'team1', newId: counter });
  };
  const dataOf = () => {
    const src = sample();
    const scope = collectBundleCandidates(src, [{ kind: 'goal', id: 'g1' }]);
    return makeBundle(src, scope, checkedDefault(scope)).data as NonNullable<ReturnType<typeof makeBundle>['data']>;
  };

  it('先建目标，再建项目，再建任务；父任务排在子任务之前', () => {
    const p = plan(dataOf());
    expect(p.steps.map(s => s.kind)).toEqual(['goal', 'project', 'task', 'task', 'task', 'task']);
    const taskKeys = p.steps.filter(s => s.kind === 'task').map(s => s.payload.title);
    expect(taskKeys.indexOf('t2')).toBeLessThan(taskKeys.indexOf('t3'));
    expect(p.createdIds).toEqual({ goal: ['n1'], project: ['n2'], task: ['n3', 'n4', 'n5', 'n6'] });
  });
  it('关联按新编号对应：项目关联到新目标，任务属于新项目，子任务挂在父任务下，前置关系重新对应', () => {
    const p = plan(dataOf());
    const g = p.steps.find(s => s.kind === 'goal')!;
    const pr = p.steps.find(s => s.kind === 'project')!;
    const t1 = p.steps.find(s => s.payload.title === 't1')!;
    const t3 = p.steps.find(s => s.payload.title === 't3')!;
    expect(pr.payload.goalId).toBe(g.id);
    expect(t1.payload).toMatchObject({ projectId: pr.id, goalId: g.id, parentId: null, blockedBy: [p.steps.find(s => s.payload.title === 't2')!.id] });
    expect(t3.payload.parentId).toBe(p.steps.find(s => s.payload.title === 't2')!.id);
  });
  it('所有事项都没有开始：目标、项目为待办，任务为待处理；负责人统一为指定的人；不带参与人和进度', () => {
    const p = plan(dataOf());
    for (const s of p.steps) {
      expect(s.payload.status).toBe('todo');
      expect(s.payload.leaderId).toBe('me');
      expect(s.payload.supporterIds).toEqual([]);
      expect(s.payload.attachments).toEqual([]);
      expect(s.payload.teamId).toBe('team1');
    }
    const t2 = p.steps.find(s => s.payload.title === 't2')!;
    expect(t2.payload.subtasks).toEqual([{ id: expect.any(String), title: '检查', completed: false }]);
    expect(t2.payload.completedAt).toBeNull();
  });
  it('日期从开始日期起按间隔顺延；原来没有日期的仍然为空', () => {
    const p = plan(dataOf(), '', '2027-03-10');
    const g = p.steps.find(s => s.kind === 'goal')!;
    expect(g.payload).toMatchObject({ startDate: '2027-03-10', endDate: '2027-06-08' });
    const t1 = p.steps.find(s => s.payload.title === 't1')!;
    expect(t1.payload.dueDate).toBe('2027-03-17');
    const t2 = p.steps.find(s => s.payload.title === 't2')!;
    expect(t2.payload).toMatchObject({ startDate: null, dueDate: null, reminderDate: null });
  });
  it('名称后缀加在目标和项目上；只有任务的模板加在最上层的任务上', () => {
    const p = plan(dataOf(), '一季度');
    expect(p.steps.find(s => s.kind === 'goal')!.payload.title).toBe('g1 · 一季度');
    expect(p.steps.find(s => s.kind === 'project')!.payload.title).toBe('p1 · 一季度');
    expect(p.steps.find(s => s.payload.title === 't1')!.payload.title).toBe('t1');
    const src = sample();
    const scope = collectBundleCandidates(src, [{ kind: 'task', id: 't2' }]);
    const onlyTasks = makeBundle(src, scope, new Set(['t2', 't3'])).data as NonNullable<ReturnType<typeof makeBundle>['data']>;
    const q = plan(onlyTasks, '二月');
    expect(q.steps.find(s => s.payload.title === 't2 · 二月')).toBeTruthy();
    expect(q.steps.find(s => s.payload.title === 't3')).toBeTruthy();
  });
  it('关键结果重新生成并全部设为选中，进度从 0 开始', () => {
    const g = plan(dataOf()).steps.find(s => s.kind === 'goal')!;
    const krs = g.payload.keyResults as Array<{ id: string; selected: boolean; currentValue: number }>;
    expect(krs).toEqual([{ id: expect.any(String), title: '合格率', targetValue: 99, unit: '%', selected: true, currentValue: 0 }]);
    expect(g.payload.selectedKRIds).toEqual([krs[0].id]);
  });
});
