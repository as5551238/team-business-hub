/**
 * 多个助手协同的流程（纯逻辑，不依赖 React，不调用大模型）
 *
 * 流程演示：按固定规则展示多个助手怎样分工。主题是处理一封客户投诉邮件，每一步的产出都是写死的文字。
 *
 * 五个步骤：收集助手 → 分析助手 → 复核助手 → 你来决定 → 执行助手
 * - 前 3 步要按顺序「运行」，运行后显示这一步的产出。
 * - 第 4 步不是「运行」：必须由用户在三个原因里选一个并点「确认」，才能进入第 5 步。
 * - 第 5 步运行后显示将生成的 3 项任务；只有用户再点「为这个项目生成这 3 项任务」，界面才会创建任务，
 *   并且只生成一次（generateTasks 第二次调用不会再给出任务；hasGeneratedFlowTasks 用来认出数据里已经生成过的任务）。
 *
 * 这里的函数都不修改传入的状态：不能做的操作原样返回传入的对象，界面据此判断「什么都没有发生」。
 */
import type { Task } from '@/types';
import { taskPayloadBase, type AddTaskPayload } from './interactions';

/** 界面上必须注明的说明 */
export const FLOW_NOTE = '流程演示：按固定规则展示多个助手怎样分工，不调用大模型';
/** 演示的主题 */
export const FLOW_DEMO_TOPIC = '处理一封客户投诉邮件';
/** 生成的任务，描述以这几个字开头 */
export const FLOW_DEMO_MARK = '流程演示生成';

/** 分析助手列出的三个可能原因及各自的依据 */
export const FLOW_CAUSES: readonly { cause: string; basis: string }[] = [
  { cause: '出货抽检没有抽到有划伤的位置', basis: '抽检只查了 50 件，记录里没有划伤项。' },
  { cause: '夜班换模时产生了毛边或划伤', basis: '生产记录显示当天换模 2 次。' },
  { cause: '运输途中包装摩擦造成划伤', basis: '以往记录里没有类似投诉，说明常规生产流程稳定。' },
];

/** 复核助手认为依据不足的是第几个原因（从 0 开始数） */
export const FLOW_REVIEW_WEAK_INDEX = 2;

/** 执行助手将生成的 3 项任务 */
export const FLOW_TASK_TITLES: readonly string[] = [
  '回复客户投诉邮件：说明原因、致歉并给出处理时限',
  '核实投诉批次的出货检验记录，整理成一份说明',
  '把这次投诉的改进措施写进质量周报，并跟进到关闭',
];

export interface FlowStep {
  id: number;
  name: string;
  /** 这一步负责什么 */
  duty: string;
}

export const FLOW_STEPS: readonly FlowStep[] = [
  { id: 1, name: '收集助手', duty: '把和这件事有关的信息收集到一起' },
  { id: 2, name: '分析助手', duty: '列出可能的原因和各自的依据' },
  { id: 3, name: '复核助手', duty: '检查上面的结论有没有站不住的地方' },
  { id: 4, name: '你来决定', duty: '在三个原因里选一个并确认；这一步必须由人来做' },
  { id: 5, name: '执行助手', duty: '按你的决定列出要做的事，经你同意后创建任务' },
];

export interface AgentFlowState {
  /** 已经运行过的助手步骤（1、2、3、5） */
  ran: number[];
  /** 在第 4 步选定的原因序号（从 0 开始）；还没有选时为 null */
  choice: number | null;
  /** 第 4 步是否已经点过「确认」 */
  confirmed: boolean;
  /** 第 5 步是否已经生成过任务 */
  generated: boolean;
}

export function initialFlowState(): AgentFlowState {
  return { ran: [], choice: null, confirmed: false, generated: false };
}

const hasRun = (state: AgentFlowState, step: number): boolean => state.ran.includes(step);

/** 现在能不能运行这一步：前 3 步要按顺序来；第 5 步还必须先在第 4 步选定原因并确认。已经运行过的不能重复运行 */
export function canRunStep(state: AgentFlowState, step: number): boolean {
  if (state.generated || hasRun(state, step)) return false;
  switch (step) {
    case 1:
      return true;
    case 2:
      return hasRun(state, 1);
    case 3:
      return hasRun(state, 2);
    case 5:
      return hasRun(state, 3) && state.confirmed && state.choice !== null;
    default:
      // 第 4 步不是「运行」，由人来决定
      return false;
  }
}

/** 运行一步。顺序不对、或者第 4 步还没有确认时，原样返回传入的状态（什么都不做） */
export function runStep(state: AgentFlowState, step: number): AgentFlowState {
  if (!canRunStep(state, step)) return state;
  return { ...state, ran: [...state.ran, step] };
}

/** 第 4 步：选一个原因。分析结果出来之后才能选；确认之后不能再改 */
export function chooseCause(state: AgentFlowState, index: number): AgentFlowState {
  if (!hasRun(state, 3) || state.confirmed || state.generated) return state;
  if (!Number.isInteger(index) || index < 0 || index >= FLOW_CAUSES.length) return state;
  return { ...state, choice: index };
}

