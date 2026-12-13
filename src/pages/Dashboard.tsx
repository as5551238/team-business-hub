import { consumeDashboardTabRequest, DASHBOARD_TAB_EVENT } from '@/lib/dashboardTab';
/**
 * 工作台 — 6 Tab 布局
 * Tab: 我的今日 / 业务现况 / 风险智能 / 后续计划 / 甘特图 / 其他
 * 非管理员默认"我的今日"，管理员/经理默认"业务现况"
 * 侧栏布局开关：优化布局默认打开「我的今日」，并多一个「团队」标签；现有布局的界面与行为保持不变
 * 工作台合并（开关 wbmerge）：「后续计划」「其他」两个页签并入「我的今日」，页签栏里不再有它们；开关关闭时一切与原来相同
 */
import { GreetingCard, AssistantTodayPanels, WeeklyProgressCard } from '@/components/assistant/AssistantPanels';
import { TeamRhythmCard, MyPrivacyCard } from '@/components/assistant/TeamRhythm';
import { useState, useCallback, useEffect, useSyncExternalStore, Suspense, type ComponentType } from 'react';
import { useStore } from '@/store/useStore';
import { useViewingMember } from '@/store/hooks';
import { ItemDetailPanel } from '@/components/ItemDetailPanel';
import { GanttModal } from '@/components/GanttModal';
import { TabErrorBoundary, TabLoader } from '@/components/TabErrorBoundary';
import ViewModeSwitch from '@/components/ViewModeSwitch';
import { TrendingUp, AlertTriangle, Calendar, BarChart3, Settings, CheckCircle2, X, Rocket, UserPlus, Sparkles, Target, Zap, ListTodo, Sun, MessageSquare, MoreHorizontal, ChevronDown, Users, Shield, Radio, HeartHandshake } from 'lucide-react';
import { useNavLayout, getNavLayout, type NavLayout } from '@/lib/navLayout';
import { isManagerRole } from '@/lib/roleUtils';
import { useAssistantFeatures, isFeatureOn, todayISO } from '@/lib/assistant/core';
import { toLocalDateISO } from '@/lib/localDate';
import { canUseDashboardTab, defaultDashboardTab, resolveDashboardTab } from '@/lib/assistant/scope';
import { useOpenDetailRequests } from '@/hooks/useOpenDetailRequests';
import { mergeDashboardTab, withoutMergedTabs } from './dashboard/mergedTabs';

// ── 懒加载 Tab 组件 ──
const MyTodayTab = lazyLoad(() => import('./dashboard/MyTodayTab'));
const BusinessTab = lazyLoad(() => import('./dashboard/BusinessTab'));
const RiskAITab = lazyLoad(() => import('./dashboard/RiskAITab'));
const PlansTab = lazyLoad(() => import('./dashboard/PlansTab'));
const GanttTab = lazyLoad(() => import('./dashboard/GanttTab'));
const OtherTab = lazyLoad(() => import('./dashboard/OtherTab'));
const ConversationalDashboard = lazyLoad(() => import('@/components/ConversationalDashboard').then(m => ({ default: m.ConversationalDashboard })));

