import { useState, Suspense, useEffect } from 'react';
import { Users, Wrench, Calendar, Settings as SettingsIcon, GitBranch, Zap, Globe, Target, Bot, Server, Shield, BarChart3, Terminal, CreditCard, RotateCcw, Store, ShieldCheck, Radio, LayoutTemplate, ChevronDown, ChevronRight, FileText } from 'lucide-react';
import type { AdminTab } from './admin/constants';
import { useStore } from '@/store/useStore';
import { TabErrorBoundary, TabLoader } from '@/components/TabErrorBoundary';
import { isAdminRole, isManagerRole } from '@/lib/roleUtils';
import { useNavLayout } from '@/lib/navLayout';
import { AdminRelocationGuide } from '@/components/partner/AdminRelocationGuide';
import { lazyLoad } from '@/lib/lazyLoad';
import { useIsPhoneWidth } from '@/lib/mobileTasksView';

const TeamTab = lazyLoad(() => import('./admin/TeamTab').then(m => ({ default: m.TeamTab })));
const ToolboxTab = lazyLoad(() => import('./admin/ToolboxTab').then(m => ({ default: m.ToolboxTab })));
const ScheduleTab = lazyLoad(() => import('./admin/ScheduleTab').then(m => ({ default: m.ScheduleTab })));
const SettingsTab = lazyLoad(() => import('./admin/SettingsTab').then(m => ({ default: m.SettingsTab })));
const FlowConfigTab = lazyLoad(() => import('./admin/FlowConfigTab').then(m => ({ default: m.FlowConfigTab })));
const AutomationTab = lazyLoad(() => import('./admin/AutomationTab').then(m => ({ default: m.AutomationTab })));
const IntegrationsTab = lazyLoad(() => import('./admin/IntegrationsTab').then(m => ({ default: m.IntegrationsTab })));
const KpiTab = lazyLoad(() => import('./admin/KpiTab').then(m => ({ default: m.KpiTab })));
const AgentAuditTab = lazyLoad(() => import('./admin/AgentAuditTab').then(m => ({ default: m.AgentAuditTab })));
const DeployTab = lazyLoad(() => import('./admin/DeployTab').then(m => ({ default: m.DeployTab })));
const RiskRadarTab = lazyLoad(() => import('./admin/RiskRadarTab').then(m => ({ default: m.RiskRadarTab })));
const TeamLoadTab = lazyLoad(() => import('./admin/TeamLoadTab').then(m => ({ default: m.TeamLoadTab })));
const McpToolsTab = lazyLoad(() => import('./admin/McpToolsTab').then(m => ({ default: m.McpToolsTab })));
const BillingTab = lazyLoad(() => import('./admin/BillingTab').then(m => ({ default: m.BillingTab })));
const RetroTrackingTab = lazyLoad(() => import('./admin/RetroTrackingTab').then(m => ({ default: m.RetroTrackingTab })));
const AgentMarketplaceTab = lazyLoad(() => import('./admin/AgentMarketplaceTab').then(m => ({ default: m.AgentMarketplaceTab })));
const ComplianceBaselineTab = lazyLoad(() => import('./admin/ComplianceBaselineTab').then(m => ({ default: m.ComplianceBaselineTab })));
const CollabTab = lazyLoad(() => import('./admin/CollabTab').then(m => ({ default: m.CollabTab })));
const TemplateMarketTab = lazyLoad(() => import('./admin/TemplateMarketTab').then(m => ({ default: m.TemplateMarketTab })));
const AutomatonTab = lazyLoad(() => import('./admin/AutomatonTab').then(m => ({ default: m.AutomatonTab })));
const PrivacySection = lazyLoad(() => import('@/pages/PrivacyPage').then(m => ({ default: m.PrivacyPage })));

// --- Grouped tab structure: 5 sections instead of 19 flat tabs ---
interface TabItem { key: AdminTab; label: string; icon: typeof Users }
interface TabGroup { id: string; label: string; icon: typeof Users; tabs: TabItem[] }

