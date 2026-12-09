/**
 * 内置项目模板与「一键部署」
 *
 * 模板市场（管理中心）和知识库的「模版」子模块共用这里的同一份模板目录和同一个部署函数，
 * 保证两边看到的内容、部署的结果一致。团队成员不进管理中心，也可以在模版库里使用这些模板。
 *
 * 另有团队自己保存的模板（state.templates）的「从模板创建」：
 * 取值的做法与目标页、项目页、任务页里现有的「从模板创建」相同，这里只集中成可以单独测试的函数。
 */
import type { RepeatCycle, SubTask, TaskPriority, Template } from '@/types';
import type { Action } from '@/store/types';

export type BuiltinTemplateCategory = 'business' | 'education' | 'personal' | 'startup';

export const BUILTIN_CATEGORY_LABELS: Record<BuiltinTemplateCategory, string> = {
  business: '企业管理',
  education: '教育学习',
  personal: '个人生活',
  startup: '创业创新',
};

export interface BuiltinProjectTemplate {
  id: BuiltinTemplateId;
  name: string;
  description: string;
  category: BuiltinTemplateCategory;
  industry?: string;
  author: string;
  rating: number;
  useCount: number;
  tags: string[];
  /** leaderId 可选：模板指定了负责人时沿用；没有指定时是执行部署的人 */
  goals: Array<{ title: string; keyResults: string[]; leaderId?: string }>;
  projects: Array<{ title: string; taskCount: number; leaderId?: string }>;
  preview: string;
}

export type BuiltinTemplateId = 'tpl-okr-quarterly' | 'tpl-product-launch' | 'tpl-team-onboarding' | 'tpl-course-project' | 'tpl-personal-growth' | 'tpl-startup-mvp' | 'tpl-manufacturing-qc' | 'tpl-finance-risk';

// ===== 模板目录（与模板市场原来的一组模板相同） =====

