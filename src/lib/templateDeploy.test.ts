import { describe, it, expect } from 'vitest';
import type { Template } from '@/types';
import type { Action } from '@/store/types';
import {
  TEMPLATE_CATALOG, deployProjectTemplate, getBuiltinTemplate, goalDraftFromTemplate, goalPayloadFromDraft, noteHtmlFromContent, plannedTaskCount,
  projectDraftFromTemplate, projectPayloadFromDraft, readTemplateContent, taskPayloadFromTemplate, taskPayloadFromText,
  type BuiltinProjectTemplate,
} from './templateDeploy';
import { toLocalDateISO } from '@/lib/localDate';

const DAY = 86400000;
// 期望值按本地日期算，与部署时写入的开始、结束日期口径一致
const isoDate = (ms: number) => toLocalDateISO(new Date(ms));

function record(): { actions: Action[]; dispatch: (a: Action) => void } {
  const actions: Action[] = [];
  return { actions, dispatch: a => actions.push(a) };
}

const team = (content: string, type: Template['type'] = 'goal'): Template => ({
  id: 't1', teamId: '__default__', title: '模板标题', description: '模板说明', type, content, createdBy: 'u1', updatedBy: 'u1', isPublic: true,
  category: '', createdAt: '', updatedAt: '',
});

describe('内置项目模板：目录', () => {
  it('与模板市场原来的 8 个模板相同，编号不重复', () => {
    expect(TEMPLATE_CATALOG.map(t => t.id)).toEqual([
      'tpl-okr-quarterly', 'tpl-product-launch', 'tpl-team-onboarding', 'tpl-course-project',
      'tpl-personal-growth', 'tpl-startup-mvp', 'tpl-manufacturing-qc', 'tpl-finance-risk',
    ]);
    expect(TEMPLATE_CATALOG.map(t => t.name)).toEqual([
      '季度OKR管理', '产品发布管理', '新人入职引导', '课程项目管理', '个人成长计划', 'MVP 快速验证', '制造业品质管理', '金融风控项目',
    ]);
    expect(getBuiltinTemplate('tpl-okr-quarterly')?.name).toBe('季度OKR管理');
    expect(getBuiltinTemplate('nope')).toBeUndefined();
  });

  it('规划的标准任务数量', () => {
    expect(plannedTaskCount(getBuiltinTemplate('tpl-okr-quarterly')!)).toBe(20);
    expect(plannedTaskCount(getBuiltinTemplate('tpl-finance-risk')!)).toBe(22);
  });
});

describe('一键部署：与模板市场原来的做法相同', () => {
  // 执行部署的人（模板市场和模版库都会把当前登录的人传给部署函数）
  const OPERATOR = 'li';

  it('按模板创建目标和项目，不创建任务', () => {
    const { actions, dispatch } = record();
    const result = deployProjectTemplate(getBuiltinTemplate('tpl-okr-quarterly')!, dispatch, OPERATOR);
    expect(result).toEqual({ templateId: 'tpl-okr-quarterly', goals: 2, projects: 2 });
    expect(actions.map(a => a.type)).toEqual(['ADD_GOAL', 'ADD_GOAL', 'ADD_PROJECT', 'ADD_PROJECT']);
  });

  it('目标的内容：名称和关键结果来自模板，其余是新建时的默认值', () => {
    const { actions, dispatch } = record();
    deployProjectTemplate(getBuiltinTemplate('tpl-okr-quarterly')!, dispatch, OPERATOR);
    const goal = actions[0];
    if (goal.type !== 'ADD_GOAL') throw new Error('第一条应该是创建目标');
    expect(goal.payload).toMatchObject({
      title: 'Q3 产品增长目标',
      description: '来自模板: 季度OKR管理',
      status: 'todo',
      priority: 'medium',
      type: 'okr',
      selectedKRIds: [],
      tags: [],
      category: 'business',
      parentId: null,
      level: 0,
      appType: 'personal',
      leaderId: OPERATOR,
      supporterIds: [],
      attachments: [],
      trackingRecords: [],
      repeatCycle: 'none',
      discussionThreadId: null,
      summary: '',
      teamId: '__default__',
    });
    expect(goal.payload.keyResults.map(k => k.title)).toEqual(['月活用户增长30%', '付费转化率提升至5%', 'NPS评分达到45+']);
    for (const kr of goal.payload.keyResults) {
      expect(kr).toMatchObject({ currentValue: 0, targetValue: 100, unit: '%', selected: true });
      expect(kr.id).toMatch(/^kr-\d+-\d+$/);
    }
    expect(new Set(goal.payload.keyResults.map(k => k.id)).size).toBe(3);
    expect(goal.payload.startDate).toBe(isoDate(Date.now()));
    expect(goal.payload.endDate).toBe(isoDate(Date.now() + 90 * DAY));
  });

  it('项目的内容：名称来自模板，不挂在目标下，任务数为 0', () => {
    const { actions, dispatch } = record();
    deployProjectTemplate(getBuiltinTemplate('tpl-finance-risk')!, dispatch, OPERATOR);
    const projects = actions.filter(a => a.type === 'ADD_PROJECT');
    expect(projects.map(a => (a.type === 'ADD_PROJECT' ? a.payload.title : ''))).toEqual(['风险评估', '合规检查', '审计整改', '监管报送']);
    expect(actions.filter(a => a.type === 'ADD_GOAL')).toHaveLength(1);
    if (projects[0].type !== 'ADD_PROJECT') throw new Error('应该是创建项目');
    expect(projects[0].payload).toMatchObject({
      description: '来自模板: 金融风控项目', status: 'todo', priority: 'medium', category: 'business', parentId: null, goalId: null,
      appType: 'personal', leaderId: OPERATOR, supporterIds: [], tags: [], attachments: [], trackingRecords: [], repeatCycle: 'none',
      discussionThreadId: null, summary: '', teamId: '__default__', taskCount: 0,
    });
    expect(projects[0].payload.endDate).toBe(isoDate(Date.now() + 90 * DAY));
  });

  it('8 个模板都能部署，生成的目标和项目数量与目录一致', () => {
    for (const t of TEMPLATE_CATALOG) {
      const { actions, dispatch } = record();
      const r = deployProjectTemplate(t, dispatch, OPERATOR);
      expect(r.goals).toBe(t.goals.length);
      expect(r.projects).toBe(t.projects.length);
      expect(actions.filter(a => a.type === 'ADD_GOAL')).toHaveLength(t.goals.length);
      expect(actions.filter(a => a.type === 'ADD_PROJECT')).toHaveLength(t.projects.length);
      expect(actions.some(a => a.type === 'ADD_TASK')).toBe(false);
    }
  });
});

