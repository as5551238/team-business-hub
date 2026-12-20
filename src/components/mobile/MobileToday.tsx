/**
 * MobileToday — 移动端「今日」首屏（个人指挥台 + 收件箱）
 *
 * 对标：Todoist "Today"（只显示此刻相关）+ Linear "Inbox"（只呈现需要我处理的）。
 * 结构：Hero（今日 x/y + AI 一句话建议）→ 摘要横幅（通知纪律）→ 逾期 → 今日到期 → 进行中 → 需要关注
 * 每个条目：勾选完成 / 左滑或点时钟「稍后处理」/ 点击打开详情。
 *
 * 新增层（开场问候、我的业务优先级、贴合度、做成的事等）插在 Hero 之后，
 * 与桌面工作台使用同一套组件，受「新功能开关」控制；关闭后本页与原来完全一致。
 *
 * 手机宽度下减负（2026-12-19 用户确认：手机上所有页面都减负）：
 * 开场问候、外部信息、贴合度、做成的事、团队花园、我的隐私这些次要卡片默认不显示，
 * 「我的业务优先级」和今天要做的事（逾期、今日到期、需要关注、进行中）排在最前面；
 * 点右上角的「更多面板」展开次要卡片（与其他页面「展开筛选和工具栏」共用同一个状态）。
 */
import { Suspense, useMemo, useState, useEffect, useCallback, type ReactNode } from 'react';
import { useStore } from '@/store/useStore';
import { activeTasks, activeGoals } from '@/store/shared';
import { generateMorningBriefingLocal } from '@/lib/ai/aiMorningBriefing';
import { buildInboxItems, snoozeItem, dismissItem, getSnoozeMap, getDismissMap, inboxStorage, SNOOZE_OPTIONS, snoozeTargetTs, type InboxItem } from '@/lib/inboxModel';
import { takeDigestIfDue } from '@/lib/browserNotify';
import { SwipeRow } from '@/components/mobile/SwipeRow';
import { GreetingCard, AssistantTodayPanels } from '@/components/assistant/AssistantPanels';
import { MyPrivacyCard } from '@/components/assistant/TeamRhythm';
import { isAdminRole } from '@/lib/roleUtils';
import { useSe27 } from '@/hooks/useSe27';
import { useIsPhoneWidth } from '@/lib/mobileTasksView';
import { useChromeCollapsed, setChromeCollapsed } from '@/lib/mobileUiState';
import { useAssistantFeatures } from '@/lib/assistant/core';
import { CheckCircle2, Circle, AlertTriangle, Clock, PlayCircle, AtSign, Lock, ShieldQuestion, X, Target, ChevronDown, ChevronUp } from 'lucide-react';
import type { Task } from '@/types';
import { lazyLoad } from '@/lib/lazyLoad';

/* 施耐德2027：「今日」页的图层。按需加载 */
const SeTodayMobileBefore = lazyLoad(() => import('@/components/se2027/SeTodayTop').then(module => ({ default: module.SeTodayMobileBefore })));
const SeTodayMobileAfter = lazyLoad(() => import('@/components/se2027/SeTodayTop').then(module => ({ default: module.SeTodayMobileAfter })));