export const TEMPLATE_CATALOG: readonly BuiltinProjectTemplate[] = [
  {
    id: 'tpl-okr-quarterly',
    name: '季度OKR管理',
    description: '标准季度OKR管理模板，包含目标设定、KR追踪、周报汇总标准流程',
    category: 'business',
    industry: 'IT',
    author: 'TBH Team',
    rating: 4.7,
    useCount: 342,
    tags: ['OKR', '季度', '目标管理', '标准流程'],
    goals: [
      { title: 'Q3 产品增长目标', keyResults: ['月活用户增长30%', '付费转化率提升至5%', 'NPS评分达到45+'] },
      { title: 'Q3 技术架构升级', keyResults: ['核心接口P99<200ms', '系统可用性99.9%', '技术债减少50%'] },
    ],
    projects: [{ title: '增长实验', taskCount: 12 }, { title: '架构优化', taskCount: 8 }],
    preview: '季度OKR标准模板，3个目标×3个KR，配套周报和复盘流程',
  },
  {
    id: 'tpl-product-launch',
    name: '产品发布管理',
    description: '新产品发布全流程管理模板，从需求确认到上线监控',
    category: 'startup',
    industry: 'IT',
    author: 'TBH Team',
    rating: 4.5,
    useCount: 198,
    tags: ['产品发布', '项目管理', '上线', '新功能'],
    goals: [
      { title: 'V2.0 成功发布', keyResults: ['0个P0bug', '发布当天稳定性99.5%', '用户满意度4.0+'] },
    ],
    projects: [{ title: '需求确认', taskCount: 6 }, { title: '开发冲刺', taskCount: 15 }, { title: '测试验收', taskCount: 10 }, { title: '上线监控', taskCount: 4 }],
    preview: '产品发布全流程，4个项目阶段，35个标准任务，0个P0bug目标',
  },
  {
    id: 'tpl-team-onboarding',
    name: '新人入职引导',
    description: '新成员入职标准化模板，覆盖环境配置、培训、试用评估',
    category: 'business',
    industry: 'IT',
    author: 'TBH Team',
    rating: 4.3,
    useCount: 156,
    tags: ['入职', '培训', '新人', '标准化'],
    goals: [
      { title: '新人30天独立上手', keyResults: ['7天内完成环境配置', '14天内独立完成首个任务', '30天通过试用期评估'] },
    ],
    projects: [{ title: '第1周：环境与认知', taskCount: 8 }, { title: '第2周：实践任务', taskCount: 6 }, { title: '第3-4周：独立贡献', taskCount: 5 }],
    preview: '30天新人入职引导，3个项目阶段，19个标准任务',
  },
  {
    id: 'tpl-course-project',
    name: '课程项目管理',
    description: '教育场景项目管理模板，适用于课程作业、毕业设计、小组项目',
    category: 'education',
    industry: '教育',
    author: 'Community',
    rating: 4.0,
    useCount: 89,
    tags: ['教育', '课程', '毕业设计', '团队协作'],
    goals: [
      { title: '课程项目完成', keyResults: ['按时提交中期报告', '最终答辩评分≥85', '团队贡献度均衡'] },
    ],
    projects: [{ title: '选题与规划', taskCount: 4 }, { title: '开发与实现', taskCount: 10 }, { title: '文档与答辩', taskCount: 5 }],
    preview: '课程项目模板，3个阶段，19个任务，含中期检查和答辩准备',
  },
  {
    id: 'tpl-personal-growth',
    name: '个人成长计划',
    description: '个人技能提升和习惯养成模板，覆盖学习、健身、阅读等维度',
    category: 'personal',
    industry: '通用',
    author: 'Community',
    rating: 4.2,
    useCount: 215,
    tags: ['个人', '习惯', '成长', '学习'],
    goals: [
      { title: '年度技能提升', keyResults: ['掌握2项新技能', '获得1项认证', '完成3个实战项目'] },
      { title: '健康习惯养成', keyResults: ['每周运动3次', '每日睡眠7小时+', '体重维持目标范围'] },
    ],
    projects: [{ title: '技能学习', taskCount: 8 }, { title: '健康习惯', taskCount: 6 }],
    preview: '个人成长双维度模板：技能提升+健康习惯，14个跟踪任务',
  },
  {
    id: 'tpl-startup-mvp',
    name: 'MVP 快速验证',
    description: '初创产品MVP验证模板，快速验证想法、收集反馈、迭代决策',
    category: 'startup',
    industry: '初创',
    author: 'TBH Team',
    rating: 4.6,
    useCount: 127,
    tags: ['创业', 'MVP', '验证', '精益'],
    goals: [
      { title: 'MVP 验证通过', keyResults: ['2周内完成MVP', '获得50个种子用户', '核心假设验证率≥60%'] },
    ],
    projects: [{ title: '假设定义', taskCount: 3 }, { title: '最小开发', taskCount: 8 }, { title: '用户验证', taskCount: 5 }, { title: '复盘决策', taskCount: 3 }],
    preview: '精益创业MVP模板，4阶段19任务，核心假设→最小开发→用户验证→决策',
  },
  {
    id: 'tpl-manufacturing-qc',
    name: '制造业品质管理',
    description: '制造业品质管控全流程模板，覆盖来料检验、制程管控、出货检验和持续改善',
    category: 'business',
    industry: '制造',
    author: 'TBH Team',
    rating: 4.4,
    useCount: 88,
    tags: ['制造业', '品质管理', 'QC', '持续改善', '流程管控'],
    goals: [
      { title: '产品良率提升至98%', keyResults: ['来料合格率≥99%', '制程直通率≥97%', '客户投诉降低50%'] },
      { title: '质量体系有效运行', keyResults: ['ISO审核0个重大不符合', '8D报告按时关闭率100%', 'SPC关键工序全覆盖'] },
    ],
    projects: [{ title: '来料检验改善', taskCount: 6 }, { title: '制程管控优化', taskCount: 8 }, { title: '客诉根因分析', taskCount: 5 }],
    preview: '制造业品质管理模板，3个项目19个任务，覆盖IQC/IPQC/OQC全流程和8D闭环',
  },
  {
    id: 'tpl-finance-risk',
    name: '金融风控项目',
    description: '金融行业风控项目管理模板，覆盖风险评估、合规检查、审计追踪和监管报送',
    category: 'business',
    industry: '金融',
    author: 'TBH Team',
    rating: 4.5,
    useCount: 73,
    tags: ['金融', '风控', '合规', '审计', '监管'],
    goals: [
      { title: '年度风控体系达标', keyResults: ['风险评估覆盖率100%', '监管处罚事件0起', '合规培训完成率100%'] },
    ],
    projects: [{ title: '风险评估', taskCount: 7 }, { title: '合规检查', taskCount: 6 }, { title: '审计整改', taskCount: 5 }, { title: '监管报送', taskCount: 4 }],
    preview: '金融风控模板，4个项目22个任务，覆盖风险评估→合规检查→审计整改→监管报送全链路',
  },
];

export function getBuiltinTemplate(id: string): BuiltinProjectTemplate | undefined {
  return TEMPLATE_CATALOG.find(t => t.id === id);
}

/** 模板规划了多少个标准任务（只是规划；一键部署只生成目标和项目，不生成任务） */
export function plannedTaskCount(template: BuiltinProjectTemplate): number {
  return template.projects.reduce((sum, p) => sum + (Number(p.taskCount) || 0), 0);
}

export interface DeployResult {
  templateId: string;
  goals: number;
  projects: number;
}

