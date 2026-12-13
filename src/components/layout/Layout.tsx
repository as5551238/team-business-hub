import { useNavLayout, getNavLayout, inMainNav, navLabel, NAV_LAYOUT_LABELS, NAV_LAYOUT_PARALLEL_UNTIL, NAV_V2_ENABLED, type NavLayout } from '@/lib/navLayout';
import React, { useState, useMemo, useCallback, useEffect, useRef, useSyncExternalStore, lazy, Suspense } from 'react';
import { useStore } from '@/store/useStore';
import { useViewingMember, useMemberLookup, useActiveMembers, usePermissions } from '@/store/hooks';
import { hasPermission } from '@/store/reducer';
import type { Permission, ItemType } from '@/types';
import type { Notification } from '@/types';
import { QuickCreateModal } from '@/components/QuickCreateModal';
import { CommandPalette } from '@/components/CommandPalette';
import { useTheme } from '@/hooks/useTheme';
import { PageTransition } from '@/components/ui/motion';
import { computeUserLevel, isFeatureVisible, getLevelDescription, setUserLevel, recordAction } from '@/lib/progressiveDisclosure';
import { pushTaskEvent, pushGoalEvent, pushRiskAlert } from '@/lib/pushEventEngine';
import { useCollabPresence } from '@/lib/collab';
import { CollabPresenceBar } from '@/components/CollabPresenceBar';
import { getRoleLabel, isAdminRole, isManagerRole } from '@/lib/roleUtils';
import { H5Layout } from '@/components/H5Layout';
import { MobileShell, useIsMobileViewport } from '@/components/mobile/MobileShell';
import { isH5Mode } from '@/lib/h5Mode';
import { PWAInstallPrompt } from '@/components/PWAInstallPrompt';
import { MobileMoreSheet } from '@/components/layout/MobileMoreSheet';
import { ThemeMenu } from '@/components/ThemeMenu';
import { FloatingCreateButton, type FloatingCreateKind } from '@/components/layout/FloatingCreateButton';
import { isItemDeleted } from '@/lib/deletedItems';
import { resetOfflineBanner, useOfflineBannerDismissed } from '@/lib/offlineBanner';
import type { ConnectionMode } from '@/store/types';
// 「我的成长」抽屉只在打开时才加载，新增面板的代码不进入首屏脚本
const GrowthDrawer = lazy(() => import('@/components/assistant/AssistantPanels').then(m => ({ default: m.GrowthDrawer })));
import { useAssistantFeatures, isFeatureOn, uid, todayISO } from '@/lib/assistant/core';
import { toLocalDateISO } from '@/lib/localDate';
import { DataRangeSwitch } from '@/components/assistant/DataRangeSwitch';
import { clearLoginState, hasDevicePassword } from '@/lib/assistant/loginPrefs';
import { discardTicket } from '@/lib/appTicket';
import { refreshSupabaseHeaders } from '@/supabase/client';
import { notify } from '@/lib/assistant/feedback';
import { isLegacyViewNotice } from '@/lib/assistant/visibility';
import { dismissItem, snoozeItem, SNOOZE_OPTIONS, type InboxItem } from '@/lib/inboxModel';
import { acknowledgeReminders, overdueReminders } from '@/lib/sidebarReminders';import { ADMIN_ONLY_PAGES, canOpenPage, canUseTeamFeatures } from '@/lib/assistant/scope';
import { PersonalScopePill } from '@/components/assistant/DataRangeSwitch';
import { OperationToast } from '@/components/OperationToast';
import { requestNotificationPermission, sendBrowserNotification, isNotificationSupported } from '@/lib/browserNotify';
import { isWeChatEnabled, sendWeChatMessage } from '@/supabase/wechat';
import { setWeChatNotify, fireAutomationRules } from '@/store/shared';
import { isHelpFeedbackNotice } from '@/lib/helpFeedback';

// H5 嵌入模式判定已抽至 @/lib/h5Mode（微信/飞书内嵌 或 ?h5=1）。
// 注意：鸿蒙/华为浏览器是独立浏览器，不再降级为 H5 布局，直接走主布局的移动端适配。
import {
  LayoutDashboard, Target, FolderKanban, CheckSquare, StickyNote,
  BarChart3, Users, Bell, Search, Menu, X, ChevronDown,
  Settings, Cloud, CloudOff, Loader2, FileText, Eye, Users2,
  LogOut, BookOpen, Building2, PanelLeftClose, PanelLeft,
  ChevronsLeft, ChevronsRight, Plus, Minus, Maximize2, Edit2, Trash2, Check,
  Sparkles, MessageSquare, Bot, CircleHelp
} from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { CURRENT_USER_KEY } from '@/store/types';
import { DemoShell } from '@/components/demoLayout/DemoShell';

// Density mode context — accessible by any child page
export type DensityMode = 'comfortable' | 'compact';
export const DensityContext = React.createContext<DensityMode>('comfortable');

type Page = 'dashboard' | 'goals' | 'projects' | 'tasks' | 'insight' | 'knowledge' | 'admin' | 'health' | 'privacy' | 'biz' | 'agents' | 'partner' | 'help';

interface LayoutProps {
  currentPage: Page;
  onPageChange: (page: Page) => void;
  children: React.ReactNode;
  currentUser?: { id: string; role: string; name: string; avatar: string; department: string } | undefined;
}

const navItems: { page: Page; label: string; icon: React.ReactNode; requirePermission?: Permission }[] = [
  { page: 'dashboard', label: '对话', icon: <MessageSquare size={20} /> },
  { page: 'goals', label: '目标', icon: <Target size={20} /> },
  { page: 'projects', label: '项目中心', icon: <FolderKanban size={20} /> },
  { page: 'tasks', label: '任务中心', icon: <CheckSquare size={20} /> },
  { page: 'knowledge', label: '知识库', icon: <BookOpen size={20} /> },
  { page: 'insight', label: '报告', icon: <BarChart3 size={20} /> },
  { page: 'admin', label: '管理中心', icon: <Settings size={20} /> },
];

// 「伙伴」入口：只在优化布局出现，位置在「知识库」和「报告」之间。现有布局的 navItems 保持原样。
const PARTNER_NAV_ITEM: { page: Page; label: string; icon: React.ReactNode } = { page: 'partner', label: '伙伴', icon: <Bot size={20} /> };
function sidebarItemsOf(layout: NavLayout): typeof navItems {
  if (layout !== 'optimized') return navItems;
  const at = navItems.findIndex(item => item.page === 'insight');
  return at < 0 ? [...navItems, PARTNER_NAV_ITEM] : [...navItems.slice(0, at), PARTNER_NAV_ITEM, ...navItems.slice(at)];
}

// --- Extracted React.memo sub-components ---

/** 侧边栏底部的布局切换：两个选项并排（现有布局 / 新布局（试用）），当前布局高亮；点当前布局不重复切换 */
function LayoutSwitch({ layout, onToggle }: { layout: NavLayout; onToggle: () => void }) {
  const optionClass = (active: boolean) => `flex-1 rounded-md px-2 py-1.5 text-xs transition-colors ${active ? 'bg-sidebar-accent text-white font-medium' : 'text-sidebar-foreground/60 hover:text-sidebar-foreground'}`;
  return (
    <div role="group" aria-label="布局切换" data-testid="nav-layout-switch">
      <button type="button" onClick={() => { if (layout !== 'current') onToggle(); }}
        aria-pressed={layout === 'current'}
        data-testid="nav-layout-toggle-current"
        className={optionClass(layout === 'current')}>
        {NAV_LAYOUT_LABELS.current}
      </button>
      <button type="button" onClick={() => { if (layout !== 'optimized') onToggle(); }}
        aria-pressed={layout === 'optimized'}
        data-testid="nav-layout-toggle"
        title={'两种布局并行到 ' + NAV_LAYOUT_PARALLEL_UNTIL + '，可以随时切回'}
        className={optionClass(layout === 'optimized')}>
        {NAV_LAYOUT_LABELS.optimized}
      </button>
    </div>
  );
}

/** 侧边栏底部连接状态那一行的文字 */
function connectionLabel(mode: ConnectionMode, pendingWrites: number): string {
  return mode === 'supabase' ? '云端同步' : mode === 'loading' ? '连接中...' : mode === 'offline' ? `网络离线${pendingWrites > 0 ? ` · ${pendingWrites}项待同步` : ''}` : '本地模式';
}

/** 侧边栏底部连接状态那一行的文字颜色 */
function connectionLabelClass(mode: ConnectionMode): string {
  return mode === 'supabase' ? 'text-green-400' : mode === 'loading' ? 'text-amber-400' : mode === 'offline' ? 'text-red-400' : 'text-white/40';
}

/** 侧边栏底部连接状态那一行的图标 */
function ConnectionIcon({ mode }: { mode: ConnectionMode }) {
  if (mode === 'supabase') return <Cloud size={14} className="text-green-400" />;
  if (mode === 'loading') return <Loader2 size={14} className="animate-spin text-amber-400" />;
  if (mode === 'offline') return <CloudOff size={14} className="text-red-400" />;
  return <CloudOff size={14} className="text-white/40" />;
}

interface MemberFilterDropdownProps {
  isTeamView: boolean;
  viewingMemberId: string | null;
  viewingMember: { id: string; name: string; avatar: string; department: string } | null;
  visibleMembers: { id: string; name: string; avatar: string; department: string; role: string }[];
  setViewingMember: (id: string | null) => void;
  onClose: () => void;
}

