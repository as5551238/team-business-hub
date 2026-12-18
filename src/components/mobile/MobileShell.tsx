/**
 * MobileShell — 移动端独立壳层（替代 LayoutInner 在 <768px 下的响应式镜像）
 *
 * 架构决策：桌面端继续走 LayoutInner（三态侧栏 + 命令面板 + 多视图，全部保留）；
 * 移动端拥有自己的信息架构：5 个触控位（今日 / 任务 / ＋ / 助手 / 我的）；「手机端快捷操作与任务数量」打开时
 * 中间的「＋」移到右下角成为悬浮的新建按钮，底部是 4 个入口，
 * 其余页面作为子页面从「我的」进入，顶部显示返回栏。全部功能仍可达。
 */
import { useState, useSyncExternalStore, useCallback, useEffect, useRef, Suspense, Component, type ReactNode } from 'react';
import { lazyLoad } from '@/lib/lazyLoad';
import { useStore } from '@/store/useStore';
import { useOverdueReminders } from '@/hooks/useOverdueReminders';
import { useTaskNavBadge } from '@/hooks/useTaskNavBadge';
import { useBatchModeActive } from '@/lib/mobileUiState';
import { isLegacyViewNotice } from '@/lib/assistant/visibility';
import { requestOpenDetail } from '@/lib/openDetail';
import type { InboxItem } from '@/lib/inboxModel';
import { LoadErrorNotice } from '@/components/LoadErrorNotice';
import { ReminderSection } from '@/components/ReminderSection';
import { isFeatureOn, useAssistantFeatures } from '@/lib/assistant/core';
import { isHelpFeedbackNotice } from '@/lib/helpFeedback';
import { DataRangeSwitch } from '@/components/assistant/DataRangeSwitch';
import { useOpenDetailRequests } from '@/hooks/useOpenDetailRequests';
import { QuickCreateModal } from '@/components/QuickCreateModal';
import { PWAInstallPrompt } from '@/components/PWAInstallPrompt';
import { isSubPage, pageToTab, pageForDetailType, TAB_LABELS, SUB_PAGE_LABELS, MOBILE_BREAKPOINT, LANDSCAPE_PHONE_QUERY, isMobileViewport, SHELL_SUBPAGE_CONTRACT, type ShellTab } from '@/lib/mobileNav';
import { Sun, CheckSquare, Sparkles, User, Plus, Bell, ChevronLeft, X, Target, FolderKanban, StickyNote } from 'lucide-react';

interface MobileShellProps {
  currentPage: string;
  onPageChange: (page: string) => void;
  children: ReactNode;
}

const MobileToday = lazyLoad(() => import('@/components/mobile/MobileToday').then(m => ({ default: m.MobileToday })));
const MobileAssistant = lazyLoad(() => import('@/components/mobile/MobileAssistant').then(m => ({ default: m.MobileAssistant })));
const MobileMe = lazyLoad(() => import('@/components/mobile/MobileMe').then(m => ({ default: m.MobileMe })));

