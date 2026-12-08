import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createElement } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { Member, Task } from '@/types';
import { dayKey } from './interactions';
import {
  FLOW_CAUSES, FLOW_DEMO_MARK, FLOW_DEMO_TOPIC, FLOW_NOTE, FLOW_REVIEW_WEAK_INDEX, FLOW_STEPS, FLOW_TASK_TITLES,
  canRunStep, chooseCause, confirmChoice, flowTaskPayloads, generateTasks, hasGeneratedFlowTasks, initialFlowState, runStep, stepOutput,
  type AgentFlowState,
} from './agentFlow';
import { loadPartnerLog } from './suggestions';
import AgentFlow from '@/components/partner/AgentFlow';

// ── 测试数据 ──

const INPUT = { userId: 'u1', today: '2026-12-09', teamId: 'team-1' };

const task = (overrides: Partial<Task> = {}): Task => ({
  id: 't1', title: '普通任务', description: '', projectId: null, goalId: null, parentId: null,
  status: 'todo', priority: 'medium', leaderId: 'u1', supporterIds: [], tags: [], category: '',
  appType: 'personal', startDate: null, dueDate: null, reminderDate: null, completedAt: null,
  subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], sprintId: null,
  teamId: '__default__', discussionThreadId: null, summary: '',
  createdAt: '2026-12-01T01:00:00.000Z', updatedAt: '2026-12-01T01:00:00.000Z',
  ...overrides,
});

const ME: Member = {
  id: 'u1', name: '张三', nickname: '', wechatId: '', phone: '', email: '', role: 'admin',
  department: '', avatar: '', status: 'active', joinDate: '2026-01-01', permissions: [], teamId: '__default__',
};

/** 前 3 步都运行完 */
const reviewed = (): AgentFlowState => runStep(runStep(runStep(initialFlowState(), 1), 2), 3);
/** 前 3 步运行完，并选定了第 2 个原因、点过确认 */
const confirmed = (): AgentFlowState => confirmChoice(chooseCause(reviewed(), 1));
/** 走到第 5 步运行完、但还没有生成任务 */
const readyToGenerate = (): AgentFlowState => runStep(confirmed(), 5);

// ── 纯逻辑 ──

describe('流程演示：五个步骤', () => {
  it('五个步骤依次是收集助手、分析助手、复核助手、你来决定、执行助手；界面注明不调用大模型', () => {
    expect(FLOW_STEPS.map(step => step.name)).toEqual(['收集助手', '分析助手', '复核助手', '你来决定', '执行助手']);
    expect(FLOW_NOTE).toBe('流程演示：按固定规则展示多个助手怎样分工，不调用大模型');
    expect(FLOW_DEMO_TOPIC).toBe('处理一封客户投诉邮件');
    expect(FLOW_TASK_TITLES).toHaveLength(3);
    expect(FLOW_CAUSES).toHaveLength(3);
    expect(initialFlowState()).toEqual({ ran: [], choice: null, confirmed: false, generated: false });
  });

  it('一开始只能运行第 1 步；不按顺序运行不会改变任何状态；运行过的不能重复运行', () => {
    const start = initialFlowState();
    expect(canRunStep(start, 1)).toBe(true);
    for (const step of [2, 3, 4, 5]) {
      expect(canRunStep(start, step)).toBe(false);
      // 不能运行时原样返回传入的状态（什么都不做）
      expect(runStep(start, step)).toBe(start);
    }
    const afterCollect = runStep(start, 1);
    expect(afterCollect).toEqual({ ran: [1], choice: null, confirmed: false, generated: false });
    expect(start.ran).toEqual([]);
    expect(runStep(afterCollect, 1)).toBe(afterCollect);
    expect(runStep(afterCollect, 3)).toBe(afterCollect);
    expect(canRunStep(runStep(afterCollect, 2), 3)).toBe(true);
  });

  it('前 3 步运行后显示各自写死的产出：收集相关信息、三个可能原因及依据、复核指出其中一条依据不足', () => {
    const flow = reviewed();
    expect(stepOutput(initialFlowState(), 1)).toBe('');
    // 收集助手
    expect(stepOutput(flow, 1)).toContain('已收集到 4 条与这封投诉邮件有关的信息');
    // 分析助手：三个原因及依据
    const analysis = stepOutput(flow, 2);
    expect(analysis).toContain('可能的原因有 3 个');
    FLOW_CAUSES.forEach((item, index) => {
      expect(analysis).toContain(`原因 ${index + 1}：${item.cause}`);
      expect(analysis).toContain(`依据：${item.basis}`);
    });
    // 复核助手：指出第 3 条依据不足
    expect(FLOW_REVIEW_WEAK_INDEX).toBe(2);
    expect(stepOutput(flow, 3)).toContain(`原因 ${FLOW_REVIEW_WEAK_INDEX + 1} 的依据不足`);
    expect(stepOutput(flow, 3)).toContain('由你来决定');
    // 第 5 步还没有运行，没有产出
    expect(stepOutput(flow, 5)).toBe('');
  });
});

