/**
 * 工作台（演示里的 viewHomeOpt、subView、kpis、teamTab，以及 teamTab 里「送出一份认可」的弹层）
 *
 * 顶部标签：我的今日 · 主要部分 / 业务现况 / 风险智能 / 后续计划 / 甘特图 / 团队。
 * 「我的今日」在 DemoTodayMy 里；其余标签都在这里。
 * 谁能看到哪些标签按应用里的权限规则判断（lib/assistant/scope.ts），与现有布局的工作台一致：
 * 「业务现况」「风险智能」「团队」只有管理员能用；请求打开的标签对当前用户不可用时，显示「我的今日」。
 *
 * 工作台合并（开关 wbmerge）：「后续计划」并入「我的今日」——标签栏里去掉「后续计划」，
 * 在「我的今日」最后追加应用原有的「本周和以后」卡片；有地方请求打开「后续计划」时改为显示「我的今日」。
 * 开关关闭时一切与原来相同。
 */
import { Suspense, useEffect, useMemo, useState } from 'react';
import type { CollabUser } from '@/lib/collab';
import { useStore } from '@/store/useStore';
import { NAV_LAYOUT_LABELS } from '@/lib/navLayout';
import { useAssistantFeatures, isFeatureOn } from '@/lib/assistant/core';
import WeekAndBeyondCard from '@/components/dashboard/WeekAndBeyondCard';
import { calcMemberLoads } from '@/lib/resourceBottleneck';
import { consumeDashboardTabRequest, DASHBOARD_TAB_EVENT } from '@/lib/dashboardTab';
import {
  RECOGNITION_TYPES, buildRecognitionNotifications, claimHelpRequest, dayKey, helpContent,
  isClaimedHelpRequest, isHelpRequest, openHelpRequests, recentRecognitions, type RecognitionType,
} from '@/lib/interactions';
import { canUseDashboardTab, canUseTeamFeatures, type ScopeViewer } from '@/lib/assistant/scope';
import { DemoMask, DemoModal, DemoToast, Pbar } from './DemoUi';
import { demoToast } from './DemoShared';
import { useDemoView, useEscapeClose, useKpis } from './DemoBoardView';
import { Kpis } from './DemoBoardParts';
import { collectRisks, dayDiff, dueLabel, ganttBars, isOpenTask, nameWithMe, parseRecognition, upcomingSchedule } from './DemoBoardData';
import DemoTodayMy from './DemoTodayMy';
import { lazyLoad } from '@/lib/lazyLoad';

type Tab = 'my' | 'biz' | 'risk' | 'plan' | 'gantt' | 'team';
type SubTab = Exclude<Tab, 'my' | 'team'>;

const TABS: ReadonlyArray<[Tab, string]> = [
  ['my', '我的今日'], ['biz', '业务现况'], ['risk', '风险智能'], ['plan', '后续计划'], ['gantt', '甘特图'], ['team', '团队'],
];

const SUB_TITLE: Record<SubTab, string> = { biz: '业务现况', risk: '风险智能', plan: '后续计划', gantt: '甘特图' };
const SUB_EMPTY: Record<SubTab, string> = { biz: '还没有目标。', risk: '没有发现风险。', plan: '近几天没有到期的任务。', gantt: '还没有项目。' };

/** 应用里其他地方请求打开工作台某个标签时（lib/dashboardTab），对应到演示的标签 */
const REQUEST_TAB: Record<string, Tab> = {
  myToday: 'my', conversational: 'my', business: 'biz', riskAI: 'risk', plans: 'plan', gantt: 'gantt', team: 'team',
};

/** 演示里的标签对应应用里工作台的页签名。权限规则（lib/assistant/scope.ts）用的是应用里的页签名 */
const APP_TAB: Record<Tab, string> = { my: 'myToday', biz: 'business', risk: 'riskAI', plan: 'plans', gantt: 'gantt', team: 'team' };

/**
 * 某人能否使用新布局工作台的某个标签，与现有布局用同一套规则（lib/assistant/scope.ts）：
 * 「业务现况」「风险智能」只有管理员能用；「团队」是团队层面的功能，同样只有管理员能用。
 * 「个人聚焦与可见范围」开关关闭时所有人都能用（与原来一致）。
 */
