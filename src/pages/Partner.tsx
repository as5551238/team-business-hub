/**
 * 伙伴 — 独立页面，只在优化布局下出现
 *
 * - 页面上方是对话区：复用工作台「AI对话」标签里的同一个组件（ConversationalDashboard，不需要传参）
 * - 「个人伙伴」：只根据当前用户自己的任务、目标、项目计算，仅本人可见，不修改任何数据。
 *   页签底部另有两块：「伙伴做过什么」（本机清单里伙伴替用户做过的事）、
 *   「多个助手协同（流程演示）」（按固定规则演示助手怎样分工，不调用大模型；只有用户点了按钮才会创建 3 条任务）
 * - 「团队伙伴」：周度回顾（复用回顾面板）、精力分布、跨目标跨项目的发现、行动效果跟踪、
 *   反馈草稿（只有管理者能看到）、一对一提纲、两张固定说明卡片
 * - 现有布局下本页不渲染任何内容；侧栏入口和页头标题同样只在优化布局出现
 * - 页面底部的「设置」（默认收起）：收纳管理中心里 AI 与自动化的六个页签，与管理中心是同一批组件
 */
import { Suspense, useState, type ComponentType } from 'react';
import { Bot, ChevronDown, ChevronUp, MessageSquare, Lock, Settings } from 'lucide-react';
import { useNavLayout } from '@/lib/navLayout';
import { useStore } from '@/store/useStore';
import { isAdminRole, isManagerRole } from '@/lib/roleUtils';
import { TabErrorBoundary, TabLoader } from '@/components/TabErrorBoundary';
import ViewModeSwitch from '@/components/ViewModeSwitch';
import { TodayBriefPanel, TrackingPanel, WeekStatsPanel, TutorPanel, PersonalReviewPanel } from '@/components/partner/PersonalPanels';
import { FocusPanel, CrossFindingsPanel, PartnerValueCards } from '@/components/partner/TeamPanels';
import { ActionTrackerPanel, FeedbackDraftsPanel, OneOnOnePanel } from '@/components/partner/TeamActionPanels';
import AgentFlow from '@/components/partner/AgentFlow';
import { PartnerLogPanel } from '@/components/dashboard/today/SuggestionCards';
import { lazyLoad } from '@/lib/lazyLoad';

// 对话区和回顾面板只在打开本页时加载
const ConversationalDashboard = lazyLoad(() => import('@/components/ConversationalDashboard').then(m => ({ default: m.ConversationalDashboard })));
const ReviewPanel = lazyLoad(() => import('@/components/review/ReviewPanel').then(m => ({ default: m.ReviewPanel })));
// 「设置」里的六个页签：与管理中心是同一批组件，都不需要传参；展开「设置」时才加载
const McpToolsTab = lazyLoad(() => import('@/pages/admin/McpToolsTab').then(m => ({ default: m.McpToolsTab })));
const AgentAuditTab = lazyLoad(() => import('@/pages/admin/AgentAuditTab').then(m => ({ default: m.AgentAuditTab })));
const AgentMarketplaceTab = lazyLoad(() => import('@/pages/admin/AgentMarketplaceTab').then(m => ({ default: m.AgentMarketplaceTab })));
const AutomatonTab = lazyLoad(() => import('@/pages/admin/AutomatonTab').then(m => ({ default: m.AutomatonTab })));
const AutomationTab = lazyLoad(() => import('@/pages/admin/AutomationTab').then(m => ({ default: m.AutomationTab })));
const FlowConfigTab = lazyLoad(() => import('@/pages/admin/FlowConfigTab').then(m => ({ default: m.FlowConfigTab })));

/** 「设置」里收纳的六个页签，顺序与管理中心对照表一致。
 *  可见范围沿用管理中心页签的规则：默认只对管理者（admin / manager / leader）开放，adminOnly 的只对管理员开放 */
const SETTING_PANELS: { key: string; title: string; Panel: ComponentType; adminOnly?: boolean }[] = [
  { key: 'mcptools', title: 'MCP 工具', Panel: McpToolsTab },
  { key: 'agent', title: 'Agent 审计', Panel: AgentAuditTab, adminOnly: true },
  { key: 'marketplace', title: 'Agent 市场', Panel: AgentMarketplaceTab },
  { key: 'automaton', title: 'AI自主执行', Panel: AutomatonTab },
  { key: 'automation', title: '自动化规则', Panel: AutomationTab },
  { key: 'flow', title: '流程配置', Panel: FlowConfigTab },
];

type PartnerTab = 'personal' | 'team';

const TAB_ITEMS = [
  { value: 'personal', label: '个人伙伴', icon: Bot },
  { value: 'team', label: '团队伙伴', icon: MessageSquare },
];