/** 部署时生成的目标、项目 */
function createdItems(actions: Action[]): Array<{ leaderId: string }> {
  return actions
    .filter((a): a is Extract<Action, { type: 'ADD_GOAL' }> | Extract<Action, { type: 'ADD_PROJECT' }> => a.type === 'ADD_GOAL' || a.type === 'ADD_PROJECT')
    .map(a => ({ leaderId: a.payload.leaderId }));
}

describe('一键部署：负责人', () => {
  it('模板没有指定负责人时，生成的目标和项目的负责人是执行部署的人', () => {
    const { actions, dispatch } = record();
    deployProjectTemplate(getBuiltinTemplate('tpl-okr-quarterly')!, dispatch, 'li');
    expect(createdItems(actions).map(item => item.leaderId)).toEqual(['li', 'li', 'li', 'li']);
  });

  it('模板指定了负责人的，沿用模板指定的；没有指定的仍是执行部署的人', () => {
    const base = getBuiltinTemplate('tpl-okr-quarterly')!;
    const template: BuiltinProjectTemplate = {
      ...base,
      goals: base.goals.map((g, i) => ({ ...g, leaderId: i === 0 ? 'boss' : undefined })),
      projects: base.projects.map((p, i) => ({ ...p, leaderId: i === 0 ? 'boss' : undefined })),
    };
    const { actions, dispatch } = record();
    deployProjectTemplate(template, dispatch, 'li');
    expect(createdItems(actions).map(item => item.leaderId)).toEqual(['boss', 'li', 'boss', 'li']);
  });

  it('8 个内置模板都没有指定负责人：部署后每一条目标和项目的负责人都是执行部署的人', () => {
    for (const t of TEMPLATE_CATALOG) {
      const { actions, dispatch } = record();
      deployProjectTemplate(t, dispatch, 'li');
      const items = createdItems(actions);
      expect(items).toHaveLength(t.goals.length + t.projects.length);
      for (const item of items) expect(item.leaderId).toBe('li');
    }
  });
});

describe('团队模板：读取模板里的内容', () => {
  it('content 是 JSON 对象时读出来；不是 JSON、不是对象或为空时为 null', () => {
    expect(readTemplateContent('{"title":"甲"}')).toEqual({ title: '甲' });
    expect(readTemplateContent('[1]')).toBeNull();
    expect(readTemplateContent('一段文字')).toBeNull();
    expect(readTemplateContent('null')).toBeNull();
    expect(readTemplateContent('  ')).toBeNull();
    expect(readTemplateContent('')).toBeNull();
    expect(readTemplateContent(undefined)).toBeNull();
  });
});