// ── 「团队」标签（仅优化布局）：复用管理中心已有的四个面板，都不需要传参 ──
const TeamLoadPanel = lazyLoad(() => import('@/pages/admin/TeamLoadTab').then(m => ({ default: m.TeamLoadTab })));
const RiskRadarPanel = lazyLoad(() => import('@/pages/admin/RiskRadarTab').then(m => ({ default: m.RiskRadarTab })));
const SchedulePanel = lazyLoad(() => import('@/pages/admin/ScheduleTab').then(m => ({ default: m.ScheduleTab })));
const CollabPanel = lazyLoad(() => import('@/pages/admin/CollabTab').then(m => ({ default: m.CollabTab })));
// 「团队」管理（「团队」标签最上方）：与管理中心「团队」页签是同一个组件，不需要传参；同样只在优化布局下加载
const TeamManagePanel = lazyLoad(() => import('@/pages/admin/TeamTab').then(m => ({ default: m.TeamTab })));
// 回顾面板：按节奏生成回顾，并把风险通知当事人和经理；同样只出现在「团队」标签里
const ReviewPanel = lazyLoad(() => import('@/components/review/ReviewPanel').then(m => ({ default: m.ReviewPanel })));
// 今日看板（「我的今日」最上方）和团队互动（「团队」标签底部）：同样只出现在优化布局下，
// 用懒加载，现有布局不会加载这两段代码
const TodayBoard = lazyLoad(() => import('@/components/dashboard/today/TodayBoard'));
const TeamInteractions = lazyLoad(() => import('@/components/dashboard/today/TeamInteractions'));
// 工作台合并（开关 wbmerge）后追加在「我的今日」最后的内容：只在开关打开、显示「我的今日」时加载
const MyTodayMergedExtras = lazyLoad(() => import('@/components/dashboard/MyTodayMergedExtras'));
import { useSe27 } from '@/hooks/useSe27';
import { lazyLoad } from '@/lib/lazyLoad';
/* 施耐德2027：工作台的三个图层。按需加载；没有选这个主题、或三个图层都关闭时不会加载 */
const SeTodayTop = lazyLoad(() => import('@/components/se2027/SeTodayTop').then(module => ({ default: module.SeTodayTop })));

const TEAM_SECTIONS: { key: string; title: string; icon: typeof TrendingUp; Panel: ComponentType }[] = [
  { key: 'teamload', title: '团队负载', icon: BarChart3, Panel: TeamLoadPanel },
  { key: 'riskradar', title: '风险雷达', icon: Shield, Panel: RiskRadarPanel },
  { key: 'schedule', title: '日程', icon: Calendar, Panel: SchedulePanel },
  { key: 'collab', title: '实时协作', icon: Radio, Panel: CollabPanel },
];

// ── Tab 类型 & 配置 ──
type DashboardTab = 'conversational' | 'myToday' | 'business' | 'riskAI' | 'plans' | 'gantt' | 'other' | 'team';

const tabItems: { key: DashboardTab; label: string; icon: typeof TrendingUp }[] = [
  { key: 'conversational', label: 'AI对话', icon: MessageSquare },
  { key: 'myToday', label: '我的今日', icon: Sun },
  { key: 'business', label: '业务现况', icon: TrendingUp },
  { key: 'riskAI', label: '风险智能', icon: AlertTriangle },
  { key: 'plans', label: '后续计划', icon: Calendar },
  { key: 'gantt', label: '甘特图', icon: BarChart3 },
  { key: 'other', label: '其他', icon: Settings },
  { key: 'team', label: '团队', icon: Users },
];

// 「团队」只在优化布局出现：现有布局的标签栏仍是原来的 7 个
const CURRENT_TAB_ITEMS = tabItems.filter(t => t.key !== 'team');

const TAB_LABELS: Record<DashboardTab, string> = {
  conversational: 'AI对话', myToday: '我的今日', business: '业务现况', riskAI: '风险智能', plans: '后续计划', gantt: '甘特图', other: '其他', team: '团队',
};

// ── 新手引导模板 ──
const ONBOARDING_TEMPLATES = [
  { id: 'okr', label: 'OKR 目标管理', desc: '按季度设定目标与关键结果，追踪团队对齐', icon: <Target size={20} className="text-blue-600" />, bgColor: 'bg-blue-50' },
  { id: 'agile', label: '敏捷项目迭代', desc: 'Sprint冲刺+看板，快速响应变化', icon: <Zap size={20} className="text-amber-600" />, bgColor: 'bg-amber-50' },
  { id: 'simple', label: '轻量任务看板', desc: '简单任务列表，适合小团队快速上手', icon: <ListTodo size={20} className="text-emerald-600" />, bgColor: 'bg-emerald-50' },
];

// ── 主组件 ──
interface DashboardProps {
  onPageChange: (page: string) => void;
}

