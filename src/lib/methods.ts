/**
 * 方法库（纯数据）：让团队用标准方法做项目——思考、做事、跟踪、闭环
 *
 * - METHODS：可以直接应用到项目的方法，带完整步骤和闭环条件
 * - TOOLS：方法库目录，按四个环节陈列，用来展示团队手头有哪些方法
 *
 * 本模块只有数据和纯函数，不读写存储，方便单独测试。
 */

/** 四个环节 */
export type MethodStage = '思考' | '做事' | '跟踪' | '闭环';

/** 四个环节的展示顺序 */
export const METHOD_STAGES: readonly MethodStage[] = ['思考', '做事', '跟踪', '闭环'];

export interface MethodStep {
  /** 步骤代号，例如 D1、P */
  code: string;
  title: string;
  /** 完成条件：做到什么程度算完成这一步 */
  criteria: string;
}

/** 某个项目的方法进度。done 与方法的 steps 一一对应 */
export interface MethodState {
  done: boolean[];
  /** 经验是否已沉淀到知识库 */
  shared: boolean;
}

export interface ClosureCondition {
  label: string;
  met: boolean;
}

/**
 * 闭环条件
 * - allSteps：所有步骤已完成
 * - custom：逐条判断。一条规则可以要求「某一步已完成」（按步骤代号），也可以要求「经验已沉淀」
 */
export type MethodClosure =
  | { type: 'allSteps' }
  | { type: 'custom'; rules: ClosureRule[] };

export interface ClosureRule {
  label: string;
  /** 要求已完成的步骤代号 */
  stepCode?: string;
  /** 要求经验已沉淀（state.shared 为 true） */
  shared?: boolean;
}

export interface Method {
  id: string;
  name: string;
  stage: MethodStage;
  /** 适用场景 */
  when: string;
  /** 大约需要的时间 */
  about: string;
  /** 用完得到什么 */
  output: string;
  steps: MethodStep[];
  closure: MethodClosure;
}

/** 方法库目录里的一项 */
export interface ToolEntry {
  id: string;
  name: string;
  stage: MethodStage;
  /** 适用场景 */
  when: string;
  /** 约需时间 */
  about: string;
  /** 产出 */
  output: string;
  /** 对应的可以直接应用到项目的方法；只用来展示的工具没有这一项 */
  methodId?: string;
}

/** 8D 问题解决的 id：只有它有「根因分析」这一步，需要复核助手和横向展开 */
export const METHOD_8D_ID = '8d';

/** 8D 里「根因分析」这一步的代号：完成后由复核助手提示再追问一层 */
export const METHOD_8D_ROOT_CAUSE_CODE = 'D4';

const METHOD_8D: Method = {
  id: METHOD_8D_ID,
  name: '8D 问题解决',
  stage: '做事',
  when: '出现了需要彻底解决的质量问题或客户投诉，原因还不清楚',
  about: '1–4 周（视问题复杂度）',
  output: '根因明确、对策经过验证的 8D 报告，以及防止再发生的预防措施',
  steps: [
    { code: 'D1', title: '成立团队', criteria: '已确定组长和成员，包含熟悉问题发生环节的人，每个人的分工已经明确' },
    { code: 'D2', title: '描述问题', criteria: '用数据说清问题是什么、在哪里、什么时候发生、涉及多少，团队对问题的描述达成一致' },
    { code: 'D3', title: '临时遏制', criteria: '已采取临时措施保护客户或下游工序，并验证措施有效；明确了隔离、筛选的范围和起止时间' },
    { code: 'D4', title: '根因分析', criteria: '找到根本原因（为什么发生）和流出原因（为什么没有被发现），每个原因都有数据或验证结果支持' },
    { code: 'D5', title: '选择永久对策', criteria: '针对根本原因选定了永久对策，并评估过效果、风险和成本，相关负责人已确认' },
    { code: 'D6', title: '实施并确认', criteria: '永久对策已经实施，并用数据确认问题不再发生或不良程度降到了目标以内' },
    { code: 'D7', title: '预防再发生', criteria: '相关的流程、作业标准或检查表已经更新，类似的产品或工序也做过排查' },
    { code: 'D8', title: '总结与认可', criteria: '已形成总结记录（问题、原因、对策、经验），并对团队的贡献给予了认可' },
  ],
  closure: {
    type: 'custom',
    rules: [
      { label: 'D6 已完成', stepCode: 'D6' },
      { label: 'D7 已完成', stepCode: 'D7' },
      { label: '经验已沉淀', shared: true },
    ],
  },
};