interface Props {
  onOpenDetail: (id: string, type: 'goal' | 'project' | 'task') => void;
  /** 切换到其他页面；快捷入口用。没有传入时入口仍然显示，但点击不会跳转 */
  onNavigate?: (page: string) => void;
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

type DetailType = 'goal' | 'project' | 'task';

export function MobileToday({ onOpenDetail, onNavigate }: Props) {
  const { state, dispatch } = useStore();
  const [justDone, setJustDone] = useState<Set<string>>(() => new Set());
  const [snoozeTarget, setSnoozeTarget] = useState<InboxItem | null>(null);
  const [digest, setDigest] = useState<string | null>(null);
  const userId = state.currentUser?.id;
  const today = todayISO();

  // 通知纪律：应用打开时若摘要到期则展示一次
  useEffect(() => { setDigest(takeDigestIfDue()); }, []);

  const tasks = activeTasks(state.tasks) as Task[];
  const goals = activeGoals(state.goals);
  const isAdmin = isAdminRole(state.currentUser?.role);
  // 施耐德2027 的图层是否显示（决定要不要加载它的组件）
  const se27 = useSe27();
  // 手机宽度下：次要卡片默认收起，点「更多面板」展开（与其他页面共用「展开 / 收起」的状态）
  const phone = useIsPhoneWidth();
  const secondaryCollapsed = useChromeCollapsed();
  const slim = phone && secondaryCollapsed;
  const features = useAssistantFeatures();
  // 有没有次要卡片可收：开关都关着时不显示「更多面板」按钮
  const hasSecondary = features.master && ['greet', 'ext', 'align', 'succ', 'biz', 'rhythm'].some(k => features.on[k as keyof typeof features.on]);
  // 手机上的小字不小于 12 像素
  const subText = phone ? 'text-xs' : 'text-[11px]';
  const tinyText = phone ? 'text-xs' : 'text-[10px]';

  const isMine = (t: Task) => t.leaderId === userId || (t.supporterIds ?? []).includes(userId ?? '');

  const briefing = useMemo(() => generateMorningBriefingLocal(state), [state]);
  const inbox = useMemo(
    () => buildInboxItems({ tasks, goals, comments: state.comments || [], risks: briefing.riskAlerts, userId, isAdmin, today }, getSnoozeMap(inboxStorage(userId)), getDismissMap(inboxStorage(userId))),
    [tasks, goals, state.comments, briefing, userId, isAdmin, today],
  );

  const overdue = inbox.filter(i => i.kind === 'overdue');
  const dueToday = inbox.filter(i => i.kind === 'dueToday');
  const attention = inbox.filter(i => ['blocked', 'mention', 'approval', 'risk'].includes(i.kind));
  const inProgress = useMemo(() => tasks.filter(t => isMine(t) && t.status === 'in_progress' && t.dueDate !== today && !(!!t.dueDate && t.dueDate < today)), [tasks, userId, today]); // eslint-disable-line react-hooks/exhaustive-deps

  const doneToday = useMemo(() => tasks.filter(t => t.leaderId === userId && t.status === 'done' && ((t.completedAt || t.updatedAt || '').slice(0, 10) === today)).length, [tasks, userId, today]);
  const visibleJustDone = [...overdue, ...dueToday].filter(i => justDone.has(i.id)).length;
  const doneCount = doneToday + visibleJustDone;
  const remaining = overdue.filter(i => !justDone.has(i.id)).length + dueToday.filter(i => !justDone.has(i.id)).length;
  const totalCount = doneCount + remaining;
  const pct = totalCount === 0 ? 100 : Math.round((doneCount / totalCount) * 100);

  const suggestion = useMemo(() => {
    const parts: string[] = [];
    if (overdue.length) parts.push(`有 ${overdue.length} 项逾期任务需优先处理`);
    const risks = attention.filter(i => i.kind === 'risk').length;
    if (risks) parts.push(`检测到 ${risks} 个风险信号`);
    if (!parts.length && dueToday.length) parts.push(`今天有 ${dueToday.length} 项到期，按节奏推进`);
    if (!parts.length) parts.push('今日无紧急事项，适合推进中长期目标');
    return parts.join('；') + '。';
  }, [overdue.length, dueToday.length, attention]);

  const complete = useCallback((id: string) => {
    setJustDone(prev => { const n = new Set(prev); n.add(id); return n; });
    dispatch({ type: 'UPDATE_TASK', payload: { id, updates: { status: 'done' } } });
  }, [dispatch]);

  const openItem = useCallback((item: InboxItem) => {
    if (item.commentId) dispatch({ type: 'UPDATE_COMMENT', payload: { id: item.commentId, updates: { isRead: true } } });
    onOpenDetail(item.detailId, item.detailType);
  }, [dispatch, onOpenDetail]);

  const confirmSnooze = useCallback((key: string) => {
    const item = snoozeTarget;
    if (!item) return;
    if (item.taskId) {
      // 任务：真实改期到稍后目标日（用户在任务页可见）
      const d = new Date(snoozeTargetTs(key));
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      dispatch({ type: 'UPDATE_TASK', payload: { id: item.taskId, updates: { dueDate: iso } } });
    } else {
      snoozeItem(item, key, inboxStorage(userId));
    }
    setSnoozeTarget(null);
  }, [snoozeTarget, dispatch, userId]);

  const ignoreItem = useCallback(() => {
    if (snoozeTarget) dismissItem(snoozeTarget, inboxStorage(userId));
    setSnoozeTarget(null);
  }, [snoozeTarget, userId]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好';
  const firstName = (state.currentUser?.name || '').slice(0, 3);

  const leadingFor = (item: InboxItem): ReactNode => {
    if (item.taskId && item.kind !== 'blocked') {
      const done = justDone.has(item.id);
      return (
        <button onClick={e => { e.stopPropagation(); complete(item.taskId!); }} disabled={done} aria-label={done ? '已完成' : `完成 ${item.title}`} className="relative shrink-0 w-[36px] h-[36px] -my-1 -ml-1 flex items-center justify-center text-muted-foreground hover:text-primary disabled:text-emerald-600 before:absolute before:-inset-2.5">
          {done ? <CheckCircle2 size={22} className="text-emerald-600" /> : <Circle size={22} />}
        </button>
      );
    }
    const icon = item.kind === 'blocked' ? <Lock size={18} className="text-amber-600" /> : item.kind === 'mention' ? <AtSign size={18} className="text-purple-600" /> : item.kind === 'approval' ? <ShieldQuestion size={18} className="text-indigo-600" /> : <AlertTriangle size={18} className="text-rose-600" />;
    return <span className="w-[22px] flex justify-center">{icon}</span>;
  };

  const row = (item: InboxItem, tone: 'red' | 'purple' | 'amber' | 'default', isDone: boolean) => (
    <SwipeRow key={`${item.kind}:${item.id}`} leading={leadingFor(item)} onClick={() => !isDone && openItem(item)} onSnooze={() => setSnoozeTarget(item)} ariaLabel={item.title} tone={tone}>
      <p className={`text-sm leading-snug ${isDone ? 'line-through opacity-60' : ''}`}>{item.title}</p>
      {item.sub && <p className={`${subText} mt-0.5 ${item.kind === 'overdue' ? 'text-red-500' : 'text-muted-foreground'}`}>{item.sub}</p>}
      {/* 目标锚点：这条任务服务于哪个目标 */}
      {item.goalId && item.goalTitle != null && (
        <div
          className="relative mt-1.5 flex items-center gap-1.5 rounded-md bg-indigo-50 dark:bg-indigo-900/30 px-1.5 py-1 cursor-pointer before:absolute before:-inset-y-2.5 before:inset-x-0"
          onClick={e => { e.stopPropagation(); onOpenDetail(item.goalId!, 'goal'); }}
          role="button"
          tabIndex={0}
          onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); onOpenDetail(item.goalId!, 'goal'); } }}
          style={{ minHeight: '36px' }}
          aria-label={`目标：${item.goalTitle}`}
        >
          <Target size={11} className="text-indigo-600 shrink-0" />
          <span className={`${tinyText} text-indigo-700 dark:text-indigo-300 truncate flex-1`}>{item.goalTitle}</span>
          <span className="h-1 w-10 bg-indigo-200 dark:bg-indigo-800 rounded-full overflow-hidden shrink-0"><span className="block h-full bg-indigo-500 rounded-full" style={{ width: `${item.goalProgress ?? 0}%` }} /></span>
          <span className={`${tinyText} text-indigo-700 dark:text-indigo-300 font-medium shrink-0`}>{item.goalProgress}%</span>
        </div>
      )}
    </SwipeRow>
  );

  const everythingDone = remaining === 0 && inProgress.length === 0 && attention.length === 0;

  // 今天要做的事：逾期、今日到期、需要关注、进行中
  const taskLists = (
    <>
      {/* 逾期 */}
  <section aria-label="逾期">
    <h3 className="flex items-center gap-1.5 text-sm font-semibold mb-2"><AlertTriangle size={15} className="text-red-600" />逾期 ({overdue.length})</h3>
    {overdue.length === 0 ? <p className="text-xs text-muted-foreground py-2">没有逾期，保持得很好</p> : <div className="space-y-2">{overdue.map(i => row(i, 'red', justDone.has(i.id)))}</div>}
  </section>

  {/* 今日到期 */}
  <section aria-label="今日到期">
    <h3 className="flex items-center gap-1.5 text-sm font-semibold mb-2"><Clock size={15} className="text-blue-600" />今日到期 ({dueToday.length})</h3>
    {dueToday.length === 0 ? <p className="text-xs text-muted-foreground py-2">今天没有到期任务</p> : <div className="space-y-2">{dueToday.map(i => row(i, 'default', justDone.has(i.id)))}</div>}
  </section>

  {/* 需要关注（收件箱：阻塞 / @我 / 审批 / 风险） */}
  {attention.length > 0 && (
    <section aria-label="需要关注">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold mb-2"><AtSign size={15} className="text-purple-600" />需要关注 ({attention.length})</h3>
      <div className="space-y-2">
        {attention.map(i => row(i, i.kind === 'mention' ? 'purple' : i.kind === 'blocked' ? 'amber' : 'default', false))}
      </div>
      <p className={`${tinyText} text-muted-foreground mt-1.5 px-1`}>左滑条目或点右侧时钟可「稍后处理」</p>
    </section>
  )}

  {/* 进行中 */}
  {inProgress.length > 0 && (
    <section aria-label="进行中">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold mb-2"><PlayCircle size={15} className="text-emerald-600" />进行中 ({inProgress.length})</h3>
      <div className="space-y-2">
        {inProgress.map(t => (
          <div key={t.id} className="flex items-start gap-3 p-3 rounded-xl border border-border bg-card cursor-pointer" role="button" tabIndex={0} onClick={() => onOpenDetail(t.id, 'task')} onKeyDown={e => { if (e.key === 'Enter') onOpenDetail(t.id, 'task'); }}>
            <button onClick={e => { e.stopPropagation(); complete(t.id); }} aria-label={`完成 ${t.title}`} className="relative shrink-0 w-[36px] h-[36px] -my-1 -ml-1 flex items-center justify-center text-muted-foreground hover:text-primary"><Circle size={22} /></button>
            <div className="flex-1 min-w-0">
              <p className="text-sm leading-snug">{t.title}</p>
              {t.dueDate && <p className={`${subText} text-muted-foreground mt-0.5`}>截止 {t.dueDate.slice(5)}</p>}
            </div>
          </div>
        ))}
      </div>
    </section>
  )}

  {everythingDone && <p className="text-center text-sm text-muted-foreground py-8">今天的事情都处理完了 🎉</p>}
    </>
  );

  // 次要卡片：开场问候、其余面板、我的隐私（手机上默认收起，展开后与原来的顺序相同）
  const secondaryCards = (
    <>
      <GreetingCard mobile />
      <AssistantTodayPanels mobile />
      {/* 我的隐私（收到的沟通，以及「管理员查看成员的界面不会留下记录」的说明）；受开关控制 */}
      <MyPrivacyCard />
    </>
  );

  return (
    <div className="space-y-4">
      {/* 摘要横幅（通知纪律：安静时段积压的通知在此一次性呈现） */}
      {digest && (
        <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs" role="status">
          <span className="flex-1">📬 {digest}</span>
          <button onClick={() => setDigest(null)} className="relative p-0.5 rounded hover:bg-amber-100 dark:hover:bg-amber-900/40 before:absolute before:-inset-[13px]" aria-label="关闭摘要"><X size={14} /></button>
        </div>
      )}

      {/* Hero */}
      <section className="relative rounded-2xl bg-gradient-to-br from-primary to-blue-500 text-white p-4 shadow-lg" aria-label="今日概览">
        <div className="flex items-end justify-between gap-2">
          <div className={phone && hasSecondary ? 'pr-20' : undefined}>
            <p className="text-xs opacity-80">{greeting}{firstName ? `，${firstName}` : ''}</p>
            <p className="text-2xl font-bold mt-1 leading-none">
              今日 {doneCount}/{totalCount} 完成
              {pct === 100 && phone && hasSecondary && <CheckCircle2 size={22} className="inline-block ml-1.5 -mt-1 opacity-90" aria-label="今日已全部完成" />}
            </p>
          </div>
          {pct === 100 && !(phone && hasSecondary) && <CheckCircle2 size={28} className="opacity-90" aria-label="今日已全部完成" />}
        </div>
        {/* 手机上：次要卡片（开场问候、贴合度、做成的事等）默认收起，从这里展开或收起，不另外占一行 */}
        {phone && hasSecondary && (
          <button
            type="button"
            data-testid="today-more-panels"
            aria-expanded={!secondaryCollapsed}
            onClick={() => setChromeCollapsed(!secondaryCollapsed)}
            className="absolute top-0.5 right-0.5 inline-flex items-center gap-1 min-h-[44px] px-2 rounded-lg text-xs font-medium text-white hover:bg-white/10 active:bg-white/20 transition-colors"
          >
            {secondaryCollapsed ? '更多面板' : '收起面板'}
            {secondaryCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        )}
        <div className="h-1.5 bg-white/25 rounded-full mt-3 overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-white rounded-full transition-all" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-xs mt-3 leading-relaxed opacity-95">💡 {suggestion}</p>
      </section>

      {/* 新增层：与桌面工作台同一套组件；总开关关闭时不渲染任何内容 */}
      {/* 施耐德2027：横幅放在原有内容之前；只显示横幅，不显示完成环 */}
      {se27.band && (
        <Suspense fallback={null}>
          <SeTodayMobileBefore onOpenTasks={onNavigate ? () => onNavigate('tasks') : undefined} />
        </Suspense>
      )}

      {slim ? (
        // 收起时（手机上的默认状态）：最前面是「我的业务优先级」和今天要做的事
        <>
          <AssistantTodayPanels mobile only="priorities" />
          {taskLists}
        </>
      ) : (
        // 展开后，以及电脑宽度：与原来的顺序相同
        <>
          {secondaryCards}
          {taskLists}
        </>
      )}

      {/* 施耐德2027：一行快捷入口和成长面板放在原有内容之后，不把原有内容挤到一屏之外 */}
      {(se27.hub || se27.growth) && (
        <Suspense fallback={null}>
          <SeTodayMobileAfter onNavigate={onNavigate ?? (() => undefined)} />
        </Suspense>
      )}

      {/* 稍后处理 / 忽略 弹层 */}
      {snoozeTarget && (
        <div className="fixed inset-0 z-[90] bg-black/40 flex items-end justify-center" onClick={() => setSnoozeTarget(null)} role="dialog" aria-modal="true" aria-label="稍后处理">
          <div className="bg-card w-full max-w-lg rounded-t-2xl p-4 pb-[max(env(safe-area-inset-bottom,0px),1rem)] shadow-xl" onClick={e => e.stopPropagation()}>
            <p className="text-xs text-muted-foreground mb-3 line-clamp-2">稍后处理：{snoozeTarget.title}</p>
            <div className="grid grid-cols-2 gap-2">
              {SNOOZE_OPTIONS.map(o => (
                <button key={o.key} onClick={() => confirmSnooze(o.key)} className="p-3 rounded-xl border border-border text-sm text-left active:bg-muted">
                  <Clock size={16} className="text-primary mb-1" />{o.label}
                </button>
              ))}
            </div>
            {!snoozeTarget.taskId && (
              <button onClick={ignoreItem} className="w-full mt-2 p-2.5 text-xs text-muted-foreground rounded-lg hover:bg-muted">忽略这条（不再提醒）</button>
            )}
            {snoozeTarget.taskId && <p className={`${tinyText} text-muted-foreground mt-2 text-center`}>任务将改期到所选时间</p>}
          </div>
        </div>
      )}
    </div>
  );
}
