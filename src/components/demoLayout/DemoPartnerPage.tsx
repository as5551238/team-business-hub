/**
 * 伙伴（优化布局）
 *
 * 对照演示（TBH回归初衷总纲Demo.html）的 viewBuddy、personalBuddy、teamBuddy、aiSection（AICARDS、AISTEPS）和 auditHtml。
 * 页面结构、类名和文字沿用演示，数据换成应用里的真实数据：
 * - 个人伙伴的五个面板：lib/partnerAgents（今日简报、替你跟踪、本周统计、方法要点与练习、本周个人复盘）
 * - 团队伙伴：lib/reviewCadence（周度回顾与风险）、lib/partnerAgents（精力分布、跨目标发现、反馈草稿、一对一提纲、行动清单）
 * - 多个助手协同的流程：lib/agentFlow（按固定规则演示，不调用大模型；只有本人点了按钮才会创建任务）
 * - 「伙伴做过什么」：应用已有的本机清单（lib/suggestions）
 * 对话区的位置嵌入应用现有的对话组件（AiHomepageChat），回复由它自己产生。
 */
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useStore } from '@/store/useStore';
import type { Action } from '@/store/types';
import type { ScheduleEvent, Task } from '@/types';
import { TabErrorBoundary, TabLoader } from '@/components/TabErrorBoundary';
import { dayKey, isClaimableHelpRequest, isHelpRequest, recentRecognitions } from '@/lib/interactions';
import { PARTNER_LOG_SHOW, recentPartnerLog } from '@/lib/suggestions';
import {
  FLOW_CAUSES, FLOW_DEMO_MARK, FLOW_DEMO_TOPIC, FLOW_NOTE, FLOW_REVIEW_WEAK_INDEX, FLOW_STEPS, FLOW_TASK_TITLES,
  chooseCause, confirmChoice, generateTasks, hasGeneratedFlowTasks, initialFlowState, runStep, stepOutput,
  type AgentFlowState,
} from '@/lib/agentFlow';
import { buildReview, riskRecipients, type Review, type Risk } from '@/lib/reviewCadence';
import {
  BOTTLENECK_MIN, NO_TIME_LOG_TEXT, REVIEW_ACTION_STATUS_LABELS, addReviewAction, buildCrossFindings, buildFeedbackDrafts,
  buildFocus, buildOneOnOneOutlines, buildPersonalReview, buildTodayBrief, buildTracking, buildWeekStats, canViewFeedbackDrafts,
  parseReviewActions, reviewActionKey, serializeReviewActions, tutorFeedback, tutorPoints, weekRangeOf,
  type FocusRow, type ReviewAction,
} from '@/lib/partnerAgents';
import { DemoMask, DemoModal, DemoToast } from './DemoUi';
import {
  clockText, demoLog, demoToast, localDayIndex, localDayText, partnerDataOf, readDemoStorage, readRiskActionLinks,
  useDemoNow, writeDemoStorage, writeRiskActionLinks,
} from './DemoShared';

// 对话区：应用现有的对话组件，打开本页时才加载
const AiHomepageChat = lazy(() => import('@/components/AiHomepageChat').then(m => ({ default: m.AiHomepageChat })));

type PartnerTab = 'me' | 'team';
type Log = (kind: string, text: string) => void;
type NotificationPayload = Extract<Action, { type: 'ADD_NOTIFICATION' }>['payload'];

/** 模型切换按钮上的三个选项（演示原文） */
const MODELS = ['模型甲', '模型乙', '本地模型'];
/** 第 4 步三个原因前面的序号 */
const CIRCLED = ['①', '②', '③'];

/** 伙伴能给业务带来什么（AICARDS，演示原文） */
const AICARDS: [string, string, string][] = [
  ['多', '同样的人手，处理更多的项目', '8D 报告、周报、会议纪要由伙伴先起草，你来判断和修改。'],
  ['快', '找信息、写初稿，从小时变成分钟', '一句话问「上次类似的客诉是怎么解决的」，伙伴从知识库、过往 8D 和控制图记录里找出来，并附上来源。'],
  ['好', '像多了一位随时在旁边的资深同事', '复核根因是不是停在了「操作员疏忽」；检查问题陈述有没有用数据说清；为控制图上的异常点列出可能的原因。'],
  ['省', '减少重复问题和无效会议', '问题解决后扫描相似工序做预防；会议议程和纪要自动生成；把资深同事的经验变成伙伴的检查清单，让新人更快上手。'],
];

/** 研究告诉我们什么（演示原文） */
const RESEARCH_ROWS: [string, string][] = [
  ['在 AI 能做好的任务上，参与实验的人完成任务多出 12.2%，速度快 25.1%（哈佛商学院与波士顿咨询的实验，758 名知识工作者）', '把伙伴用在起草、汇总、查找、初步分析这类任务上'],
  ['客服人员使用 AI 助手后，每小时解决的问题平均多 14%，新手多 34%，资深的人变化很小（美国全国经济研究局，5179 名客服的实际数据）', '伙伴最大的价值，是把资深同事的好做法带给更多人'],
  ['在超出 AI 能力的任务上，使用 AI 的人得出正确答案的可能性反而低 19%（同一个实验）', '复杂的判断由人来做，伙伴只准备材料、提出疑问'],
  ['多个助手协同在调研类任务上比单个助手好 90.2%，但用量约是普通对话的 15 倍（Anthropic 的内部评测，不是独立实验）', '多助手协同只用在高价值的任务上，例如横向展开、客诉的全面信息收集'],
  ['一项实验发现，资深开发者使用 AI 后反而变慢，而他们自己感觉是变快了；该机构后来标注这批结果已过时（METR）', '提速不能靠感觉，TBH 从一开始就记录实际耗时'],
];