const METHOD_PDCA: Method = {
  id: 'pdca',
  name: 'PDCA 改善',
  stage: '做事',
  when: '想持续改进一项指标或一个流程，需要小步尝试并用数据验证效果',
  about: '每轮 2–4 周',
  output: '一轮完整的改进记录（计划、执行、检查、处理），以及下一轮的改进方向',
  steps: [
    { code: 'P', title: '计划', criteria: '明确了要改进的目标和衡量指标，分析了现状和原因，并制定了行动计划（做什么、谁来做、何时完成）' },
    { code: 'D', title: '执行', criteria: '按计划完成了行动，并如实记录了实际做法和过程中出现的偏差' },
    { code: 'C', title: '检查', criteria: '用数据对比了改进前后的指标，确认行动是否有效，并分析了原因' },
    { code: 'A', title: '处理', criteria: '有效的做法已经固化为标准或写入流程，未解决的问题已经列入下一轮计划' },
  ],
  closure: { type: 'allSteps' },
};

const METHOD_DACI: Method = {
  id: 'daci',
  name: '决策记录 DACI',
  stage: '做事',
  when: '团队要做一项重要决定，需要事先说清楚谁来推进、谁来拍板、意见由谁提供',
  about: '1 周内，讨论 1–3 次',
  output: '一份可以追溯的决策记录：决定了什么、为什么、谁参与、何时复核',
  steps: [
    { code: '1', title: '明确要决定的事', criteria: '用一句话写清要决定什么、为什么现在决定、最晚什么时候决定' },
    { code: '2', title: '指定四种角色', criteria: '已确定推进者、拍板者、贡献者和知情者，并通知到每个人' },
    { code: '3', title: '列出备选方案', criteria: '至少列出两个备选方案，并比较了各自的收益、风险和所需资源' },
    { code: '4', title: '做出决定并记录', criteria: '拍板者已经做出选择，决定的内容、理由和复核时间已经记录并告知相关人员' },
  ],
  closure: { type: 'allSteps' },
};

const METHOD_RETRO: Method = {
  id: 'retro',
  name: '周复盘',
  stage: '闭环',
  when: '一周或一个阶段结束时，总结哪些做得好、哪些要改进，形成下一步的行动',
  about: '30–60 分钟',
  output: '一份复盘记录：目标达成情况、原因分析、可以执行的经验和下一步行动',
  steps: [
    { code: '1', title: '回顾目标', criteria: '写清这一周（或这个阶段）原本要达成的目标和衡量标准' },
    { code: '2', title: '评估结果', criteria: '逐项对比目标与实际结果，标出已达成、未达成和超出预期的部分' },
    { code: '3', title: '分析原因', criteria: '对未达成和超出预期的部分找出具体原因：做对了什么、哪里出了问题、哪个环节可以改进' },
    { code: '4', title: '总结经验', criteria: '形成了可以执行的做法或教训，并列出下一步要继续、停止和开始做的事' },
  ],
  closure: { type: 'allSteps' },
};

/** 可以直接应用到项目的方法 */
export const METHODS: Method[] = [METHOD_8D, METHOD_PDCA, METHOD_DACI, METHOD_RETRO];

/** 目录里「可以直接应用到项目」的条目：适用场景、时间、产出与方法定义共用一份数据，避免两处各写一份后对不上 */
function fromMethod(method: Method, name: string = method.name): ToolEntry {
  return { id: `tool-${method.id}`, name, stage: method.stage, when: method.when, about: method.about, output: method.output, methodId: method.id };
}