function canUseTab(viewer: ScopeViewer | null | undefined, tab: Tab): boolean {
  return tab === 'team' ? canUseTeamFeatures(viewer) : canUseDashboardTab(viewer, APP_TAB[tab]);
}

/**
 * 请求的页签对应到演示的标签；不是工作台的页签时返回 null（与原来一样，忽略这个请求）。
 * 工作台合并后，「后续计划」（应用里的页签名是 plans，见 pages/dashboard/mergedTabs.ts）并入「我的今日」，
 * 请求打开它时改为「我的今日」。
 */
function requestedTab(requested: string | null | undefined, planMerged: boolean): Tab | null {
  if (!requested || !REQUEST_TAB[requested]) return null;
  return planMerged && requested === 'plans' ? 'my' : REQUEST_TAB[requested];
}

// 应用原有的详情面板很重（附件、AI 对话等），点开一条任务时才加载
const ItemDetailPanel = lazyLoad(() => import('@/components/ItemDetailPanel').then(m => ({ default: m.ItemDetailPanel })));

/** 别人正在查看的页面在「日程与协作」里的叫法 */
const PAGE_LABEL: Record<string, string> = {
  dashboard: '工作台', goals: '目标', projects: '项目中心', tasks: '任务中心', knowledge: '知识库', partner: '伙伴', insight: '报告', admin: '设置',
};

const SELECT_STYLE = { width: '100%', border: '1px solid var(--line)', borderRadius: 9, padding: '7px 9px', marginTop: 4 } as const;

interface DemoTodayPageProps {
  onPageChange?: (page: string) => void;
  /** 在线协作的成员，由外壳传入；没有传入时「日程与协作」只显示日程 */
  onlineUsers?: CollabUser[];
}

export default function DemoTodayPage({ onPageChange, onlineUsers }: DemoTodayPageProps) {
  const { state } = useStore();
  // 订阅功能开关：管理员切换「工作台合并」后，标签和内容立即更新
  useAssistantFeatures();
  const viewer = state.currentUser;
  const currentId = viewer?.id ?? '';
  // 工作台合并（上面已经订阅了开关变化，这里读到的是最新值）：「后续计划」并入「我的今日」
  const planMerged = isFeatureOn('wbmerge');
  // 个人聚焦：「业务现况」「风险智能」「团队」只对管理员开放；请求打开的标签对当前用户不可用时，显示「我的今日」
  const [tab, setTab] = useState<Tab>(() => {
    const initial = requestedTab(consumeDashboardTabRequest(), planMerged) ?? 'my';
    return canUseTab(viewer, initial) ? initial : 'my';
  });

  useEffect(() => {
    const onRequest = (event: Event) => {
      const next = requestedTab((event as CustomEvent).detail as string | undefined, planMerged);
      if (next) setTab(canUseTab(viewer, next) ? next : 'my');
    };
    window.addEventListener(DASHBOARD_TAB_EVENT, onRequest);
    return () => window.removeEventListener(DASHBOARD_TAB_EVENT, onRequest);
    // 切换用户后可用的标签可能不同，所以跟着当前用户重新监听；开关变化后，请求打开「后续计划」时显示哪个标签也跟着变
  }, [viewer, planMerged]);

  // 正停在「后续计划」时打开了「工作台合并」：改为显示「我的今日」（开关再关闭时回到原来的标签）
  // 正停在自己不能使用的标签上时（例如切换用户、或者重新打开「个人聚焦」开关），同样改为显示「我的今日」
  const shownTab: Tab = planMerged && tab === 'plan' ? 'my' : canUseTab(viewer, tab) ? tab : 'my';

  return (
    <>
      <h1>工作台</h1>
      <p className="sub">{NAV_LAYOUT_LABELS.optimized}：「我的今日」是工作台的主要部分。原有的概览内容作为标签保留。</p>
      <div className="tabs">
        {TABS.filter(([key]) => (key !== 'plan' || !planMerged) && canUseTab(viewer, key)).map(([key, label]) => (
          <button key={key} type="button" className={shownTab === key ? 'on' : undefined} onClick={() => setTab(key)}>
            {label}{key === 'my' ? ' · 主要部分' : ''}
          </button>
        ))}
      </div>
      {shownTab === 'my' && <DemoTodayMy key={currentId} onPageChange={onPageChange} />}
      {/* 工作台合并：「本周和以后」放在「我的今日」的最后 */}
      {shownTab === 'my' && planMerged && <DemoWeekAndBeyond />}
      {shownTab === 'team' && <TeamTab onlineUsers={onlineUsers} />}
      {shownTab !== 'my' && shownTab !== 'team' && <SubView tab={shownTab} />}
    </>
  );
}