// ---- 视口检测：竖屏按宽度（与 Tailwind md 断点一致），横屏按"触控 + 短视口" ----
const PORTRAIT_QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`;
const subscribeMobile = (cb: () => void) => {
  const a = window.matchMedia(PORTRAIT_QUERY);
  const b = window.matchMedia(LANDSCAPE_PHONE_QUERY);
  a.addEventListener('change', cb);
  b.addEventListener('change', cb);
  return () => { a.removeEventListener('change', cb); b.removeEventListener('change', cb); };
};
const getMobileSnapshot = () => isMobileViewport(window.innerWidth, window.matchMedia('(pointer: coarse)').matches, window.innerHeight);
const getServerSnapshot = () => false;

export function useIsMobileViewport(): boolean {
  return useSyncExternalStore(subscribeMobile, getMobileSnapshot, getServerSnapshot);
}

// ---- 单 Tab 错误边界：一个 Tab 崩溃不拖垮整个壳层 ----
class TabBoundary extends Component<{ name: string; children: ReactNode }, { hasError: boolean; error: Error | null }> {
  state = { hasError: false, error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { hasError: true, error }; }
  render() {
    if (this.state.hasError) {
      // 应用发布了新版本而页面文件取不到时，提示里会说明原因并引导刷新（见 LoadErrorNotice）
      return <LoadErrorNotice name={this.props.name} error={this.state.error} className="min-h-[50vh]" onRetry={() => this.setState({ hasError: false, error: null })} />;
    }
    return this.props.children;
  }
}

function TabLoader() {
  return <div className="flex items-center justify-center h-[50vh] text-sm text-muted-foreground">加载中…</div>;
}

export function MobileShell({ currentPage, onPageChange, children }: MobileShellProps) {
  const { state } = useStore();
  // 界面分层开启时，任务页头部显示「团队整体 / 我的」切换（「今日」页本身就是「我的」）
  const assistantFeatures = useAssistantFeatures();
  const layersOn = assistantFeatures.master && assistantFeatures.on.layers;
  // 壳层内部 Tab（今日 / 助手 / 我的），对应 currentPage === 'dashboard'
  const [tab, setTab] = useState<ShellTab>('today');
  const [quickOpen, setQuickOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const isTasks = currentPage === 'tasks';
  const subPage = isSubPage(currentPage);
  const activeTab: ShellTab = isTasks ? 'tasks' : subPage ? 'me' : tab;

  // 「四象限新样式与手机端四象限首页」打开时：手机端打开后直接进入「任务」（四象限视图）。每次打开应用只跳转一次，
  // 之后在壳层内部切换「今日 / 助手 / 我的」不受影响；子页面（例如从「我的」进入的页面）不跳转
  const LAND_ONCE_KEY = 'tbh-mobile-landing-done';
  const landedRef = useRef(false);
  useEffect(() => {
    if (landedRef.current) return;
    landedRef.current = true;
    if (!isFeatureOn('qHome') || currentPage !== 'dashboard') return;
    try { if (sessionStorage.getItem(LAND_ONCE_KEY)) return; sessionStorage.setItem(LAND_ONCE_KEY, '1'); } catch { /* 存储不可用时每次打开都会进入任务页 */ }
    onPageChange('tasks');
    // 只在打开时执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 「手机端快捷操作与任务数量」打开时：底部中间的「＋」移到右下角成为悬浮的新建按钮，底部变成四个入口
  const fabOn = assistantFeatures.master && assistantFeatures.on.mGest;
  const batchActive = useBatchModeActive();
  const [quickType, setQuickType] = useState<'task' | 'goal' | 'project' | 'note'>('task');
  const [fabChooserOpen, setFabChooserOpen] = useState(false);
  // 悬浮按钮长按：直接新建任务。手指按住约半秒且没有移动时触发；触发后手指抬起时不再当作点击
  const fabPress = useRef<{ timer: number; x: number; y: number; long: boolean } | null>(null);
  const onFabPointerDown = (event: React.PointerEvent) => {
    if (event.pointerType === 'mouse') return;
    const press = { timer: 0, x: event.clientX, y: event.clientY, long: false };
    press.timer = window.setTimeout(() => { press.long = true; setQuickType('task'); setQuickOpen(true); }, 500);
    fabPress.current = press;
  };
  const onFabPointerMove = (event: React.PointerEvent) => {
    const press = fabPress.current;
    if (!press) return;
    if (Math.abs(event.clientX - press.x) > 10 || Math.abs(event.clientY - press.y) > 10) { window.clearTimeout(press.timer); fabPress.current = null; }
  };
  const onFabPointerEnd = () => {
    const press = fabPress.current;
    fabPress.current = null;
    if (!press) return;
    window.clearTimeout(press.timer);
  };
  const onFabClick = () => {
    if (fabPress.current?.long) { fabPress.current = null; return; }
    // 点一下：先选择新建类型
    setFabChooserOpen(true);
  };

  // 以前管理员查看成员界面时发出的通知不再显示、不计入未读
  const unread = state.notifications.filter(n => !n.read && !isLegacyViewNotice(n.id)).length;
  // 底部「任务」的角标与电脑端侧栏「任务中心」的角标是同一个数：本人还没有处理的逾期提醒（规则见 hooks/useOverdueReminders）
  const { remindersOn, reminderItems, overdueCount, markAllRead, snoozeReminder, dismissReminder } = useOverdueReminders();
  // 底部「任务」的角标与电脑端侧栏「任务中心」的角标是同一个数（见 hooks/useTaskNavBadge）
  const taskNavBadge = useTaskNavBadge(overdueCount);

  const goTab = useCallback((t: ShellTab) => {
    if (t === 'tasks') { onPageChange('tasks'); return; }
    setTab(t);
    if (currentPage !== 'dashboard') onPageChange('dashboard');
  }, [currentPage, onPageChange]);

  const goBack = useCallback(() => {
    setTab('me');
    if (currentPage !== 'dashboard') onPageChange('dashboard');
  }, [currentPage, onPageChange]);

  const openDetail = useCallback((id: string, type: 'goal' | 'project' | 'task') => {
    const page = pageForDetailType(type);
    const needNav = currentPage !== page;
    if (needNav) onPageChange(page);
    // 目标页面还没有显示时它可能要加载一会儿（例如第一次打开任务页）：请求留给它，显示之后再打开
    // （原来是固定等 0.26 秒。见 lib/openDetail）
    requestOpenDetail(id, type, { forNextPage: needNav });
  }, [currentPage, onPageChange]);

  // 个人聚焦：「今日」页里的条目（业务优先级、逾期提示等）请求打开详情时，打开对应的那一条任务，不停留在任务列表
  useOpenDetailRequests(openDetail, isFeatureOn('focus') && currentPage === 'dashboard');

  const headerTitle = subPage ? (SUB_PAGE_LABELS[currentPage] ?? currentPage) : isTasks ? '我的任务' : TAB_LABELS[activeTab];

  const tabButton = (t: ShellTab, label: string, icon: ReactNode) => {
    const active = activeTab === t;
    return (
      <button
        onClick={() => goTab(t)}
        aria-current={active ? 'page' : undefined}
        aria-label={label}
        className={`flex flex-col items-center justify-center flex-1 h-full min-h-[56px] transition-colors ${active ? 'text-primary' : 'text-muted-foreground'}`}
      >
        <span className="relative">{icon}
          {t === 'tasks' && taskNavBadge > 0 && (
            <span data-testid="tab-badge-tasks" className="absolute -top-1 -right-2 min-w-[14px] h-[14px] flex items-center justify-center text-[9px] font-bold text-white bg-destructive rounded-full px-0.5">{taskNavBadge > 9 ? '9+' : taskNavBadge}</span>
          )}
        </span>
        <span className="text-[10px] mt-0.5">{label}</span>
      </button>
    );
  };

  return (
    <div className="shell-viewport flex flex-col bg-background">
      {/* Header */}
      <header className="flex-shrink-0 px-4 pb-2 border-b border-border flex items-center justify-between gap-2" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 0.75rem)' }} role="banner">
        {subPage ? (
          <button onClick={goBack} className="flex items-center gap-1 text-sm text-primary -ml-1 py-1" aria-label="返回">
            <ChevronLeft size={20} /> 返回
          </button>
        ) : (
          <h1 className="text-base font-semibold">{headerTitle}</h1>
        )}
        {!subPage && layersOn && currentPage === 'tasks' && <DataRangeSwitch />}
        {subPage && <span className="text-sm font-medium absolute left-1/2 -translate-x-1/2 pointer-events-none">{headerTitle}</span>}
        <button onClick={() => setNotifOpen(true)} className="relative p-1.5 -mr-1.5 rounded-md hover:bg-muted" aria-label={`通知${unread ? `，${unread} 条未读` : ''}`}>
          <Bell size={18} />
          {unread > 0 && <span className="absolute top-0 right-0 min-w-[14px] h-[14px] flex items-center justify-center text-[9px] font-bold text-white bg-destructive rounded-full px-0.5">{unread > 9 ? '9+' : unread}</span>}
        </button>
      </header>

      {/* Content
       * 子页面容器契约（与 LayoutInner 一致）：flex 列 + 不加额外内边距 + min-h-full 包裹层，
       * 使页面的 h-full / flex-1 min-h-0 / 内部滚动 高度链正确解析。
       * 壳层自身的 Tab（今日/助手/我的）是普通流式内容，用带内边距的滚动包裹层。
       */}
      <main id="main-content" className={SHELL_SUBPAGE_CONTRACT.main} tabIndex={-1}>
        {isTasks || subPage ? (
          <div className={SHELL_SUBPAGE_CONTRACT.scrollWrap}>
            <div className={SHELL_SUBPAGE_CONTRACT.minFullWrap}>{children}</div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3">
            <TabBoundary name={TAB_LABELS[tab]}>
              <Suspense fallback={<TabLoader />}>
                {tab === 'today' && <MobileToday onOpenDetail={openDetail} onNavigate={onPageChange} />}
                {tab === 'assistant' && <MobileAssistant onOpenDetail={openDetail} onNavigate={onPageChange} />}
                {tab === 'me' && <MobileMe onNavigate={onPageChange} onOpenAssistant={() => goTab('assistant')} />}
              </Suspense>
            </TabBoundary>
          </div>
        )}
      </main>

      {/* Bottom tab bar — 5 个触控位，每个 ≥56px。悬浮新建按钮打开时是四个入口，中间的「＋」移到右下角 */}
      <nav className="flex-shrink-0 bg-card border-t border-border flex items-stretch px-1" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }} aria-label="主导航" data-testid={fabOn ? 'mobile-nav-four' : undefined}>
        {tabButton('today', '今日', <Sun size={22} />)}
        {tabButton('tasks', '任务', <CheckSquare size={22} />)}
        {!fabOn && (
          <button
            onClick={() => setQuickOpen(true)}
            aria-label="快速创建"
            className="flex items-center justify-center flex-1 h-full min-h-[56px]"
          >
            <span className="flex items-center justify-center w-11 h-11 rounded-full bg-primary text-white shadow-lg -mt-3 ring-4 ring-card">
              <Plus size={22} />
            </span>
          </button>
        )}
        {tabButton('assistant', '助手', <Sparkles size={22} />)}
        {tabButton('me', '我的', <User size={22} />)}
      </nav>

      {/* 悬浮的新建按钮（「手机端快捷操作与任务数量」打开时）：在今日、任务、助手、我的和各子页面都显示；批量模式下隐藏，避免挡住操作栏 */}
      {fabOn && !batchActive && !quickOpen && !fabChooserOpen && (
        <button
          type="button"
          data-testid="mobile-fab"
          aria-label="新建"
          onClick={onFabClick}
          onPointerDown={onFabPointerDown}
          onPointerMove={onFabPointerMove}
          onPointerUp={onFabPointerEnd}
          onPointerCancel={onFabPointerEnd}
          onContextMenu={event => event.preventDefault()}
          className="fixed right-4 z-40 w-14 h-14 rounded-full bg-primary text-white shadow-lg flex items-center justify-center cursor-pointer select-none"
          style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 76px)', touchAction: 'none' }}
        >
          <Plus size={28} />
        </button>
      )}

      {/* 点悬浮按钮：先选择新建类型 */}
      {fabChooserOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end justify-center" onClick={() => setFabChooserOpen(false)} data-testid="mobile-fab-chooser">
          <div
            role="dialog"
            aria-label="新建"
            className="w-full max-w-md bg-card rounded-t-2xl p-4 grid grid-cols-2 gap-3"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}
            onClick={event => event.stopPropagation()}
          >
            {([
              { type: 'task' as const, label: '新建任务', icon: <CheckSquare size={22} /> },
              { type: 'goal' as const, label: '新建目标', icon: <Target size={22} /> },
              { type: 'project' as const, label: '新建项目', icon: <FolderKanban size={22} /> },
              { type: 'note' as const, label: '新建笔记', icon: <StickyNote size={22} /> },
            ]).map(option => (
              <button
                type="button"
                key={option.type}
                data-testid={`mobile-fab-${option.type}`}
                onClick={() => { setQuickType(option.type); setFabChooserOpen(false); setQuickOpen(true); }}
                className="flex items-center gap-3 min-h-[56px] px-4 py-3 rounded-xl border border-border bg-card text-sm hover:bg-muted active:bg-muted cursor-pointer"
              >
                <span className="text-primary">{option.icon}</span>
                <span>{option.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <QuickCreateModal open={quickOpen} onClose={() => setQuickOpen(false)} initialType={quickType} />
      <PWAInstallPrompt />

      {notifOpen && (
        <NotificationSheet
          onClose={() => setNotifOpen(false)}
          onOpen={(id, type) => { setNotifOpen(false); openDetail(id, type); }}
          remindersOn={remindersOn}
          reminders={remindersOn ? reminderItems : []}
          onMarkAllRead={markAllRead}
          onSnoozeReminder={snoozeReminder}
          onDismissReminder={dismissReminder}
        />
      )}
    </div>
  );
}

function NotificationSheet({ onClose, onOpen, remindersOn, reminders, onMarkAllRead, onSnoozeReminder, onDismissReminder }: {
  onClose: () => void;
  onOpen: (id: string, type: 'goal' | 'project' | 'task') => void;
  /** 是否显示「提醒」一节（受功能开关控制） */
  remindersOn: boolean;
  /** 还没有处理的逾期提醒 */
  reminders: InboxItem[];
  /** 「全部已读」：通知全部标为已读，当时的逾期提醒也记为已读 */
  onMarkAllRead: () => void;
  onSnoozeReminder: (item: InboxItem, key: string) => void;
  onDismissReminder: (item: InboxItem) => void;
}) {
  const { state, dispatch } = useStore();
  // 以前管理员查看成员界面时发出的通知不再显示
  const list = [...state.notifications].filter(n => !isLegacyViewNotice(n.id)).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 30);
  return (
    <div className="fixed inset-0 z-[90] bg-black/40 flex items-end justify-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="通知">
      <div className="bg-card w-full max-w-lg max-h-[75vh] rounded-t-2xl flex flex-col shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-border">
          <h2 className="text-base font-semibold">{remindersOn ? '通知与提醒' : '通知'}</h2>
          <div className="flex items-center gap-2">
            {(list.some(n => !n.read) || reminders.length > 0) && (
              <button onClick={onMarkAllRead} className="text-xs text-primary" data-testid="notif-mark-all">全部已读</button>
            )}
            <button onClick={onClose} className="p-1.5 rounded-md hover:bg-muted" aria-label="关闭"><X size={18} /></button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-border">
          {/* 逾期提醒（与电脑端的通知下拉共用同一节）：可以点开任务处理，也可以稍后提醒或忽略 */}
          <ReminderSection reminders={reminders} comfortable onOpen={item => onOpen(item.taskId || item.detailId, 'task')} onSnooze={onSnoozeReminder} onDismiss={onDismissReminder} />
          {list.length === 0 && reminders.length === 0 && <p className="text-sm text-muted-foreground text-center py-10">暂无通知</p>}
          {list.map(n => {
            const type = n.relatedType === 'goal' || n.relatedType === 'project' ? n.relatedType : 'task';
            return (
              <button
                key={n.id}
                // 与原来相同：点一下打开关联的事项。只有「成员提交的使用反馈」没有关联事项，点一下只关闭通知列表
                onClick={() => { dispatch({ type: 'MARK_NOTIFICATION_READ', payload: n.id }); if (isHelpFeedbackNotice(n)) onClose(); else onOpen(n.relatedId, type); }}
                className={`w-full text-left p-4 flex gap-3 active:bg-muted ${n.read ? 'opacity-60' : ''}`}
              >
                <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${n.read ? 'bg-transparent' : 'bg-primary'}`} />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium">{n.title}</span>
                  {n.message && <span className="block text-xs text-muted-foreground mt-0.5 line-clamp-2">{n.message}</span>}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