const tabGroups: TabGroup[] = [
  {
    id: 'ops', label: '团队运营', icon: Users,
    tabs: [
      { key: 'team', label: '团队', icon: Users },
      { key: 'kpi', label: 'KPI', icon: Target },
      { key: 'riskradar', label: '风险雷达', icon: Shield },
      { key: 'teamload', label: '团队负载', icon: BarChart3 },
      { key: 'retro', label: '复盘跟踪', icon: RotateCcw },
    ],
  },
  {
    id: 'flow', label: '流程自动化', icon: GitBranch,
    tabs: [
      { key: 'flow', label: '流程配置', icon: GitBranch },
      { key: 'automation', label: '自动化', icon: Zap },
      { key: 'mcptools', label: 'MCP工具', icon: Terminal },
    ],
  },
  {
    id: 'ai', label: 'AI 与集成', icon: Bot,
    tabs: [
      { key: 'marketplace', label: 'Agent市场', icon: Store },
      { key: 'agent', label: 'Agent审计', icon: Bot },
      { key: 'automaton', label: '自主执行', icon: Zap },
      { key: 'integrations', label: '集成', icon: Globe },
      { key: 'collab', label: '实时协作', icon: Radio },
      { key: 'templates', label: '模板市场', icon: LayoutTemplate },
    ],
  },
  {
    id: 'infra', label: '系统运维', icon: Server,
    tabs: [
      { key: 'deploy', label: '部署', icon: Server },
      { key: 'compliance', label: '等保合规', icon: ShieldCheck },
      { key: 'billing', label: '订阅计费', icon: CreditCard },
      { key: 'privacy', label: '隐私政策', icon: FileText },
      { key: 'settings', label: '设置', icon: SettingsIcon },
    ],
  },
  {
    id: 'tools', label: '工具', icon: Wrench,
    tabs: [
      { key: 'toolbox', label: '工具箱', icon: Wrench },
      { key: 'schedule', label: '日程', icon: Calendar },
    ],
  },
];

const TAB_LABELS: Record<AdminTab, string> = { team: '团队管理', toolbox: '工具箱', schedule: '日程管理', settings: '系统设置', flow: '流程配置', automation: '自动化规则', automaton: 'AI自主执行', integrations: '集成管理', kpi: 'KPI 看板', agent: 'Agent 审计', deploy: '私有化部署', riskradar: '风险雷达', teamload: '团队负载', mcptools: 'MCP 工具', billing: '订阅计费', retro: '复盘跟踪', marketplace: 'Agent 市场', compliance: '等保合规', collab: '实时协作', templates: '模板市场', privacy: '隐私政策' };

// Permission check per tab
const tabVisibility: Record<AdminTab, 'admin' | 'manager' | 'member' | 'all'> = {
  team: 'manager', flow: 'manager', automation: 'manager', automaton: 'manager', integrations: 'manager', kpi: 'manager',
  agent: 'admin', deploy: 'admin', settings: 'admin', billing: 'admin',
  marketplace: 'manager', compliance: 'manager', collab: 'manager', templates: 'all',
  retro: 'manager', riskradar: 'all', teamload: 'all', mcptools: 'manager', toolbox: 'member', schedule: 'member',
  privacy: 'all',
};