/**
 * 「本周和以后」（工作台合并）：原「后续计划」里的「即将到期」，复用应用原有的卡片，放在「我的今日」的最后。
 * 列出谁的任务由卡片自己按当前的查看范围决定（团队整体视图下是整个团队的任务，查看某位成员时是这位成员的），
 * 与现有布局里是同一张卡片、同一个规则。点一条任务，打开应用原有的详情面板。
 */
function DemoWeekAndBeyond() {
  const [detailId, setDetailId] = useState<string | null>(null);
  return (
    <>
      {/* 应用原有的界面：与「打开完整页面」的内容一样放在 .dl-legacy 里，颜色变量才是应用自己的（见 DemoShellBase.css） */}
      <div className="dl-legacy" style={{ marginTop: 16 }}>
        <WeekAndBeyondCard onOpenDetail={id => setDetailId(id)} />
      </div>
      {detailId !== null && (
        <Suspense fallback={null}>
          <div className="dl-legacy">
            <ItemDetailPanel isOpen itemType="task" itemId={detailId} onClose={() => setDetailId(null)} />
          </div>
        </Suspense>
      )}
    </>
  );
}

/** 业务现况 / 风险智能 / 后续计划 / 甘特图（演示里的 subView） */
function SubView({ tab }: { tab: SubTab }) {
  const view = useDemoView();
  const { today } = view;
  const counts = useKpis(view.tasks, today);
  const { members } = view.state;

  const goals = useMemo(
    () => (tab === 'biz' ? view.goals.filter(goal => goal.status !== 'cancelled') : []),
    [tab, view.goals],
  );
  const risks = useMemo(
    () => (tab === 'risk' ? collectRisks({ tasks: view.tasks, goals: view.goals, projects: view.projects, members }, new Date()) : []),
    [tab, view.tasks, view.goals, view.projects, members],
  );
  const plans = useMemo(
    () => (tab === 'plan'
      ? view.tasks
        .filter(task => isOpenTask(task) && !!task.dueDate && (dayDiff(task.dueDate, today) ?? -1) >= 0)
        .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))
        .slice(0, 8)
      : []),
    [tab, view.tasks, today],
  );
  const bars = useMemo(() => (tab === 'gantt' ? ganttBars(view.projects) : []), [tab, view.projects]);

  const empty = tab === 'biz' ? goals.length === 0 : tab === 'risk' ? risks.length === 0 : tab === 'plan' ? plans.length === 0 : view.projects.length === 0;

  return (
    <>
      <Kpis counts={counts} />
      <div className="card">
        <div className="card-h"><h2>{SUB_TITLE[tab]}</h2><span className="hint">原有内容保持不变</span></div>
        {empty && <div className="why">{SUB_EMPTY[tab]}</div>}
        {tab === 'biz' && goals.map(goal => (
          <div key={goal.id} className="kv"><span>{goal.title}</span><span><Pbar value={goal.progress} /></span></div>
        ))}
        {tab === 'risk' && risks.map(risk => (
          <div key={`${risk.relatedType ?? ''}:${risk.relatedId ?? ''}:${risk.text}`} className="risk">{risk.text}</div>
        ))}
        {tab === 'plan' && plans.map(task => (
          <div key={task.id} className="kv"><span>{task.title}</span><span className="pill">{dueLabel(task.dueDate, today)}</span></div>
        ))}
        {tab === 'gantt' && view.projects.map((project, index) => (
          <div key={project.id} className="kv">
            <span>{project.title}</span>
            <span className="pbar" style={{ width: 140 }}>
              <i style={{ width: `${bars[index]?.width ?? 0}%`, marginLeft: `${bars[index]?.offset ?? 0}%` }} />
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

/** 团队（演示里的 teamTab）：团队负载、互助、本周的认可、日程与协作 */
function TeamTab({ onlineUsers }: { onlineUsers?: CollabUser[] }) {
  const { state, dispatch } = useStore();
  const view = useDemoView();
  const { me, today } = view;
  const counts = useKpis(view.tasks, today);
  const [sendOpen, setSendOpen] = useState(false);
  const closeSend = () => setSendOpen(false);
  useEscapeClose(sendOpen, closeSend);

  const { tasks, members, notifications, scheduleEvents } = state;
  const nameOf = (memberId: string | undefined) => members.find(member => member.id === memberId)?.name?.trim() || '未知';
  const myId = me?.id;

  const loads = useMemo(() => [...calcMemberLoads(tasks, members)].sort((a, b) => b.loadIndex - a.loadIndex), [tasks, members]);
  const open = useMemo(() => openHelpRequests(tasks), [tasks]);
  // 我正在帮的求助：已经认领、还没有完成，并且我在参与人里
  const helping = useMemo(
    () => tasks.filter(task => !task.deletedAt && isOpenTask(task) && isHelpRequest(task) && isClaimedHelpRequest(task)
      && !!myId && task.leaderId !== myId && (task.supporterIds ?? []).includes(myId)),
    [tasks, myId],
  );
  const recent = useMemo(() => recentRecognitions(notifications, new Date()), [notifications]);
  const schedule = useMemo(() => upcomingSchedule(scheduleEvents, today), [scheduleEvents, today]);

  const online = onlineUsers ?? [];
  const viewing = online.filter(user => user.id !== myId && user.cursor?.entity && PAGE_LABEL[user.cursor.entity]);
  const collabText = [
    online.length > 0 ? `当前 ${online.length} 人在线` : '',
    viewing.map(user => `${user.name} 正在查看「${PAGE_LABEL[user.cursor?.entity ?? '']}」`).join('，'),
  ].filter(Boolean).join('，');

  function claim(taskId: string) {
    const task = tasks.find(item => item.id === taskId);
    if (!me || !task) return;
    dispatch({ type: 'UPDATE_TASK', payload: claimHelpRequest(task, me.id) });
    dispatch({
      type: 'ADD_NOTIFICATION',
      payload: {
        id: `nclaim_${today}_${task.id}`, type: 'assigned', title: '有人来帮忙了',
        message: `${me.name} 认领了你的求助「${helpContent(task)}」`,
        relatedId: task.id, relatedType: 'task', memberId: task.leaderId, read: false, createdAt: new Date().toISOString(),
      },
    });
    demoToast(`已告诉${nameOf(task.leaderId)}，你来帮忙`);
  }

  return (
    <>
      <Kpis counts={counts} />
      <div className="grid g-2col">
        <div>
          <div className="card">
            <div className="card-h"><h2>团队负载</h2><span className="hint">超过 100% 标红</span></div>
            {loads.length === 0 && <div className="why">还没有成员。</div>}
            {loads.map(load => (
              <div key={load.memberId} className={'load' + (load.loadIndex > 100 ? ' over' : '')}>
                <div className="top"><span>{nameWithMe(load.memberName, load.memberId === myId)}</span><span className="pct">{load.loadIndex}%</span></div>
                <div className="bar"><i style={{ width: `${Math.min(100, load.loadIndex)}%` }} /></div>
              </div>
            ))}
          </div>
          <div className="card">
            <div className="card-h"><h2>互助</h2><span className="hint">谁需要帮助，谁在帮</span></div>
            {open.length === 0 && <div className="why">现在没有等待认领的求助。</div>}
            {open.map(task => (
              <div key={task.id} className="risk">
                {nameOf(task.leaderId)} 求助：{helpContent(task)}{' '}
                {task.leaderId !== myId && <button type="button" className="btn sm" onClick={() => claim(task.id)}>我来帮</button>}
              </div>
            ))}
            {helping.map(task => (
              <div key={`helping-${task.id}`} className="ai-note">你在帮{nameOf(task.leaderId)}：{helpContent(task)}</div>
            ))}
          </div>
        </div>
        <div>
          <div className="card">
            <div className="card-h"><h2>本周的认可</h2><span className="hint">不排名，只是让善意被看见</span></div>
            {recent.length === 0 && <div className="why">本周还没有认可。</div>}
            {recent.map(notification => {
              const parts = parseRecognition(notification.message);
              const from = parts?.senderName === nameOf(myId) && parts?.senderName ? '我' : parts?.senderName ?? '团队成员';
              const to = notification.memberId === myId ? '我' : parts?.recipientName ?? '团队成员';
              return (
                <div key={notification.id} className="risk">
                  <b>{from}</b> 送给 <b>{to}</b> · {parts?.type ?? '认可'}
                  {(parts?.contextTitle || parts?.note) && (
                    <div className="why">{[parts?.contextTitle ? `关于「${parts.contextTitle}」` : '', parts?.note].filter(Boolean).join('：')}</div>
                  )}
                </div>
              );
            })}
            <div style={{ marginTop: 8 }}><button type="button" className="btn sm" onClick={() => setSendOpen(true)}>送出一份认可</button></div>
          </div>
          <div className="card">
            <div className="card-h"><h2>日程与协作</h2></div>
            {schedule.length === 0 && !collabText && <div className="why">最近没有日程，也没有同事在线。</div>}
            {schedule.map(line => <div key={line} className="risk">{line}</div>)}
            {collabText && <div className="risk">{collabText}</div>}
          </div>
        </div>
      </div>

      {/* 送出一份认可（演示里的 kudo 弹层） */}
      <DemoModal open={sendOpen} onClose={closeSend}>
        {/* 内容在关闭后保留到淡出结束；每次打开时重建，表单是空的 */}
        {me && <SendRecognition key={sendOpen ? 'open' : 'closed'} meId={me.id} myName={me.name} onDone={closeSend} />}
      </DemoModal>
      <DemoMask open={sendOpen} onClose={closeSend} />
      <DemoToast />
    </>
  );
}

/** 送出一份认可：应用里的认可是两条站内通知，一条发给对方、一条留给自己（见 lib/interactions） */
function SendRecognition({ meId, myName, onDone }: { meId: string; myName: string; onDone: () => void }) {
  const { state, dispatch } = useStore();
  const today = dayKey();
  const recipients = state.members.filter(member => member.status === 'active' && member.id !== meId);
  const [toId, setToId] = useState(recipients[0]?.id ?? '');
  const [kind, setKind] = useState<RecognitionType>(RECOGNITION_TYPES[0]);
  const [note, setNote] = useState('');

  function send() {
    const to = recipients.find(member => member.id === toId);
    if (!to) return;
    buildRecognitionNotifications({
      recipientId: to.id, recipientName: to.name, senderId: meId, senderName: myName,
      type: kind, note, context: null, today, createdAt: new Date().toISOString(),
    }).forEach(payload => dispatch({ type: 'ADD_NOTIFICATION', payload }));
    demoToast(`认可已送给 ${to.name}`);
    onDone();
  }

  return (
    <>
      <h2>送出一份认可</h2>
      <div className="sec">
        <div className="why">送给谁</div>
        <select style={SELECT_STYLE} value={toId} onChange={event => setToId(event.target.value)} aria-label="送给谁">
          {recipients.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
        </select>
        <div className="why" style={{ marginTop: 8 }}>因为什么</div>
        <select style={SELECT_STYLE} value={kind} onChange={event => setKind(event.target.value as RecognitionType)} aria-label="因为什么">
          {RECOGNITION_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
        </select>
        <textarea className="ar" placeholder="写一句具体的话（可以不写）" value={note} onChange={event => setNote(event.target.value)} />
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
        <button type="button" className="btn" onClick={onDone}>取消</button>
        <button type="button" className="btn pri" disabled={!toId} onClick={send}>送出</button>
      </div>
    </>
  );
}