/**
 * 一键部署：按模板在团队里创建目标和项目。
 * 做法与模板市场原来的「一键部署」相同；模板市场和模版库都调用这一个函数。
 *
 * 模板没有指定负责人的目标和项目，负责人是执行部署的人（operatorId）。
 * 个人聚焦下，员工和经理只能看到本人负责或参与的目标和项目；不写负责人的话，部署的人自己也看不到部署的结果。
 */
export function deployProjectTemplate(template: BuiltinProjectTemplate, dispatch: (action: Action) => void, operatorId: string): DeployResult {
  // 创建目标
  for (const goalDef of template.goals) {
    dispatch({
      type: 'ADD_GOAL',
      payload: {
        title: goalDef.title,
        description: `来自模板: ${template.name}`,
        status: 'todo',
        priority: 'medium',
        type: 'okr',
        keyResults: goalDef.keyResults.map((kr, i) => ({
          id: `kr-${Date.now()}-${i}`,
          title: kr,
          currentValue: 0,
          targetValue: 100,
          unit: '%',
          selected: true,
        })),
        selectedKRIds: [],
        tags: [],
        category: template.category || '',
        parentId: null,
        level: 0,
        appType: 'personal',
        startDate: new Date().toISOString().split('T')[0],
        endDate: new Date(Date.now() + 90 * 86400000).toISOString().split('T')[0],
        leaderId: goalDef.leaderId || operatorId,
        supporterIds: [],
        attachments: [],
        trackingRecords: [],
        repeatCycle: 'none',
        discussionThreadId: null,
        summary: '',
        teamId: '__default__',
      },
    });
  }

  // 创建项目
  for (const projDef of template.projects) {
    dispatch({
      type: 'ADD_PROJECT',
      payload: {
        title: projDef.title,
        description: `来自模板: ${template.name}`,
        status: 'todo',
        priority: 'medium',
        category: template.category || '',
        parentId: null,
        goalId: null,
        appType: 'personal',
        startDate: new Date().toISOString().split('T')[0],
        endDate: new Date(Date.now() + 90 * 86400000).toISOString().split('T')[0],
        leaderId: projDef.leaderId || operatorId,
        supporterIds: [],
        tags: [],
        attachments: [],
        trackingRecords: [],
        repeatCycle: 'none',
        discussionThreadId: null,
        summary: '',
        teamId: '__default__',
        taskCount: 0,
      },
    });
  }

  return { templateId: template.id, goals: template.goals.length, projects: template.projects.length };
}

/* ==================== 团队自己的模板 ==================== */

type GoalPayload = Extract<Action, { type: 'ADD_GOAL' }>['payload'];
type ProjectPayload = Extract<Action, { type: 'ADD_PROJECT' }>['payload'];
type TaskPayload = Extract<Action, { type: 'ADD_TASK' }>['payload'];

/**
 * 模板的 content 可能是一段 JSON（目标页、项目页、任务页的「从模板创建」都按 JSON 读取）。
 * 不是 JSON、或者不是对象时返回 null，由调用方改用模板自己的名称和说明。
 */