/** 这样做的差别（演示里的示例数字，原样保留标注） */
const DIFF_ROWS: [string, string, string][] = [
  ['整理一封客诉的背景信息', '约 2 小时，自己翻邮件和聊天记录', '约 10 分钟，伙伴找好，你核对来源'],
  ['写出问题陈述和可能的原因', '约半天', '约 30 分钟，由你判断'],
  ['把经验用到相似工序', '常常顾不上做', '伙伴扫描后，由你决定做哪几项'],
];

/** 伙伴不擅长的事（演示原文） */
const WEAK_ITEMS = [
  '需要综合判断的决定，例如选哪一项对策、要不要停止发货。',
  '它没有见过的信息。伙伴的回答会附上来源，请你核对。',
  '前后依赖、需要共享上下文的多步骤工作。这种情况下，让一个助手按顺序做更稳。',
];

/** 「设置都在这里」列出的六项（演示原文） */
const SETTING_TAGS = ['AI 设置', 'MCP&Agent', 'Agent 审计', 'Agent 市场', '自动化', '流程配置'];

/** 多行文字放进提示条（.ai-note）时保留换行 */
const NOTE_STYLE = { whiteSpace: 'pre-line' } as const;

export function DemoPartnerPage() {
  const { state } = useStore();
  const uid = state.currentUser?.id;
  const [tab, setTab] = useState<PartnerTab>('me');
  // 「伙伴做过什么」存在本机：每记一条就把版本号加一，让清单重新读取
  const [logVersion, setLogVersion] = useState(0);
  const log: Log = (kind, text) => {
    demoLog(uid, kind, text);
    setLogVersion(value => value + 1);
  };

  return (
    <>
      <h1>伙伴</h1>
      <p className="sub">优化布局：所有 AI 和自动化的入口合并到这里，你只需要面对一个伙伴。</p>
      <div className="tabs" style={{ marginBottom: 12 }}>
        <button className={tab !== 'team' ? 'on' : ''} aria-pressed={tab !== 'team'} onClick={() => setTab('me')}>个人伙伴</button>
        <button className={tab === 'team' ? 'on' : ''} aria-pressed={tab === 'team'} onClick={() => setTab('team')}>团队伙伴</button>
      </div>
      {tab === 'team' ? <TeamBuddy log={log} logVersion={logVersion} /> : <PersonalBuddy log={log} logVersion={logVersion} />}
      <DemoToast />
    </>
  );
}

// ── 个人伙伴 ──

/** 对话区（对照「和伙伴说话」卡片） */
function ChatCard() {
  // 应用里没有现成的模型切换方法：这里只在界面上记下当前选的是哪一个
  const [model, setModel] = useState(MODELS[0]);
  return (
    <div className="card">
      <div className="card-h">
        <h2>和伙伴说话</h2>
        <span className="hint">换个模型，记忆不丢</span>
      </div>
      <div className="srcs">
        {MODELS.map(name => (
          <button key={name} className={model === name ? 'src on' : 'src'} aria-pressed={model === name} onClick={() => setModel(name)}>{name}</button>
        ))}
      </div>
      <div style={{ height: '26rem' }}>
        <TabErrorBoundary name="对话区">
          <Suspense fallback={<TabLoader />}>
            <AiHomepageChat />
          </Suspense>
        </TabErrorBoundary>
      </div>
    </div>
  );
}

/** 伙伴做过什么（对照 auditHtml）：应用已有的本机清单里最近的几条。调用方用 key 让它在清单变化后重新读取 */
function AuditList({ hint }: { hint?: ReactNode }) {
  const { state } = useStore();
  const uid = state.currentUser?.id;
  const entries = uid ? recentPartnerLog(uid, PARTNER_LOG_SHOW) : [];
  return (
    <div className="card">
      <div className="card-h">
        <h2>伙伴做过什么</h2>
        {hint && <span className="hint">{hint}</span>}
      </div>
      {entries.length === 0
        ? <div className="why">伙伴还没有动手。</div>
        : entries.map(entry => (
          <div className="kv" key={entry.id}>
            <span>{entry.text}</span>
            <span className="pill">{clockText(entry.at)}</span>
          </div>
        ))}
    </div>
  );
}

/** 今天的日程：开始和结束日期（取日期部分）之间包含今天 */
function todaySchedule(events: ScheduleEvent[], today: string): string[] {
  return events
    .filter(event => (event.startDate ?? '').slice(0, 10) <= today && today <= (event.endDate ?? '').slice(0, 10))
    .map(event => {
      const start = event.startDate ?? '';
      return `${start.includes('T') ? `${start.slice(11, 16)} ` : ''}${event.title}`;
    });
}