/** 第 4 步：确认选定的原因。没有选定原因时原样返回传入的状态 */
export function confirmChoice(state: AgentFlowState): AgentFlowState {
  if (!hasRun(state, 3) || state.choice === null || state.confirmed || state.generated) return state;
  return { ...state, confirmed: true };
}

// ── 每一步写死的产出 ──

const COLLECT_OUTPUT = [
  '已收集到 4 条与这封投诉邮件有关的信息：',
  '1. 客户邮件：10 月 18 日收到，反映批次 B-2410 的外壳件有划伤，共 37 件。',
  '2. 出货检验记录：该批抽检 50 件，记录里没有划伤项。',
  '3. 生产记录：该批在 10 月 14 日夜班生产，当天换模 2 次。',
  '4. 以往记录：该客户近半年没有类似的投诉。',
].join('\n');

const ANALYSIS_OUTPUT = [
  '问题陈述（初稿）：批次 B-2410 的外壳件在客户处发现划伤，共 37 件，客户要求说明原因和处理方案。',
  '',
  `可能的原因有 ${FLOW_CAUSES.length} 个：`,
  ...FLOW_CAUSES.flatMap((item, index) => [`原因 ${index + 1}：${item.cause}`, `  依据：${item.basis}`]),
].join('\n');

const REVIEW_OUTPUT = (() => {
  const strong = FLOW_CAUSES.map((_, index) => index + 1).filter(n => n !== FLOW_REVIEW_WEAK_INDEX + 1).map(n => `原因 ${n}`);
  return [
    '复核意见：',
    `- ${strong.join('、')} 的依据来自这次的检验记录和生产记录，可以进一步核实。`,
    `- 原因 ${FLOW_REVIEW_WEAK_INDEX + 1} 的依据不足：只用「近半年没有类似投诉」推断不出运输环节有问题，这批货的包装方式和运输记录也还没有核对。建议先补查这两项，再决定要不要采用。`,
    '复核只提出疑问，采不采用由你来决定。',
  ].join('\n');
})();

/** 某一步运行后显示的产出文字；这一步还没有运行时返回空字符串 */
export function stepOutput(state: AgentFlowState, step: number): string {
  if (!hasRun(state, step)) return '';
  if (step === 1) return COLLECT_OUTPUT;
  if (step === 2) return ANALYSIS_OUTPUT;
  if (step === 3) return REVIEW_OUTPUT;
  if (step === 5) {
    const cause = FLOW_CAUSES[state.choice ?? -1]?.cause ?? '';
    return [
      `将生成 ${FLOW_TASK_TITLES.length} 项任务（负责人：你，截止日期：今天，描述里注明「${FLOW_DEMO_MARK}」）：`,
      ...FLOW_TASK_TITLES.map((title, index) => `${index + 1}. ${title}`),
      '',
      `你选定的原因：${cause}`,
    ].join('\n');
  }
  return '';
}

// ── 生成任务 ──

/** 将要创建的 3 条任务：负责人是当前用户，开始日期和截止日期都是今天，描述里注明是流程演示生成的 */
export function flowTaskPayloads(input: { userId: string; today: string; teamId: string; cause: string }): AddTaskPayload[] {
  if (!input.userId) return [];
  return FLOW_TASK_TITLES.map(title => ({
    ...taskPayloadBase({ title, leaderId: input.userId, startDate: input.today, dueDate: input.today, teamId: input.teamId }),
    description: `${FLOW_DEMO_MARK}：${FLOW_DEMO_TOPIC} · 你选定的原因：${input.cause}`,
  }));
}

/**
 * 生成任务：只有第 5 步已经运行（用户看到了任务清单）、并且在第 4 步确认过原因，才会给出要创建的任务。
 * 只能生成一次——已经生成过时返回空数组，状态也不变。这里只算出要创建的任务，创建动作由界面调用现有的新增任务 action 完成。
 */
export function generateTasks(
  state: AgentFlowState,
  input: { userId: string; today: string; teamId: string },
): { state: AgentFlowState; payloads: AddTaskPayload[] } {
  if (state.generated || !hasRun(state, 5) || !state.confirmed || state.choice === null) return { state, payloads: [] };
  const cause = FLOW_CAUSES[state.choice]?.cause ?? '';
  return { state: { ...state, generated: true }, payloads: flowTaskPayloads({ ...input, cause }) };
}

/** 数据里是不是已经有这个流程生成的任务：我负责、没有删除、描述里注明了「流程演示生成」。用来保证换页面或重新打开后也不会重复生成 */
export function hasGeneratedFlowTasks(tasks: Task[] | null | undefined, userId: string): boolean {
  if (!userId || !Array.isArray(tasks)) return false;
  return tasks.some(task => !!task && !task.deletedAt && task.leaderId === userId
    && typeof task.description === 'string' && task.description.startsWith(FLOW_DEMO_MARK));
}
