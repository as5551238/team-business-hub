import { describe, it, expect } from 'vitest';
import type { Template } from '@/types';
import { TEMPLATE_CATALOG } from './templateDeploy';
import { DEFAULT_FILTERS, buildWorkItems, filterLibrary, workCategoryLabel, workCountByStage, workEmptyMessage, type LibraryFilters } from './templateSearch';
import type { ModelId } from './templateLibrary';

const team = (id: string, type: Template['type'], title = `团队模板 ${id}`): Template => ({
  id, teamId: '__default__', title, description: '', type, content: '', createdBy: 'u1', updatedBy: 'u1', isPublic: true, category: '',
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
});

const WORKS = buildWorkItems(TEMPLATE_CATALOG, [team('t-goal', 'goal'), team('t-task', 'task'), team('t-doc', 'document')]);
const names = (ids: string[]) => ids.map(id => WORKS.find(w => w.id === id)?.name ?? `（没有 ${id}）`);

function run(patch: Partial<LibraryFilters>) {
  return filterLibrary({ ...DEFAULT_FILTERS, ...patch }, WORKS);
}

describe('模版库查找：工作模版的清单', () => {
  it('包含模板市场的 8 个内置模板和团队自己保存的模板', () => {
    expect(WORKS.filter(w => w.kind === 'builtin')).toHaveLength(8);
    expect(WORKS.filter(w => w.kind === 'team')).toHaveLength(3);
    expect(WORKS).toHaveLength(11);
    expect(names(['tpl-okr-quarterly', 'tpl-manufacturing-qc'])).toEqual(['季度OKR管理', '制造业品质管理']);
  });

  it('内置模板的阶段与方案一致；领域取模板市场里的分类', () => {
    const byStage = workCountByStage(WORKS.filter(w => w.kind === 'builtin'));
    expect(byStage).toEqual({ frame: 0, decide: 3, do: 3, tell: 0, review: 2 });
    expect(WORKS.find(w => w.id === 'tpl-product-launch')?.category).toBe('startup');
    expect(workCategoryLabel(WORKS.find(w => w.id === 'tpl-course-project')!)).toBe('教育学习');
    expect(workCategoryLabel(WORKS.find(w => w.id === 'team:t-doc')!)).toBe('我的自定义模板');
  });

  it('团队模板按类型归入阶段，模板自己的简介优先', () => {
    const goal = WORKS.find(w => w.id === 'team:t-goal')!;
    expect(goal.stage).toBe('decide');
    expect(goal.intro).toBe('团队自己保存的目标模板，可以从它创建目标。');
    const withDesc = buildWorkItems([], [{ ...team('t2', 'task'), description: '8D 报告步骤' }]);
    expect(withDesc[0].intro).toBe('8D 报告步骤');
    expect(withDesc[0].stage).toBe('do');
    expect(WORKS.find(w => w.id === 'team:t-doc')?.stage).toBe('tell');
  });

  it('类型不是目标、项目、任务、文档的模板不收录', () => {
    const odd = buildWorkItems([], [{ ...team('t-note', 'goal'), type: 'note' as unknown as Template['type'] }]);
    expect(odd).toEqual([]);
  });
});

describe('模版库查找：按阶段', () => {
  it('默认显示全部 17 个分析模型和所有工作模版', () => {
    const r = run({});
    expect(r.models).toHaveLength(17);
    expect(r.works).toHaveLength(WORKS.length);
    expect(r.showModels && r.showWorks).toBe(true);
    expect(r.filtered).toBe(false);
  });

  it('「二、定下来」里同时有三层面增长和季度 OKR 管理', () => {
    const r = run({ stage: 'decide' });
    expect(r.models.map(m => m.name)).toEqual(['三层面增长', '影响—难度矩阵', 'GE-麦肯锡九宫格']);
    expect(r.works.map(w => w.id)).toEqual(['tpl-okr-quarterly', 'tpl-personal-growth', 'tpl-startup-mvp', 'team:t-goal']);
    expect(r.workEmpty).toBeNull();
  });

  it('「一、想清楚」还没有工作模版时，如实说明可以由团队创建', () => {
    const r = run({ stage: 'frame' });
    expect(r.models.map(m => m.name)).toEqual(['SCQA 开场结构', 'MECE 原则', '逻辑树', '假设驱动']);
    expect(r.works).toEqual([]);
    expect(r.workEmpty).toBe('stage');
    expect(workEmptyMessage(r.workEmpty, { ...DEFAULT_FILTERS, stage: 'frame' })).toBe('这个阶段还没有工作模版。可以由团队创建后出现在这里。');
  });
});

describe('模版库查找：按问题找', () => {
  it('「变革为什么推不动」找到 7S 和变革影响模型，不看阶段，也不显示工作模版', () => {
    const r = run({ questionId: 'q-org', stage: 'frame' });
    expect(r.models.map(m => m.id)).toEqual(['seven', 'influence']);
    expect(r.showWorks).toBe(false);
    expect(r.works).toEqual([]);
  });

  it('六个问题各自都能找到模型', () => {
    for (const q of ['q-drop', 'q-first', 'q-new', 'q-org', 'q-tell', 'q-check'] as const) {
      expect(run({ questionId: q }).models.length, q).toBeGreaterThan(0);
    }
  });
});