function PersonalBuddy({ log, logVersion }: { log: Log; logVersion: number }) {
  const { state } = useStore();
  const now = useDemoNow();
  const uid = state.currentUser?.id ?? '';
  const data = partnerDataOf(state);
  const [briefOn, setBriefOn] = useState(false);
  const [reviewOn, setReviewOn] = useState(false);
  const [exercise, setExercise] = useState(false);
  const [answer, setAnswer] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const tracking = buildTracking(data, uid, now);
  const trackingItems = [...tracking.overdue, ...tracking.dueToday, ...tracking.staleProjects];
  const stats = buildWeekStats(data, uid, now);
  const points = tutorPoints();
  const brief = briefOn ? buildTodayBrief(data, uid, now) : null;
  const review = reviewOn ? buildPersonalReview(data, uid, now) : null;
  const meetings = brief ? todaySchedule(state.scheduleEvents, localDayText(now)) : [];

  const briefLines = brief ? [
    brief.top.length > 0
      ? `今天最重要的 ${brief.top.length} 件事：${brief.top.map(item => item.title).join('；')}。`
      : '今天没有逾期或今天到期的事。',
    brief.waiting.length > 0
      ? `有 ${brief.waiting.length} 件事等你回应：${brief.waiting.map(item => item.title).join('；')}。`
      : '没有等你回应的事。',
    brief.tomorrow.length > 0
      ? `${brief.tomorrow.length} 个提醒：明天到期：${brief.tomorrow.map(item => item.title).join('；')}。`
      : '明天没有到期的事。',
    meetings.length > 0
      ? `日历上有 ${meetings.length} 项日程：${meetings.join('、')}。`
      : '日历上今天没有日程。',
  ] : [];

  const reviewLines = review ? (review.completed > 0 ? [
    `本周你的精力：高优先级的事 ${review.highPriorityRate}%，其他 ${100 - review.highPriorityRate}%（按本周完成的任务计算）。`,
    `你本周完成了 ${review.completed} 件任务，其中高优先级的 ${review.highPriorityCount} 件。`,
    `伙伴的建议：${review.suggestion}`,
  ] : [
    '本周还没有完成的任务。',
    `目前有 ${review.overdue} 件已逾期的任务、${review.openHighPriority} 件未完成的高优先级任务。`,
    `伙伴的建议：${review.suggestion}`,
  ]) : [];

  function generateBrief() {
    setBriefOn(true);
    log('brief', '个人伙伴生成了今日简报');
    demoToast('今日简报已生成');
  }

  function generateReview() {
    setReviewOn(true);
    log('review', '个人伙伴生成了本周个人复盘');
    demoToast('本周复盘已生成');
  }

  /** 练习的反馈是按方法的完成条件拼出来的固定文字（lib/partnerAgents），不是大模型生成的 */
  function submitPractice() {
    if (!answer.trim()) {
      demoToast('先写下你的追问');
      return;
    }
    setFeedback(tutorFeedback(points));
    log('practice', '你完成了一个练习，伙伴给出了反馈');
    demoToast('伙伴给出了反馈');
  }

  return (
    <>
      <div className="grid g-buddy">
        <div><ChatCard /></div>
        <div>
          <div className="card">
            <div className="card-h"><h2>伙伴能自己做多少</h2></div>
            <table>
              <tbody>
                <tr><th>档位</th><th>可以</th><th>例子</th></tr>
                <tr><td><span className="tag t-goal">只读</span></td><td>看信息、整理、提醒</td><td>汇总今日焦点</td></tr>
                <tr><td><span className="tag t-biz">低风险</span></td><td>只影响自己的事，先做后报</td><td>生成初稿</td></tr>
                <tr><td><span className="tag t-grow">影响他人</span></td><td>先确认</td><td>转派任务、群发通知</td></tr>
              </tbody>
            </table>
          </div>
          <div className="card">
            <div className="card-h">
              <h2>设置都在这里</h2>
              <span className="hint">原来分散在管理中心</span>
            </div>
            <div>
              {SETTING_TAGS.map(name => <span className="tag t-doc" style={{ margin: '1px 2px' }} key={name}>{name}</span>)}
            </div>
          </div>
          <AuditList key={logVersion} />
        </div>
      </div>

      <h2 style={{ marginTop: 36 }}>个人伙伴：秘书、助手、老师</h2>
      <p className="sub">这些内容只有你自己能看到。它替你做低价值的事，替你跟踪，在你做事的时候教你。</p>
      <div className="grid g-2col">
        <div>
          <div className="card">
            <div className="card-h">
              <h3>今日简报</h3>
              <button className="btn sm" onClick={generateBrief}>{briefOn ? '重新生成' : '生成'}</button>
            </div>
            {brief
              ? briefLines.map((line, index) => <div className="risk" key={index}>{line}</div>)
              : <div className="why">每个工作日早上，伙伴把你需要知道的事整理成四句话。</div>}
          </div>
          <div className="card">
            <div className="card-h">
              <h3>替你跟踪的事</h3>
              <span className="hint">不用你逐个去问</span>
            </div>
            {trackingItems.length === 0 && <div className="why">没有需要留意的事。</div>}
            {trackingItems.map(item => (
              <div className="kv" key={`${item.kind}-${item.id}`}>
                <span>
                  {item.title}
                  <div className="why">{item.detail}</div>
                </span>
                <span className="pill">{item.status}</span>
              </div>
            ))}
            <div className="why" style={{ marginTop: 8 }}>伙伴按时去问、把回复整理好，只在需要你出面时才提醒你。</div>
          </div>
        </div>
        <div>
          <div className="card">
            <div className="card-h">
              <h3>本周替你处理的事</h3>
              <span className="tag t-ok">按实际耗时记录</span>
            </div>
            {/* 伙伴没有耗时数据：每一类都只写「暂无耗时记录」，不估算分钟数 */}
            {[
              `本周完成的任务 ${stats.completedTasks} 件`,
              `参与的评论 ${stats.commentsInvolved} 条`,
              `完成的目标 ${stats.goalsDone} 个`,
              `完成的项目 ${stats.projectsDone} 个`,
            ].map(what => (
              <div className="kv" key={what}>
                <span>{what}</span>
                <span className="pill">暂无耗时记录</span>
              </div>
            ))}
            <div className="kv"><span><b>合计</b></span><b>暂无耗时记录</b></div>
            <div className="why" style={{ marginTop: 8 }}>{NO_TIME_LOG_TEXT}</div>
          </div>
          <div className="card">
            <div className="card-h"><h3>在你做事的时候教你</h3></div>
            {points.map(point => <div className="risk" key={point.code}>{point.code} {point.title}：{point.criteria}</div>)}
            {points.length === 0 && <div className="why">方法库里暂时没有找到「8D 问题解决」。</div>}
            {exercise ? (
              <>
                <div>
                  <div className="ai-note" style={{ ...NOTE_STYLE, marginTop: 8 }}>练习：某零件连续三天出现毛刺，第一个原因是「刀具磨损」。请再往下追问一层。</div>
                </div>
                <input
                  style={{ width: '100%', border: '1px solid var(--line)', borderRadius: 9, padding: '7px 9px', marginTop: 6 }}
                  placeholder="写下你的追问"
                  value={answer}
                  onChange={event => setAnswer(event.target.value)}
                />
                <div style={{ marginTop: 6 }}>
                  <button className="btn pri sm" onClick={submitPractice}>请伙伴看看</button>
                </div>
                {feedback && (
                  <div>
                    <div className="ai-note" style={NOTE_STYLE}>{feedback}</div>
                  </div>
                )}
              </>
            ) : (
              <div style={{ marginTop: 8 }}>
                <button className="btn sm" onClick={() => setExercise(true)}>给我一个练习</button>
              </div>
            )}
          </div>
          <div className="card">
            <div className="card-h">
              <h3>本周个人复盘</h3>
              <button className="btn sm" onClick={generateReview}>{reviewOn ? '重新生成' : '生成'}</button>
            </div>
            {review
              ? reviewLines.map((line, index) => <div className="risk" key={index}>{line}</div>)
              : <div className="why">每周五，伙伴用你自己的工作数据做一份只给你看的复盘。</div>}
          </div>
        </div>
      </div>
      <AiSection log={log} />
    </>
  );
}

