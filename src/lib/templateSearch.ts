/**
 * 模版库 · 查找（纯函数，不依赖界面）
 *
 * 把分析模型和工作模版放在一起，按阶段、按问题、按类型、按领域和关键词查找。
 * 规则与演示相同：
 * - 选了「按问题找」: 只显示这个问题对应的模型，不看阶段。
 * - 选了阶段: 分析模型和工作模版都只留下这个阶段的。
 * - 类型和领域进一步筛选。分析模型不分领域，所以选了领域就不显示分析模型。
 * - 关键词: 名称或内容里包含每一个词的才留下。
 */
import type { Template } from '@/types';
import { isFeatureOn } from '@/lib/assistant/core';
import { readBundle } from '@/lib/bundleTemplate';
import {
  BUILTIN_WORK_META, MODELS, QUESTIONS, TEAM_TEMPLATE_DEFAULTS,
  type AnalysisModel, type BuiltinWorkMeta, type CategoryKey, type QuestionId, type StageKey,
} from './templateLibrary';
import { BUILTIN_CATEGORY_LABELS, type BuiltinProjectTemplate } from './templateDeploy';

export type TypeFilter = 'all' | 'model' | 'work';

export interface LibraryFilters {
  stage: StageKey | 'all';
  type: TypeFilter;
  category: CategoryKey;
  questionId: QuestionId | null;
  /** 点「搜索」或按回车后才会用到，输入过程中不参与查找 */
  keyword: string;
}

export const DEFAULT_FILTERS: LibraryFilters = { stage: 'all', type: 'all', category: 'all', questionId: null, keyword: '' };

/** 某一项是在哪个字段里命中的（用在卡片的提示上） */
export type MatchField = '名称' | '英文' | '简介' | '来源' | '案例' | '使用说明' | '模版结构' | '问题' | '标签' | '目标与项目';

interface WorkBase {
  id: string;
  name: string;
  stage: StageKey;
  intro: string;
  steps: readonly string[];
  example: string;
}

export type WorkItem = WorkBase & (
  | { kind: 'builtin'; category: Exclude<CategoryKey, 'all' | 'team'>; template: BuiltinProjectTemplate }
  | { kind: 'team'; category: 'team'; template: Template; bundle?: boolean }
);

const BUILTIN_FALLBACK_META: BuiltinWorkMeta = {
  stage: 'do',
  intro: '',
  steps: ['查看模板内容', '一键部署', '部署后到目标页和项目页完善'],
  example: '',
};

/** 工作模版的清单：模板市场的内置模板 + 团队自己保存的模板 */
export function buildWorkItems(builtin: ReadonlyArray<BuiltinProjectTemplate>, teamTemplates: ReadonlyArray<Template> | null | undefined): WorkItem[] {
  const items: WorkItem[] = builtin.map(t => {
    const meta = BUILTIN_WORK_META[t.id] ?? BUILTIN_FALLBACK_META;
    return {
      id: t.id, name: t.name, kind: 'builtin', category: t.category, template: t,
      stage: meta.stage, intro: meta.intro || t.description, steps: meta.steps, example: meta.example,
    };
  });
  for (const tpl of teamTemplates ?? []) {
    if (!tpl || typeof tpl.id !== 'string' || typeof tpl.title !== 'string') continue;
    // 整组模板：开关关闭时在知识库的模版页里不显示（与现在完全一致）
    const bundle = readBundle(tpl.content) !== null;
    if (bundle && !isFeatureOn('itemTpl')) continue;
    const defaults = TEAM_TEMPLATE_DEFAULTS[tpl.type];
    if (!defaults) continue; // 只收录目标、项目、任务、文档四类模板
    items.push({
      id: `team:${tpl.id}`, name: tpl.title.trim() || '未命名模板', kind: 'team', category: 'team', template: tpl, bundle,
      stage: defaults.stage, intro: (tpl.description || '').trim() || defaults.intro, steps: defaults.steps, example: defaults.example,
    });
  }
  return items;
}

/* ==================== 关键词 ==================== */

