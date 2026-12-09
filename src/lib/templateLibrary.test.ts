import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { TEMPLATE_CATALOG } from './templateDeploy';
import { draftWorkspace, isWorkspaceEmpty } from './templateOps';
import {
  BUILTIN_WORK_META, CATEGORY_OPTIONS, DRAFTS, MODELS, QUESTIONS, SOURCE_LABELS, STAGES, TEAM_TEMPLATE_DEFAULTS,
  getModel, stageName, categoryName, type EngineKind,
} from './templateLibrary';

const SPEC_KINDS: EngineKind[] = ['form', 'tree', 'cols', 'zones', 'score', 'list', 'check'];

describe('模版库内容数据：五个阶段与六个问题', () => {
  it('有五个阶段，顺序和名称与方案一致，每个阶段都说明要回答的问题', () => {
    expect(STAGES.map(s => s.name)).toEqual(['一、想清楚', '二、定下来', '三、做出来', '四、讲明白', '五、复盘推广']);
    expect(STAGES.map(s => s.key)).toEqual(['frame', 'decide', 'do', 'tell', 'review']);
    for (const s of STAGES) expect(s.question.trim()).not.toBe('');
    expect(stageName('do')).toBe('三、做出来');
    expect(stageName('nope')).toBe('');
  });

  it('领域筛选有六个选项，最后一个是我的自定义模板', () => {
    expect(CATEGORY_OPTIONS.map(c => c[1])).toEqual(['全部领域', '企业管理', '教育学习', '个人生活', '创业创新', '我的自定义模板']);
    expect(categoryName('team')).toBe('我的自定义模板');
  });

  it('「按问题找」有六个问题，每个问题对应的模型都存在', () => {
    expect(QUESTIONS).toHaveLength(6);
    expect(QUESTIONS.map(q => q.question)).toContain('变革为什么推不动？');
    for (const q of QUESTIONS) {
      expect(q.modelIds.length).toBeGreaterThan(0);
      for (const id of q.modelIds) expect(getModel(id), `问题 ${q.id} 对应的模型 ${id}`).toBeDefined();
    }
    // 「变革为什么推不动」找到 7S 和变革影响模型
    expect(QUESTIONS.find(q => q.id === 'q-org')?.modelIds).toEqual(['seven', 'influence']);
  });
});

describe('模版库内容数据：17 个分析模型', () => {
  it('一共 17 个模型，编号不重复', () => {
    expect(MODELS).toHaveLength(17);
    expect(new Set(MODELS.map(m => m.id)).size).toBe(17);
  });

  it('每个模型都有完整的五个部分：简介、使用说明、案例、模版、可填写的操作界面', () => {
    for (const m of MODELS) {
      expect(m.name.trim(), m.id).not.toBe('');
      expect(m.intro.trim(), m.id).not.toBe('');
      expect(m.steps.length, m.id).toBeGreaterThanOrEqual(4);
      for (const step of m.steps) {
        expect(step).toHaveLength(2);
        expect(step[0].trim()).not.toBe('');
        expect(step[1].trim(), `${m.id} 的每一步都要有一句提醒`).not.toBe('');
      }
      expect(m.misuse).toContain('常见误用');
      expect(m.caseStudy.title.trim(), m.id).not.toBe('');
      expect(m.caseStudy.story.trim(), m.id).not.toBe('');
      expect(m.templateNotes.length, m.id).toBeGreaterThan(0);
      expect(SPEC_KINDS).toContain(m.spec.kind);
      expect(m.en.trim(), m.id).not.toBe('');
    }
  });

  it('每个模型都标明了来源：麦肯锡开发或发表，或麦肯锡常用但非其原创', () => {
    for (const m of MODELS) {
      expect(['mck', 'common']).toContain(m.source);
      expect(m.origin.trim(), m.id).not.toBe('');
    }
    expect(SOURCE_LABELS.mck).toBe('麦肯锡开发或发表');
    expect(SOURCE_LABELS.common).toBe('麦肯锡常用，非其原创');
    // 提出、开发、发表共 8 个；常用但并非其原创的 9 个
    expect(MODELS.filter(m => m.source === 'mck')).toHaveLength(8);
    expect(MODELS.filter(m => m.source === 'common')).toHaveLength(9);
  });

  it('七种操作界面都有模型在用，数量与方案一致', () => {
    const count = (kind: EngineKind) => MODELS.filter(m => m.spec.kind === kind).length;
    expect(count('form')).toBe(2);
    expect(count('tree')).toBe(4);
    expect(count('cols')).toBe(5);
    expect(count('zones')).toBe(2);
    expect(count('score')).toBe(1);
    expect(count('list')).toBe(2);
    expect(count('check')).toBe(1);
  });

  it('每个阶段里的模型与方案一致', () => {
    const names = (key: string) => MODELS.filter(m => m.stage === key).map(m => m.name);
    expect(names('frame')).toEqual(['SCQA 开场结构', 'MECE 原则', '逻辑树', '假设驱动']);
    expect(names('decide')).toEqual(['三层面增长', '影响—难度矩阵', 'GE-麦肯锡九宫格']);
    expect(names('tell')).toEqual(['金字塔原理', '故事线与“So What”']);
    expect(names('review')).toEqual(['变革影响模型', '战略十测']);
    expect(names('do')).toHaveLength(6);
  });

  it('格子类模型是 2×2 和 3×3；7S 有七项；战略十测有十条', () => {
    const matrix = getModel('matrix')?.spec;
    const nine = getModel('nine')?.spec;
    const seven = getModel('seven')?.spec;
    const tests = getModel('tests')?.spec;
    expect(matrix?.kind === 'zones' && [matrix.rows.length, matrix.columns.length]).toEqual([2, 2]);
    expect(nine?.kind === 'zones' && [nine.rows.length, nine.columns.length]).toEqual([3, 3]);
    expect(seven?.kind === 'score' && seven.items.length).toBe(7);
    expect(tests?.kind === 'check' && tests.items.length).toBe(10);
  });
});