describe('流程演示：必须在第 4 步确认后才能进入第 5 步', () => {
  it('前 3 步运行完但「你来决定」还没有确认时，不能运行第 5 步，也不能生成任务', () => {
    const flow = reviewed();
    expect(canRunStep(flow, 5)).toBe(false);
    expect(runStep(flow, 5)).toBe(flow);
    expect(generateTasks(flow, INPUT)).toEqual({ state: flow, payloads: [] });
  });

  it('必须先选定一个原因，才能点「确认」；只选了原因、没点确认，仍然进不了第 5 步', () => {
    const flow = reviewed();
    // 没有选原因就不能确认
    expect(confirmChoice(flow)).toBe(flow);
    expect(flow.confirmed).toBe(false);

    const chosen = chooseCause(flow, 1);
    expect(chosen).toEqual({ ran: [1, 2, 3], choice: 1, confirmed: false, generated: false });
    // 选了原因但没有确认：仍然不能运行第 5 步
    expect(chosen.confirmed).toBe(false);
    expect(canRunStep(chosen, 5)).toBe(false);
    expect(runStep(chosen, 5)).toBe(chosen);
    expect(generateTasks(chosen, INPUT)).toEqual({ state: chosen, payloads: [] });
  });

  it('选定原因并确认后，才能运行第 5 步；确认之后不能再改选', () => {
    const flow = confirmed();
    expect(flow).toEqual({ ran: [1, 2, 3], choice: 1, confirmed: true, generated: false });
    expect(canRunStep(flow, 5)).toBe(true);
    expect(chooseCause(flow, 0)).toBe(flow);
    expect(confirmChoice(flow)).toBe(flow);
    expect(runStep(flow, 5).ran).toEqual([1, 2, 3, 5]);
  });

  it('三个原因里选任何一个都可以（包括复核认为依据不足的那个），决定权在人', () => {
    for (let index = 0; index < FLOW_CAUSES.length; index += 1) {
      const flow = confirmChoice(chooseCause(reviewed(), index));
      expect(flow.choice).toBe(index);
      expect(canRunStep(flow, 5)).toBe(true);
      expect(generateTasks(runStep(flow, 5), INPUT).payloads[0].description).toContain(`你选定的原因：${FLOW_CAUSES[index].cause}`);
    }
  });

  it('分析结果出来之前不能选原因；超出范围的原因序号无效', () => {
    const afterAnalysis = runStep(runStep(initialFlowState(), 1), 2);
    expect(chooseCause(afterAnalysis, 0)).toBe(afterAnalysis);
    const flow = reviewed();
    expect(chooseCause(flow, 3)).toBe(flow);
    expect(chooseCause(flow, -1)).toBe(flow);
    expect(chooseCause(flow, 1.5)).toBe(flow);
    expect(chooseCause(flow, NaN)).toBe(flow);
  });
});