/** 伙伴能给业务带来什么（对照 aiSection） */
function AiSection({ log }: { log: Log }) {
  const { flowCard, differenceCard } = useFlowCards(log);
  return (
    <>
      <h2 style={{ marginTop: 34 }}>伙伴能给业务带来什么</h2>
      <p className="sub">结合研究结论和您的质量工作场景整理。数字的出处和性质都写在表里。</p>
      <div className="grid grid4">
        {AICARDS.map(card => (
          <div className="card" style={{ margin: 0 }} key={card[0]}>
            <div className="big" style={{ color: 'var(--accent)' }}>{card[0]}</div>
            <h3 style={{ marginTop: 4 }}>{card[1]}</h3>
            <div className="why" style={{ marginTop: 6 }}>{card[2]}</div>
          </div>
        ))}
      </div>
      <div className="card">
        <div className="card-h">
          <h2>研究告诉我们什么</h2>
          <span className="hint">括号里是出处和性质</span>
        </div>
        <table>
          <tbody>
            <tr><th style={{ width: '52%' }}>发现</th><th>对 TBH 的含义</th></tr>
            {RESEARCH_ROWS.map(row => <tr key={row[0]}><td>{row[0]}</td><td>{row[1]}</td></tr>)}
          </tbody>
        </table>
      </div>
      {flowCard}
      {differenceCard}
      <div className="card">
        <div className="card-h"><h2>伙伴不擅长的事</h2></div>
        <ul>{WEAK_ITEMS.map(item => <li key={item}>{item}</li>)}</ul>
      </div>
    </>
  );
}

/**
 * 多个助手协同的五步流程（对照 AISTEPS）。每一步能不能运行、能生成几次任务，都由 lib/agentFlow 决定。
 * 返回两张卡片：「流程」和五步全部完成后的「这样做的差别」。
 */