function tokensOf(keyword: string): string[] {
  return keyword.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function firstMatch(tokens: string[], fields: Array<[MatchField, string]>): MatchField | null {
  for (const [label, text] of fields) {
    const lower = text.toLowerCase();
    if (tokens.every(t => lower.includes(t))) return label;
  }
  return null;
}

function questionTextsOf(model: AnalysisModel): string {
  return QUESTIONS.filter(q => model.questions.includes(q.id)).map(q => q.question).join(' ');
}

function modelMatch(model: AnalysisModel, tokens: string[]): MatchField | null {
  if (tokens.length === 0) return null;
  return firstMatch(tokens, [
    ['名称', model.name],
    ['英文', model.en],
    ['简介', model.intro],
    ['来源', model.origin],
    ['案例', `${model.caseStudy.title} ${model.caseStudy.story}`],
    ['使用说明', model.steps.map(s => s.join(' ')).join(' ')],
    ['模版结构', model.templateNotes.join(' ')],
    ['问题', questionTextsOf(model)],
  ]);
}

function workMatch(item: WorkItem, tokens: string[]): MatchField | null {
  if (tokens.length === 0) return null;
  const fields: Array<[MatchField, string]> = [
    ['名称', item.name],
    ['简介', item.intro],
    ['使用说明', item.steps.join(' ')],
    ['案例', item.example],
  ];
  if (item.kind === 'builtin') {
    const t = item.template;
    fields.push(
      ['标签', t.tags.join(' ')],
      ['目标与项目', [...t.goals.map(g => `${g.title} ${g.keyResults.join(' ')}`), ...t.projects.map(p => p.title), t.description, t.preview].join(' ')],
    );
  } else {
    // 整组模板按它包含的事项名称搜索；内容可能是对象（有些环境读回来已经是对象），要先转成文字
    const bundle = item.kind === 'team' ? readBundle(item.template.content) : null;
    fields.push(['目标与项目', bundle ? bundle.items.map(i => i.title).join(' ') : typeof item.template.content === 'string' ? item.template.content : JSON.stringify(item.template.content)]);
  }
  return firstMatch(tokens, fields);
}

/* ==================== 查找 ==================== */

export interface LibraryResult {
  models: AnalysisModel[];
  works: WorkItem[];
  /** 是否显示「分析模型」这一组 */
  showModels: boolean;
  /** 是否显示「工作模版」这一组 */
  showWorks: boolean;
  /** 「工作模版」为空时，是因为没有满足哪个条件 */
  workEmpty: 'stage' | 'category' | 'keyword' | null;
  /** 「分析模型」为空时，是否因为关键词没有命中 */
  modelEmptyByKeyword: boolean;
  /** 关键词在哪个字段命中（没有用关键词查找时为空） */
  matchFields: ReadonlyMap<string, MatchField>;
  /** 当前是否有任何条件在起作用 */
  filtered: boolean;
}

export function filterLibrary(filters: LibraryFilters, works: ReadonlyArray<WorkItem>): LibraryResult {
  const tokens = tokensOf(filters.keyword);
  let models: AnalysisModel[] = [...MODELS];
  let worksLeft: WorkItem[] = [...works];

  const byQuestion = filters.questionId !== null;
  if (byQuestion) {
    const question = QUESTIONS.find(q => q.id === filters.questionId);
    models = models.filter(m => question?.modelIds.includes(m.id));
    worksLeft = []; // 「按问题找」只对应分析模型
  } else if (filters.stage !== 'all') {
    models = models.filter(m => m.stage === filters.stage);
    worksLeft = worksLeft.filter(w => w.stage === filters.stage);
  }

  if (filters.type === 'model') worksLeft = [];
  if (filters.type === 'work') models = [];

  if (filters.category === 'team') worksLeft = worksLeft.filter(w => w.kind === 'team');
  else if (filters.category !== 'all') worksLeft = worksLeft.filter(w => w.kind === 'builtin' && w.category === filters.category);
  // 分析模型不分领域
  if (filters.category !== 'all') models = [];

  const matchFields = new Map<string, MatchField>();
  if (tokens.length > 0) {
    models = models.filter(m => {
      const hit = modelMatch(m, tokens);
      if (hit) matchFields.set(m.id, hit);
      return hit !== null;
    });
    worksLeft = worksLeft.filter(w => {
      const hit = workMatch(w, tokens);
      if (hit) matchFields.set(w.id, hit);
      return hit !== null;
    });
  }

  const showWorks = filters.type !== 'model' && !byQuestion;
  const showModels = filters.type !== 'work' && filters.category === 'all';

  let workEmpty: LibraryResult['workEmpty'] = null;
  if (worksLeft.length === 0) {
    if (tokens.length > 0) workEmpty = 'keyword';
    else if (filters.category !== 'all') workEmpty = 'category';
    else if (filters.stage !== 'all') workEmpty = 'stage';
  }

  return {
    models, works: worksLeft, showWorks, showModels, workEmpty,
    modelEmptyByKeyword: models.length === 0 && tokens.length > 0 && showModels,
    matchFields,
    filtered: byQuestion || filters.stage !== 'all' || filters.type !== 'all' || filters.category !== 'all' || tokens.length > 0,
  };
}

/** 「工作模版」为空时的说明 */
export function workEmptyMessage(workEmpty: LibraryResult['workEmpty'], filters: LibraryFilters): string {
  switch (workEmpty) {
    case 'stage': return '这个阶段还没有工作模版。可以由团队创建后出现在这里。';
    case 'category':
      return filters.category === 'team'
        ? '团队还没有保存模板。管理员可以在「管理中心 › 工具箱」里新建模板，保存后会出现在这里。'
        : '这个领域下还没有工作模版。';
    case 'keyword': return '没有找到名称或内容包含这些关键词的工作模版。';
    default: return '';
  }
}

/** 每个阶段里有哪些工作模版（「全部」入口的说明用） */
export function workCountByStage(works: ReadonlyArray<WorkItem>): Record<StageKey, number> {
  const counts: Record<StageKey, number> = { frame: 0, decide: 0, do: 0, tell: 0, review: 0 };
  for (const w of works) counts[w.stage] = (counts[w.stage] ?? 0) + 1;
  return counts;
}

/** 模板所在领域的中文名称 */
export function workCategoryLabel(item: WorkItem): string {
  return item.kind === 'team' ? '我的自定义模板' : BUILTIN_CATEGORY_LABELS[item.category];
}
