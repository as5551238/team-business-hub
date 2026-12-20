/**
 * 对话式首页 — W3 核心布局
 *
 * 左侧：AI 对话主入口（AiHomepageChat）
 * 右侧：根据 AI 操作实时切换的面板（四象限/今日任务/晨间简报/风险报告）
 *
 * 设计原则：
 * - "对话为主，点击为辅" —— 一句话即可驱动行动
 * - 右侧面板实时响应左侧 AI 指令
 * - 保留手动切换能力（DR-52 兜底原则）
 *
 * 手机宽度（phone=true）：两栏放不下，只显示一栏。默认是对话；AI 的回答要用到某个面板时自动切到面板，
 * 面板顶部有一个下拉框可以换面板，或者回到对话。对话区的标题栏、快捷提问收进输入框旁的「更多」菜单（见 AiHomepageChat）。
 */

import React, { useState, useCallback, useMemo, Suspense, type ReactNode } from 'react';
import { lazyLoad } from '@/lib/lazyLoad';
import { cn } from '@/lib/utils';
import { AiHomepageChat } from '@/components/AiHomepageChat';
import { LayoutDashboard, Grid3X3, Clock, BarChart3, Shield, ChevronLeft } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { useViewingMember } from '@/store/hooks';
import type { AppState, Task } from '@/types';
import { isFeatureOn, todayISO } from '@/lib/assistant/core';
import { canUseTeamFeatures, itemsInScope } from '@/lib/assistant/scope';
import { buildQuadrants } from '@/lib/assistant/quadrant';
import { detectRuleRisks, type RuleRiskKind } from '@/lib/assistant/ruleRisks';
import { requestOpenDetail } from '@/lib/openDetail';
import { AdminOnlyNotice } from '@/components/assistant/AdminOnlyNotice';

// ===== 面板类型 =====

type PanelType = 'quadrant' | 'today' | 'briefing' | 'report' | 'risk';

const PANEL_TABS: Array<{ key: PanelType; label: string; icon: React.ElementType }> = [
  { key: 'today', label: '今日', icon: Clock },
  { key: 'quadrant', label: '四象限', icon: Grid3X3 },
  { key: 'briefing', label: '晨间聚焦', icon: LayoutDashboard },
  { key: 'report', label: '报告', icon: BarChart3 },
  { key: 'risk', label: '风险', icon: Shield },
];

// 懒加载面板组件
const MorningBriefingPanel = lazyLoad(() =>
  import('@/components/MorningBriefingPanel').then(m => ({ default: m.MorningBriefingPanel }))
);

const WeeklyReportPanel = lazyLoad(() =>
  import('@/components/WeeklyReportPanel').then(m => ({ default: m.WeeklyReportPanel }))
);

// ===== 组件 =====