function useFlowCards(log: Log): { flowCard: ReactNode; differenceCard: ReactNode } {
  const { state, dispatch } = useStore();
  const me = state.currentUser;
  const [flow, setFlow] = useState<AgentFlowState>(initialFlowState);
  // 数据里已经有这个流程生成的任务时（换了页面或重新打开之后），不再提供生成按钮
  const alreadyGenerated = hasGeneratedFlowTasks(state.tasks, me?.id ?? '');
  const taskCount = FLOW_TASK_TITLES.length;

  const isDone = (step: number) => (step === 4 ? flow.confirmed : step === 5 ? flow.generated || alreadyGenerated : flow.ran.includes(step));
  const doneCount = FLOW_STEPS.filter(step => isDone(step.id)).length;
  // 现在轮到的一步：前面各步都已完成、自己还没有完成
  const current = FLOW_STEPS.find(step => !isDone(step.id))?.id ?? null;

  function run(step: number) {
    const next = runStep(flow, step);
    // 顺序不对时 runStep 原样返回，这时什么都不变
    if (next === flow) return;
    setFlow(next);
    log('flow', `多助手协同：完成了第 ${step} 步`);
  }

  /** 只有这里会创建任务：必须是第 5 步已经运行、第 4 步已经确认，并且之前没有生成过 */
  function generate() {
    if (!me) return;
    const result = generateTasks(flow, { userId: me.id, today: dayKey(), teamId: state.currentTeamId || '__default__' });
    if (result.payloads.length === 0) return;
    result.payloads.forEach(payload => dispatch({ type: 'ADD_TASK', payload }));
    setFlow(result.state);
    log('flow-tasks', `按流程演示生成了 ${result.payloads.length} 项任务（${FLOW_DEMO_TOPIC}）`);
    demoToast(`已创建 ${result.payloads.length} 项任务：负责人是你，截止日期是今天，描述里注明了「${FLOW_DEMO_MARK}」。可以到「任务」里查看或修改。`);
  }

  const runButton = (
    <div style={{ marginTop: 8 }}>
      <button className="btn pri sm" onClick={() => run(current ?? 0)}>运行这一步</button>
    </div>
  );

  const flowCard = (
    <div className="card">
      <div className="card-h">
        <h2>多个助手协同的样子：一封客诉邮件的处理过程</h2>
        <span className="hint">{doneCount < FLOW_STEPS.length ? `已完成 ${doneCount} 步，共 ${FLOW_STEPS.length} 步` : '已完成'}</span>
      </div>
      <div className="why" style={{ marginBottom: 8 }}>{FLOW_NOTE}</div>
      {FLOW_STEPS.map((step, index) => {
        const done = isDone(step.id);
        const now = step.id === current;
        const output = stepOutput(flow, step.id);
        return (
          <div className={done ? 'step done' : 'step'} key={step.id}>
            <div className="no" style={done || now ? undefined : { opacity: 0.4 }}>{index + 1}</div>
            <div className="t">
              <b>{step.name}</b>
              <div className="why">{step.duty}</div>
              {done && output && <div><div className="ai-note" style={NOTE_STYLE}>{output}</div></div>}
              {done && step.id === 5 && !output && (
                <div><div className="ai-note" style={NOTE_STYLE}>这个流程的 {taskCount} 项任务已经生成过，不会重复生成。</div></div>
              )}
              {now && step.id === 4 && (
                <div style={{ marginTop: 8 }}>
                  {FLOW_CAUSES.map((item, causeIndex) => (
                    <label key={item.cause} style={{ display: 'block' }}>
                      <input
                        type="radio"
                        name="demo-flow-cause"
                        checked={flow.choice === causeIndex}
                        onChange={() => setFlow(chooseCause(flow, causeIndex))}
                      />{' '}
                      {CIRCLED[causeIndex]} {item.cause}{causeIndex === FLOW_REVIEW_WEAK_INDEX ? '（依据不足）' : ''}
                    </label>
                  ))}
                  <div style={{ marginTop: 8 }}>
                    <button
                      className="btn pri sm"
                      disabled={flow.choice === null}
                      onClick={() => {
                        setFlow(confirmChoice(flow));
                        log('flow', '你确认了原因，协同继续');
                        demoToast('已确认，执行助手开始工作');
                      }}
                    >
                      确认并继续
                    </button>
                  </div>
                </div>
              )}
              {now && step.id === 5 && !flow.ran.includes(5) && runButton}
              {now && step.id === 5 && flow.ran.includes(5) && (
                alreadyGenerated || flow.generated
                  ? <div className="why" style={{ marginTop: 6 }}>这个流程的 {taskCount} 项任务已经生成过，不会重复生成。</div>
                  : (
                    <div style={{ marginTop: 8 }}>
                      <button className="btn pri sm" disabled={!me} title={me ? undefined : '没有当前用户，无法指定负责人'} onClick={generate}>
                        为这个项目生成这 {taskCount} 项任务
                      </button>
                    </div>
                  )
              )}
              {now && step.id !== 4 && step.id !== 5 && runButton}
            </div>
          </div>
        );
      })}
    </div>
  );

  const differenceCard = doneCount >= FLOW_STEPS.length ? (
    <div className="card">
      <div className="card-h">
        <h2>这样做的差别</h2>
        <span className="tag t-warn">示例数字，只用于说明量级，不是实测</span>
      </div>
      {DIFF_ROWS.map(row => (
        <div className="kv" key={row[0]}>
          <span>{row[0]}<div className="why">以前：{row[1]}</div></span>
          <span className="pill">{row[2]}</span>
        </div>
      ))}
      <div className="why" style={{ marginTop: 10 }}>上线后，TBH 会记录每一类任务的实际耗时，用真实数字替换上面的示例。</div>
    </div>
  ) : null;

  return { flowCard, differenceCard };
}

// ── 团队伙伴 ──

interface Dim { name: string; text: string; status: 'ok' | 'warn' }

