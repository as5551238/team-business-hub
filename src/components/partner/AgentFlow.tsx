/**
 * 多个助手协同的流程演示（放在伙伴页「个人伙伴」页签的最下方；伙伴页本身只在优化布局渲染）
 *
 * 流程：收集助手 → 分析助手 → 复核助手 → 你来决定 → 执行助手。
 * 界面上明确标注「流程演示：按固定规则展示多个助手怎样分工，不调用大模型」。
 * - 前 3 步各有「运行这一步」，运行后显示这一步写死的产出；
 * - 第 4 步必须由用户在三个原因里选一个并点「确认」，才能运行第 5 步；
 * - 第 5 步运行后显示将生成的 3 项任务，并提供「为这个项目生成这 3 项任务」：
 *   点了才用现有的新增任务 action 创建 3 条任务（负责人是当前用户，截止日期是今天，描述里注明「流程演示生成」），
 *   只能生成一次；不点就不创建任何任务。
 * 步骤能不能运行、能生成几次，都由 src/lib/agentFlow.ts 的纯函数决定；这里只负责展示和调用 store 里已有的 action。
 */
import { useMemo, useState } from 'react';
import { Check, Play, Workflow } from 'lucide-react';
import type { Member } from '@/types';
import { cn } from '@/lib/utils';
import { useStore } from '@/store/useStore';
import { useNavLayout } from '@/lib/navLayout';
import { dayKey } from '@/lib/interactions';
import { appendPartnerLog } from '@/lib/suggestions';
import { Chip, PartnerPanel } from './Panel';
import {
  FLOW_CAUSES, FLOW_DEMO_MARK, FLOW_DEMO_TOPIC, FLOW_NOTE, FLOW_REVIEW_WEAK_INDEX, FLOW_STEPS, FLOW_TASK_TITLES,
  canRunStep, chooseCause, confirmChoice, generateTasks, hasGeneratedFlowTasks, initialFlowState, runStep, stepOutput,
  type AgentFlowState,
} from '@/lib/agentFlow';

const BTN = 'inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-border hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed transition-colors';
const BTN_PRIMARY = 'inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors';
const OUTPUT = 'text-xs m-0 whitespace-pre-wrap break-words rounded-lg border border-border bg-background/50 p-3 font-[inherit]';
const RADIO = 'mt-1 accent-primary';

/** 每一步当前的状态文字和颜色 */
function stepStatus(flow: AgentFlowState, step: number, alreadyGenerated: boolean): { text: string; tone: 'neutral' | 'warn' } {
  switch (step) {
    case 4:
      if (flow.confirmed) return { text: '已确认', tone: 'neutral' };
      return flow.ran.includes(3) ? { text: '等你决定', tone: 'warn' } : { text: '等复核完成', tone: 'neutral' };
    case 5:
      if (flow.generated || alreadyGenerated) return { text: '已生成任务', tone: 'neutral' };
      if (flow.ran.includes(5)) return { text: '任务清单已列出', tone: 'neutral' };
      return flow.confirmed ? { text: '可以运行', tone: 'warn' } : { text: '需先完成「你来决定」', tone: 'neutral' };
    default:
      if (flow.ran.includes(step)) return { text: '已完成', tone: 'neutral' };
      return canRunStep(flow, step) ? { text: '可以运行', tone: 'warn' } : { text: '等上一步完成', tone: 'neutral' };
  }
}

export default function AgentFlow() {
  const me = useStore().state.currentUser;
  const [layout] = useNavLayout();
  // 双保险：伙伴页只在优化布局渲染，这里再确认一次；没有登录用户时不显示
  if (layout !== 'optimized' || !me) return null;
  // 以用户 id 作为 key：换了登录用户时整块重建
  return <AgentFlowBody key={me.id} me={me} />;
}