export function ConversationalDashboard({ phone = false, tools }: { phone?: boolean; tools?: (close: () => void) => ReactNode } = {}) {
  const { state } = useStore();
  const { viewingMemberId } = useViewingMember();
  const me = state.currentUser;
  // 个人聚焦：风险分析只对管理员显示（按规则判断，不依赖 AI 服务）
  const focus = isFeatureOn('focus');
  const riskAllowed = canUseTeamFeatures(me);
  const [activePanel, setActivePanel] = useState<PanelType>('today');
  const tabs = PANEL_TABS.filter(tab => tab.key !== 'risk' || riskAllowed);

  // 手机上：AI 要用某个面板时，从对话切到这个面板
  const [pane, setPane] = useState<'chat' | 'panel'>('chat');
  const handlePanelChange = useCallback((panel: string) => {
    setActivePanel(panel as PanelType);
    if (phone) setPane('panel');
  }, [phone]);

  /**
   * 简报和报告使用的数据。个人聚焦打开时，只使用个人界面的人（员工和经理）只用自己的任务、目标和项目；
   * 管理员仍然使用当前范围内的全部数据（团队整体，或正在查看的那位成员）。
   */
  const source = useMemo<AppState>(() => {
    if (!focus || canUseTeamFeatures(me)) return state;
    return {
      ...state,
      tasks: itemsInScope(state.tasks, me, viewingMemberId),
      goals: itemsInScope(state.goals, me, viewingMemberId),
      projects: itemsInScope(state.projects, me, viewingMemberId),
      members: state.members.filter(m => m.id === me?.id),
    };
  }, [state, focus, me, viewingMemberId]);
  // 只使用个人界面的人（员工和经理）：简报和报告里的说明文字按个人口径显示
  const personal = focus && !canUseTeamFeatures(me);

  const panelContent = (
    <Suspense fallback={<div className="flex items-center justify-center h-full text-sm text-muted-foreground">加载中...</div>}>
      {activePanel === 'today' && <TodayOverviewPanel focus={focus} />}
      {activePanel === 'quadrant' && (focus ? <MyQuadrantPanel /> : <QuadrantPanel />)}
      {activePanel === 'briefing' && <MorningBriefingPanel auto={focus} personal={personal} source={source} />}
      {activePanel === 'report' && <WeeklyReportPanel auto={focus} personal={personal} source={source} />}
      {activePanel === 'risk' && (riskAllowed ? (focus ? <RuleRiskPanel /> : <RiskPlaceholder />) : <AdminOnlyNotice />)}
    </Suspense>
  );

  if (phone) {
    return (
      <div className="flex flex-col h-full min-h-0" data-testid="assistant-phone" data-pane={pane}>
        {pane === 'chat' ? (
          // 对话：占满一栏，输入框和发送在底部一眼可见
          <div className="flex-1 min-h-0 flex flex-col bg-card" data-testid="assistant-chat">
            <AiHomepageChat compact tools={tools} onPanelChange={handlePanelChange} activePanel={activePanel} className="flex-1 min-h-0" />
          </div>
        ) : (
          // 面板：顶部一行可以回到对话，或者用下拉框换一个面板
          <div className="flex flex-col h-full min-h-0" data-testid="assistant-panel">
            <div className="flex items-center gap-2 px-2 py-1.5 border-b border-border bg-card">
              <button
                type="button"
                onClick={() => setPane('chat')}
                className="shrink-0 inline-flex items-center gap-0.5 min-h-[44px] px-2 -ml-1 rounded-lg text-sm text-primary hover:bg-muted active:bg-muted transition-colors"
                data-testid="assistant-back-to-chat"
              >
                <ChevronLeft size={16} />对话
              </button>
              <select
                aria-label="切换面板"
                data-testid="assistant-panel-select"
                value={activePanel}
                onChange={e => handlePanelChange(e.target.value)}
                className="min-w-0 flex-1 min-h-[44px] rounded-lg border border-border bg-card px-2 text-sm text-foreground"
              >
                {tabs.map(tab => <option key={tab.key} value={tab.key}>{tab.label}</option>)}
              </select>
            </div>
            <div className="flex-1 overflow-y-auto min-h-0">{panelContent}</div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0">
      {/* 左侧：AI 对话区 */}
      <div className="w-[380px] shrink-0 border-r border-border flex flex-col bg-card">
        <AiHomepageChat
          onPanelChange={handlePanelChange}
          activePanel={activePanel}
        />
      </div>

      {/* 右侧：实时响应面板 */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* 面板切换 Tab */}
        <div className="flex items-center gap-1 px-4 py-2 border-b border-border bg-card/50">
          {tabs.map(tab => (
            <button
              key={tab.key}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg transition-colors',
                activePanel === tab.key
                  ? 'bg-primary text-primary-foreground font-medium'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
              onClick={() => setActivePanel(tab.key)}
            >
              <tab.icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          ))}
        </div>

        {/* 面板内容 */}
        <div className="flex-1 overflow-y-auto min-h-0">
          {panelContent}
        </div>
      </div>
    </div>
  );
}

// ===== 内联面板组件 =====


function TodayOverviewPanel({ focus }: { focus: boolean }) {
  // 使用 React store 获取数据，而非 window.__TBH_STORE__
  const { state } = useStore();
  const { viewingMemberId } = useViewingMember();

  const today = todayISO();
  // 个人聚焦打开时按当前范围取任务（只使用个人界面的人只看到自己的任务）；关闭时与原来一样取全部任务
  const allTasks = useMemo<Task[]>(() => {
    const list: Task[] = Array.isArray(state.tasks) ? state.tasks : [];
    return focus ? itemsInScope(list, state.currentUser, viewingMemberId) : list;
  }, [state.tasks, state.currentUser, viewingMemberId, focus]);
  const overdue = allTasks.filter((t: Task) =>
    t.status !== 'done' && t.status !== 'cancelled' && t.dueDate && t.dueDate < today
  );
  const dueToday = allTasks.filter((t: Task) =>
    t.status !== 'done' && t.status !== 'cancelled' && t.dueDate === today
  );
  const inProgress = allTasks.filter((t: Task) => t.status === 'in_progress');
  const completed = allTasks.filter((t: Task) => t.status === 'done');

  const statCards = [
    { label: '逾期', value: overdue.length, color: 'text-red-500' },
    { label: '今日到期', value: dueToday.length, color: 'text-orange-500' },
    { label: '进行中', value: inProgress.length, color: 'text-blue-500' },
    { label: '已完成', value: completed.length, color: 'text-emerald-500' },
  ];

  // 逾期和今天到期的任务：个人聚焦打开时，点哪一条就打开哪一条的详情；关闭时保持原样
  const row = (t: Task, tone: string) => (
    focus ? (
      <button
        key={t.id}
        type="button"
        className={`flex items-center gap-2 p-2 rounded ${tone} text-xs w-full text-left hover:opacity-80 transition-opacity`}
        data-testid="today-task-row"
        onClick={() => requestOpenDetail(t.id, 'task')}
      >
        <span className="truncate">{t.title}</span>
      </button>
    ) : (
      <div key={t.id} className={`flex items-center gap-2 p-2 rounded ${tone} text-xs`}>
        <span className="truncate">{t.title}</span>
      </div>
    )
  );

  return (
    <div className="p-4 space-y-4">
      <div className="grid grid-cols-4 gap-3">
        {statCards.map(s => (
          <div key={s.label} className="p-3 rounded-lg border border-border bg-card text-center">
            <div className={cn('text-2xl font-bold', s.color)}>{s.value}</div>
            <div className="text-xs text-muted-foreground mt-1">{s.label}</div>
          </div>
        ))}
      </div>

      {overdue.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold text-red-500 mb-2">逾期任务</h3>
          <div className="space-y-1">
            {overdue.slice(0, 5).map((t: Task) => row(t, 'bg-red-50 dark:bg-red-900/10'))}
          </div>
        </div>
      )}

      {dueToday.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold text-orange-500 mb-2">今日到期</h3>
          <div className="space-y-1">
            {dueToday.slice(0, 5).map((t: Task) => row(t, 'bg-orange-50 dark:bg-orange-900/10'))}
          </div>
        </div>
      )}

      {dueToday.length === 0 && overdue.length === 0 && (
        <div className="text-center py-8 text-muted-foreground">
          <LayoutDashboard className="w-8 h-8 mx-auto mb-2 opacity-40" />
          <p className="text-sm">今日无紧急事项</p>
          <p className="text-xs opacity-60 mt-1">适合推进中长期目标</p>
        </div>
      )}
    </div>
  );
}

function QuadrantPanel() {
  // 四象限面板（功能开关关闭时保持原样）：个人聚焦打开后改用下面的 MyQuadrantPanel
  return (
    <div className="p-4">
      <div className="text-center py-8 text-muted-foreground">
        <Grid3X3 className="w-8 h-8 mx-auto mb-2 opacity-40" />
        <p className="text-sm">四象限视图</p>
        <p className="text-xs opacity-60 mt-1">请切换到任务页面的四象限模式查看完整交互</p>
      </div>
    </div>
  );
}

/** 我的四象限：在原地直接显示本人任务的四象限缩略表，不用跳到任务页 */
function MyQuadrantPanel() {
  const { state } = useStore();
  const { viewingMemberId } = useViewingMember();
  /** 当前展开的象限；同一时间只展开一个 */
  const [expanded, setExpanded] = useState<string | null>(null);
  const groups = useMemo(
    () => buildQuadrants(itemsInScope(state.tasks, state.currentUser, viewingMemberId)),
    [state.tasks, state.currentUser, viewingMemberId],
  );

  return (
    <div className="p-4 space-y-3" data-testid="my-quadrant">
      <div className="text-xs text-muted-foreground">按紧急程度把自己的任务分成四类。点某一格展开这一格的全部任务，点任务打开详情。</div>
      <div className="grid grid-cols-2 gap-2">
        {groups.map(group => {
          const open = expanded === group.key;
          const shown = open ? group.tasks : group.tasks.slice(0, 3);
          return (
            <div
              key={group.key}
              role="button"
              tabIndex={0}
              aria-expanded={open}
              className={cn('rounded-lg border p-2 text-left cursor-pointer transition-colors min-h-[96px]', open ? 'border-primary bg-primary/5' : 'border-border bg-card hover:border-primary/40')}
              data-testid={`quadrant-${group.key}`}
              onClick={() => setExpanded(open ? null : group.key)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpanded(open ? null : group.key); } }}
            >
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>{group.label}</span>
                <span className="text-muted-foreground font-normal">{group.tasks.length} 项</span>
              </div>
              {group.tasks.length === 0 && <div className="text-xs text-muted-foreground mt-2">暂无任务</div>}
              <div className="mt-1 space-y-1">
                {shown.map(t => (
                  <button
                    key={t.id}
                    type="button"
                    className="block w-full text-left text-xs px-2 py-1.5 rounded border border-border bg-card hover:border-primary truncate transition-colors"
                    data-testid="quadrant-task"
                    onClick={e => { e.stopPropagation(); requestOpenDetail(t.id, 'task'); }}
                  >
                    {t.title}
                  </button>
                ))}
              </div>
              {!open && group.tasks.length > 3 && <div className="text-[11px] text-muted-foreground mt-1">还有 {group.tasks.length - 3} 项，点这一格展开</div>}
            </div>
          );
        })}
      </div>
      {expanded && (
        <div className="text-xs" style={{ color: '#047857' }} data-testid="quadrant-expanded-note">
          已展开「{groups.find(g => g.key === expanded)?.label}」：{groups.find(g => g.key === expanded)?.tasks.length} 项任务，点击任务可打开详情。
        </div>
      )}
    </div>
  );
}