export default function Dashboard({ onPageChange }: DashboardProps) {
  const { state, dispatch } = useStore();
  const { isTeamView, viewingMember } = useViewingMember();
  // 订阅功能开关：「个人聚焦与可见范围」切换后，页签和默认页签立即跟着变化
  useAssistantFeatures();
  // 工作台合并（上面已经订阅了开关变化，这里读到的是最新值）：「后续计划」「其他」并入「我的今日」
  const merged = isFeatureOn('wbmerge');
  // 施耐德2027 的图层是否显示（决定要不要加载它的组件）
  const se27 = useSe27();

  // 侧栏布局开关。useNavLayout 用来订阅布局变化（在其他窗口切换时触发重新渲染）；
  // 本窗口在侧栏里切换不会触发 storage 事件，所以每次渲染都用 getNavLayout() 读最新值，
  // 避免工作台停留在旧布局（例如切回现有布局后仍显示「团队」）。
  useNavLayout();
  const layout: NavLayout = getNavLayout();

  // 默认标签：优化布局打开「我的今日」；现有布局仍是「AI对话」（与原来一致）。
  // 个人聚焦：非管理员默认打开「我的今日」；管理员不变
  const teamDefaultTab: DashboardTab = layout === 'optimized' ? 'myToday' : 'conversational';
  const defaultTab = defaultDashboardTab(state.currentUser, teamDefaultTab) as DashboardTab;
  const [selectedTab, setTab] = useState<DashboardTab>(() => resolveDashboardTab(state.currentUser, (consumeDashboardTabRequest() as DashboardTab | null) || defaultTab, defaultTab));
  // 切换用户后可用的页签可能不同，所以跟着当前用户重新监听
  const viewer = state.currentUser;
  useEffect(() => {
    const onRequest = (e: Event) => {
      const next = (e as CustomEvent).detail as DashboardTab | undefined;
      if (!next) return;
      setTab(resolveDashboardTab(viewer, next, defaultDashboardTab(viewer, teamDefaultTab) as DashboardTab));
    };
    window.addEventListener(DASHBOARD_TAB_EVENT, onRequest);
    return () => window.removeEventListener(DASHBOARD_TAB_EVENT, onRequest);
  }, [viewer, teamDefaultTab]);
  // 「团队」只在优化布局存在。如果切回现有布局时正停在「团队」，按现有布局的默认标签显示
  // 个人聚焦：员工和经理不显示「业务现况」「风险智能」两个页签；请求打开的页签对当前用户不可用时，显示默认页签
  const requestedTab: DashboardTab = selectedTab === 'team' && layout !== 'optimized' ? 'conversational' : selectedTab;
  // 工作台合并：请求打开「后续计划」或「其他」（包括保存在会话存储里的请求和事件）时，改为显示「我的今日」
  const tab = resolveDashboardTab(state.currentUser, mergeDashboardTab(requestedTab, merged), defaultTab);
  // P1 精选化：移动端 3 高频 Tab + 「更多」下拉（对标飞书顶部 Tab 收纳范式）
  const isMobile = useSyncExternalStore(
    useCallback(cb => { const mql = window.matchMedia('(max-width: 767px)'); mql.addEventListener('change', cb); return () => mql.removeEventListener('change', cb); }, []),
    () => window.innerWidth < 768,
    () => false,
  );
  const QUICK_TABS: DashboardTab[] = ['conversational', 'myToday', 'business'];
  // 「团队」在优化布局下从「更多」里打开；现有布局的「更多」仍是原来的 4 个
  const MORE_TABS: DashboardTab[] = layout === 'optimized' ? ['riskAI', 'plans', 'gantt', 'other', 'team'] : ['riskAI', 'plans', 'gantt', 'other'];
  const MOBILE_QUICK_TABS = QUICK_TABS.filter(k => canUseDashboardTab(state.currentUser, k));
  // 工作台合并：手机端「更多」里不再出现「后续计划」「其他」
  const MOBILE_MORE_TABS = withoutMergedTabs(MORE_TABS, merged).filter(k => canUseDashboardTab(state.currentUser, k));
  // 标签栏：「团队」只在优化布局显示；工作台合并后不再出现「后续计划」「其他」
  const visibleTabItems = withoutMergedTabs(layout === 'optimized' ? tabItems : CURRENT_TAB_ITEMS, merged).filter(t => canUseDashboardTab(state.currentUser, t.key));
  const activeInMore = MOBILE_MORE_TABS.includes(tab);
  const [showMoreTabs, setShowMoreTabs] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [selectedItemType, setSelectedItemType] = useState<'goal' | 'project' | 'task' | null>(null);
  const [ganttModalOpen, setGanttModalOpen] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(() => {
    try { return localStorage.getItem('tbh-onboarding-done') === '1'; } catch { return false; }
  });

  const isNewUser = !onboardingDismissed && state.goals.length === 0 && state.projects.length === 0 && state.tasks.length === 0;

  function dismissOnboarding() {
    setOnboardingDismissed(true);
    try { localStorage.setItem('tbh-onboarding-done', '1'); } catch {}
  }

  const openDetail = useCallback((id: string, type: 'goal' | 'project' | 'task') => {
    setSelectedItemId(id);
    setSelectedItemType(type);
  }, []);

  const closeDetail = useCallback(() => {
    setSelectedItemId(null);
    setSelectedItemType(null);
  }, []);

  const openGantt = useCallback(() => setGanttModalOpen(true), [setGanttModalOpen]);

  // 个人聚焦：工作台上的条目（优先级、逾期提示、四象限、贴合度明细等）请求打开详情时，在当前页面打开，不跳转到任务中心
  useOpenDetailRequests(openDetail, isFeatureOn('focus'));

  // 共享回调：每个 Tab 都需要的 3 个函数
  const tabCallbacks = { onOpenDetail: openDetail, onOpenGantt: openGantt, onPageChange };

  // Ctrl+G 全局打开甘特图
  useEffect(() => {
    const handler = () => setGanttModalOpen(true);
    window.addEventListener('tbh-open-gantt', handler);
    return () => window.removeEventListener('tbh-open-gantt', handler);
  }, []);

  return (
    <div className="h-full flex flex-col animate-fade-in">
      {/* 标题行 — 固定不滚动 */}
      <div className="flex-shrink-0 px-4 md:px-6 pt-4 md:pt-6 pb-2">
        <div className="flex items-center justify-between gap-2">
        <div className="flex-1 min-w-0">
          {!isTeamView && viewingMember ? (
            <div className="bg-primary/5 border border-primary/20 rounded-xl px-4 sm:px-5 py-2.5 sm:py-3 flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-xs font-bold">{viewingMember.avatar}</div>
              <div className="min-w-0">
                <span className="text-sm font-medium">{viewingMember.name}</span>
                <span className="text-sm text-muted-foreground ml-1">的个人工作台</span>
              </div>
            </div>
          ) : (
            <div>
              <h1 className="text-xl font-bold">工作台</h1>
              <p className="text-sm text-muted-foreground mt-0.5">一站式总览业务现况与待办事项</p>
            </div>
          )}
        </div>
      </div>
      </div>

      <div className="flex-shrink-0 px-4 md:px-6 pb-2">
        {isMobile ? (
          /* P1：移动端 3 高频 Tab + 更多下拉 —— 首屏免横滑，全部 7 Tab 仍可达 */
          <div className="relative">
            <div className="flex items-center gap-0.5 bg-muted/50 rounded-lg p-0.5">
              {MOBILE_QUICK_TABS.map(k => {
                const it = tabItems.find(t => t.key === k)!;
                const Icon = it.icon;
                const active = tab === k;
                return (
                  <button key={k} onClick={() => { setTab(k); setShowMoreTabs(false); }} className={`flex-1 flex items-center justify-center gap-1 px-1 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${active ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground'}`}>
                    <Icon size={14} /><span>{it.label}</span>
                  </button>
                );
              })}
              <button onClick={() => setShowMoreTabs(v => !v)} className={`flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${activeInMore ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground'}`} aria-expanded={showMoreTabs} aria-label="更多视图">
                <MoreHorizontal size={14} />
                <span>{activeInMore ? TAB_LABELS[tab] : '更多'}</span>
                <ChevronDown size={11} className={`transition-transform ${showMoreTabs ? 'rotate-180' : ''}`} />
              </button>
            </div>
            {showMoreTabs && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setShowMoreTabs(false)} />
                <div className="absolute top-full left-0 right-0 mt-1.5 z-30 bg-card border border-border rounded-xl shadow-lg p-1.5 flex flex-wrap gap-1 animate-fade-in">
                  {MOBILE_MORE_TABS.map(k => {
                    const it = tabItems.find(t => t.key === k)!;
                    const Icon = it.icon;
                    const active = tab === k;
                    return (
                      <button key={k} onClick={() => { setTab(k); setShowMoreTabs(false); }} className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${active ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted'}`}>
                        <Icon size={14} /><span>{it.label}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        ) : (
          <ViewModeSwitch items={visibleTabItems.map(t => ({ value: t.key, label: t.label, icon: t.icon }))} value={tab} onChange={v => setTab(v as DashboardTab)} size="sm" />
        )}
      </div>

      {/* 可滚动内容区域 — 移动端额外底部留白避免被底栏遮挡 */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 md:px-6 pb-20 md:pb-4">
      {/* 新手引导 OR Tab 内容 */}
      {isNewUser && (tab === 'conversational' || tab === 'myToday') ? (
        <div className="bg-gradient-to-br from-primary/5 via-white to-primary/10 rounded-2xl border border-primary/20 shadow-sm p-6 md:p-8 space-y-6 animate-fade-in">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center"><Rocket size={20} className="text-primary" /></div>
              <div>
                <h2 className="text-lg font-bold">欢迎使用团队业务中台</h2>
                <p className="text-xs text-muted-foreground mt-0.5">3步快速启动你的事项管理</p>
              </div>
            </div>
            <button onClick={dismissOnboarding} className="text-muted-foreground/50 hover:text-muted-foreground transition-colors p-1"><X size={18} /></button>
          </div>
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${state.goals.length > 0 ? 'bg-green-100 text-green-700' : 'bg-primary text-primary-foreground'}`}>{state.goals.length > 0 ? <CheckCircle2 size={14} /> : '1'}</span>
              选择场景模板，快速开始
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {ONBOARDING_TEMPLATES.map(t => (
                <button key={t.id} onClick={() => {
                  if (t.id === 'okr') {
                    dispatch({ type: 'ADD_GOAL', payload: { title: 'Q1 核心目标', description: '本季度最重要的目标', type: 'okr', parentId: null, level: 0, category: '', appType: 'personal', priority: 'high', status: 'in_progress', leaderId: state.currentUser?.id || '', supporterIds: [], tags: ['OKR'], keyResults: [{ id: '', title: '关键结果1', targetValue: 100, currentValue: 0, unit: '%', selected: true }, { id: '', title: '关键结果2', targetValue: 100, currentValue: 0, unit: '%', selected: true }], selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', discussionThreadId: null, summary: '', teamId: '__default__', startDate: todayISO(), endDate: toLocalDateISO(new Date(Date.now() + 90 * 86400000)) } });
                  } else if (t.id === 'agile') {
                    dispatch({ type: 'ADD_PROJECT', payload: { title: '首个冲刺项目', description: '敏捷迭代项目', priority: 'medium', status: 'in_progress', leaderId: state.currentUser?.id || '', supporterIds: [], tags: ['敏捷'], parentId: null, category: '', appType: 'personal', attachments: [], trackingRecords: [], repeatCycle: 'none', discussionThreadId: null, summary: '', teamId: '__default__', goalId: null, taskCount: 0, startDate: todayISO(), endDate: toLocalDateISO(new Date(Date.now() + 14 * 86400000)) } });
                  } else {
                    dispatch({ type: 'ADD_TASK', payload: { title: '第一个任务', description: '从简单任务开始', priority: 'medium', status: 'todo', leaderId: state.currentUser?.id || '', supporterIds: [], tags: [], category: '', parentId: null, appType: 'personal', discussionThreadId: null, summary: '', teamId: '__default__', goalId: null, projectId: null, reminderDate: null, completedAt: null, sprintId: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', blockedBy: [], dueDate: toLocalDateISO(new Date(Date.now() + 7 * 86400000)), startDate: todayISO() } });
                  }
                  dismissOnboarding();
                }} className="flex flex-col items-start gap-2 p-4 rounded-xl border border-border hover:border-primary/50 hover:bg-primary/5 transition-all text-left group">
                  <div className={`w-10 h-10 rounded-xl ${t.bgColor} flex items-center justify-center`}>{t.icon}</div>
                  <div>
                    <span className="text-sm font-medium group-hover:text-primary transition-colors">{t.label}</span>
                    <p className="text-[11px] text-muted-foreground mt-0.5">{t.desc}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${state.goals.length > 0 ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-400'}`}>{state.goals.length > 0 ? <CheckCircle2 size={14} /> : '2'}</span>
              创建你的第一个目标
              {state.goals.length > 0 && <span className="text-[11px] text-green-600 font-normal ml-1">已完成</span>}
            </div>
            <p className="text-xs text-muted-foreground pl-8">目标驱动：先定义目标，再拆解项目和任务，确保所有工作都围绕核心目标展开</p>
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${state.members.length > 1 ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-400'}`}>{state.members.length > 1 ? <CheckCircle2 size={14} /> : '3'}</span>
              邀请团队成员协作
              {state.members.length > 1 && <span className="text-[11px] text-green-600 font-normal ml-1">已完成</span>}
            </div>
            <div className="pl-8 flex items-center gap-3">
              <p className="text-xs text-muted-foreground">分享邀请码让伙伴加入，实现团队事项协同</p>
              {state.teams[0]?.inviteCode && (
                <button onClick={() => onPageChange('admin')} className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg border border-primary/30 bg-primary/5 text-primary hover:bg-primary/10 transition-colors">
                  <UserPlus size={12} /> 去邀请
                </button>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 pt-2 border-t border-primary/10">
            <Sparkles size={14} className="text-primary/50" />
            <p className="text-[11px] text-muted-foreground">小贴士：按 Ctrl+K 可随时打开命令面板快速操作</p>
          </div>
        </div>
      ) : (
        <div key={tab} className="animate-fade-in">
          <GreetingCard />
          {tab === 'conversational' && <TabErrorBoundary key="conversational" name={TAB_LABELS.conversational}><Suspense fallback={<TabLoader />}><ConversationalDashboard /></Suspense></TabErrorBoundary>}
          {tab === 'myToday' && (
            <TabErrorBoundary key="myToday" name={TAB_LABELS.myToday}>
              <Suspense fallback={<TabLoader />}>
                {/* 施耐德2027：横幅、成长面板、快捷入口。选了这个主题并且至少打开一层时才显示，放在原有卡片之前 */}
                {(se27.band || se27.growth || se27.hub) && (
                  <TabErrorBoundary name="施耐德2027">
                    <Suspense fallback={null}>
                      <SeTodayTop onNavigate={onPageChange} />
                    </Suspense>
                  </TabErrorBoundary>
                )}
                {/* 今日看板只在优化布局显示，放在本标签现有内容的最上方 */}
                {layout === 'optimized' && (
                  <TabErrorBoundary key="today-board" name="今日看板">
                    <TodayBoard onPageChange={onPageChange} onOpenDetail={openDetail} />
                  </TabErrorBoundary>
                )}
                <AssistantTodayPanels />
                <MyPrivacyCard />
                <MyTodayTab onOpenDetail={openDetail} onPageChange={onPageChange} />
                {/* 工作台合并：「我的今日」原有的卡片全部保留、顺序不变，新内容追加在它们后面
                    （本周和以后、团队工作量、更多）。单独兜住加载和错误，不影响上面的原有卡片 */}
                {merged && (
                  <TabErrorBoundary name="我的今日的新增内容">
                    <Suspense fallback={null}>
                      <MyTodayMergedExtras onOpenDetail={openDetail} />
                    </Suspense>
                  </TabErrorBoundary>
                )}
              </Suspense>
            </TabErrorBoundary>
          )}
          {tab === 'business' && <TabErrorBoundary key="business" name={TAB_LABELS.business}><Suspense fallback={<TabLoader />}><TeamRhythmCard /><WeeklyProgressCard /><BusinessTab {...tabCallbacks} /></Suspense></TabErrorBoundary>}
          {tab === 'riskAI' && <TabErrorBoundary key="riskAI" name={TAB_LABELS.riskAI}><Suspense fallback={<TabLoader />}><RiskAITab {...tabCallbacks} /></Suspense></TabErrorBoundary>}
          {tab === 'plans' && <TabErrorBoundary key="plans" name={TAB_LABELS.plans}><Suspense fallback={<TabLoader />}><PlansTab {...tabCallbacks} /></Suspense></TabErrorBoundary>}
          {tab === 'gantt' && <TabErrorBoundary key="gantt" name={TAB_LABELS.gantt}><Suspense fallback={<TabLoader />}><GanttTab {...tabCallbacks} /></Suspense></TabErrorBoundary>}
          {tab === 'other' && <TabErrorBoundary key="other" name={TAB_LABELS.other}><Suspense fallback={<TabLoader />}><OtherTab {...tabCallbacks} /></Suspense></TabErrorBoundary>}
          {tab === 'team' && layout === 'optimized' && (
            <TabErrorBoundary key="team" name={TAB_LABELS.team}>
              <div className="space-y-4">
                {/* 「团队」管理放在本标签最上方。管理中心里这个页签只对管理者开放，这里保持一致，避免普通成员从这里看到成员管理 */}
                {isManagerRole(state.currentUser?.role) && (
                  <section className="bg-card border border-border rounded-xl p-4 md:p-5 space-y-4">
                    <h2 className="text-sm font-semibold flex items-center gap-2"><Users size={16} className="text-primary" />团队</h2>
                    <TabErrorBoundary key="team-manage" name="团队"><Suspense fallback={<TabLoader />}><TeamManagePanel /></Suspense></TabErrorBoundary>
                  </section>
                )}
                {/* 回顾面板放在「团队」标签内容的次上方 */}
                <TabErrorBoundary key="review" name="回顾"><Suspense fallback={<TabLoader />}><ReviewPanel /></Suspense></TabErrorBoundary>
                {TEAM_SECTIONS.map(({ key: sectionKey, title, icon: Icon, Panel }) => (
                  <section key={sectionKey} className="bg-card border border-border rounded-xl p-4 md:p-5 space-y-4">
                    <h2 className="text-sm font-semibold flex items-center gap-2"><Icon size={16} className="text-primary" />{title}</h2>
                    <TabErrorBoundary key={sectionKey} name={title}><Suspense fallback={<TabLoader />}><Panel /></Suspense></TabErrorBoundary>
                  </section>
                ))}
                {/* 互动（互助、本周的认可）：放在「团队」标签已有内容的下方，同样只出现在优化布局 */}
                <section className="bg-card border border-border rounded-xl p-4 md:p-5 space-y-4" data-testid="team-interactions-section">
                  <h2 className="text-sm font-semibold flex items-center gap-2"><HeartHandshake size={16} className="text-primary" />互动</h2>
                  <TabErrorBoundary key="interactions" name="互动"><Suspense fallback={<TabLoader />}><TeamInteractions onOpenDetail={openDetail} /></Suspense></TabErrorBoundary>
                </section>
              </div>
            </TabErrorBoundary>
          )}
        </div>
      )}

      </div>{/* end scrollable content area */}

      {/* 全局浮层：详情面板 + 甘特图弹窗 */}
      {selectedItemId && selectedItemType && (
        <ItemDetailPanel isOpen={true} onClose={closeDetail} itemId={selectedItemId} itemType={selectedItemType} />
      )}
      <GanttModal open={ganttModalOpen} onClose={() => setGanttModalOpen(false)} />
    </div>
  );
}