export function readTemplateContent(content: string | null | undefined): Record<string, unknown> | null {
  if (typeof content !== 'string' || !content.trim()) return null;
  try {
    const raw: unknown = JSON.parse(content);
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function stringsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/** 取给定的几个值之一；不是其中之一时用默认值 */
function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  const s = textOf(value);
  return (allowed as readonly string[]).includes(s) ? (s as T) : fallback;
}

const TASK_PRIORITIES: readonly TaskPriority[] = ['low', 'medium', 'high', 'urgent'];
const REPEAT_CYCLES: readonly RepeatCycle[] = ['none', 'daily', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'];

export interface GoalDraft { title: string; description: string }

/** 与目标页「从模板创建」相同：只带入名称和说明，其余由创建人填写 */
export function goalDraftFromTemplate(tpl: Pick<Template, 'title' | 'description' | 'content'>): GoalDraft {
  const data = readTemplateContent(tpl.content);
  return { title: textOf(data?.title) || tpl.title, description: textOf(data?.description) || tpl.description };
}

export interface ProjectDraft { title: string; description: string; tags: string[]; category: string; priority: TaskPriority }

/** 与项目页「从模板创建」相同：带入名称、说明、标签、分类和优先级 */
export function projectDraftFromTemplate(tpl: Pick<Template, 'title' | 'description' | 'content'>): ProjectDraft {
  const data = readTemplateContent(tpl.content);
  if (!data) return { title: tpl.title, description: tpl.description, tags: [], category: '', priority: 'medium' };
  return {
    title: textOf(data.title) || tpl.title,
    description: textOf(data.description) || tpl.description || '',
    tags: stringsOf(data.tags || []),
    category: textOf(data.category) || '',
    priority: oneOf(data.priority, TASK_PRIORITIES, 'medium'),
  };
}

const DAY_MS = 86400000;

/** 创建目标时写入的内容。默认值与在目标页新建目标（只填名称和说明）时相同 */
export function goalPayloadFromDraft(draft: GoalDraft, userId: string): GoalPayload {
  return {
    title: draft.title,
    description: draft.description,
    type: 'okr',
    status: 'in_progress',
    priority: 'medium',
    parentId: null,
    level: 0,
    startDate: new Date().toISOString().split('T')[0],
    endDate: new Date(Date.now() + 90 * DAY_MS).toISOString().split('T')[0],
    leaderId: userId,
    supporterIds: [],
    category: '',
    appType: 'personal',
    tags: [],
    selectedKRIds: [],
    attachments: [],
    trackingRecords: [],
    repeatCycle: 'none',
    discussionThreadId: null,
    summary: '',
    teamId: '__default__',
    keyResults: [],
  };
}

/** 创建项目时写入的内容。默认值与在项目页新建项目（只填名称和说明）时相同 */
export function projectPayloadFromDraft(draft: ProjectDraft, userId: string): ProjectPayload {
  return {
    title: draft.title,
    description: draft.description,
    goalId: null,
    parentId: null,
    status: 'todo',
    priority: draft.priority,
    startDate: new Date().toISOString().split('T')[0],
    endDate: new Date(Date.now() + 30 * DAY_MS).toISOString().split('T')[0],
    leaderId: userId,
    supporterIds: [],
    tags: draft.tags,
    category: draft.category,
    taskCount: 0,
    appType: 'personal',
    discussionThreadId: null,
    summary: '',
    teamId: '__default__',
    attachments: [],
    trackingRecords: [],
    repeatCycle: 'none',
  };
}

/**
 * 与任务页「使用模板创建」相同：按模板直接生成一项任务，不再经过确认。
 * 模板的 content 是 JSON 时带入其中的字段，否则只用模板自己的名称和说明。
 */
export function taskPayloadFromTemplate(tpl: Pick<Template, 'title' | 'description' | 'content'>, userId: string): TaskPayload {
  const data = readTemplateContent(tpl.content);
  const base: TaskPayload = {
    title: tpl.title,
    description: tpl.description,
    projectId: null,
    goalId: null,
    parentId: null,
    status: 'todo',
    priority: 'medium',
    leaderId: userId,
    supporterIds: [],
    tags: [],
    category: '',
    appType: 'personal',
    startDate: null,
    dueDate: null,
    reminderDate: null,
    completedAt: null,
    subtasks: [],
    attachments: [],
    trackingRecords: [],
    repeatCycle: 'none',
    blockedBy: [],
    sprintId: null,
    summary: '',
    teamId: '__default__',
    discussionThreadId: null,
  };
  if (!data) return base;
  return {
    ...base,
    title: textOf(data.title) || tpl.title,
    description: textOf(data.description) || '',
    projectId: textOf(data.projectId) || null,
    goalId: textOf(data.goalId) || null,
    priority: oneOf(data.priority, TASK_PRIORITIES, 'medium'),
    leaderId: textOf(data.leaderId) || userId,
    supporterIds: stringsOf(data.supporterIds || []),
    tags: stringsOf(data.tags || []),
    category: textOf(data.category) || '',
    startDate: textOf(data.startDate) || null,
    dueDate: textOf(data.dueDate) || null,
    reminderDate: textOf(data.reminderDate) || null,
    subtasks: Array.isArray(data.subtasks) ? (data.subtasks as SubTask[]) : [],
    repeatCycle: oneOf(data.repeatCycle, REPEAT_CYCLES, 'none'),
  };
}

const HTML_TAG_RE = /<[a-z][^>]*>/i;

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** 文档模板的内容放进笔记：本身是 HTML 就原样使用（笔记显示前会做安全过滤），否则按行转成段落 */
export function noteHtmlFromContent(content: string): string {
  const trimmed = (content || '').trim();
  if (!trimmed) return '';
  if (HTML_TAG_RE.test(trimmed)) return trimmed;
  return trimmed.split(/\r?\n/).map(line => (line.trim() ? `<p>${escapeHtml(line)}</p>` : '<p></p>')).join('');
}

/** 分支转成任务、笔记行动项转成任务这类「把一行文字变成任务」时写入的内容 */
export function taskPayloadFromText(title: string, description: string, userId: string, goalId: string | null, category: string): TaskPayload {
  return {
    title: title.slice(0, 120),
    description,
    projectId: null,
    goalId,
    parentId: null,
    status: 'todo',
    priority: 'medium',
    leaderId: userId,
    supporterIds: [],
    tags: [],
    category,
    appType: 'personal',
    startDate: null,
    dueDate: null,
    reminderDate: null,
    completedAt: null,
    subtasks: [],
    attachments: [],
    trackingRecords: [],
    repeatCycle: 'none',
    blockedBy: [],
    sprintId: null,
    summary: '',
    teamId: '__default__',
    discussionThreadId: null,
  };
}