describe('模版库内容数据：每个模型的草稿示例', () => {
  it('17 个模型都有草稿，转成操作数据后种类正确、内容不为空', () => {
    expect(Object.keys(DRAFTS).sort()).toEqual(MODELS.map(m => m.id).sort());
    for (const m of MODELS) {
      const ws = draftWorkspace(m);
      expect(ws.kind, m.id).toBe(m.spec.kind);
      expect(isWorkspaceEmpty(ws), `${m.id} 的草稿应该有内容`).toBe(false);
    }
  });

  it('7S 的草稿里风格和技能并列最弱；战略十测的草稿回答「是」的有 2 条', () => {
    const seven = draftWorkspace(getModel('seven')!);
    expect(seven.kind === 'score' && seven.scores).toEqual({ strategy: 4, structure: 4, systems: 3, style: 2, staff: 3, skills: 2, values: 3 });
    const tests = draftWorkspace(getModel('tests')!);
    expect(tests.kind === 'check' && Object.values(tests.checks).filter(Boolean).length).toBe(2);
  });
});

describe('模版库内容数据：工作模版', () => {
  it('8 个内置项目模板都有阶段和使用说明，与模板市场的目录一一对应', () => {
    expect(TEMPLATE_CATALOG).toHaveLength(8);
    expect(Object.keys(BUILTIN_WORK_META).sort()).toEqual(TEMPLATE_CATALOG.map(t => t.id).sort());
    for (const t of TEMPLATE_CATALOG) {
      const meta = BUILTIN_WORK_META[t.id];
      expect(STAGES.some(s => s.key === meta.stage), t.id).toBe(true);
      expect(meta.intro.trim()).not.toBe('');
      expect(meta.steps.length).toBeGreaterThanOrEqual(3);
      expect(meta.example.trim()).not.toBe('');
    }
    expect(BUILTIN_WORK_META['tpl-okr-quarterly'].stage).toBe('decide');
    expect(BUILTIN_WORK_META['tpl-manufacturing-qc'].stage).toBe('do');
  });

  it('「一、想清楚」这个阶段没有内置的工作模版', () => {
    const stages = TEMPLATE_CATALOG.map(t => BUILTIN_WORK_META[t.id].stage);
    expect(stages).not.toContain('frame');
  });

  it('团队自己的模板按类型归入阶段：目标在「定下来」，项目和任务在「做出来」，文档在「讲明白」', () => {
    expect(TEAM_TEMPLATE_DEFAULTS.goal.stage).toBe('decide');
    expect(TEAM_TEMPLATE_DEFAULTS.project.stage).toBe('do');
    expect(TEAM_TEMPLATE_DEFAULTS.task.stage).toBe('do');
    expect(TEAM_TEMPLATE_DEFAULTS.document.stage).toBe('tell');
  });
});

describe('模版库内容数据：与演示文件逐字核对', () => {
  // 演示文件在项目根目录；文件不存在时（例如以后被移走）跳过这一项
  const demoPath = path.resolve(__dirname, '../../TBH知识库模版子模块方案Demo.html');

  it.skipIf(!fs.existsSync(demoPath))('17 个模型的文字与演示完全一致', () => {
    const html = fs.readFileSync(demoPath, 'utf8');
    const start = html.indexOf('/* ===== 演示数据');
    const end = html.indexOf('/* ===== 演示状态 ===== */');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const sandbox: { demoModels?: Array<Record<string, unknown>> } = {};
    vm.createContext(sandbox);
    vm.runInContext(`${html.slice(start, end)}\n;this.demoModels = MODELS;`, sandbox);
    const demoModels = sandbox.demoModels ?? [];
    expect(demoModels).toHaveLength(17);
    for (const d of demoModels) {
      const m = getModel(String(d.id));
      expect(m, String(d.id)).toBeDefined();
      expect(m!.name).toBe(d.name);
      expect(m!.en).toBe(d.en);
      expect(m!.intro).toBe(d.intro);
      expect(m!.misuse).toBe(d.misuse);
      expect(m!.origin).toBe(d.origin);
      expect(m!.steps).toEqual(d.steps);
      expect(m!.caseStudy.title).toBe((d.case as { t: string }).t);
      expect(m!.caseStudy.story).toBe((d.case as { s: string }).s);
      expect(m!.templateNotes).toEqual(d.tplDesc);
      expect(m!.questions).toEqual(d.ask);
      expect(m!.source).toBe(d.src);
    }
  });
});