const RISK_KIND_LABEL: Record<RuleRiskKind, string> = { overdue: '逾期', blocked: '被阻塞', stalled: '没有进展', overload: '任务过多' };
const RISK_SEVERITY_CLASS: Record<string, string> = {
  high: 'border-red-200 bg-red-50 text-red-700',
  medium: 'border-amber-200 bg-amber-50 text-amber-800',
  low: 'border-border bg-card text-foreground',
};

/** 风险分析：按规则判断（任务逾期、长期没有进展、被阻塞、负责人任务过多），不依赖 AI 服务 */
function RuleRiskPanel() {
  const { state } = useStore();
  const risks = useMemo(
    () => detectRuleRisks({ tasks: state.tasks, memberName: id => state.members.find(m => m.id === id)?.name ?? id }),
    [state.tasks, state.members],
  );
  const LIMIT = 30;

  return (
    <div className="p-4 space-y-3" data-testid="rule-risk-panel">
      <div className="text-xs text-muted-foreground">按规则判断，不依赖 AI 服务：任务逾期、长期没有进展、被阻塞、负责人任务过多。点一条任务可以打开它的详情。</div>
      {risks.length === 0 && (
        <div className="rounded-lg bg-green-50 text-green-700 text-sm p-3" data-testid="rule-risk-empty">按规则检查，目前没有发现风险。</div>
      )}
      <div className="space-y-1.5">
        {risks.slice(0, LIMIT).map(r => (
          <button
            key={r.id}
            type="button"
            disabled={!r.itemId}
            className={cn('w-full flex items-start gap-2 p-2 rounded-lg border text-left text-xs transition-colors', RISK_SEVERITY_CLASS[r.severity], r.itemId ? 'hover:opacity-80' : 'cursor-default')}
            data-testid="rule-risk-item"
            data-kind={r.kind}
            data-severity={r.severity}
            onClick={() => { if (r.itemId) requestOpenDetail(r.itemId, 'task'); }}
          >
            <span className="shrink-0 px-1.5 py-0.5 rounded bg-black/5">{RISK_KIND_LABEL[r.kind]}</span>
            <span className="flex-1">{r.text}</span>
          </button>
        ))}
      </div>
      {risks.length > LIMIT && <div className="text-xs text-muted-foreground">还有 {risks.length - LIMIT} 项没有列出。</div>}
    </div>
  );
}

function RiskPlaceholder() {
  return (
    <div className="p-4 text-center py-12 text-muted-foreground">
      <Shield className="w-8 h-8 mx-auto mb-2 opacity-40" />
      <p className="text-sm">风险分析</p>
      <p className="text-xs opacity-60 mt-1">对AI说"分析风险"即可获取风险报告</p>
    </div>
  );
}