function AgentFlowBody({ me }: { me: Member }) {
  const { state, dispatch } = useStore();
  const [flow, setFlow] = useState<AgentFlowState>(initialFlowState);
  const [notice, setNotice] = useState<string | null>(null);
  // 数据里已经有这个流程生成的任务时（换了页面或重新打开之后），不再提供生成按钮
  const alreadyGenerated = useMemo(() => hasGeneratedFlowTasks(state.tasks, me.id), [state.tasks, me.id]);
  const reviewed = flow.ran.includes(3);
  const ranExecute = flow.ran.includes(5);
  const taskCount = FLOW_TASK_TITLES.length;

  function run(step: number) {
    const next = runStep(flow, step);
    // 顺序不对时 runStep 原样返回，这时什么都不变
    if (next === flow) return;
    setFlow(next);
  }

  /** 只有这里会创建任务：必须是第 5 步已经运行、第 4 步已经确认，并且之前没有生成过 */
  function generate() {
    if (alreadyGenerated) return;
    const result = generateTasks(flow, { userId: me.id, today: dayKey(), teamId: state.currentTeamId || '__default__' });
    if (result.payloads.length === 0) return;
    result.payloads.forEach(payload => dispatch({ type: 'ADD_TASK', payload }));
    setFlow(result.state);
    appendPartnerLog(me.id, { kind: 'flow-tasks', text: `按流程演示生成了 ${result.payloads.length} 项任务（${FLOW_DEMO_TOPIC}）` });
    setNotice(`已创建 ${result.payloads.length} 项任务：负责人是你，截止日期是今天，描述里注明了「${FLOW_DEMO_MARK}」。可以到「任务」里查看或修改。`);
  }

  const runButton = (step: number) => (
    <button type="button" className={BTN} disabled={!canRunStep(flow, step)} onClick={() => run(step)} data-testid={`agent-flow-run-${step}`}>
      <Play size={13} />
      运行这一步
    </button>
  );

  return (
    <PartnerPanel title="多个助手协同（流程演示）" hint={FLOW_NOTE} testId="agent-flow">
      <p className="text-xs text-muted-foreground m-0">
        主题：{FLOW_DEMO_TOPIC}。每一步的产出都是预先写好的文字，用来说明几个助手怎样分工。
        只有第 5 步会创建任务，而且必须由你点「为这个项目生成这 {taskCount} 项任务」。
      </p>

      <ol className="m-0 p-0 list-none space-y-3">
        {FLOW_STEPS.map(step => {
          const status = stepStatus(flow, step.id, alreadyGenerated);
          const output = stepOutput(flow, step.id);
          return (
            <li key={step.id} className="rounded-lg border border-border p-3 space-y-2" data-testid={`agent-flow-step-${step.id}`} data-status={status.text}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-primary/10 text-primary text-xs font-bold flex items-center justify-center">{step.id}</span>
                <span className="text-sm font-medium">{step.name}</span>
                <Chip tone={status.tone}>{status.text}</Chip>
              </div>
              <p className="text-xs text-muted-foreground m-0">{step.duty}</p>

              {step.id <= 3 && (
                <>
                  {runButton(step.id)}
                  {output && <pre className={OUTPUT}>{output}</pre>}
                </>
              )}

              {step.id === 4 && (
                <>
                  {reviewed ? (
                    <fieldset disabled={flow.confirmed || flow.generated} className={cn('space-y-1.5 border-0 p-0 m-0 min-w-0', (flow.confirmed || flow.generated) && 'opacity-70')}>
                      <legend className="text-xs font-semibold text-muted-foreground p-0 mb-1">请在三个原因里选一个</legend>
                      {FLOW_CAUSES.map((item, index) => (
                        <label key={item.cause} className="flex items-start gap-2 text-sm rounded-lg border border-border p-2 cursor-pointer">
                          <input
                            type="radio"
                            name="agent-flow-cause"
                            className={RADIO}
                            checked={flow.choice === index}
                            onChange={() => setFlow(chooseCause(flow, index))}
                            data-testid={`agent-flow-cause-${index}`}
                          />
                          <span className="flex-1 min-w-0 break-words">
                            原因 {index + 1}：{item.cause}
                            <span className="block text-xs text-muted-foreground mt-0.5">依据：{item.basis}</span>
                            {index === FLOW_REVIEW_WEAK_INDEX && <Chip tone="warn">复核认为这条依据不足</Chip>}
                          </span>
                        </label>
                      ))}
                    </fieldset>
                  ) : (
                    <p className="text-xs text-muted-foreground m-0">复核助手运行后，这里会列出三个原因供你选择。</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className={BTN_PRIMARY}
                      disabled={flow.choice === null || flow.confirmed || flow.generated || !reviewed}
                      onClick={() => setFlow(confirmChoice(flow))}
                      data-testid="agent-flow-confirm"
                    >
                      <Check size={13} />
                      确认
                    </button>
                    <span className="text-xs text-muted-foreground">
                      {flow.confirmed
                        ? `你选定了原因 ${(flow.choice ?? 0) + 1}，现在可以运行第 5 步。`
                        : '选好原因并点「确认」后，才能进入「执行助手」。'}
                    </span>
                  </div>
                </>
              )}

              {step.id === 5 && (
                <>
                  {runButton(5)}
                  {output && <pre className={OUTPUT}>{output}</pre>}
                  {ranExecute && (
                    alreadyGenerated || flow.generated ? (
                      <p className="text-xs text-muted-foreground m-0" data-testid="agent-flow-generated-note">
                        这个流程的 {taskCount} 项任务已经生成过，不会重复生成。
                      </p>
                    ) : (
                      <button type="button" className={BTN_PRIMARY} onClick={generate} data-testid="agent-flow-generate">
                        <Workflow size={13} />
                        为这个项目生成这 {taskCount} 项任务
                      </button>
                    )
                  )}
                </>
              )}
            </li>
          );
        })}
      </ol>

      {notice && <p role="status" className="text-xs text-green-700 dark:text-green-400 m-0" data-testid="agent-flow-notice">{notice}</p>}
    </PartnerPanel>
  );
}