export default function Admin({ activeTab }: { activeTab?: string }) {
  const { state } = useStore();
  // 手机宽度下，页签改成一行的两个下拉框（见下方），不再平铺 21 个页签
  const phone = useIsPhoneWidth();
  // 侧栏布局：优化布局下在页面最上方显示「原来管理中心的页签现在在哪里」对照表，现有布局下页面与原来完全一致
  const [layout] = useNavLayout();
  const role = state.currentUser?.role || 'member';
  const isAdmin = isAdminRole(role);
  const isManager = isManagerRole(role);

  const hasAccess = (tab: AdminTab) => {
    const v = tabVisibility[tab];
    if (v === 'all') return true;
    if (v === 'member') return true; // member and above
    if (v === 'manager') return isManager;
    return isAdmin;
  };

  // Filter groups: only show groups that have at least one visible tab
  const visibleGroups = tabGroups.map(g => ({
    ...g,
    tabs: g.tabs.filter(t => hasAccess(t.key)),
  })).filter(g => g.tabs.length > 0);

  // Find initial tab
  const [tab, setTab] = useState<AdminTab>(() => {
    if (activeTab && hasAccess(activeTab as AdminTab)) return activeTab as AdminTab;
    return visibleGroups[0]?.tabs[0]?.key || 'team';
  });

  // Find which group the current tab belongs to
  const currentGroup = visibleGroups.find(g => g.tabs.some(t => t.key === tab));
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => {
    const s = new Set<string>();
    if (currentGroup) s.add(currentGroup.id);
    return s;
  });

  // Listen for CommandPalette events
  useEffect(() => {
    const handler1 = () => setTab('riskradar');
    const handler2 = () => setTab('teamload');
    window.addEventListener('tbh-open-risk-radar', handler1);
    window.addEventListener('tbh-open-team-load', handler2);
    return () => {
      window.removeEventListener('tbh-open-risk-radar', handler1);
      window.removeEventListener('tbh-open-team-load', handler2);
    };
  }, []);

  // When tab changes, expand its group
  const handleTabChange = (newTab: AdminTab) => {
    setTab(newTab);
    const grp = visibleGroups.find(g => g.tabs.some(t => t.key === newTab));
    if (grp) setExpandedGroups(prev => new Set([...prev, grp.id]));
  };

  const toggleGroup = (groupId: string) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const page = (
    <div className="h-full flex animate-fade-in">
      {/* Sidebar navigation with grouped sections */}
      <nav className="w-56 md:w-48 lg:w-56 flex-shrink-0 border-r border-border bg-card overflow-y-auto p-3 space-y-1 hidden md:block">
        <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider px-2 py-2">管理中心</h2>
        {visibleGroups.map(group => (
          <div key={group.id}>
            <button
              onClick={() => toggleGroup(group.id)}
              className={`w-full flex items-center gap-2 px-2 py-2 text-xs font-semibold rounded-lg transition-colors hover:bg-muted ${currentGroup?.id === group.id ? 'text-primary' : 'text-muted-foreground'}`}
            >
              <group.icon size={14} />
              <span className="flex-1 text-left">{group.label}</span>
              {expandedGroups.has(group.id) ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </button>
            {expandedGroups.has(group.id) && group.tabs.map(t => (
              <button
                key={t.key}
                onClick={() => handleTabChange(t.key)}
                className={`w-full flex items-center gap-2 pl-7 pr-2 py-1.5 text-sm rounded-lg transition-colors ${tab === t.key ? 'bg-primary/10 text-primary font-medium' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
              >
                <t.icon size={14} />
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>

      {/* Mobile tab selector — 顶部 wrap 网格（对标飞书工作台范式）
          2026-12-03 P0：原 fixed bottom-16 + overflow-x-auto 横滑设计，17 个 Tab
          需横滑 952px 才能到达末位功能（“看得见摸不着”）。改为内容流顶部 wrap 网格，
          全量可达零横滑。 */}
      <div className="flex-1 flex flex-col min-w-0">
      {phone ? (
        /* 手机宽度：原来平铺的页签要占五六行（约 140 像素），把下面的内容挤到一屏之外。
           改成一行的两个下拉框：左边选分组（团队运营、流程自动化……），右边选这个分组里的页面。
           21 个页面都还在，只是换了一种切换方式；这一行固定在页面顶部，不用滚动就能点到 */
        <div className="flex items-stretch gap-2 px-3 py-1.5 border-b border-border bg-card" role="toolbar" aria-label="管理中心页面切换" data-testid="admin-switcher">
          <select
            aria-label="分组"
            data-testid="admin-switcher-group"
            value={currentGroup?.id ?? ''}
            onChange={e => { const group = visibleGroups.find(g => g.id === e.target.value); if (group) handleTabChange(group.tabs[0].key); }}
            className="min-w-0 flex-1 min-h-[44px] rounded-lg border border-border bg-card px-2 text-sm text-foreground"
          >
            {visibleGroups.map(group => <option key={group.id} value={group.id}>{group.label}</option>)}
          </select>
          <select
            aria-label="页面"
            data-testid="admin-switcher-tab"
            value={tab}
            onChange={e => handleTabChange(e.target.value as AdminTab)}
            className="min-w-0 flex-1 min-h-[44px] rounded-lg border border-border bg-card px-2 text-sm text-foreground"
          >
            {(currentGroup?.tabs ?? []).map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </div>
      ) : (
      <div className="md:hidden bg-muted/40 border-b border-border px-2 py-1.5 flex flex-wrap gap-1" data-testid="admin-tabs">
        {visibleGroups.flatMap(g => g.tabs).map(t => (
          <button key={t.key} onClick={() => handleTabChange(t.key)}
            className={`flex items-center gap-1 px-2 py-1 text-xs whitespace-nowrap rounded-md transition-colors ${tab === t.key ? 'bg-primary text-primary-foreground font-medium shadow-sm' : 'bg-card text-muted-foreground hover:bg-muted'}`}>
            <t.icon size={12} />
            <span>{t.label}</span>
          </button>
        ))}
      </div>
      )}

      {/* Main content area */}
      <div className="flex-1 min-w-0 overflow-y-auto p-4 md:p-6 md:pt-4 pb-24 md:pb-6">
        {/* 手机上顶部的下拉框已经写着当前页面的名称，这个标题不用再显示一遍（读屏软件仍然能读到） */}
        <div className={phone ? 'sr-only' : 'mb-4'} data-testid="admin-title">
          <h1 className="text-xl font-bold">{TAB_LABELS[tab]}</h1>
        </div>
        <div key={tab} className="animate-fade-in">
          {tab === 'team' && <TabErrorBoundary key="team" name={TAB_LABELS.team}><Suspense fallback={<TabLoader />}><TeamTab /></Suspense></TabErrorBoundary>}
          {tab === 'toolbox' && <TabErrorBoundary key="toolbox" name={TAB_LABELS.toolbox}><Suspense fallback={<TabLoader />}><ToolboxTab /></Suspense></TabErrorBoundary>}
          {tab === 'schedule' && <TabErrorBoundary key="schedule" name={TAB_LABELS.schedule}><Suspense fallback={<TabLoader />}><ScheduleTab /></Suspense></TabErrorBoundary>}
          {tab === 'settings' && <TabErrorBoundary key="settings" name={TAB_LABELS.settings}><Suspense fallback={<TabLoader />}><SettingsTab /></Suspense></TabErrorBoundary>}
          {tab === 'flow' && <TabErrorBoundary key="flow" name={TAB_LABELS.flow}><Suspense fallback={<TabLoader />}><FlowConfigTab /></Suspense></TabErrorBoundary>}
          {tab === 'automation' && <TabErrorBoundary key="automation" name={TAB_LABELS.automation}><Suspense fallback={<TabLoader />}><AutomationTab /></Suspense></TabErrorBoundary>}
          {tab === 'integrations' && <TabErrorBoundary key="integrations" name={TAB_LABELS.integrations}><Suspense fallback={<TabLoader />}><IntegrationsTab /></Suspense></TabErrorBoundary>}
          {tab === 'kpi' && <TabErrorBoundary key="kpi" name={TAB_LABELS.kpi}><Suspense fallback={<TabLoader />}><KpiTab /></Suspense></TabErrorBoundary>}
          {tab === 'agent' && <TabErrorBoundary key="agent" name={TAB_LABELS.agent}><Suspense fallback={<TabLoader />}><AgentAuditTab /></Suspense></TabErrorBoundary>}
          {tab === 'deploy' && <TabErrorBoundary key="deploy" name={TAB_LABELS.deploy}><Suspense fallback={<TabLoader />}><DeployTab /></Suspense></TabErrorBoundary>}
          {tab === 'riskradar' && <TabErrorBoundary key="riskradar" name={TAB_LABELS.riskradar}><Suspense fallback={<TabLoader />}><RiskRadarTab /></Suspense></TabErrorBoundary>}
          {tab === 'teamload' && <TabErrorBoundary key="teamload" name={'团队负载'}><Suspense fallback={<TabLoader />}><TeamLoadTab /></Suspense></TabErrorBoundary>}
          {tab === 'mcptools' && <TabErrorBoundary key="mcptools" name={TAB_LABELS.mcptools}><Suspense fallback={<TabLoader />}><McpToolsTab /></Suspense></TabErrorBoundary>}
          {tab === 'billing' && <TabErrorBoundary key="billing" name={TAB_LABELS.billing}><Suspense fallback={<TabLoader />}><BillingTab /></Suspense></TabErrorBoundary>}
          {tab === 'retro' && <TabErrorBoundary key="retro" name={TAB_LABELS.retro}><Suspense fallback={<TabLoader />}><RetroTrackingTab /></Suspense></TabErrorBoundary>}
          {tab === 'marketplace' && <TabErrorBoundary key="marketplace" name={TAB_LABELS.marketplace}><Suspense fallback={<TabLoader />}><AgentMarketplaceTab /></Suspense></TabErrorBoundary>}
          {tab === 'compliance' && <TabErrorBoundary key="compliance" name={TAB_LABELS.compliance}><Suspense fallback={<TabLoader />}><ComplianceBaselineTab /></Suspense></TabErrorBoundary>}
          {tab === 'collab' && <TabErrorBoundary key="collab" name={TAB_LABELS.collab}><Suspense fallback={<TabLoader />}><CollabTab /></Suspense></TabErrorBoundary>}
          {tab === 'automaton' && <TabErrorBoundary key="automaton" name={TAB_LABELS.automaton}><Suspense fallback={<TabLoader />}><AutomatonTab /></Suspense></TabErrorBoundary>}
          {tab === 'templates' && <TabErrorBoundary key="templates" name={TAB_LABELS.templates}><Suspense fallback={<TabLoader />}><TemplateMarketTab /></Suspense></TabErrorBoundary>}
          {tab === 'privacy' && <TabErrorBoundary key="privacy" name={TAB_LABELS.privacy}><Suspense fallback={<TabLoader />}><PrivacySection onBack={() => setTab('team')} /></Suspense></TabErrorBoundary>}
        </div>
      </div>
      </div>
    </div>
  );

  // 现有布局：返回的内容与原来完全相同
  if (layout !== 'optimized') return page;

  // 优化布局：对照表放在页面最上方，管理中心本身（下面的 page）保持不变
  return (
    <div className="h-full flex flex-col">
      <AdminRelocationGuide />
      <div className="flex-1 min-h-0">{page}</div>
    </div>
  );
}