describe('流程演示：任务清单只生成一次', () => {
  it('第 5 步运行后显示将生成的三项任务清单', () => {
    const output = stepOutput(readyToGenerate(), 5);
    expect(output).toContain('将生成 3 项任务');
    FLOW_TASK_TITLES.forEach((title, index) => expect(output).toContain(`${index + 1}. ${title}`));
    expect(output).toContain(`你选定的原因：${FLOW_CAUSES[1].cause}`);
  });

  it('没有运行第 5 步（还没有看到任务清单）时，不能生成', () => {
    const flow = confirmed();
    expect(generateTasks(flow, INPUT)).toEqual({ state: flow, payloads: [] });
  });

  it('第一次生成给出 3 条任务；第二次不再给出任务，状态也不变', () => {
    const flow = readyToGenerate();
    const first = generateTasks(flow, INPUT);
    expect(first.payloads).toHaveLength(3);
    expect(first.state).toEqual({ ran: [1, 2, 3, 5], choice: 1, confirmed: true, generated: true });
    // 不修改传入的状态
    expect(flow.generated).toBe(false);

    const second = generateTasks(first.state, INPUT);
    expect(second.payloads).toEqual([]);
    expect(second.state).toBe(first.state);
    // 生成之后不能再运行第 5 步
    expect(canRunStep(first.state, 5)).toBe(false);
    expect(runStep(first.state, 5)).toBe(first.state);
    expect(stepOutput(first.state, 5)).toContain('将生成 3 项任务');
  });

  it('生成的 3 条任务：负责人是当前用户，开始日期和截止日期是今天，描述里写明「流程演示生成」', () => {
    expect(FLOW_DEMO_MARK).toBe('流程演示生成');
    const { payloads } = generateTasks(readyToGenerate(), INPUT);
    expect(payloads.map(payload => payload.title)).toEqual([...FLOW_TASK_TITLES]);
    for (const payload of payloads) {
      expect(payload.leaderId).toBe('u1');
      expect(payload.startDate).toBe('2026-12-09');
      expect(payload.dueDate).toBe('2026-12-09');
      expect(payload.description.startsWith(FLOW_DEMO_MARK)).toBe(true);
      expect(payload.status).toBe('todo');
      expect(payload.teamId).toBe('team-1');
    }
    expect(payloads[0].description).toBe(`流程演示生成：${FLOW_DEMO_TOPIC} · 你选定的原因：${FLOW_CAUSES[1].cause}`);
    // 没有登录用户时不生成
    expect(flowTaskPayloads({ ...INPUT, userId: '', cause: '原因' })).toEqual([]);
  });

  it('认出数据里已经生成过的任务：我负责、没有删除、描述里注明了「流程演示生成」', () => {
    const generated = task({ leaderId: 'u1', description: `${FLOW_DEMO_MARK}：${FLOW_DEMO_TOPIC}` });
    expect(hasGeneratedFlowTasks([generated], 'u1')).toBe(true);
    expect(hasGeneratedFlowTasks([task({ leaderId: 'u2', description: FLOW_DEMO_MARK })], 'u1')).toBe(false);
    expect(hasGeneratedFlowTasks([task({ leaderId: 'u1', description: '来源：微信' })], 'u1')).toBe(false);
    expect(hasGeneratedFlowTasks([{ ...generated, deletedAt: '2026-12-09T00:00:00.000Z' }], 'u1')).toBe(false);
    expect(hasGeneratedFlowTasks([task({ leaderId: 'u1', description: `这是${FLOW_DEMO_MARK}` })], 'u1')).toBe(false);
    expect(hasGeneratedFlowTasks([], 'u1')).toBe(false);
    expect(hasGeneratedFlowTasks([generated], '')).toBe(false);
    expect(hasGeneratedFlowTasks(undefined, 'u1')).toBe(false);
  });
});

// ── 组件 ──

const mocks = vi.hoisted(() => ({ state: {} as Record<string, unknown>, dispatch: vi.fn(), layout: 'optimized' as 'current' | 'optimized' }));

vi.mock('@/store/useStore', () => ({
  useStore: () => ({ state: mocks.state, dispatch: mocks.dispatch }),
}));

// 伙伴页只在优化布局渲染流程演示；测试里可以切换两种布局
vi.mock('@/lib/navLayout', () => ({
  useNavLayout: () => [mocks.layout, () => {}],
}));

function setStore(tasks: Task[] = []) {
  mocks.state = { currentUser: ME, tasks, members: [ME], goals: [], projects: [], currentTeamId: null };
}

const button = (testId: string) => screen.getByTestId(testId) as HTMLButtonElement;
const run = (step: number) => fireEvent.click(button(`agent-flow-run-${step}`));