describe('模版库查找：按类型和领域', () => {
  it('可以只看分析模型，或只看工作模版', () => {
    expect(run({ type: 'model' })).toMatchObject({ showWorks: false, showModels: true });
    expect(run({ type: 'model' }).works).toEqual([]);
    expect(run({ type: 'work' })).toMatchObject({ showModels: false, showWorks: true });
    expect(run({ type: 'work' }).models).toEqual([]);
    expect(run({ type: 'work' }).works).toHaveLength(WORKS.length);
  });

  it('按领域筛选工作模版；分析模型不分领域，选了领域就不再显示', () => {
    const business = run({ category: 'business' });
    expect(business.showModels).toBe(false);
    expect(business.models).toEqual([]);
    expect(business.works.every(w => w.kind === 'builtin' && w.category === 'business')).toBe(true);
    expect(business.works).toHaveLength(4);
    const mine = run({ category: 'team' });
    expect(mine.works.map(w => w.id).sort()).toEqual(['team:t-doc', 'team:t-goal', 'team:t-task']);
    expect(mine.workEmpty).toBeNull();
  });

  it('这个领域没有工作模版时说明原因', () => {
    const filters: LibraryFilters = { ...DEFAULT_FILTERS, category: 'education', type: 'work' };
    // 只留下团队模板时，「教育学习」这个领域下没有工作模版
    const r = filterLibrary(filters, WORKS.filter(w => w.kind === 'team'));
    expect(r.workEmpty).toBe('category');
    expect(workEmptyMessage(r.workEmpty, filters)).toBe('这个领域下还没有工作模版。');
    expect(workEmptyMessage('category', { ...DEFAULT_FILTERS, category: 'team' })).toContain('管理中心 › 工具箱');
  });

  it('条件可以组合：阶段加类型加领域', () => {
    const r = run({ stage: 'decide', type: 'work', category: 'startup' });
    expect(r.works.map(w => w.id)).toEqual(['tpl-startup-mvp']);
    expect(r.filtered).toBe(true);
  });
});

describe('模版库查找：关键词', () => {
  const modelIds = (keyword: string, extra: Partial<LibraryFilters> = {}) => run({ keyword, ...extra }).models.map(m => m.id);

  it('按名称查找：搜索「九宫格」找到 GE-麦肯锡九宫格，搜索「7S」找到麦肯锡 7S', () => {
    expect(modelIds('九宫格')).toEqual(['nine']);
    expect(modelIds('7S')).toEqual(['seven']);
    expect(modelIds('  7s ')).toEqual(['seven']);
    expect(run({ keyword: 'OKR' }).works.map(w => w.id)).toEqual(['tpl-okr-quarterly']);
  });

  it('关键词可以出现在简介、案例、使用说明等内容里；多个词都要包含', () => {
    expect(modelIds('投诉').sort()).toEqual(['mece', 'scqa']);
    expect(modelIds('投诉')).toContain('mece');
    expect(modelIds('金字塔')).toContain('scqa');
    expect(modelIds('误用').length).toBe(0);
    expect(modelIds('设备 检测')).toContain('pyramid');
    expect(modelIds('设备 不存在的词')).toEqual([]);
    const r = run({ keyword: '投诉' });
    expect(r.matchFields.get('mece')).toBe('案例');
    expect(r.matchFields.get('nine')).toBeUndefined();
  });

  it('没有命中时说明没有找到；空白的关键词等于没有查找', () => {
    const r = run({ keyword: '不存在的关键词' });
    expect(r.models).toEqual([]);
    expect(r.works).toEqual([]);
    expect(r.modelEmptyByKeyword).toBe(true);
    expect(r.workEmpty).toBe('keyword');
    expect(workEmptyMessage(r.workEmpty, { ...DEFAULT_FILTERS, keyword: '不存在的关键词' })).toContain('没有找到');
    expect(run({ keyword: '   ' }).workEmpty).toBeNull();
    expect(run({ keyword: '   ' }).models).toHaveLength(17);
  });

  it('关键词与阶段、问题可以一起使用', () => {
    expect(modelIds('九宫格', { stage: 'do' })).toEqual([]);
    expect(modelIds('九宫格', { stage: 'decide' })).toEqual(['nine']);
    expect(modelIds('七个方面', { questionId: 'q-org' })).toEqual(['seven']);
    expect(modelIds('领导', { questionId: 'q-org' })).toEqual(['influence']);
  });

  it('17 个模型都能按名称找到自己', () => {
    const all = run({});
    for (const m of all.models) {
      expect(modelIds(m.name), m.id).toContain(m.id as ModelId);
    }
  });

describe('整组模板在知识库模版页里的搜索', () => {
  it('内容是对象时不会报错，并且可以按事项名称搜到', () => {
    const tpl = { id: 'b1', teamId: 't', title: '客户回访模板', description: '', type: 'project', content: { v: 1, bundle: true, rootKeys: ['p1'], items: [{ key: 'p1', kind: 'project', root: true, title: '整理供应商名录', description: '', priority: 'medium', category: '', tags: [], startOffset: null, endOffset: null, reminderOffset: null, parentGoalKey: null, goalKey: null, projectKey: null, parentTaskKey: null, goalType: null, keyResults: [], repeatCycle: 'none', checklist: [] }], blockedBy: [] }, createdBy: 'boss', updatedBy: 'boss', isPublic: true, category: '', createdAt: '', updatedAt: '' } as never;
    const items = buildWorkItems([], [tpl]);
    expect(filterLibrary({ ...DEFAULT_FILTERS, keyword: '供应商' }, items).works.map(i => i.id)).toEqual(['team:b1']);
  });
});
});