const MemberFilterDropdown = React.memo(function MemberFilterDropdown({ isTeamView, viewingMemberId, viewingMember, visibleMembers, setViewingMember, onClose }: MemberFilterDropdownProps) {
  return (
    <div className="absolute left-0 top-full mt-1 w-56 bg-card rounded-lg shadow-lg border border-border z-50 animate-slide-up max-h-64 overflow-y-auto">
      <div className="px-3 py-2 border-b border-border">
        <button onClick={() => { setViewingMember(null); onClose(); }}
          className={`w-full text-left px-2 py-1.5 rounded text-xs font-medium ${isTeamView ? 'bg-primary/10 text-primary' : 'hover:bg-muted'}`}>
          团队整体视图
        </button>
      </div>
      {visibleMembers.map(m => (
        <button key={m.id} onClick={() => { setViewingMember(m.id); onClose(); }}
          className={`w-full flex items-center gap-2 px-3 py-1.5 text-xs hover:bg-muted text-left ${viewingMemberId === m.id ? 'bg-primary/10 text-primary' : ''}`}>
          <div className="w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center text-[9px] font-bold text-primary">{m.avatar}</div>
          {m.name}
          <span className="text-muted-foreground ml-auto">{m.department}</span>
        </button>
      ))}
    </div>
  );
});

interface NotificationDropdownProps {
  notifications: Notification[];
  unreadCount: number;
  /** 还没有处理的逾期提醒；侧栏「任务中心」的角标就是它的数量 */
  reminders: InboxItem[];
  onMarkAllRead: () => void;
  onMarkRead: (id: string) => void;
  onNavigate: (page: Page, itemId: string, itemType: string) => void;
  onSnoozeReminder: (item: InboxItem, key: string) => void;
  onDismissReminder: (item: InboxItem) => void;
}

