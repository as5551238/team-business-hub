/**
 * MobileShell — 移动端独立壳层（替代 LayoutInner 在 <768px 下的响应式镜像）
 *
 * 架构决策：桌面端继续走 LayoutInner（三态侧栏 + 命令面板 + 多视图，全部保留）；
 * 移动端拥有自己的信息架构：5 个触控位（今日 / 任务 / ＋ / 助手 / 我的），
 * 其余页面作为子页面从「我的」进入，顶部显示返回栏。全部功能仍可达。
 */
import { useState, useEffect, useRef, useSyncExternalStore, useCallback, lazy, Suspense, Component, type ReactNode } from 'react';
import { useStore } from '@/store/useStore';
import { isFeatureOn, useAssistantFeatures } from '@/lib/assistant/core';
import { isHelpFeedbackNotice } from '@/lib/helpFeedback';
import { DataRangeSwitch } from '@/components/assistant/DataRangeSwitch';
import { useOpenDetailRequests } from '@/hooks/useOpenDetailRequests';
import { QuickCreateModal } from '@/components/QuickCreateModal';
import { PWAInstallPrompt } from '@/components/PWAInstallPrompt';
import { isSubPage, pageToTab, pageForDetailType, TAB_LABELS, SUB_PAGE_LABELS, MOBILE_BREAKPOINT, LANDSCAPE_PHONE_QUERY, isMobileViewport, SHELL_SUBPAGE_CONTRACT, type ShellTab } from '@/lib/mobileNav';
import { Sun, CheckSquare, Sparkles, User, Plus, Bell, ChevronLeft, X, RefreshCw } from 'lucide-react';

interface MobileShellProps {
  currentPage: string;
  onPageChange: (page: string) => void;
  children: ReactNode;
}

const MobileToday = lazy(() => import('@/components/mobile/MobileToday').then(m => ({ default: m.MobileToday })));
const MobileAssistant = lazy(() => import('@/components/mobile/MobileAssistant').then(m => ({ default: m.MobileAssistant })));
const MobileMe = lazy(() => import('@/components/mobile/MobileMe').then(m => ({ default: m.MobileMe })));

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
class TabBoundary extends Component<{ name: string; children: ReactNode }, { hasError: boolean; message: string }> {
  state = { hasError: false, message: '' };
  static getDerivedStateFromError(e: Error) { return { hasError: true, message: e.message }; }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center gap-3 text-muted-foreground p-6 text-center min-h-[50vh]">
          <div className="text-3xl">⚠️</div>
          <p className="text-sm">{this.props.name}加载出错</p>
          <p className="text-xs opacity-70 break-all max-w-xs">{this.state.message}</p>
          <button onClick={() => this.setState({ hasError: false, message: '' })} className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-border rounded-lg hover:bg-muted">
            <RefreshCw size={14} /> 重试
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function TabLoader() {
  return <div className="flex items-center justify-center h-[50vh] text-sm text-muted-foreground">加载中…</div>;
}

export function MobileShell({ currentPage, onPageChange, children }: MobileShellProps) {
  const { state, dispatch } = useStore();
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

  const unread = state.notifications.filter(n => !n.read).length;

  const goTab = useCallback((t: ShellTab) => {
    if (t === 'tasks') { onPageChange('tasks'); return; }
    setTab(t);
    if (currentPage !== 'dashboard') onPageChange('dashboard');
  }, [currentPage, onPageChange]);

  const goBack = useCallback(() => {
    setTab('me');
    if (currentPage !== 'dashboard') onPageChange('dashboard');
  }, [currentPage, onPageChange]);

  /** 打开详情时等待页面挂载的延时 */
  const openDetailTimers = useRef<number[]>([]);
  const openDetail = useCallback((id: string, type: 'goal' | 'project' | 'task') => {
    const page = pageForDetailType(type);
    const needNav = currentPage !== page;
    if (needNav) onPageChange(page);
    // 页面挂载后再派发，确保监听器已就位。外壳卸载时取消还没到时间的延时，避免页面已经关闭后还去派发
    openDetailTimers.current.push(window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('tbh-open-detail', { detail: { itemId: id, itemType: type } }));
    }, needNav ? 260 : 0));
  }, [currentPage, onPageChange]);

  useEffect(() => {
    const timers = openDetailTimers.current;
    return () => { timers.forEach(id => window.clearTimeout(id)); };
  }, []);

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
          {t === 'tasks' && unread > 0 && (
            <span className="absolute -top-1 -right-2 min-w-[14px] h-[14px] flex items-center justify-center text-[9px] font-bold text-white bg-destructive rounded-full px-0.5">{unread > 9 ? '9+' : unread}</span>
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

      {/* Bottom tab bar — 5 个触控位，每个 ≥56px */}
      <nav className="flex-shrink-0 bg-card border-t border-border flex items-stretch px-1" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }} aria-label="主导航">
        {tabButton('today', '今日', <Sun size={22} />)}
        {tabButton('tasks', '任务', <CheckSquare size={22} />)}
        <button
          onClick={() => setQuickOpen(true)}
          aria-label="快速创建"
          className="flex items-center justify-center flex-1 h-full min-h-[56px]"
        >
          <span className="flex items-center justify-center w-11 h-11 rounded-full bg-primary text-white shadow-lg -mt-3 ring-4 ring-card">
            <Plus size={22} />
          </span>
        </button>
        {tabButton('assistant', '助手', <Sparkles size={22} />)}
        {tabButton('me', '我的', <User size={22} />)}
      </nav>

      <QuickCreateModal open={quickOpen} onClose={() => setQuickOpen(false)} initialType="task" />
      <PWAInstallPrompt />

      {notifOpen && (
        <NotificationSheet onClose={() => setNotifOpen(false)} onOpen={(id, type) => { setNotifOpen(false); openDetail(id, type); }} />
      )}
    </div>
  );
}

function NotificationSheet({ onClose, onOpen }: { onClose: () => void; onOpen: (id: string, type: 'goal' | 'project' | 'task') => void }) {
  const { state, dispatch } = useStore();
  const list = [...state.notifications].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 30);
  return (
    <div className="fixed inset-0 z-[90] bg-black/40 flex items-end justify-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="通知">
      <div className="bg-card w-full max-w-lg max-h-[75vh] rounded-t-2xl flex flex-col shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-border">
          <h2 className="text-base font-semibold">通知</h2>
          <div className="flex items-center gap-2">
            {list.some(n => !n.read) && (
              <button onClick={() => dispatch({ type: 'MARK_ALL_NOTIFICATIONS_READ' })} className="text-xs text-primary">全部已读</button>
            )}
            <button onClick={onClose} className="p-1.5 rounded-md hover:bg-muted" aria-label="关闭"><X size={18} /></button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-border">
          {list.length === 0 && <p className="text-sm text-muted-foreground text-center py-10">暂无通知</p>}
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