describe('团队模板：从模板创建（与目标页、项目页、任务页的做法相同）', () => {
  it('目标模板：带入名称和说明；模板里没有的用模板自己的', () => {
    expect(goalDraftFromTemplate(team('{"title":"质量目标","description":"降低不良"}'))).toEqual({ title: '质量目标', description: '降低不良' });
    expect(goalDraftFromTemplate(team('{"title":"质量目标"}'))).toEqual({ title: '质量目标', description: '模板说明' });
    expect(goalDraftFromTemplate(team('普通文字'))).toEqual({ title: '模板标题', description: '模板说明' });
  });

  it('项目模板：带入名称、说明、标签、分类和优先级；取值不正确时用默认值', () => {
    expect(projectDraftFromTemplate(team('{"title":"审核项目","description":"年度审核","tags":["供应商"],"category":"质量","priority":"high"}', 'project'))).toEqual({
      title: '审核项目', description: '年度审核', tags: ['供应商'], category: '质量', priority: 'high',
    });
    expect(projectDraftFromTemplate(team('{"priority":"很急","tags":"不是数组"}', 'project'))).toEqual({
      title: '模板标题', description: '模板说明', tags: [], category: '', priority: 'medium',
    });
    expect(projectDraftFromTemplate(team('', 'project'))).toEqual({ title: '模板标题', description: '模板说明', tags: [], category: '', priority: 'medium' });
  });

  it('任务模板：直接生成一项任务，字段与任务页「使用模板创建」相同', () => {
    const json = JSON.stringify({ title: '填写 8D 报告', description: 'D1 到 D8', priority: 'urgent', leaderId: 'u9', projectId: 'p1', tags: ['质量'], dueDate: '2026-12-31', repeatCycle: 'weekly', subtasks: [{ id: 's1', title: '子任务' }] });
    const payload = taskPayloadFromTemplate(team(json, 'task'), 'u1');
    expect(payload).toMatchObject({
      title: '填写 8D 报告', description: 'D1 到 D8', priority: 'urgent', leaderId: 'u9', projectId: 'p1', goalId: null, tags: ['质量'],
      dueDate: '2026-12-31', repeatCycle: 'weekly', status: 'todo', appType: 'personal', teamId: '__default__', blockedBy: [],
    });
    expect(payload.subtasks).toHaveLength(1);
    // 取值不正确时用默认值；没有指定负责人时是当前使用者
    const odd = taskPayloadFromTemplate(team(JSON.stringify({ priority: '马上', repeatCycle: '有时', leaderId: '', subtasks: '不是数组' }), 'task'), 'u1');
    expect(odd).toMatchObject({ priority: 'medium', repeatCycle: 'none', leaderId: 'u1', subtasks: [] });
    // content 不是 JSON：用模板自己的名称和说明（与任务页相同）
    expect(taskPayloadFromTemplate(team('一段说明', 'task'), 'u1')).toMatchObject({
      title: '模板标题', description: '模板说明', projectId: null, priority: 'medium', leaderId: 'u1', tags: [], category: '', repeatCycle: 'none',
    });
  });

  it('创建的目标和项目：默认值与在目标页、项目页只填名称和说明时相同', () => {
    const goal = goalPayloadFromDraft({ title: '质量目标', description: '降低不良' }, 'u1');
    expect(goal).toMatchObject({
      title: '质量目标', description: '降低不良', type: 'okr', status: 'in_progress', priority: 'medium', parentId: null, level: 0,
      leaderId: 'u1', supporterIds: [], category: '', appType: 'personal', tags: [], keyResults: [], selectedKRIds: [], teamId: '__default__',
      attachments: [], trackingRecords: [], repeatCycle: 'none', discussionThreadId: null, summary: '',
    });
    expect(goal.startDate).toBe(isoDate(Date.now()));
    expect(goal.endDate).toBe(isoDate(Date.now() + 90 * DAY));

    const project = projectPayloadFromDraft({ title: '审核项目', description: '年度审核', tags: ['供应商'], category: '质量', priority: 'low' }, 'u1');
    expect(project).toMatchObject({
      title: '审核项目', description: '年度审核', goalId: null, parentId: null, status: 'todo', priority: 'low', leaderId: 'u1', tags: ['供应商'],
      category: '质量', taskCount: 0, appType: 'personal', teamId: '__default__', attachments: [], trackingRecords: [], repeatCycle: 'none',
      discussionThreadId: null, summary: '',
    });
    expect(project.endDate).toBe(isoDate(Date.now() + 30 * DAY));
  });
});

describe('文档模板与分支转任务', () => {
  it('文档模板的内容放进笔记：是 HTML 就原样使用，普通文字按行转成段落并转义特殊字符', () => {
    expect(noteHtmlFromContent('<h2>议题</h2><p>1. ____</p>')).toBe('<h2>议题</h2><p>1. ____</p>');
    expect(noteHtmlFromContent('会议纪要\n议题：<质量> & 进度\n\n结论：通过')).toBe('<p>会议纪要</p><p>议题：&lt;质量&gt; &amp; 进度</p><p></p><p>结论：通过</p>');
    expect(noteHtmlFromContent('   ')).toBe('');
  });

  it('把一行文字转成任务：标题不超过 120 个字，可以关联目标', () => {
    const payload = taskPayloadFromText(`  ${'很长的分支名称'.repeat(30)}  `, '来源：模版库', 'u1', 'g_1', '分析行动项');
    expect(payload.title).toHaveLength(120);
    expect(payload).toMatchObject({ description: '来源：模版库', leaderId: 'u1', goalId: 'g_1', projectId: null, category: '分析行动项', status: 'todo', priority: 'medium', teamId: '__default__' });
    expect(taskPayloadFromText('分支', '来源', 'u1', null, '分析行动项').goalId).toBeNull();
  });
});