/** 团队周度回顾的五个固定维度 */
function buildDims(review: Review, focus: FocusRow[], help: { total: number; waiting: number }, kudos: number, actions: ReviewAction[]): Dim[] {
  const goalItems = review.items.filter(item => item.text.startsWith('目标「'));
  const projectItems = review.items.filter(item => item.text.startsWith('项目「'));
  const warnOf = (items: { status: string }[]) => items.filter(item => item.status === 'warn').length;
  const goalWarn = warnOf(goalItems);
  const projectWarn = warnOf(projectItems);
  const count = (total: number, warn: number, unit: string) => `${total} ${unit}${total - warn} 项正常推进${warn > 0 ? `，${warn} 项有风险` : ''}`;
  const progress = [
    ...(goalItems.length > 0 ? [count(goalItems.length, goalWarn, '项目标：')] : []),
    ...(projectItems.length > 0 ? [count(projectItems.length, projectWarn, '个项目：')] : []),
  ];

  const withTasks = focus.filter(row => row.rate !== null);
  const halfOrMore = withTasks.filter(row => (row.rate ?? 0) >= 50).length;
  const helpParts = [
    ...(help.total > 0 ? [`${help.total} 次求助${help.waiting > 0 ? `，${help.waiting} 次还在等人回应` : '，全部得到回应'}`] : []),
    ...(kudos > 0 ? [`送出 ${kudos} 份认可`] : []),
  ];
  const effective = actions.filter(action => action.status === 'effective').length;

  return [
    { name: '目标进展', status: goalWarn + projectWarn > 0 ? 'warn' : 'ok', text: progress.length > 0 ? progress.join('；') : '暂无进行中的目标和项目' },
    {
      name: '精力是否在高优先级',
      status: withTasks.length > 0 && halfOrMore < withTasks.length ? 'warn' : 'ok',
      text: withTasks.length === 0 ? '还没有未完成的任务' : `${withTasks.length} 人中有 ${halfOrMore} 人把一半以上的精力放在最重要的事上`,
    },
    { name: '协作与互助', status: help.waiting > 0 ? 'warn' : 'ok', text: helpParts.length > 0 ? `本周${helpParts.join('，')}` : '本周还没有互助记录' },
    { name: '行动是否见效', status: 'ok', text: actions.length === 0 ? '还没有记录行动' : `上次的 ${actions.length} 项行动：${effective} 项已见效，${actions.length - effective} 项进行中` },
    { name: '卡住的事项', status: review.risks.length > 0 ? 'warn' : 'ok', text: review.risks.length > 0 ? `${review.risks.length} 处，见下方风险` : '没有发现卡住的事项' },
  ];
}

/** 本周的求助：一共几次、还有几次没有人接 */
function helpOfWeek(tasks: Task[], start: number, end: number): { total: number; waiting: number } {
  let total = 0;
  let waiting = 0;
  for (const task of tasks) {
    if (task.deletedAt || !isHelpRequest(task)) continue;
    const day = localDayIndex(task.createdAt);
    if (day === null || day < start || day > end) continue;
    total += 1;
    if (isClaimableHelpRequest(task)) waiting += 1;
  }
  return { total, waiting };
}

/** 同一条风险用关联的事项来识别（一个事项在同一节奏下最多对应一条风险） */
function riskKey(risk: Risk): string {
  return `${risk.relatedType ?? ''}:${risk.relatedId ?? ''}`;
}

/** 通知的 id 按天确定：同一条风险、同一位收件人、同一天只发一条 */
function notificationId(risk: Risk, memberId: string, today: string): string {
  return `nrvw_week_${risk.relatedType ?? 'item'}_${risk.relatedId ?? ''}_${memberId}_${today}`;
}