const NotificationDropdown = React.memo(function NotificationDropdown({ notifications, unreadCount, reminders, onMarkAllRead, onMarkRead, onNavigate, onSnoozeReminder, onDismissReminder }: NotificationDropdownProps) {
  return (
    <div role="region" aria-label="通知列表" className="absolute right-0 top-full mt-1 w-80 bg-card rounded-lg shadow-lg border border-border z-50 animate-slide-up">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border">
        <span className="font-semibold text-sm">通知与提醒</span>
        {(unreadCount > 0 || reminders.length > 0) && <button type="button" className="text-xs text-primary hover:underline" data-testid="notif-mark-all" onClick={onMarkAllRead}>全部已读</button>}
      </div>
      <div className="max-h-80 overflow-y-auto">
        {/* 逾期提醒：可以点开任务处理，也可以稍后提醒或忽略 */}
        {reminders.length > 0 && (
          <div data-testid="reminder-list">
            <div className="px-4 py-1.5 text-[11px] text-muted-foreground bg-muted/40">提醒 · {reminders.length} 项逾期。点标题去处理，或选择稍后提醒、忽略。</div>
            {reminders.slice(0, 5).map(item => (
              <div key={item.id} className="px-4 py-2 border-b border-border/50" data-testid="reminder-row">
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-destructive mt-1.5 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <button type="button" className="text-sm font-medium text-left hover:underline truncate block max-w-full" data-testid="reminder-open" onClick={() => onNavigate('tasks', item.taskId || item.detailId, 'task')}>{item.title}</button>
                    {item.sub && <div className="text-xs text-muted-foreground mt-0.5">{item.sub}</div>}
                    <div className="flex items-center gap-1.5 mt-1">
                      <select aria-label="稍后提醒" data-testid="reminder-snooze" className="text-[11px] border border-border rounded px-1 py-0.5 bg-card max-w-[130px]" value="" onChange={e => { if (e.target.value) onSnoozeReminder(item, e.target.value); }}>
                        <option value="">稍后提醒</option>
                        {SNOOZE_OPTIONS.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
                      </select>
                      <button type="button" className="text-[11px] border border-border rounded px-1.5 py-0.5 hover:bg-muted" data-testid="reminder-dismiss" onClick={() => onDismissReminder(item)}>忽略</button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
            {reminders.length > 5 && <div className="px-4 py-1.5 text-[11px] text-muted-foreground">还有 {reminders.length - 5} 项，到「任务中心」查看</div>}
          </div>
        )}
        {notifications.slice(0, 8).map(n => {
          // 与原来相同：按关联类型跳转到对应的页面（没有关联事项的通知也会跳转，例如同步失败）。
          // 只有「成员提交的使用反馈」没有关联事项，点一下只标记为已读、不跳转
          const targetPage = n.relatedType === 'goal' ? 'goals' : n.relatedType === 'project' ? 'projects' : n.relatedType === 'task' ? 'tasks' : n.relatedType === 'note' ? 'knowledge' : null;
          return (
            <div key={n.id} className={`px-4 py-3 border-b border-border/50 hover:bg-muted/50 cursor-pointer transition-colors ${!n.read ? 'bg-primary/5' : ''}`}
              onClick={() => { onMarkRead(n.id); if (targetPage && !isHelpFeedbackNotice(n)) onNavigate(targetPage, n.relatedId, n.relatedType); }}>
              <div className="flex items-start gap-2">
                {!n.read && <div className="w-1.5 h-1.5 rounded-full bg-primary mt-1.5 flex-shrink-0" />}
                <div className={!n.read ? '' : 'pl-3.5'}>
                  <div className="text-sm font-medium">{n.title}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">{n.message}</div>
                  <div className="text-xs text-muted-foreground/60 mt-1">{new Date(n.createdAt).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
                </div>
              </div>
            </div>
          );
        })}
        {notifications.length === 0 && reminders.length === 0 && <div className="px-4 py-8 text-center text-sm text-muted-foreground">暂无通知</div>}
      </div>
    </div>
  );
});

interface UserMenuDropdownProps {
  user: { id: string; name: string; avatar: string; email?: string; role: string; department: string } | null;
  visibleMembers: { id: string; name: string; avatar: string; role: string; department: string }[];
  onSwitchUser: (id: string) => void;
  onLogout: () => void;
}

const UserMenuDropdown = React.memo(function UserMenuDropdown({ user, visibleMembers, onSwitchUser, onLogout }: UserMenuDropdownProps) {
  return (
    <div role="menu" aria-label="用户菜单" className="absolute right-0 top-full mt-1 w-56 bg-card rounded-lg shadow-lg border border-border z-50 animate-slide-up">
      <div className="px-4 py-3 border-b border-border">
        <div className="font-medium text-sm">{user?.name}</div>
        <div className="text-xs text-muted-foreground">{isAdminRole(user?.role) ? user?.email : user?.email?.replace(/(.{2}).*(.@.*)/, '$1***$2')}</div>
      </div>
      <div className="py-1 max-h-64 overflow-y-auto">
        {visibleMembers.map(m => (
          <button key={m.id} role="menuitem"
             onClick={(e) => { e.stopPropagation(); onSwitchUser(m.id); }}
             className={`w-full flex items-center gap-2 px-4 py-2 text-sm hover:bg-muted transition-colors text-left ${m.id === user?.id ? 'bg-primary/5 text-primary' : ''}`}>
            <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center text-xs font-bold">{m.avatar}</div>
            <div className="flex flex-col"><span>{m.name}</span><span className="text-xs text-muted-foreground">{getRoleLabel(m.role)}</span></div>
            <span className="text-xs text-muted-foreground ml-auto">{m.department}</span>
          </button>
        ))}
      </div>
      <div className="border-t border-border px-4 py-2">
        <button role="menuitem" onClick={(e) => { e.stopPropagation(); onLogout(); }}
          className="w-full flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground hover:text-destructive transition-colors">
          <LogOut size={14} />
          <span>退出登录</span>
        </button>
      </div>
    </div>
  );
});

// --- Mobile Long-Press Context Menu ---
interface ContextMenuItem { label: string; action: string; icon?: React.ReactNode }
const MobileContextMenu: React.FC<{ x: number; y: number; items: ContextMenuItem[]; onClose: () => void; onAction: (action: string) => void }> = React.memo(({ x, y, items, onClose, onAction }) => (
  <>
    <div className="fixed inset-0 z-[60]" onClick={onClose} onContextMenu={e => { e.preventDefault(); onClose(); }} />
    <div className="fixed z-[61] bg-card border border-border rounded-lg shadow-xl py-1 min-w-[140px] animate-slide-up" style={{ left: Math.min(x, window.innerWidth - 160), top: Math.min(y, window.innerHeight - items.length * 40 - 20) }}>
      {items.map(item => (
        <button key={item.action} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-muted transition-colors" onClick={() => { onAction(item.action); onClose(); }}>
          {item.icon}<span>{item.label}</span>
        </button>
      ))}
    </div>
  </>
));

// --- Main Layout ---

export default function Layout(props: LayoutProps) {
  // H5 embedded mode: render mobile-optimized layout instead
  // Note: must check before any hooks to avoid rules-of-hooks violation
  if (isH5Mode()) {
    return <H5Layout />;
  }
  return <LayoutRouter {...props} />;
}

/**
 * 桌面 / 移动壳层分流（与 Tailwind md 断点一致）。
 * 桌面端继续使用 LayoutInner（三态侧栏 + 命令面板 + 多视图，全部保留）；
 * 移动端使用独立的 MobileShell（今日 / 任务 / ＋ / 助手 / 我的）。
 */
function LayoutRouter(props: LayoutProps) {
  const isMobile = useIsMobileViewport();
  const [navLayout] = useNavLayout();
  // 优化布局：桌面和手机都由 LayoutInner 里的 DemoShell 渲染整个界面，不再走手机端外壳
  if (isMobile && navLayout !== 'optimized') return <MobileShell currentPage={props.currentPage} onPageChange={props.onPageChange as (page: string) => void}>{props.children}</MobileShell>;
  return <LayoutInner {...props} />;
}

function LayoutInner({ currentPage, onPageChange, children, currentUser }: LayoutProps) {
  const [navLayout, toggleLayout] = useNavLayout();
  const { state, dispatch, connectionMode, connectSupabase } = useStore();
  // 侧栏入口：优化布局多一个「伙伴」（在「知识库」和「报告」之间）；现有布局与原来的 navItems 完全相同
  const sidebarItems = useMemo(() => sidebarItemsOf(navLayout), [navLayout]);
  // 「伙伴」只在优化布局存在：切回现有布局时如果正停在伙伴页，回到工作台
  useEffect(() => {
    if (navLayout !== 'optimized' && currentPage === 'partner') onPageChange('dashboard');
  }, [navLayout, currentPage, onPageChange]);
  const { viewingMemberId, setViewingMember, isTeamView, viewingMember } = useViewingMember();
  const memberLookup = useMemberLookup();
  const { activeMembers } = useActiveMembers();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarMode, setSidebarMode] = useState<'wide' | 'narrow' | 'hidden'>(() => {
    try { const s = localStorage.getItem('tbh-sidebar-mode'); if (s === 'wide' || s === 'narrow' || s === 'hidden') return s; } catch {}
    // 小屏默认收起，大屏默认展开
    return window.innerWidth < 768 ? 'hidden' : 'wide';
  });
  // 视口跨 768px 断点时重算侧边栏默认值（移动端登录→拉宽到桌面 场景）；
  // 用户手动持久化的偏好（tbh-sidebar-mode）优先，不被覆盖
  useEffect(() => {
    const mql = window.matchMedia('(max-width: 767px)');
    const onBreakpointChange = () => {
      let hasManualPref = false;
      try { hasManualPref = !!localStorage.getItem('tbh-sidebar-mode'); } catch {}
      if (hasManualPref) return;
      setSidebarMode(mql.matches ? 'hidden' : 'wide');
    };
    mql.addEventListener('change', onBreakpointChange);
    return () => mql.removeEventListener('change', onBreakpointChange);
  }, []);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showGrowth, setShowGrowth] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showMemberFilter, setShowMemberFilter] = useState(false);
  const [showTeamSelector, setShowTeamSelector] = useState(false);
  // 新功能开关：订阅变化，管理员在设置里切换后，侧边栏和成长按钮立即显示或隐藏
  const assistantFeatures = useAssistantFeatures();
  // 「帮助与更新说明」：只对管理员开放（入口和页面都是），并受同名开关控制
  const helpOn = assistantFeatures.master && assistantFeatures.on.help && state.currentUser?.role === 'admin';
  // 电脑端右上角悬浮的「新建」按钮：受「工作台合并」开关控制（上面已经订阅了开关变化，这里读到的是最新值）
  const floatingCreateOn = isFeatureOn('wbmerge');
  const [offlineWrites, setOfflineWrites] = useState(0);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [quickCreateType, setQuickCreateType] = useState<'task' | 'goal' | 'project' | 'note'>('task');
  // 离线横幅关闭后，侧边栏底部的「网络离线」一行才可以点击（点一下重新显示横幅）
  const offlineBannerDismissed = useOfflineBannerDismissed();
  const [density, setDensity] = useState<DensityMode>(() => {
    try { const d = localStorage.getItem('tbh-density'); if (d === 'comfortable' || d === 'compact') return d; } catch {} return 'comfortable';
  });
  const { theme, toggleTheme } = useTheme();
  // Mobile long-press context menu
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; targetId: string; targetType: string } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  // Responsive window width — tracks resize for mobile/desktop detection
  const isMobile = useSyncExternalStore(
    useCallback(cb => { const mql = window.matchMedia('(max-width: 767px)'); mql.addEventListener('change', cb); return () => mql.removeEventListener('change', cb); }, []),
    () => window.innerWidth < 768,
    () => false
  );
  const user = state.currentUser;
  const isAdmin = isAdminRole(user?.role);
  // 以前管理员查看成员界面时发出的通知不再显示
  const unreadCount = useMemo(() => state.notifications.filter(n => !n.read && !isLegacyViewNotice(n.id)).length, [state.notifications]);
  // 侧边栏上的数量只统计没有删除的事项（删除后的事项仍留在列表里，带有 deletedAt）
  // 侧栏「任务中心」的角标是逾期提醒：本人负责或参与的、还没有处理的逾期任务；
  // 被「稍后提醒」「忽略」或点过「全部已读」之后不再计数（规则见 lib/sidebarReminders）
  const [remindersVersion, setRemindersVersion] = useState(0);
  const reminderItems = useMemo(() => {
    void remindersVersion;
    if (!user) return [] as InboxItem[];
    return overdueReminders({ tasks: state.tasks, goals: state.goals, comments: state.comments, risks: [], userId: user.id, isAdmin: false, today: todayISO() }, Date.now());
  }, [state.tasks, state.goals, state.comments, user?.id, remindersVersion]);
  const overdueCount = reminderItems.length;
  // 目标、项目中心的角标是「进行中的数量」，不是提醒，也不能处理：默认不显示，可以在「新功能开关」里打开
  const sideCounts = isFeatureOn('sideCounts');
  const activeGoalsCount = useMemo(() => state.goals.filter(g => !isItemDeleted(g) && g.status === 'in_progress').length, [state.goals]);
  const activeProjectsCount = useMemo(() => state.projects.filter(p => !isItemDeleted(p) && p.status === 'in_progress').length, [state.projects]);
  const visibleMembers = isAdmin ? activeMembers : activeMembers.filter(m => m.id === currentUser?.id);
  // Memoize visibleMembers for React.memo props comparison
  const visibleMembersMemo = useMemo(() => visibleMembers, [isAdmin, activeMembers, currentUser?.id]);
  const toggleDensity = useCallback(() => {
    setDensity(prev => {
      const next = prev === 'comfortable' ? 'compact' : 'comfortable';
      try { localStorage.setItem('tbh-density', next); } catch {}
      return next;
    });
  }, []);

  // Real-time presence — show online collaborators
  const { onlineUsers, updateCursor } = useCollabPresence(user?.id || '', user?.name || '');

  // Update cursor to show which page the user is viewing
  useEffect(() => {
    updateCursor({ entity: currentPage, entityId: currentPage });
  }, [currentPage, updateCursor]);

  // Team switcher: compute user's teams
  const userTeams = useMemo(() => {
    if (!user) return [];
    const teamIds = state.teamMembers.filter(tm => tm.memberId === user.id).map(tm => tm.teamId);
    return state.teams.filter(t => teamIds.includes(t.id));
  }, [state.teams, state.teamMembers, user?.id]);
  const currentTeam = useMemo(() => state.teams.find(t => t.id === state.currentTeamId), [state.teams, state.currentTeamId]);
  const handleSwitchTeam = useCallback(async (teamId: string) => {
    dispatch({ type: 'SET_CURRENT_TEAM', payload: teamId });
    setShowTeamSelector(false);
    // Re-fetch data for the new team without full page reload
    try {
      const configStr = localStorage.getItem('tbh-supabase-config');
      if (configStr) {
        const config = JSON.parse(configStr);
        if (config.url && config.anonKey) {
          await connectSupabase(config.url, config.anonKey);
          return;
        }
      }
    } catch (e) {
      console.error('[Team Switch] re-fetch failed:', e);
    }
    // Fallback to reload if re-fetch fails or no config
    window.location.reload();
  }, [dispatch, connectSupabase]);

  // Track offline write count from localStorage (COL: offline indicator)
  useEffect(() => {
    if (connectionMode !== 'offline') { setOfflineWrites(0); return; }
    const check = () => { try { const c = parseInt(localStorage.getItem('tbh-offline-writes') || '0'); setOfflineWrites(c); } catch {} };
    check();
    const id = setInterval(check, 2000);
    return () => clearInterval(id);
  }, [connectionMode]);

  // Reminder checker: every 60s, check tasks with reminderDate <= today
  // P3#32 fix: use refs to avoid recreating interval on every notification change
  const tasksRef = useRef(state.tasks);
  tasksRef.current = state.tasks;
  const knowledgeRef = useRef(state.knowledge);
  knowledgeRef.current = state.knowledge;
  const notifsRef = useRef(state.notifications);
  notifsRef.current = state.notifications;
  useEffect(() => {
    const checkReminders = () => {
      const today = todayISO();
      const existingKeys = new Set(notifsRef.current.map(n => n.relatedId + ':' + n.type));
      for (const t of tasksRef.current) {
        // 已删除的任务不再生成提醒
        if (isItemDeleted(t)) continue;
        if (!t.reminderDate || t.status === 'done' || t.status === 'cancelled') continue;
        if (t.leaderId !== user?.id && !(t.supporterIds ?? []).includes(user?.id || '')) continue;
        if (t.reminderDate <= today) {
          const key = t.id + ':reminder';
          if (existingKeys.has(key)) continue;
          dispatch({ type: 'ADD_NOTIFICATION', payload: { id: 'nrem_' + t.id + '_' + t.reminderDate, type: 'reminder' as const, title: '任务提醒', message: `"${t.title}" 的提醒时间已到 (${t.reminderDate})`, relatedId: t.id, relatedType: 'task' as const, memberId: currentUser?.id || '', read: false, createdAt: new Date().toISOString() } });
          pushTaskEvent('reminder', { ...t, dueDate: t.dueDate || undefined }, memberLookup.getName);
        }
      }
    };
    checkReminders();
    const id = setInterval(checkReminders, 60000);
    return () => clearInterval(id);
  }, [dispatch, currentUser?.id]);

  // Auto-rule 2: Overdue + approaching deadline detection — P3#32 fix: use refs
  useEffect(() => {
    const checkDeadlines = () => {
      const today = todayISO();
      const threeDaysLater = toLocalDateISO(new Date(Date.now() + 3 * 86400000));
      const existingKeys = new Set(notifsRef.current.map(n => n.relatedId + ':' + n.type));
      for (const t of tasksRef.current) {
        // 已删除的任务不再生成提醒（逾期、即将到期都不生成）
        if (isItemDeleted(t)) continue;
        if (t.status === 'done' || t.status === 'cancelled') continue;
        if (!t.dueDate) continue;
        if (t.leaderId !== user?.id && !(t.supporterIds ?? []).includes(user?.id || '')) continue;
        // Overdue check
        if (t.dueDate < today) {
          const key = t.id + ':overdue';
          if (existingKeys.has(key)) continue;
          dispatch({ type: 'ADD_NOTIFICATION', payload: { id: 'novd_' + t.id + '_' + t.dueDate, type: 'overdue' as const, title: '任务已逾期', message: `"${t.title}" 已逾期 (截止 ${t.dueDate})`, relatedId: t.id, relatedType: 'task' as const, memberId: currentUser?.id || '', read: false, createdAt: new Date().toISOString() } });
          pushTaskEvent('overdue', { ...t, dueDate: t.dueDate || undefined }, memberLookup.getName);
          try { fireAutomationRules(state, t.id, 'task', t.title, 'due_arrive', { dueDate: t.dueDate }, t as any); } catch {}
          try { fireAutomationRules(state, t.id, 'task', t.title, 'overdue', { dueDate: t.dueDate, status: t.status }, t as any); } catch {}
        }
        // Approaching deadline check (1-3 days)
        else if (t.dueDate <= threeDaysLater) {
          const daysLeft = Math.ceil((new Date(t.dueDate).getTime() - new Date(today).getTime()) / 86400000);
          // 这条提醒在通知列表里的类型是 sync，按「事项编号:approaching」找不到已经生成的提醒。
          // 改为按通知编号判断：同一事项在同一截止日期只生成、推送一次（截止日期改了会再提醒一次）
          const notificationId = 'napr_' + t.id + '_' + t.dueDate;
          if (notifsRef.current.some(n => n.id === notificationId)) continue;
          dispatch({ type: 'ADD_NOTIFICATION', payload: { id: notificationId, type: 'sync' as const, title: '任务即将到期', message: `"${t.title}" 将于 ${t.dueDate} 到期（还有${daysLeft}天）`, relatedId: t.id, relatedType: 'task' as const, memberId: currentUser?.id || '', read: false, createdAt: new Date().toISOString() } });
          // Also send WeChat/browser push for approaching deadlines
          try { sendBrowserNotification('任务即将到期', { body: `"${t.title}" 将于${t.dueDate}到期（还有${daysLeft}天）`, tag: 'approaching-' + t.id }); } catch {}
          pushTaskEvent('reminder', { ...t, dueDate: t.dueDate || undefined }, memberLookup.getName);
        }
      }
      // Phase3-P2: Knowledge due-date reminders (approaching / due today / auto-archive)
      const sevenDaysLater = toLocalDateISO(new Date(Date.now() + 7 * 86400000));
      for (const k of knowledgeRef.current) {
        // 已删除的知识库条目同样不再生成提醒，也不会被自动归档
        if (isItemDeleted(k)) continue;
        if (!k.dueDate) continue;
        const dueDay = k.dueDate.slice(0, 10);
        if (k.status === 'archived' || k.status === 'draft') continue;
        const isMine = k.assigneeId === currentUser?.id || k.memberId === currentUser?.id;
        if (!isMine) continue;
        // Approaching (due in 1-3 days)
        if (dueDay > today && dueDay <= threeDaysLater) {
          const daysLeft = Math.ceil((new Date(dueDay + 'T00:00:00').getTime() - new Date(today + 'T00:00:00').getTime()) / 86400000);
          const key = k.id + ':kd-approaching';
          if (existingKeys.has(key)) continue;
          dispatch({ type: 'ADD_NOTIFICATION', payload: { id: 'kdap_' + k.id + '_' + dueDay, type: 'reminder' as const, title: '知识条目即将到期', message: `知识条目「${k.title}」将于 ${dueDay} 到期（还有${daysLeft}天）`, relatedId: k.id, relatedType: 'knowledge' as const, memberId: currentUser?.id || '', read: false, createdAt: new Date().toISOString() } });
        }
        // Due today
        else if (dueDay === today) {
          const key = k.id + ':kd-due-today';
          if (existingKeys.has(key)) continue;
          dispatch({ type: 'ADD_NOTIFICATION', payload: { id: 'nkdu_' + k.id + '_' + dueDay, type: 'reminder' as const, title: '知识条目今日到期', message: `知识条目「${k.title}」今天到期，请及时更新或归档`, relatedId: k.id, relatedType: 'knowledge' as const, memberId: currentUser?.id || '', read: false, createdAt: new Date().toISOString() } });
        }
        // Overdue by 7+ days → auto-archive
        else if (dueDay < today && dueDay < sevenDaysLater) {
          const overdueDays = Math.floor((new Date(today + 'T00:00:00').getTime() - new Date(dueDay + 'T00:00:00').getTime()) / 86400000);
          if (overdueDays >= 7) {
            const key = k.id + ':kd-auto-archive';
            if (existingKeys.has(key)) continue;
            // Auto-archive: set status to archived
            dispatch({ type: 'UPDATE_KNOWLEDGE', payload: { id: k.id, updates: { status: 'archived' as const } } });
            dispatch({ type: 'ADD_NOTIFICATION', payload: { id: 'nkar_' + k.id + '_' + dueDay, type: 'sync' as const, title: '知识条目已自动归档', message: `知识条目「${k.title}」已逾期 ${overdueDays} 天，已自动归档`, relatedId: k.id, relatedType: 'knowledge' as const, memberId: currentUser?.id || '', read: false, createdAt: new Date().toISOString() } });
          }
        }
      }
    };
    checkDeadlines();
    const id = setInterval(checkDeadlines, 60000);
    return () => clearInterval(id);
  }, [dispatch, currentUser?.id]);

  // Request browser notification permission on mount
  useEffect(() => {
    if (isNotificationSupported()) requestNotificationPermission();
    // Register WeChat bridge for automation engine
    setWeChatNotify((title, message) => {
      if (isWeChatEnabled()) sendWeChatMessage(`**${title}**\n${message}`).catch(() => {});
      // D7: Also fire browser push with deep link URL for notificationclick
      if (isNotificationSupported()) {
        const urlMatch = message.match(/(任务|目标|项目)[「""]([^""」]+)[」""]/);
        sendBrowserNotification(title, { body: message, tag: `auto-${Date.now()}`, data: { url: '/' } });
      }
    });
  }, []);

  // When new notifications arrive while page is hidden, show browser notification
  const prevNotificationCountRef = useRef(state.notifications.length);
  useEffect(() => {
    const prevCount = prevNotificationCountRef.current;
    const currCount = state.notifications.length;
    if (currCount > prevCount && document.visibilityState !== 'visible') {
      // P3#16 fix: find the newest unread notification (notifications are newest-first via unshift)
      const newest = state.notifications.find(n => !n.read) || state.notifications.filter(n => !n.read).at(-1);
      if (newest) {
        // D7: Build deep link URL for notification click
        const relatedPage = newest.relatedType === 'goal' ? 'goals' : newest.relatedType === 'project' ? 'projects' : newest.relatedType === 'task' ? 'tasks' : newest.relatedType === 'note' ? 'knowledge' : null;
        const deepUrl = relatedPage && newest.relatedId ? `/${newest.relatedType}/${newest.relatedId}` : '/';
        sendBrowserNotification(newest.title, { body: newest.message, tag: newest.id, data: { url: deepUrl } });
      }
    }
    prevNotificationCountRef.current = currCount;
  }, [state.notifications]);

  const closeAllDropdowns = useCallback(() => { setShowNotifications(false); setShowUserMenu(false); setShowMemberFilter(false); setShowTeamSelector(false); }, []);

  // Sidebar mode cycling: wide → narrow → hidden → wide
  const cycleSidebarMode = useCallback(() => {
    setSidebarMode(prev => {
      const next = prev === 'wide' ? 'narrow' : prev === 'narrow' ? 'hidden' : 'wide';
      try { localStorage.setItem('tbh-sidebar-mode', next); } catch {}
      return next;
    });
  }, []);

  const sidebarWidthClass = sidebarMode === 'wide' ? 'w-64' : sidebarMode === 'narrow' ? 'w-16' : 'w-0';
  const sidebarCollapsed = sidebarMode === 'hidden';
  const sidebarNarrow = sidebarMode === 'narrow';

  // Touch swipe gestures for mobile sidebar
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = useCallback((e: React.TouchEvent) => {
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, []);
  const onTouchEnd = useCallback((e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    // Only handle horizontal swipes (>50px, >2x vertical)
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 2) {
      if (dx > 0 && !sidebarOpen) {
        // Swipe right → open sidebar
        setSidebarOpen(true);
      } else if (dx < 0 && sidebarOpen) {
        // Swipe left → close sidebar
        setSidebarOpen(false);
      }
    }
    touchStartRef.current = null;
  }, [sidebarOpen]);

  // Mobile long-press context menu handler on main content area
  const handleMainTouchStart = useCallback((e: React.TouchEvent) => {
    if (window.innerWidth >= 768) return; // desktop: no long-press — use matchMedia for responsive
    const touch = e.touches[0];
    // Find the closest card/row element with a data-item-id
    const target = (touch.target as HTMLElement).closest('[data-item-id]');
    if (!target) return;
    const itemId = (target as HTMLElement).dataset.itemId || '';
    const itemType = (target as HTMLElement).dataset.itemType || 'task';
    longPressStartRef.current = { x: touch.clientX, y: touch.clientY };
    longPressTimerRef.current = setTimeout(() => {
      setContextMenu({ x: touch.clientX, y: touch.clientY, targetId: itemId, targetType: itemType });
      // Haptic feedback if available
      if (navigator.vibrate) navigator.vibrate(30);
    }, 500);
  }, []);
  const handleMainTouchEnd = useCallback(() => {
    if (longPressTimerRef.current) { clearTimeout(longPressTimerRef.current); longPressTimerRef.current = null; }
    longPressStartRef.current = null;
  }, []);
  const handleMainTouchMove = useCallback((e: React.TouchEvent) => {
    if (longPressTimerRef.current && longPressStartRef.current) {
      const touch = e.changedTouches[0];
      const dx = Math.abs(touch.clientX - longPressStartRef.current.x);
      const dy = Math.abs(touch.clientY - longPressStartRef.current.y);
      // Only cancel long-press if finger moved >10px — prevents jittery cancellation
      if (dx > 10 || dy > 10) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    }
  }, []);
  const contextMenuItems: ContextMenuItem[] = useMemo(() => {
    if (!contextMenu) return [];
    return [
      { label: '打开详情', action: 'open', icon: <Eye size={14} /> },
      { label: '编辑', action: 'edit', icon: <Edit2 size={14} /> },
      { label: '切换完成', action: 'toggle', icon: <Check size={14} /> },
      { label: '删除', action: 'delete', icon: <Trash2 size={14} /> },
    ];
  }, [contextMenu]);
  const handleContextAction = useCallback((action: string) => {
    if (!contextMenu) return;
    const { targetId, targetType } = contextMenu;
    if (action === 'open' || action === 'edit') { window.dispatchEvent(new CustomEvent('tbh-open-detail', { detail: { itemId: targetId, itemType: targetType } })); }
    else if (action === 'toggle') { if (targetId) window.dispatchEvent(new CustomEvent('tbh-complete-selected', { detail: { itemId: targetId, itemType: targetType } })); }
    else if (action === 'delete') { if (targetId) window.dispatchEvent(new CustomEvent('tbh-delete-selected', { detail: { itemId: targetId, itemType: targetType } })); }
    setContextMenu(null);
  }, [contextMenu]);

  // Global keyboard shortcuts (30+ bindings)
  const searchInputRef = useRef<HTMLInputElement>(null);
  const keyBufferRef = useRef('');
  const keyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement)?.isContentEditable;

      // --- Always-active shortcuts (even in inputs) ---
      if (isInput) {
        if (e.key === 'Escape') { (e.target as HTMLElement).blur(); closeAllDropdowns(); }
        return;
      }

      // --- Modifier shortcuts (Cmd/Ctrl) ---
      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.shiftKey && e.key === 'z') { e.preventDefault(); dispatch({ type: 'UNDO' }); return; }
      if (mod && (e.key === 'y' || (e.shiftKey && e.key === 'Z'))) { e.preventDefault(); dispatch({ type: 'REDO' }); return; }
      if (mod && e.key === 'k') { e.preventDefault(); setCommandPaletteOpen(true); return; }
      if (mod && !e.shiftKey && e.key === 'n') { e.preventDefault(); setQuickCreateType('task'); setQuickCreateOpen(true); return; }
      if (mod && e.shiftKey && e.key === 'N') { e.preventDefault(); setQuickCreateType('goal'); setQuickCreateOpen(true); return; }
      if (mod && e.shiftKey && e.key === 'P') { e.preventDefault(); setQuickCreateType('project'); setQuickCreateOpen(true); return; }
      if (mod && e.key === 'g') { e.preventDefault(); window.dispatchEvent(new CustomEvent('tbh-open-gantt')); return; }
      if (mod && e.key === 'f') { e.preventDefault(); window.dispatchEvent(new CustomEvent('tbh-focus-filter')); return; }
      if (mod && e.key === 's') { e.preventDefault(); window.dispatchEvent(new CustomEvent('tbh-save-current')); return; }
      if (mod && e.key === ',') { e.preventDefault(); onPageChange('admin'); return; } // Settings

      // --- g-prefix (Vim-style navigation) — P3#13 fix: check BEFORE single-key shortcuts to avoid conflicts ---
      if (keyBufferRef.current === 'g') {
        keyBufferRef.current = '';
        if (keyTimerRef.current) { clearTimeout(keyTimerRef.current); keyTimerRef.current = null; }
        const gNav: Record<string, Page> = { d: 'dashboard', o: 'goals', p: 'projects', t: 'tasks', i: 'insight', a: 'admin', k: 'knowledge' };
        if (gNav[e.key]) { onPageChange(gNav[e.key]); return; }
        // gg: scroll to top
        if (e.key === 'g') { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
        // Not a recognized g-prefix combo — fall through to single-key handling
      }

      // --- Single key shortcuts ---
      // 按着 Ctrl、Cmd 或 Alt 时不算单键：这些组合是浏览器和系统的快捷键（例如复制是 Ctrl/Cmd+C），不能被占用
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Escape: close dropdowns / command palette
      if (e.key === 'Escape') { closeAllDropdowns(); setCommandPaletteOpen(false); return; }

      // / : focus search
      if (e.key === '/') { e.preventDefault(); searchInputRef.current?.focus(); return; }

      // ? : show keyboard help (via command palette with shortcut filter)
      if (e.key === '?') { e.preventDefault(); setCommandPaletteOpen(true); return; }

      // [ / ] : sidebar toggle
      if (e.key === '[') { e.preventDefault(); cycleSidebarMode(); return; }
      if (e.key === ']') { e.preventDefault(); cycleSidebarMode(); return; }

      // 1-7: quick navigation
      const navMap: Record<string, Page> = { '1': 'dashboard', '2': 'goals', '3': 'projects', '4': 'tasks', '5': 'insight', '6': 'knowledge', '7': 'admin' };
      if (navMap[e.key]) { onPageChange(navMap[e.key]); return; }

      // c: quick create (task by default)
      if (e.key === 'c') { e.preventDefault(); setQuickCreateType('task'); setQuickCreateOpen(true); return; }

      // e: edit selected item
      if (e.key === 'e') { e.preventDefault(); window.dispatchEvent(new CustomEvent('tbh-edit-selected')); return; }

      // d: delete selected item
      if (e.key === 'd') { e.preventDefault(); window.dispatchEvent(new CustomEvent('tbh-delete-selected')); return; }

      // x: toggle complete for selected task
      if (e.key === 'x') { e.preventDefault(); window.dispatchEvent(new CustomEvent('tbh-complete-selected')); return; }

      // j/k: navigate up/down in list
      if (e.key === 'j') { e.preventDefault(); window.dispatchEvent(new CustomEvent('tbh-nav-down')); return; }
      if (e.key === 'k') { e.preventDefault(); window.dispatchEvent(new CustomEvent('tbh-nav-up')); return; }

      // Enter: open selected item
      if (e.key === 'Enter') { e.preventDefault(); window.dispatchEvent(new CustomEvent('tbh-open-selected')); return; }

      // f: focus filter
      if (e.key === 'f') { e.preventDefault(); window.dispatchEvent(new CustomEvent('tbh-focus-filter')); return; }

      // t/v/l: switch view modes (table/board/list)
      if (e.key === 't') { e.preventDefault(); window.dispatchEvent(new CustomEvent('tbh-switch-view', { detail: 'table' })); return; }
      if (e.key === 'v') { e.preventDefault(); window.dispatchEvent(new CustomEvent('tbh-switch-view', { detail: 'board' })); return; }
      if (e.key === 'l') { e.preventDefault(); window.dispatchEvent(new CustomEvent('tbh-switch-view', { detail: 'list' })); return; }

      // b: toggle batch mode
      if (e.key === 'b') { e.preventDefault(); window.dispatchEvent(new CustomEvent('tbh-toggle-batch')); return; }

      // --- g-prefix start (store 'g' and wait for next key) ---
      if (e.key === 'g') {
        keyBufferRef.current = 'g';
        if (keyTimerRef.current) clearTimeout(keyTimerRef.current);
        keyTimerRef.current = setTimeout(() => { keyBufferRef.current = ''; }, 500);
        return;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onPageChange, closeAllDropdowns, dispatch, cycleSidebarMode]);

  const handlePageClick = useCallback((page: Page) => {
    onPageChange(page);
    setSidebarOpen(false);
    recordAction();
  }, [onPageChange]);

  // 右上角悬浮的「新建」：打开现有的快速新建窗口，并预设对应的类型
  const handleFloatingCreate = useCallback((kind: FloatingCreateKind) => {
    setQuickCreateType(kind);
    setQuickCreateOpen(true);
  }, []);
  // 「全部已读」：通知全部标为已读；当时的逾期提醒也记为已读（一段时间内不再计数，规则见 lib/sidebarReminders）
  const handleMarkAllRead = useCallback(() => {
    dispatch({ type: 'MARK_ALL_NOTIFICATIONS_READ' });
    if (reminderItems.length > 0) {
      acknowledgeReminders(reminderItems.map(item => item.taskId).filter((id): id is string => !!id), Date.now());
      setRemindersVersion(value => value + 1);
    }
  }, [dispatch, reminderItems]);
  const handleSnoozeReminder = useCallback((item: InboxItem, key: string) => { snoozeItem(item, key); setRemindersVersion(value => value + 1); }, []);
  const handleDismissReminder = useCallback((item: InboxItem) => { dismissItem(item); setRemindersVersion(value => value + 1); }, []);
  const handleMarkRead = useCallback((id: string) => dispatch({ type: 'MARK_NOTIFICATION_READ', payload: id }), [dispatch]);
  const handleNotificationNavigate = useCallback((page: Page, itemId: string, itemType: string) => {
    onPageChange(page);
    setShowNotifications(false);
    setTimeout(() => { window.dispatchEvent(new CustomEvent('tbh-open-detail', { detail: { itemId, itemType } })); }, 600);
  }, [onPageChange]);
  const handleSwitchUser = useCallback((id: string) => {
    // 登录自主：对方在这台设备上设过密码时，不能直接切换到对方（否则密码就被绕过了）；
    // 需要查看对方的情况，请使用头部的「成员」入口。管理员查看成员的界面不留记录。
    if (isFeatureOn('login') && hasDevicePassword(id)) { setShowUserMenu(false); notify('这位成员在本机设置了密码，请由本人登录；查看他的情况请使用「成员」入口'); return; }
    dispatch({ type: 'SET_CURRENT_USER', payload: id }); setShowUserMenu(false);
  }, [dispatch]);
  const handleLogout = useCallback(() => {
    // 通行凭证：作废并清除本机的凭证（作废失败也没有关系），并让之后的请求不再带上它
    try { discardTicket(); } catch {}
    try { refreshSupabaseHeaders(); } catch {}
    try { clearLoginState(); } catch {}
    dispatch({ type: 'SET_CURRENT_USER', payload: null });
    setShowUserMenu(false);
    // Clear Sentry user context on logout
    import('@/lib/sentry').then(m => m.clearSentryUser()).catch(() => {});
  }, [dispatch]);
  const handleGlobalSearch = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const q = (e.target as HTMLInputElement).value.trim();
    if (!q) return;
    const matched = state.members.filter(m => m.status === 'active' && (m.name === q || m.nickname === q));
    onPageChange('tasks');
    if (matched.length > 0) {
      setTimeout(() => window.dispatchEvent(new CustomEvent('tbh-nav-filter', { detail: { page: 'tasks', persons: matched.map(m => m.id) } })), 100);
    } else {
      setTimeout(() => { const el = document.querySelector<HTMLInputElement>('input[data-search-input]'); if (el) { el.value = q; el.focus(); el.dispatchEvent(new Event('input', { bubbles: true })); } }, 600);
    }
  }, [state.members, onPageChange]);

  // Memoize notification slice to prevent re-render when other state changes
  const notificationsMemo = useMemo(() => state.notifications.filter(n => !isLegacyViewNotice(n.id)), [state.notifications]);

  // 优化布局：整个界面（侧栏和页面内容）由 DemoShell 按已确认的演示渲染，不再渲染下面的侧栏、顶栏和手机端外壳。
  // 这个分支放在全部钩子之后：上面的提醒检查、在线状态、快捷键照常运行。
  // 这里用 getNavLayout() 读取而不是直接比较 navLayout，否则类型会被收窄，影响下面原有代码里的布局判断。
  if (getNavLayout() === 'optimized') {
    return (
      <>
        <DemoShell currentPage={currentPage} onPageChange={page => onPageChange(page as Page)} onlineUsers={onlineUsers}>{children}</DemoShell>
        {/* 平时不可见的全局浮层：与现有布局共用同一份状态和快捷键，放在演示外壳之外（不受演示样式影响） */}
        <OperationToast />
        <CommandPalette
          open={commandPaletteOpen}
          onClose={() => setCommandPaletteOpen(false)}
          onPageChange={onPageChange as (page: string) => void}
          onNavigateItem={(id, type) => { window.dispatchEvent(new CustomEvent('tbh-nav-item', { detail: { id, type } })); }}
          onCreateItem={(type) => {
            if (type === 'task') { onPageChange('tasks'); setTimeout(() => window.dispatchEvent(new CustomEvent('tbh-create-item', { detail: { type: 'task' } })), 200); }
            else if (type === 'project') { onPageChange('projects'); setTimeout(() => window.dispatchEvent(new CustomEvent('tbh-create-item', { detail: { type: 'project' } })), 200); }
            else if (type === 'note') { setQuickCreateType('note'); setQuickCreateOpen(true); }
            else { onPageChange('goals'); setTimeout(() => window.dispatchEvent(new CustomEvent('tbh-create-item', { detail: { type: 'goal' } })), 200); }
          }}
        />
        <QuickCreateModal open={quickCreateOpen} onClose={() => setQuickCreateOpen(false)} initialType={quickCreateType} />
        <PWAInstallPrompt />
      </>
    );
  }

  return (
    <div className="flex h-dvh h-screen overflow-hidden" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {sidebarOpen && <div className="sidebar-overlay md:hidden" onClick={() => setSidebarOpen(false)} />}

      <aside className={[
        'fixed inset-y-0 left-0 z-50 bg-sidebar text-sidebar-foreground transform transition-all duration-200 ease-in-out flex flex-col',
        // 移动端: sidebarOpen 控制 overlay 显示/隐藏
        sidebarOpen ? 'translate-x-0 w-64' : '-translate-x-full',
        // 桌面端: sidebarMode 控制宽度，始终可见（hidden 除外）
        'md:relative md:translate-x-0',
        sidebarMode === 'wide' ? 'md:w-64' : sidebarMode === 'narrow' ? 'md:w-16' : 'md:w-0 md:overflow-hidden md:border-none',
        sidebarMode === 'hidden' ? '' : 'border-r border-white/10',
      ].join(' ')}>
        <div className="flex items-center gap-3 px-5 py-5 border-b border-white/10">
          <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center font-bold text-sm flex-shrink-0">TB</div>
          {!sidebarNarrow && !sidebarCollapsed && (
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-sm">团队业务中台</div>
              <div className="text-xs text-sidebar-foreground/50">Team Business Hub</div>
            </div>
          )}
          <button className="ml-auto p-1 rounded hover:bg-sidebar-accent transition-colors" onClick={cycleSidebarMode} title={sidebarMode === 'wide' ? '收窄侧边栏' : sidebarMode === 'narrow' ? '隐藏侧边栏' : '展开侧边栏'}>
            {sidebarMode === 'wide' ? <PanelLeftClose size={16} /> : sidebarMode === 'narrow' ? <ChevronsLeft size={16} /> : <ChevronsRight size={16} />}
          </button>
          <button className="md:hidden" onClick={() => setSidebarOpen(false)}><X size={18} /></button>
        </div>

        <nav aria-label="侧边栏" className="flex-1 py-4 px-3 space-y-1 overflow-y-auto">
          {sidebarItems.filter(item => {
            if (!inMainNav(item.page, navLayout)) return false;
            // 个人聚焦：「管理中心」只对管理员开放（开关关闭时所有人都能看到）
            if (!canOpenPage(user, item.page)) return false;
            const featureMap: Record<string, string> = { dashboard: 'dashboard', goals: 'goals_basic', projects: 'projects', tasks: 'tasks', knowledge: 'knowledge', insight: 'insight', admin: 'dashboard' };
            return isFeatureVisible(featureMap[item.page] || item.page);
          }).map((item, idx) => (
            <button key={item.page} onClick={() => handlePageClick(item.page)}
              title={sidebarNarrow ? item.label : undefined}
              aria-current={currentPage === item.page ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors duration-150 text-left relative ${currentPage === item.page ? 'bg-sidebar-accent text-white' : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-white'} ${sidebarNarrow ? 'justify-center px-0' : ''}`}>
              {item.icon}
              {!sidebarNarrow && !sidebarCollapsed && navLabel(item.page, navLayout, item.label)}
              {!sidebarNarrow && !sidebarCollapsed && item.page === 'goals' && sideCounts && activeGoalsCount > 0 && (
                <span className="ml-auto bg-blue-500 text-white text-[10px] px-1.5 py-0.5 rounded-full min-w-[18px] text-center">{activeGoalsCount}</span>
              )}
              {!sidebarNarrow && !sidebarCollapsed && item.page === 'dashboard' && unreadCount > 0 && (
                <span className="ml-auto bg-primary text-white text-[10px] px-1.5 py-0.5 rounded-full min-w-[18px] text-center">{unreadCount}</span>
              )}
              {!sidebarNarrow && !sidebarCollapsed && item.page === 'tasks' && overdueCount > 0 && (
                <span className="ml-auto bg-destructive text-white text-[10px] px-1.5 py-0.5 rounded-full min-w-[18px] text-center">{overdueCount}</span>
              )}
              {!sidebarNarrow && !sidebarCollapsed && item.page === 'projects' && sideCounts && activeProjectsCount > 0 && (
                <span className="ml-auto bg-emerald-500 text-white text-[10px] px-1.5 py-0.5 rounded-full min-w-[18px] text-center">{activeProjectsCount}</span>
              )}
              {sidebarNarrow && item.page === 'dashboard' && unreadCount > 0 && (
                <span className="absolute top-1 right-1 w-2 h-2 bg-primary rounded-full" />
              )}
              {sidebarNarrow && item.page === 'goals' && sideCounts && activeGoalsCount > 0 && (
                <span className="absolute top-1 right-1 w-2 h-2 bg-blue-500 rounded-full" />
              )}
            </button>
          ))}
        {(() => { const showBiz = assistantFeatures.master && assistantFeatures.on.biz && canOpenPage(user, 'biz'), showAgents = assistantFeatures.master && assistantFeatures.on.agents && canOpenPage(user, 'agents'); if (!showBiz && !showAgents) return null; return (
            <>
              <div className="pt-3 mt-2 border-t border-sidebar-border/40 text-[10px] text-sidebar-foreground/50 px-2" style={{ color: '#c2410c' }}>新增模块</div>
              {showBiz && <button onClick={() => handlePageClick('biz')} className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs transition-colors ${currentPage === 'biz' ? 'bg-sidebar-accent text-sidebar-primary font-medium' : 'text-sidebar-foreground/80 hover:bg-sidebar-accent'}`} data-testid="nav-biz"><BarChart3 size={16} />整体业务</button>}
              {showAgents && <button onClick={() => handlePageClick('agents')} className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs transition-colors ${currentPage === 'agents' ? 'bg-sidebar-accent text-sidebar-primary font-medium' : 'text-sidebar-foreground/80 hover:bg-sidebar-accent'}`} data-testid="nav-agents"><Bot size={16} />Agent 协作</button>}
            </>
          ); })()}
          </nav>
        {(() => { if (sidebarNarrow || sidebarCollapsed) return null; return (
          <div className="px-3 py-2 border-t border-sidebar-border/40 space-y-1">
            {/* 布局切换：放在侧边栏底部、「帮助与更新说明」上方，两个选项并排，当前布局高亮。
                收窄或隐藏侧栏时整个区域不显示。总开关关闭时（构建时设置 VITE_NAV_V2=0）不显示切换 */}
            {NAV_V2_ENABLED && <LayoutSwitch layout={navLayout} onToggle={toggleLayout} />}
            {navLayout === 'optimized' && canOpenPage(user, 'admin') && (
              <button onClick={() => handlePageClick('admin')} className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-sidebar-foreground/80 hover:bg-sidebar-accent rounded transition-colors" data-testid="nav-settings" title="设置与管理中心">
                <Settings size={14} /><span>设置</span>
              </button>
            )}
            {helpOn && (
              <button onClick={() => handlePageClick('help')} className={`w-full flex items-center gap-2 px-3 py-1.5 text-xs rounded transition-colors ${currentPage === 'help' ? 'bg-sidebar-accent text-sidebar-primary font-medium' : 'text-sidebar-foreground/80 hover:bg-sidebar-accent'}`} data-testid="nav-help" aria-current={currentPage === 'help' ? 'page' : undefined}>
                <CircleHelp size={14} /><span>帮助与更新说明</span>
              </button>
            )}
          </div>
        ); })()}

        <div className={`px-3 py-3 border-t border-white/10 space-y-1 ${sidebarNarrow ? 'flex flex-col items-center' : ''}`}>
          {!sidebarNarrow && !sidebarCollapsed ? (
            <>
              {/* 网络连接状态。离线横幅被关闭后，这一行变为可以点击：点一下重新显示横幅 */}
              {offlineBannerDismissed ? (
                <button type="button" onClick={resetOfflineBanner} title="重新显示网络提示" data-testid="offline-status-reopen"
                  className="w-full flex items-center gap-2 px-3 py-1.5 rounded hover:bg-sidebar-accent text-left transition-colors">
                  <ConnectionIcon mode={connectionMode} />
                  <span className={`text-xs ${connectionLabelClass(connectionMode)}`}>{connectionLabel(connectionMode, offlineWrites)}</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 px-3 py-1.5" data-testid="connection-status">
                  <ConnectionIcon mode={connectionMode} />
                  <span className={`text-xs ${connectionLabelClass(connectionMode)}`}>{connectionLabel(connectionMode, offlineWrites)}</span>
                </div>
              )}
              {(() => {
                const level = computeUserLevel();
                const desc = getLevelDescription(level);
                return (
                  <button className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-sidebar-foreground/50 hover:text-sidebar-foreground/80 transition-colors cursor-pointer rounded hover:bg-sidebar-accent" onClick={() => {
                    const next: Record<string, any> = { beginner: 'intermediate', intermediate: 'advanced', advanced: 'beginner' };
                    setUserLevel(next[level]);
                    window.location.reload();
                  }} title={`点击切换体验等级（当前: ${desc.title}）`}>
                    <span className="text-[10px]">{level === 'beginner' ? '🌱' : level === 'intermediate' ? '🌿' : '🌳'}</span>
                    <span>{desc.title}</span>
                    <span className="ml-auto text-[10px]">切换</span>
                  </button>
                );
              })()}
            </>
          ) : (
            <>
              {helpOn && (
                <button className="p-2.5 rounded hover:bg-sidebar-accent transition-colors" onClick={() => handlePageClick('help')} title="帮助与更新说明" aria-label="帮助与更新说明" data-testid="nav-help">
                  <CircleHelp size={16} className="text-sidebar-foreground/50" />
                </button>
              )}
              <button className="p-2 rounded hover:bg-sidebar-accent transition-colors" onClick={cycleSidebarMode} title="展开侧边栏">
                <ChevronsRight size={16} className="text-sidebar-foreground/50" />
              </button>
            </>
          )}
        </div>

        <div className="px-3 py-3 border-t border-white/10">
          <div className={`flex items-center gap-3 ${sidebarNarrow ? 'justify-center px-0' : 'px-3'} py-2`}>
            <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-xs font-bold flex-shrink-0">{user?.avatar || '?'}</div>
            {!sidebarNarrow && !sidebarCollapsed && (
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium truncate">{user?.name}</div>
                <div className="text-xs text-sidebar-foreground/50 truncate">{user?.department}</div>
                {user?.role && <div className="text-xs text-sidebar-foreground/40 truncate">{getRoleLabel(user.role)}</div>}
              </div>
            )}
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden pb-14 md:pb-0">
        <header className={`h-14 bg-background border-b border-border flex items-center pl-4 pr-4 gap-4 flex-shrink-0 safe-area-top ${floatingCreateOn ? 'md:pr-[76px]' : ''}`}>
          <button className="md:hidden p-1.5 -ml-1.5 rounded-md hover:bg-muted" aria-label="切换侧边栏" onClick={() => setSidebarOpen(true)}>
            <Menu size={20} />
          </button>
          {sidebarMode === 'hidden' && (
            <button className="hidden md:flex p-1.5 -ml-1.5 rounded-md hover:bg-muted" onClick={cycleSidebarMode} title="展开侧边栏">
              <PanelLeft size={20} />
            </button>
          )}
          <h1 className="text-base font-semibold truncate max-w-[30vw] sm:max-w-none">
            {(currentPage as string) === 'settings' ? '系统设置' : currentPage === 'partner' ? (navLayout === 'optimized' ? '伙伴' : '') : navLabel(currentPage as string, navLayout, navItems.find(n => n.page === currentPage)?.label || '')}
          </h1>

          {userTeams.length > 1 && (
            <div className="relative">
              <button onClick={() => { setShowTeamSelector(!showTeamSelector); setShowMemberFilter(false); setShowUserMenu(false); setShowNotifications(false); }} className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium border border-border text-muted-foreground hover:bg-muted transition-colors">
                <Building2 size={14} />
                <span className="hidden sm:inline max-w-[100px] truncate">{currentTeam?.name || '选择团队'}</span>
                <ChevronDown size={12} />
              </button>
              {showTeamSelector && (
                <div className="absolute left-0 top-full mt-1 w-48 bg-card rounded-lg shadow-lg border border-border z-50 animate-slide-up">
                  <div className="px-3 py-2 border-b border-border text-xs font-semibold text-muted-foreground">切换团队</div>
                  {userTeams.map(t => (
                    <button key={t.id} onClick={() => handleSwitchTeam(t.id)} className={`w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted text-left transition-colors ${t.id === state.currentTeamId ? 'bg-primary/5 text-primary font-medium' : ''}`}>
                      <div className="w-6 h-6 rounded bg-primary/10 flex items-center justify-center text-xs font-bold text-primary">{(t.name || '?').slice(0, 2)}</div>
                      <span className="truncate">{t.name}</span>
                      {t.id === state.currentTeamId && <span className="ml-auto text-[10px] text-primary">当前</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 个人聚焦：只使用个人界面的人（员工和经理）没有「团队整体 / 我的」切换，始终是「我的」；管理员不变 */}
          {assistantFeatures.master && assistantFeatures.on.layers ? <DataRangeSwitch /> : (canUseTeamFeatures(user) ? (
          <div className="relative">
            <button onClick={() => { setShowMemberFilter(!showMemberFilter); setShowUserMenu(false); setShowNotifications(false); }} className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium border transition-colors ${!isTeamView ? 'border-primary bg-primary/5 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}>{isTeamView ? <><Eye size={14} /> <span className="hidden sm:inline">团队视图</span></> : <><Users2 size={14} /> <span className="hidden sm:inline">{viewingMember?.name || '个人'}</span></>}<ChevronDown size={12} className="text-muted-foreground" /></button>
            {showMemberFilter && (
              <MemberFilterDropdown isTeamView={isTeamView} viewingMemberId={viewingMemberId} viewingMember={viewingMember} visibleMembers={visibleMembersMemo} setViewingMember={setViewingMember} onClose={closeAllDropdowns} />
            )}
          </div>
          ) : <PersonalScopePill />)}

          <div className="flex-1" />
          {/* 移动端搜索/AI 入口 — 与桌面端同名功能对齐（CommandPalette） */}
          <button
            data-se27-el="ai"
            className="flex md:hidden items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium border border-purple-200 text-purple-700 hover:bg-purple-50 dark:border-purple-500/30 dark:text-purple-300 transition-colors"
            aria-label="搜索与AI助手"
            onClick={() => setCommandPaletteOpen(true)}
          >
            <Sparkles size={14} />
            <span>AI</span>
          </button>
          <div data-se27-el="search" className="hidden md:flex items-center gap-2 bg-muted rounded-lg px-3 py-1.5 text-sm w-64">
            <Search size={16} /><input ref={searchInputRef} type="text" placeholder="搜索... (⌘K)" className="bg-transparent border-none outline-none flex-1 text-sm text-foreground placeholder:text-muted-foreground" onKeyDown={handleGlobalSearch} />
          </div>
          {/* AI Quick Access — opens CommandPalette focused on AI commands */}
          <button data-se27-el="ai" className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-purple-200 text-purple-700 hover:bg-purple-50 transition-colors" aria-label="AI助手" onClick={() => setCommandPaletteOpen(true)} title="AI 助手 (⌘K)">
            <Sparkles size={14} />
            <span>AI</span>
          </button>
          {/* Density toggle: comfortable ↔ compact */}
          <button className="hidden md:flex p-1.5 rounded-md hover:bg-muted transition-colors" aria-label="切换密度模式" onClick={toggleDensity} title={density === 'comfortable' ? '切换紧凑模式' : '切换舒适模式'}>
            {density === 'comfortable' ? <Maximize2 size={16} className="text-muted-foreground" /> : <Minus size={16} className="text-primary" />}
          </button>
          {/* 主题菜单：浅色、深色、跟随系统、施耐德风格主题，点开后选择（只在电脑宽度下显示，与原来的位置相同） */}
          <ThemeMenu className="hidden md:flex" />
          {/* Online collaborators indicator with page-awareness */}
          {onlineUsers.length > 1 && (
            <div className="hidden md:flex items-center gap-1" title={`${onlineUsers.length} 人在线协作`}>
              <div className="flex -space-x-1.5">
                {onlineUsers.slice(0, 4).map(u => {
                  const isViewingSamePage = u.cursor?.entity === currentPage;
                  return (
                    <div key={u.id} className={`w-6 h-6 rounded-full border-2 ${isViewingSamePage ? 'border-primary' : 'border-card'} flex items-center justify-center text-[9px] font-bold text-white transition-all ${isViewingSamePage ? 'ring-1 ring-primary/40' : ''}`} style={{ backgroundColor: u.color }} title={`${u.name}${isViewingSamePage ? ' (正在查看此页面)' : ''}`}>
                      {(u.name || '?')[0]}
                    </div>
                  );
                })}
              </div>
              {onlineUsers.length > 4 && (
                <div className="w-6 h-6 rounded-full border-2 border-card bg-muted flex items-center justify-center text-[9px] text-muted-foreground">+{onlineUsers.length - 4}</div>
              )}
              <span className="text-[10px] text-muted-foreground ml-0.5">在线</span>
            </div>
          )}
           <CollabPresenceBar userId={user?.id || ''} userName={user?.name || ''} currentPage={currentPage} />
           <div className="relative">
            <button className="relative p-2 rounded-lg hover:bg-muted transition-colors" aria-label="通知"
                onClick={() => { setShowNotifications(!showNotifications); setShowUserMenu(false); setShowMemberFilter(false); }}>
                <Bell size={18} />
              {unreadCount > 0 && <span className="absolute top-1 right-1 w-2 h-2 bg-destructive rounded-full" />}
            </button>
            {showNotifications && (
              <NotificationDropdown notifications={notificationsMemo} unreadCount={unreadCount} reminders={reminderItems} onMarkAllRead={handleMarkAllRead} onMarkRead={handleMarkRead} onNavigate={handleNotificationNavigate} onSnoozeReminder={handleSnoozeReminder} onDismissReminder={handleDismissReminder} />
            )}
          </div>
          <div className="relative">
            {assistantFeatures.master && assistantFeatures.on.grow && <button className="p-1.5 rounded-lg hover:bg-muted transition-colors text-xs font-medium" style={{ color: '#1e40af' }} aria-label="我的成长" title="我的成长" onClick={() => setShowGrowth(true)} data-testid="growth-button">🌱 成长</button>}
            <button className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-muted transition-colors" aria-label="用户菜单"
              onClick={() => { setShowUserMenu(!showUserMenu); setShowNotifications(false); setShowMemberFilter(false); }}>
              <div className="w-7 h-7 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-xs font-bold">{user?.avatar || '?'}</div>
              <ChevronDown size={14} className="hidden sm:block text-muted-foreground" />
            </button>
            {showUserMenu && (
              <UserMenuDropdown user={user} visibleMembers={visibleMembersMemo} onSwitchUser={handleSwitchUser} onLogout={handleLogout} />
            )}
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className={`flex-1 overflow-y-auto bg-muted/30 ${density === 'compact' ? 'text-sm' : ''} focus:outline-none`} onTouchStart={handleMainTouchStart} onTouchEnd={handleMainTouchEnd} onTouchMove={handleMainTouchMove}><DensityContext.Provider value={density}><div className="min-h-full pb-8 md:pb-0"><PageTransition keyProp={currentPage}>{children}</PageTransition></div></DensityContext.Provider></main>
      </div>

      {/* Mobile bottom navigation — 对标竞品共识：高频 Tab + FAB + 更多抽屉
          覆盖桌面端全部入口：对话/目标/任务/知识库直达，项目/报告/管理/隐私与主题密度入口在"更多" */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-background border-t border-border flex items-center justify-around h-14 px-1" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
        {(() => {
          const quickTabs: Page[] = ['dashboard', 'goals', 'tasks', 'knowledge'];
          const moreActive = ['projects', 'insight', 'admin', 'privacy'].includes(currentPage);
          return (
            <>
              {quickTabs.map(page => {
                const item = navItems.find(n => n.page === page);
                if (!item) return null;
                return (
                  <button key={item.page} onClick={() => handlePageClick(item.page)}
                    className={`flex flex-col items-center justify-center flex-1 h-full transition-colors ${currentPage === item.page ? 'text-primary' : 'text-muted-foreground'}`}>
                    <div className="relative">
                      {item.icon}
                      {item.page === 'dashboard' && unreadCount > 0 && (
                        <span className="absolute -top-1 -right-2 min-w-[14px] h-[14px] flex items-center justify-center text-[9px] font-bold text-white bg-destructive rounded-full px-0.5">
                          {unreadCount > 9 ? '9+' : unreadCount}
                        </span>
                      )}
                      {item.page === 'tasks' && overdueCount > 0 && (
                        <span className="absolute -top-1 -right-2 min-w-[14px] h-[14px] flex items-center justify-center text-[9px] font-bold text-white bg-destructive rounded-full px-0.5">
                          {overdueCount > 9 ? '9+' : overdueCount}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] mt-0.5">{item.label.slice(0, 2)}</span>
                  </button>
                );
              })}
              {/* Quick create FAB */}
              <button onClick={() => { setQuickCreateType('task'); setQuickCreateOpen(true); }}
                className="flex items-center justify-center w-10 h-10 rounded-full bg-primary text-white shadow-lg -mt-4" aria-label="快速创建">
                <Plus size={20} />
              </button>
              {/* 更多：项目/报告/管理/隐私 + 主题/密度/安装 */}
              <button onClick={() => setMoreSheetOpen(true)}
                className={`flex flex-col items-center justify-center flex-1 h-full transition-colors ${moreActive ? 'text-primary' : 'text-muted-foreground'}`}>
                <Menu size={20} />
                <span className="text-[10px] mt-0.5">更多</span>
              </button>
              <button onClick={() => handlePageClick('insight')}
                className={`flex flex-col items-center justify-center flex-1 h-full transition-colors ${currentPage === 'insight' ? 'text-primary' : 'text-muted-foreground'}`}>
                <BarChart3 size={20} />
                <span className="text-[10px] mt-0.5">报告</span>
              </button>
            </>
          );
        })()}
      </nav>

      {(showNotifications || showUserMenu || showMemberFilter) && <div className="fixed inset-0 z-40" onClick={closeAllDropdowns} />}
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onPageChange={onPageChange as (page: string) => void}
        onNavigateItem={(id, type) => { window.dispatchEvent(new CustomEvent('tbh-nav-item', { detail: { id, type } })); }}
        onCreateItem={(type) => {
          if (type === 'task') { onPageChange('tasks'); setTimeout(() => window.dispatchEvent(new CustomEvent('tbh-create-item', { detail: { type: 'task' } })), 200); }
          else if (type === 'project') { onPageChange('projects'); setTimeout(() => window.dispatchEvent(new CustomEvent('tbh-create-item', { detail: { type: 'project' } })), 200); }
          else if (type === 'note') { setQuickCreateType('note'); setQuickCreateOpen(true); }
          else { onPageChange('goals'); setTimeout(() => window.dispatchEvent(new CustomEvent('tbh-create-item', { detail: { type: 'goal' } })), 200); }
        }}
      />
      <QuickCreateModal open={quickCreateOpen} onClose={() => setQuickCreateOpen(false)} initialType={quickCreateType} />
      {/* 电脑端右上角悬浮的「新建」：现有布局的所有页面都显示，固定在窗口右上角；手机端不显示（底部导航里已经有快速新建）。
          新布局（试用）的界面由演示外壳渲染（上面的分支），这里不显示 */}
      <FloatingCreateButton visible={floatingCreateOn && !isMobile} onCreate={handleFloatingCreate} />
      {/* Mobile long-press context menu */}
      {contextMenu && <MobileContextMenu x={contextMenu.x} y={contextMenu.y} items={contextMenuItems} onClose={() => setContextMenu(null)} onAction={handleContextAction} />}
      {showGrowth && <Suspense fallback={null}><GrowthDrawer onClose={() => setShowGrowth(false)} /></Suspense>}
      <MobileMoreSheet
        open={moreSheetOpen}
        onClose={() => setMoreSheetOpen(false)}
        currentPage={currentPage}
        onNavigate={(page) => onPageChange(page as Page)}
        theme={theme}
        onToggleTheme={toggleTheme}
        density={density}
        onToggleDensity={toggleDensity}
        hiddenPages={ADMIN_ONLY_PAGES.filter(page => !canOpenPage(user, page))}
      />
      <PWAInstallPrompt />
      <OperationToast />
    </div>
  );
}