export default function Partner() {
  const [layout] = useNavLayout();
  const [tab, setTab] = useState<PartnerTab>('personal');
  const [chatOpen, setChatOpen] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const role = useStore().state.currentUser?.role;
  // 普通成员在管理中心看不到这六个页签，这里同样不显示；没有可显示的项时整个「设置」都不出现
  const settingPanels = SETTING_PANELS.filter(p => (p.adminOnly ? isAdminRole(role) : isManagerRole(role)));

  // 「伙伴」只在优化布局存在，现有布局下不渲染任何内容
  if (layout !== 'optimized') return null;

  return (
    <div className="h-full flex flex-col animate-fade-in" data-testid="partner-page">
      <div className="flex-shrink-0 px-4 md:px-6 pt-4 md:pt-6 pb-2">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
            <Bot size={20} className="text-primary" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold">伙伴</h1>
            <p className="text-sm text-muted-foreground mt-0.5">个人伙伴只看你自己的事；团队伙伴帮你整理团队情况，判断和决定仍由你来做</p>
          </div>
        </div>
      </div>

      <div className="flex-shrink-0 px-4 md:px-6 pb-2">
        <ViewModeSwitch items={TAB_ITEMS} value={tab} onChange={value => setTab(value === 'team' ? 'team' : 'personal')} size="sm" />
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 md:px-6 pb-20 md:pb-4">
        <div className="space-y-4 max-w-6xl">
          {/* 对话区：与工作台「AI对话」标签是同一个组件 */}
          <section className="bg-card border border-border rounded-xl overflow-hidden" data-testid="partner-chat">
            <button
              type="button"
              aria-expanded={chatOpen}
              onClick={() => setChatOpen(value => !value)}
              className="w-full flex items-center gap-2 px-4 py-2 text-left text-xs font-medium text-muted-foreground hover:bg-muted/50 transition-colors"
            >
              {chatOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              <MessageSquare size={14} />
              <span>对话区</span>
              <span className="font-normal">· 与工作台「AI对话」相同，可以收起</span>
            </button>
            {chatOpen && (
              <div className="h-[32rem] border-t border-border">
                <TabErrorBoundary name="对话区">
                  <Suspense fallback={<TabLoader />}>
                    <ConversationalDashboard />
                  </Suspense>
                </TabErrorBoundary>
              </div>
            )}
          </section>

          {tab === 'personal' ? (
            <div className="space-y-4" data-testid="partner-personal">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Lock size={14} />
                <span>个人伙伴只根据你负责和参与的任务、目标、项目计算，仅本人可见，不会修改任何数据。页面底部的流程演示，只有在你自己点了「生成任务」之后才会创建任务。</span>
              </div>
              <TodayBriefPanel />
              <TrackingPanel />
              <WeekStatsPanel />
              <TutorPanel />
              <PersonalReviewPanel />
              {/* 伙伴替你做过的事：本机清单里最近的几条 */}
              <TabErrorBoundary name="伙伴做过什么">
                <PartnerLogPanel />
              </TabErrorBoundary>
              {/* 多个助手协同的流程演示：放在「个人伙伴」页签的最下方 */}
              <TabErrorBoundary name="多个助手协同（流程演示）">
                <AgentFlow />
              </TabErrorBoundary>
            </div>
          ) : (
            <div className="space-y-4" data-testid="partner-team">
              <TabErrorBoundary name="周度回顾">
                <Suspense fallback={<TabLoader />}>
                  <ReviewPanel />
                </Suspense>
              </TabErrorBoundary>
              <FocusPanel />
              <CrossFindingsPanel />
              <ActionTrackerPanel />
              <FeedbackDraftsPanel />
              <OneOnOnePanel />
            </div>
          )}

          {/* 两张说明卡片与页签无关，两个页签下都显示（与确认的演示一致） */}
          <PartnerValueCards />

          {/* 页面底部的「设置」：收纳 AI 与自动化的六个页签，默认收起。本页只在优化布局渲染（见上方 return null），所以它同样只在优化布局出现 */}
          {settingPanels.length > 0 && (
            <section className="bg-card border border-border rounded-xl overflow-hidden" data-testid="partner-settings">
              <button
                type="button"
                aria-expanded={settingsOpen}
                onClick={() => setSettingsOpen(value => !value)}
                className="w-full flex items-center gap-2 px-4 py-3 text-left text-sm font-medium hover:bg-muted/50 transition-colors"
              >
                {settingsOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                <Settings size={16} className="text-primary" />
                <span>设置</span>
                <span className="font-normal text-xs text-muted-foreground">· AI 与自动化，与管理中心相同</span>
              </button>
              {settingsOpen && (
                <div className="border-t border-border p-4 md:p-5 space-y-6">
                  {settingPanels.map(({ key, title, Panel }) => (
                    <section key={key} className="space-y-3" data-testid={`partner-setting-${key}`}>
                      <h2 className="text-sm font-semibold">{title}</h2>
                      <TabErrorBoundary key={key} name={title}>
                        <Suspense fallback={<TabLoader />}>
                          <Panel />
                        </Suspense>
                      </TabErrorBoundary>
                    </section>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