function TeamBuddy({ log, logVersion }: { log: Log; logVersion: number }) {
  const { state, dispatch } = useStore();
  const me = state.currentUser;
  const uid = me?.id ?? '';
  const now = useDemoNow();
  const data = partnerDataOf(state);
  const [review, setReview] = useState<Review | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [outlineDone, setOutlineDone] = useState(false);

  // 行动效果跟踪：与应用里的「行动效果跟踪」面板共用同一份本机清单（按团队和当前用户区分）
  const scope = reviewActionKey(`${state.currentTeamId ?? 'no-team'}-${uid || 'no-user'}`);
  const [loadedScope, setLoadedScope] = useState(scope);
  const [actions, setActions] = useState<ReviewAction[]>(() => parseReviewActions(readDemoStorage(scope)));
  const [links, setLinks] = useState<Record<string, string>>(() => readRiskActionLinks(scope));
  if (loadedScope !== scope) {
    setLoadedScope(scope);
    setActions(parseReviewActions(readDemoStorage(scope)));
    setLinks(readRiskActionLinks(scope));
  }
  useEffect(() => {
    writeDemoStorage(scope, serializeReviewActions(actions));
  }, [scope, actions]);

  const knownIds = new Set(state.notifications.map(notification => notification.id));
  const today = dayKey(now);

  function generateReview() {
    setReview(buildReview('week', data, new Date()));
    log('review', '团队伙伴读完了本周的目标、项目和任务进展，准备好了回顾材料');
    demoToast('本周回顾已准备好，请查看');
  }

  /** 通知当事人和经理：用 store 现有的 ADD_NOTIFICATION，类型只用 overdue / reminder */
  function notify(risk: Risk) {
    // 发送前按最新数据重新核对，避免把已经处理掉的风险再发出去
    const latest = buildReview('week', data, new Date());
    const live = latest.risks.find(item => riskKey(item) === riskKey(risk));
    if (!live) {
      demoToast(`「${risk.text}」已不在最新的回顾里（可能已经处理），这次没有发送。可以重新生成回顾查看最新情况。`);
      return;
    }
    const { owners, managers } = riskRecipients(live, state.members);
    if (owners.length + managers.length === 0) return;
    const sender = me?.name?.trim() ?? '';
    const ownerNames = owners.map(member => member.name).filter(name => typeof name === 'string' && name.trim()).join('、') || '未指定';
    const createdAt = new Date().toISOString();
    const send = (memberId: string, role: 'owner' | 'manager') => {
      const payload: NotificationPayload = {
        id: notificationId(live, memberId, today),
        type: live.notifyType ?? 'reminder',
        title: `${latest.title}：发现风险`,
        message: `${sender ? `${sender}在` : ''}「${latest.title}」中发现风险：${role === 'owner' ? `你负责的${live.text}` : `${live.text}（当事人：${ownerNames}）`}。建议做法：${live.action}`,
        relatedId: live.relatedId ?? '',
        relatedType: live.relatedType ?? 'task',
        memberId,
        read: false,
        createdAt,
      };
      dispatch({ type: 'ADD_NOTIFICATION', payload });
    };
    owners.forEach(member => send(member.id, 'owner'));
    managers.forEach(member => send(member.id, 'manager'));
    log('notify', `已通知 ${owners.length} 位当事人、${managers.length} 位经理：${live.text}`);
    demoToast(`已通知 ${owners.length} 位当事人、${managers.length} 位经理`);
  }

  /** 安排这项行动：记进行动清单，下次回顾时检查有没有见效 */
  function arrange(risk: Risk) {
    const next = addReviewAction(actions, { title: risk.action, owner: me?.name ?? '' }, new Date());
    const created = next[next.length - 1];
    setActions(next);
    const nextLinks = { ...links, [riskKey(risk)]: created.id };
    setLinks(nextLinks);
    writeRiskActionLinks(scope, nextLinks);
    log('review', `经你确认，安排行动：${risk.action}`);
    demoToast('已安排行动，下次回顾时会检查');
  }

  const isArranged = (risk: Risk) => {
    const id = links[riskKey(risk)];
    return !!id && actions.some(action => action.id === id);
  };

  const focus = review ? buildFocus(data) : [];
  const findings = review ? buildCrossFindings(data) : [];
  const week = weekRangeOf(now);
  const help = helpOfWeek(state.tasks, week.start, week.end);
  const kudos = recentRecognitions(state.notifications, now).length;
  const dims = review ? buildDims(review, focus, help, kudos, actions) : [];
  const lowFocus = focus.filter(row => row.rate !== null && row.rate < 50).map(row => row.name);
  const canViewFeedback = canViewFeedbackDrafts(me?.role);
  const drafts = review && canViewFeedback ? buildFeedbackDrafts(data, uid, now) : [];
  const outlines = review && canViewFeedback ? buildOneOnOneOutlines(data, uid, now) : [];

  if (!review) {
    return (
      <>
        <TeamBuddyIntro />
        <div className="card">
          <div className="card-h">
            <h2>团队周度回顾</h2>
            <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <span className="hint">本周还没有生成</span>
              <button className="btn pri sm" onClick={generateReview}>生成本周回顾</button>
            </span>
          </div>
          <div className="why">点一下，伙伴会用大约一分钟读完全部进展，准备下面这些材料：整体情况、提前发现的风险、大家的精力分布、跨目标的发现、上次行动的效果。</div>
        </div>
        <AuditList key={logVersion} />
      </>
    );
  }

  return (
    <>
      <TeamBuddyIntro />
      <div className="card">
        <div className="card-h">
          <h2>团队周度回顾</h2>
          <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <span className="hint">已生成</span>
            <button className="btn pri sm" onClick={generateReview}>重新生成</button>
          </span>
        </div>
        <div className="chips16" style={{ marginBottom: 8 }}>
          {dims.map(dim => <span className={`tag ${dim.status === 'ok' ? 't-ok' : 't-mid'}`} key={dim.name}>{dim.name}</span>)}
        </div>
        {dims.map(dim => (
          <div className="kv" key={dim.name}>
            <span>{dim.name}</span>
            <span className="why">{dim.text}</span>
          </div>
        ))}
        <h3 style={{ marginTop: 16 }}>提前发现的风险</h3>
        {review.risks.length === 0 && <div className="why">本周没有发现风险。</div>}
        {review.risks.map((risk, index) => {
          const { owners, managers } = riskRecipients(risk, state.members);
          const ids = [...owners, ...managers].map(member => notificationId(risk, member.id, today));
          const notified = ids.length > 0 && ids.every(id => knownIds.has(id));
          return (
            <div className="sug" key={`${riskKey(risk)}-${index}`}>
              <div>
                <b>{risk.text}</b>
                <div className="why">{risk.evidence}</div>
              </div>
              <div className="lv">建议：{risk.action}。影响他人，需要你确认。</div>
              <div className="acts">
                {notified
                  ? <span className="tag t-ok">已通知当事人和经理</span>
                  : (
                    <button className="btn warn sm" disabled={ids.length === 0} onClick={() => notify(risk)}>
                      {ids.length === 0 ? '暂无收件人' : '通知当事人和经理'}
                    </button>
                  )}
                {isArranged(risk)
                  ? <span className="tag t-ok">已安排行动</span>
                  : <button className="btn warn sm" onClick={() => arrange(risk)}>安排这项行动</button>}
              </div>
            </div>
          );
        })}
        <h3 style={{ marginTop: 16 }}>大家的精力是否放在最重要的事上</h3>
        {focus.length === 0 && <div className="why">还没有成员。</div>}
        {focus.map(row => (
          <div className="kv" key={row.memberId}>
            <span>{row.name}</span>
            <span className="pbar" style={{ width: 200, height: 8 }} title={`高优先级 ${row.high} 件 / 未完成 ${row.open} 件`}>
              <i style={{ width: `${row.rate ?? 0}%` }} />
            </span>
            <span className="pill">{row.rate === null ? '暂无未完成任务' : `高优先级 ${row.rate}%`}</span>
          </div>
        ))}
        <div className="why" style={{ marginTop: 6 }}>深色部分是花在高优先级事情上的精力。{lowFocus.length > 0 && `${lowFocus.join('、')}明显偏低。`}</div>
        <h3 style={{ marginTop: 16 }}>跨目标、跨项目的发现</h3>
        {findings.length === 0 && <div className="why">没有发现名称明显相似的项目，也没有人同时参与 {BOTTLENECK_MIN} 项以上未完成任务。</div>}
        {findings.map((finding, index) => (
          <div className="risk" key={`${finding.kind}-${index}`}>
            <b>{finding.title}</b>
            <div className="why">{finding.detail}</div>
          </div>
        ))}
        <h3 style={{ marginTop: 16 }}>上次安排的行动，效果怎样</h3>
        {actions.length === 0 && <div className="why">还没有安排行动。在上方的风险里点「安排这项行动」，会记在这里。</div>}
        {actions.map(action => (
          <div className="kv" key={action.id}>
            <span>
              {action.title}
              {action.owner && <div className="why">负责人：{action.owner}</div>}
            </span>
            <span className="pill">{action.status === 'effective' ? REVIEW_ACTION_STATUS_LABELS.effective : `${REVIEW_ACTION_STATUS_LABELS.doing}，下次回顾时检查是否见效`}</span>
          </div>
        ))}
      </div>
      {canViewFeedback ? (
        <div className="card">
          <div className="card-h">
            <h2>给每个人的反馈与一对一提纲</h2>
            <span className="hint">只是谈话材料的草稿</span>
          </div>
          {drafts.length === 0 && <div className="why">团队里还没有其他成员。</div>}
          {drafts.map(draft => (
            <div className="sug" key={draft.memberId}>
              <div><b>{draft.name}</b>：{draft.observation}</div>
              <div className="lv">建议聊：{draft.topic}</div>
            </div>
          ))}
          <div style={{ marginTop: 10 }}>
            <button className="btn pri sm" onClick={() => { setOutlineOpen(true); log('review', `为 ${outlines.length} 位成员生成了一对一提纲`); }}>生成一对一提纲</button>{' '}
            {outlineDone ? <span className="tag t-ok">已生成，已记入行动记录</span> : <span className="why">每人三句话，发给对方之前可以先修改</span>}
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="card-h">
            <h2>给每个人的反馈</h2>
            <span className="tag t-grow">只有管理者能看到</span>
          </div>
          <div className="why">伙伴只为管理者准备谈话材料，谈不谈、怎么谈由管理者决定。每个人的个人伙伴会分别给本人反馈，那些内容管理者看不到。</div>
        </div>
      )}
      <AuditList key={logVersion} hint="每一步都可追溯" />
      <DemoModal open={outlineOpen} onClose={() => setOutlineOpen(false)}>
        <h2>一对一提纲（草稿）</h2>
        {outlines.map(outline => (
          <div className="sec" key={outline.memberId}>
            <b>{outline.name}</b>
            <ul style={{ margin: '4px 0 0' }}>
              <li>{outline.topic}</li>
              <li>本周哪件事最花精力：{outline.focus}</li>
              <li>有什么可以帮忙移开：{outline.help}</li>
            </ul>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
          <button className="btn" onClick={() => setOutlineOpen(false)}>关闭</button>
          <button
            className="btn pri"
            onClick={() => {
              setOutlineOpen(false);
              setOutlineDone(true);
              demoToast('已记下，何时和每位成员聊由你决定');
            }}
          >
            确认并记下来
          </button>
        </div>
      </DemoModal>
      <DemoMask open={outlineOpen} onClose={() => setOutlineOpen(false)} />
    </>
  );
}

/** 「团队伙伴做什么」说明卡片 */
function TeamBuddyIntro() {
  return (
    <div className="card">
      <div className="card-h">
        <h2>团队伙伴做什么</h2>
        <span className="tag t-ok">只使用工作数据</span>
      </div>
      <div className="why">它每周读一遍目标、项目、任务的进展，提前发现卡住的地方，替每个人准备沟通材料，并在下次回顾时检查上次的行动有没有见效。它不读取任何人的个人目标、习惯和生活内容，不做评价，不排名。做什么，由人决定。</div>
    </div>
  );
}