describe('流程演示（界面）', () => {
  beforeEach(() => {
    mocks.dispatch.mockReset();
    mocks.layout = 'optimized';
    setStore();
  });

  it('现有布局下不渲染任何内容（流程演示只在优化布局的伙伴页里出现）', () => {
    mocks.layout = 'current';
    render(createElement(AgentFlow));
    expect(screen.queryByTestId('agent-flow')).toBeNull();
  });

  it('五个步骤按顺序显示，并注明「流程演示：按固定规则展示多个助手怎样分工，不调用大模型」', () => {
    render(createElement(AgentFlow));
    expect(screen.getByTestId('agent-flow').textContent).toContain(FLOW_NOTE);
    FLOW_STEPS.forEach(step => {
      expect(screen.getByTestId(`agent-flow-step-${step.id}`).textContent).toContain(step.name);
    });
    // 一开始只能运行第 1 步
    expect(button('agent-flow-run-1').disabled).toBe(false);
    for (const step of [2, 3, 5]) expect(button(`agent-flow-run-${step}`).disabled).toBe(true);
    expect(screen.queryByTestId('agent-flow-generate')).toBeNull();
    expect(screen.queryByTestId('agent-flow-cause-0')).toBeNull();
  });

  it('前 3 步逐步运行并显示产出；第 4 步选定原因并点「确认」后，才能运行第 5 步', () => {
    render(createElement(AgentFlow));
    run(1);
    expect(within(screen.getByTestId('agent-flow-step-1')).getByText(/已收集到 4 条/)).toBeTruthy();
    expect(button('agent-flow-run-2').disabled).toBe(false);
    expect(button('agent-flow-run-3').disabled).toBe(true);
    run(2);
    run(3);
    expect(screen.getByTestId('agent-flow-step-3').textContent).toContain('原因 3 的依据不足');
    // 三个原因列出来了，复核认为依据不足的那一条有标注；还没有选，不能确认
    [0, 1, 2].forEach(index => expect(screen.getByTestId(`agent-flow-cause-${index}`)).toBeTruthy());
    expect(screen.getByTestId('agent-flow-step-4').textContent).toContain('复核认为这条依据不足');
    expect(button('agent-flow-confirm').disabled).toBe(true);
    expect(button('agent-flow-run-5').disabled).toBe(true);
    expect(screen.getByTestId('agent-flow-step-5').getAttribute('data-status')).toBe('需先完成「你来决定」');

    fireEvent.click(screen.getByTestId('agent-flow-cause-1'));
    expect(button('agent-flow-confirm').disabled).toBe(false);
    // 只选了原因、没有点确认：仍然不能运行第 5 步
    expect(button('agent-flow-run-5').disabled).toBe(true);

    fireEvent.click(button('agent-flow-confirm'));
    expect(screen.getByTestId('agent-flow-step-4').textContent).toContain('你选定了原因 2');
    expect(screen.getByTestId('agent-flow-step-4').getAttribute('data-status')).toBe('已确认');
    expect(button('agent-flow-run-5').disabled).toBe(false);
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('第 5 步运行后显示任务清单；不点「生成」就不创建任何任务，点了才创建 3 条，并且只创建一次', () => {
    render(createElement(AgentFlow));
    run(1); run(2); run(3);
    fireEvent.click(screen.getByTestId('agent-flow-cause-0'));
    fireEvent.click(button('agent-flow-confirm'));
    run(5);

    const step5 = screen.getByTestId('agent-flow-step-5');
    expect(step5.textContent).toContain('将生成 3 项任务');
    expect(step5.textContent).toContain('为这个项目生成这 3 项任务');
    // 还没有点「生成」：没有创建任何任务
    expect(mocks.dispatch).not.toHaveBeenCalled();

    fireEvent.click(button('agent-flow-generate'));
    expect(mocks.dispatch).toHaveBeenCalledTimes(3);
    const payloads = mocks.dispatch.mock.calls.map(call => call[0]);
    for (const action of payloads) {
      expect(action.type).toBe('ADD_TASK');
      expect(action.payload.leaderId).toBe('u1');
      expect(action.payload.dueDate).toBe(dayKey());
      expect(action.payload.description.startsWith(FLOW_DEMO_MARK)).toBe(true);
    }
    expect(payloads.map((action: { payload: { title: string } }) => action.payload.title)).toEqual([...FLOW_TASK_TITLES]);
    // 生成之后按钮消失，换成说明，不可能再点一次
    expect(screen.queryByTestId('agent-flow-generate')).toBeNull();
    expect(screen.getByTestId('agent-flow-generated-note').textContent).toContain('已经生成过');
    expect(screen.getByTestId('agent-flow-notice').textContent).toContain('已创建 3 项任务');
    expect(mocks.dispatch).toHaveBeenCalledTimes(3);
    // 伙伴做过什么里记下了这件事
    expect(loadPartnerLog('u1').map(entry => entry.kind)).toEqual(['flow-tasks']);
  });

  it('数据里已经有这个流程生成的任务时，走完流程也不再提供生成按钮', () => {
    setStore([task({ id: 'generated-1', leaderId: 'u1', description: `${FLOW_DEMO_MARK}：${FLOW_DEMO_TOPIC}` })]);
    render(createElement(AgentFlow));
    run(1); run(2); run(3);
    fireEvent.click(screen.getByTestId('agent-flow-cause-2'));
    fireEvent.click(button('agent-flow-confirm'));
    run(5);
    expect(screen.queryByTestId('agent-flow-generate')).toBeNull();
    expect(screen.getByTestId('agent-flow-generated-note').textContent).toContain('不会重复生成');
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });
});