/** 方法库目录：按 思考 → 做事 → 跟踪 → 闭环 排列 */
export const TOOLS: ToolEntry[] = [
  { id: 'direction', name: '方向思考引导', stage: '思考', when: '项目立项前方向还不清楚，需要先想明白为什么做、做成什么样', about: '1–2 小时', output: '达成共识的项目方向：目的、范围、成功标准和不做的事' },
  { id: '5why', name: '5Why 根因分析', stage: '思考', when: '问题的原因不明显，需要沿着因果关系一路追问到根本原因', about: '约 30 分钟', output: '一条经过验证的原因链条和根本原因' },
  { id: 'fishbone', name: '鱼骨图', stage: '思考', when: '问题可能同时受多个方面影响，需要系统地梳理人、机、料、法、环、测等因素', about: '约 1 小时', output: '一张按类别整理的原因清单，并标出最可能的原因' },
  fromMethod(METHOD_8D),
  fromMethod(METHOD_PDCA),
  fromMethod(METHOD_DACI),
  { id: 'charter', name: '项目立项海报', stage: '做事', when: '项目启动时需要让相关人员快速了解项目目标、范围、分工和里程碑', about: '约 1 小时', output: '一页纸的项目立项海报，可以直接用于启动会' },
  { id: 'spc', name: 'SPC 控制图', stage: '跟踪', when: '需要监控关键过程或指标是否稳定，及早发现异常波动', about: '建立约 1–2 小时，之后持续维护', output: '一张控制图和判异规则，出现异常时能够及时提醒' },
  { id: 'weekly', name: '周报与里程碑', stage: '跟踪', when: '项目周期较长，需要定期向团队和相关方同步进展、风险和下一步安排', about: '每周约 30 分钟', output: '按周更新的进展、风险和里程碑状态' },
  fromMethod(METHOD_RETRO, '复盘回顾'),
  { id: 'prevent', name: '预防与标准化', stage: '闭环', when: '问题解决之后，需要把有效的做法固定下来，避免同样的问题再次发生', about: '1–2 小时', output: '更新后的流程、作业标准或检查清单，以及相应的培训记录' },
  { id: 'okr', name: 'OKR 收尾评分', stage: '闭环', when: '目标周期结束时，需要客观评价目标的达成情况并提炼经验', about: '约 1 小时', output: '每个关键结果的评分与说明，以及可以延续到下一周期的经验' },
];

/** 按 id 取方法；没有这个方法时返回 undefined */
export function getMethod(id: string | null | undefined): Method | undefined {
  return typeof id === 'string' ? METHODS.find(m => m.id === id) : undefined;
}

/** 这个方法是否要求「把经验沉淀下来」才算闭环 */
export function needsShare(method: Method | undefined): boolean {
  return !!method && method.closure.type === 'custom' && method.closure.rules.some(rule => rule.shared === true);
}

/** 是不是 8D 问题解决 */
export function isEightD(method: Method | undefined): boolean {
  return method?.id === METHOD_8D_ID;
}

/**
 * 某个代号的步骤是否已完成。
 * 方法里没有这一步，或者进度数据有问题时，按未完成处理，不会报错。
 */
export function isStepDone(method: Method | undefined, state: MethodState | null | undefined, code: string): boolean {
  const index = method?.steps?.findIndex(step => step.code === code) ?? -1;
  return index >= 0 && Array.isArray(state?.done) && state.done[index] === true;
}

/**
 * 按顺序列出闭环条件，以及每一条当前是否满足。
 * 进度数据不完整或有问题时一律按「未满足」处理，不会报错。
 */
export function closureConditions(method: Method, state: MethodState): ClosureCondition[] {
  const steps = Array.isArray(method?.steps) ? method.steps : [];
  const done = Array.isArray(state?.done) ? state.done : [];
  const shared = state?.shared === true;
  const isDone = (index: number) => index >= 0 && done[index] === true;

  if (!method || method.closure?.type !== 'custom') {
    return [{ label: '所有步骤已完成', met: steps.length > 0 && steps.every((_, index) => isDone(index)) }];
  }
  return method.closure.rules.map(rule => ({
    label: rule.label,
    met: (rule.stepCode === undefined || isDone(steps.findIndex(step => step.code === rule.stepCode)))
      && (rule.shared === undefined || shared),
  }));
}

/** 闭环条件是否全部满足 */
export function isClosed(method: Method, state: MethodState): boolean {
  return closureConditions(method, state).every(condition => condition.met);
}
