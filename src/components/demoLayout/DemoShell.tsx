/**
 * 新布局（试用）的外壳（演示里的 .app、.side、renderSide）
 *
 * 左侧栏：品牌、视角切换、导航入口，底部是布局切换和一句说明；右侧是页面内容。
 * 工作台、目标、项目中心、伙伴、设置显示按演示做的页面；任务中心、知识库、报告先显示按演示做的列表页，
 * 点「打开完整页面」后显示应用原有的页面。其余页面显示应用原有的页面。
 * 屏幕宽度小于 768 像素时不渲染左侧栏，改用手机版结构：顶部标题栏（DemoMobileTopbar）加底部导航栏（DemoMobileNav）。
 * 电脑端右上角有悬浮的「新建」按钮（「工作台合并」开关打开时，见下方）。
 * 演示的样式在 demo.css 里，这里只引入一次。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CircleHelp, Palette } from 'lucide-react';
import { ThemeAppearanceDialog } from '@/components/se2027/SeLayerSwitches';
import { NAV_LAYOUT_LABELS, NAV_LAYOUT_PARALLEL_UNTIL, useNavLayout, type NavLayout } from '@/lib/navLayout';
import { requestDashboardTab } from '@/lib/dashboardTab';
import type { CollabUser } from '@/lib/collab';
import { useStore } from '@/store/useStore';
import { useViewingMember } from '@/store/hooks';
import { isManagerRole } from '@/lib/roleUtils';
import { ADMIN_ONLY_PAGES, canOpenPage, canUseTeamFeatures } from '@/lib/assistant/scope';
import { useAssistantFeatures, isFeatureOn } from '@/lib/assistant/core';
import { recordAction } from '@/lib/progressiveDisclosure';
import { TabErrorBoundary } from '@/components/TabErrorBoundary';
import { AdminOnlyNotice } from '@/components/assistant/AdminOnlyNotice';
import { FloatingCreateButton, type FloatingCreateKind } from '@/components/layout/FloatingCreateButton';
import { QuickCreateModal } from '@/components/QuickCreateModal';
import DemoTodayPage from './DemoTodayPage';
import DemoGoalsPage from './DemoGoalsPage';
import { DemoProjectsPage } from './DemoProjectsPage';
import { DemoPartnerPage } from './DemoPartnerPage';
import { DemoSettingsPage } from './DemoSettingsPage';
import { DemoTasksPage, DemoNotesPage, DemoReportsPage } from './DemoListPages';
import { useDemoNarrowScreen, type DemoQuickAction } from './DemoMobileShell';
import { DemoMobileTopbar } from './DemoMobileTopbar';
import { DemoMobileNav } from './DemoMobileNav';
import './demo.css';
import './DemoShellBase.css';

/** 导航入口（演示新布局的 NAV_OPT）：页面标识沿用应用里现有的写法 */
const NAV: ReadonlyArray<[page: string, label: string]> = [
  ['dashboard', '工作台'],
  ['goals', '目标'],
  ['projects', '项目中心'],
  ['tasks', '任务中心'],
  ['knowledge', '知识库'],
  ['partner', '伙伴'],
  ['insight', '报告'],
];

/** 按演示做的页面在出错时显示的名称 */
const DEMO_PAGE_TITLE: Record<string, string> = {
  dashboard: '工作台', goals: '目标', projects: '项目中心', partner: '伙伴', admin: '设置',
  tasks: '任务中心', knowledge: '知识库', insight: '报告',
};

/** 先显示演示样式的列表页、可以打开完整页面的三个页面 */
const LIST_PAGES = new Set(['tasks', 'knowledge', 'insight']);

/** 「帮助与更新说明」：只对管理员开放的页面，入口受同名开关控制 */
const HELP_ITEM = { page: 'help', label: '帮助与更新说明', icon: <CircleHelp size={20} /> };

/** 「外观」：所有角色都能用。新布局没有顶栏主题菜单，选择主题和调整施耐德2027 的图层都在这个弹窗里。
 *  它不是页面，page 只用来识别点的是这一项 */
const APPEARANCE_ITEM = { page: '__appearance', label: '外观', icon: <Palette size={20} /> };

interface DemoShellProps {
  currentPage: string;
  onPageChange: (page: string) => void;
  children: ReactNode;
  /** 在线协作的成员，由外层布局提供；没有传入时「日程与协作」只显示日程 */
  onlineUsers?: CollabUser[];
}

export function DemoShell({ currentPage, onPageChange, children, onlineUsers }: DemoShellProps) {
  const { state } = useStore();
  const [layout, toggleLayout] = useNavLayout();
  const features = useAssistantFeatures();
  // 「帮助与更新说明」只对管理员开放，并受同名开关控制
  const helpOn = features.master && features.on.help && state.currentUser?.role === 'admin';
  // 「外观」入口（选择主题、调整施耐德2027 的图层）：受同名开关控制，关闭后新布局的侧栏和「更多」里不再出现
  const appearanceOn = features.master && features.on.appearance;
  // 电脑端右上角悬浮的「新建」：受「工作台合并」开关控制（上面已经订阅了开关变化，这里读到的是最新值）
  const floatingCreateOn = isFeatureOn('wbmerge');
  // 悬浮的「新建」打开的快速新建窗口：应用原有的那一个（与现有布局的做法相同），选择哪一种新建就预设对应的类型
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [quickCreateType, setQuickCreateType] = useState<FloatingCreateKind>('task');
  const { viewingMemberId, isTeamView, setViewingMember } = useViewingMember();
  const me = state.currentUser;
  // 任务中心、知识库、报告：默认显示演示样式的列表页，点「打开完整页面」后才显示应用原有的页面
  const [fullPage, setFullPage] = useState<string | null>(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const narrow = useDemoNarrowScreen();
  const rootRef = useRef<HTMLDivElement>(null);
  /** 手机版点了「记一条」之后，是否还要把光标放进「收进任何东西」的输入框 */
  const [captureFocus, setCaptureFocus] = useState(false);

  // 「记一条」：等页面渲染出来后，把光标放进「收进任何东西」的输入框。
  // 页面切换要等地址栏的 hash 变化后才生效，所以这里跟着 currentPage 再试一次；找不到就不再聚焦。
  useEffect(() => {
    if (!captureFocus) return;
    const textarea = rootRef.current?.querySelector<HTMLTextAreaElement>('.capture textarea');
    if (textarea) {
      textarea.focus();
      setCaptureFocus(false);
      return;
    }
    const timer = window.setTimeout(() => setCaptureFocus(false), 1000);
    return () => window.clearTimeout(timer);
  }, [captureFocus, currentPage]);

  // 同目录的其他演示页面通过 tbh-demo-nav 事件请求跳转（见 DemoShared 里的 demoNav）
  useEffect(() => {
    const onNav = (event: Event) => {
      const page = (event as CustomEvent).detail;
      if (typeof page !== 'string' || !page) return;
      onPageChange(page);
      setFullPage(null);
      recordAction();
      window.scrollTo(0, 0);
    };
    window.addEventListener('tbh-demo-nav', onNav);
    return () => window.removeEventListener('tbh-demo-nav', onNav);
  }, [onPageChange]);

  function go(page: string) {
    if (page === APPEARANCE_ITEM.page) { setAppearanceOpen(true); return; }
    onPageChange(page);
    // 离开某个列表页后，下次回来重新显示列表（不保留「完整页面」状态）
    setFullPage(null);
    // 与原来侧栏的入口一致：切换页面记一次操作（渐进披露按操作次数解锁功能）
    recordAction();
    window.scrollTo(0, 0);
  }

  /** 布局切换：点当前布局不重复切换 */
  function switchLayout(target: NavLayout) {
    if (target !== layout) toggleLayout();
  }

  /** 「管理者视角」对应团队整体视图，「我的视角」对应只看本人 */
  function switchView(target: 'team' | 'me') {
    setViewingMember(target === 'team' ? null : me?.id ?? null);
  }

  /** 「个人聚焦与可见范围」开关打开后：「我的视角 / 管理者视角」切换和「设置」入口只对管理员开放；关闭时与原来一致 */
  const hiddenPages = ADMIN_ONLY_PAGES.filter(page => !canOpenPage(me, page));
  /** 「我的视角 / 管理者视角」切换，只有管理层角色（admin / manager / leader）可用；左侧栏和手机版「更多」共用 */
  const viewSwitch = me && isManagerRole(me.role) && canUseTeamFeatures(me)
    ? { current: isTeamView ? 'team' as const : viewingMemberId === me.id ? 'me' as const : null, onChange: switchView }
    : undefined;

  /** 手机版底部「＋」里的三个动作 */
  function quickAction(action: DemoQuickAction) {
    if (action === 'capture') {
      // 「收进任何东西」在工作台的「我的今日」里：先请工作台切到这个标签，再把光标放进去
      requestDashboardTab('myToday');
      go('dashboard');
      setCaptureFocus(true);
    } else if (action === 'project') go('projects');
    else go('goals');
  }

  /** 右上角悬浮的「新建」：打开快速新建窗口，并预设对应的类型（与现有布局的做法相同） */
  function openQuickCreate(kind: FloatingCreateKind) {
    setQuickCreateType(kind);
    setQuickCreateOpen(true);
  }
  const closeQuickCreate = () => setQuickCreateOpen(false);

  const [year, month, day] = NAV_LAYOUT_PARALLEL_UNTIL.split('-').map(Number);
  const sideNote = `两种布局并行到 ${year} 年 ${month} 月 ${day} 日，每个人可以自选。现在看到的是${NAV_LAYOUT_LABELS.optimized}。`;

  let content: ReactNode;
  if (currentPage === 'dashboard') content = <DemoTodayPage onPageChange={onPageChange} onlineUsers={onlineUsers} />;
  else if (currentPage === 'goals') content = <DemoGoalsPage />;
  else if (currentPage === 'projects') content = <DemoProjectsPage />;
  else if (currentPage === 'partner') content = <DemoPartnerPage />;
  // 「设置」就是管理中心：只对管理员开放，其他角色直接访问地址时只看到一句说明
  else if (currentPage === 'admin') content = canOpenPage(me, 'admin') ? <DemoSettingsPage /> : <AdminOnlyNotice />;
  else if (LIST_PAGES.has(currentPage)) content = listPageContent(currentPage, fullPage === currentPage, children, () => setFullPage(currentPage), () => setFullPage(null));
  // 其余页面：应用原有的页面
  else content = <div className="dl-legacy">{children}</div>;

  const isDemoPage = currentPage in DEMO_PAGE_TITLE;

  const main = (
    <main id="main-content" tabIndex={-1} className="main">
      {isDemoPage ? <TabErrorBoundary key={currentPage} name={DEMO_PAGE_TITLE[currentPage]}>{content}</TabErrorBoundary> : content}
    </main>
  );

  return (
    <>
      <div
        // dl-floating-create：右上角有悬浮的「新建」按钮时，给这个位置留白（规则在 DemoShellBase.css）
        className={'dl' + (narrow ? ' dl-mobile' : '') + (floatingCreateOn ? ' dl-floating-create' : '')}
        ref={rootRef}
      >
        {/* 进入新布局（试用）时默认用「我的视角」 */}
        {me && <DemoDefaultView myId={me.id} />}
        {narrow && <DemoMobileTopbar layout={layout} onLayoutChange={switchLayout} />}
        <div className="app">
          {/* 手机版不渲染左侧栏：这里保留一个空位，页面内容（main）在两种结构里位置不变，跨过断点时不会重新挂载 */}
          {narrow ? null : (
            <aside className="side">
              <div className="brand"><b>T</b>TBH</div>
              {viewSwitch && (
                <div className="seg" style={{ margin: '8px 0 0' }}>
                  <button type="button" className={viewSwitch.current === 'me' ? 'on' : undefined} onClick={() => viewSwitch.onChange('me')}>我的视角</button>
                  <button type="button" className={viewSwitch.current === 'team' ? 'on' : undefined} onClick={() => viewSwitch.onChange('team')}>管理者视角</button>
                </div>
              )}
              <div id="nav">
                {NAV.map(([page, label]) => (
                  <button
                    key={page}
                    type="button"
                    className={'nav-btn' + (currentPage === page ? ' active' : '')}
                    aria-current={currentPage === page ? 'page' : undefined}
                    onClick={() => go(page)}
                  >
                    <span>{label.charAt(0)}</span>{label}
                  </button>
                ))}
                {!hiddenPages.includes('admin') && <button
                  type="button"
                  className={'nav-btn' + (currentPage === 'admin' ? ' active' : '')}
                  aria-current={currentPage === 'admin' ? 'page' : undefined}
                  data-testid="nav-settings"
                  onClick={() => go('admin')}
                >
                  <span>⚙</span>设置
                </button>}
                {/* 帮助与更新说明：只对管理员开放，紧跟在导航入口后面（有「设置」时排在它下面） */}
                {helpOn && <button
                  type="button"
                  className={'nav-btn' + (currentPage === 'help' ? ' active' : '')}
                  aria-current={currentPage === 'help' ? 'page' : undefined}
                  data-testid="nav-help"
                  onClick={() => go('help')}
                >
                  <span>帮</span>帮助与更新说明
                </button>}
                {/* 外观：所有角色都能用，紧跟在导航入口后面；受「新功能开关」里的「外观」入口开关控制 */}
                {appearanceOn && (
                  <button type="button" className="nav-btn" data-testid="nav-appearance" onClick={() => setAppearanceOpen(true)}>
                    <span>外</span>外观
                  </button>
                )}
              </div>
              {/* 布局切换：放在左侧栏底部、导航入口之后，与现有布局侧边栏底部的做法相同。
                  两个选项并排（现有布局 / 新布局（试用）），当前布局高亮；点当前布局不重复切换。
                  名称取自 lib/navLayout，与应用其他地方一致 */}
              <div
                className="seg"
                style={{ margin: 'auto 6px 0' }}
                role="group"
                aria-label="布局切换"
                data-testid="nav-layout-switch"
              >
                <button
                  type="button"
                  data-testid="nav-layout-toggle-current"
                  aria-pressed={layout === 'current'}
                  className={layout === 'current' ? 'on' : undefined}
                  onClick={() => switchLayout('current')}
                >
                  {NAV_LAYOUT_LABELS.current}
                </button>
                <button
                  type="button"
                  data-testid="nav-layout-toggle"
                  aria-pressed={layout === 'optimized'}
                  className={layout === 'optimized' ? 'on' : undefined}
                  title={`两种布局并行到 ${NAV_LAYOUT_PARALLEL_UNTIL}，可以随时切回`}
                  onClick={() => switchLayout('optimized')}
                >
                  {NAV_LAYOUT_LABELS.optimized}
                </button>
              </div>
              <div style={{ marginTop: 8, fontSize: 11, color: 'var(--mute)', padding: '0 8px' }}>{sideNote}</div>
            </aside>
          )}
          {main}
        </div>
        {narrow && (
          <DemoMobileNav
            currentPage={currentPage}
            onNavigate={go}
            onQuickAction={quickAction}
            viewSwitch={viewSwitch}
            hiddenPages={hiddenPages}
            extraItems={[...(helpOn ? [HELP_ITEM] : []), ...(appearanceOn ? [APPEARANCE_ITEM] : [])]}
            note={sideNote}
          />
        )}
      </div>

      {/* 电脑端右上角悬浮的「新建」（「工作台合并」开关打开时，所有页面都有）：手机端不显示，底部导航里已经有「新建」。
          点开后打开应用原有的快速新建窗口，并预设对应的类型。这两样用应用自己的样式，所以放在演示界面（.dl）之外 */}
      {appearanceOpen && <ThemeAppearanceDialog onClose={() => setAppearanceOpen(false)} />}

      {floatingCreateOn && (
        <>
          <FloatingCreateButton visible={!narrow} onCreate={openQuickCreate} />
          <QuickCreateModal open={quickCreateOpen} onClose={closeQuickCreate} initialType={quickCreateType} />
        </>
      )}
    </>
  );
}

/**
 * 任务中心、知识库、报告三个页面的内容：默认是演示样式的列表页；点「打开完整页面」后换成应用原有的页面，
 * 最上方有「← 返回列表」按钮。完整页面仍然包在 .dl-legacy 里（见 DemoShellBase.css）。
 */
function listPageContent(
  page: string,
  showFull: boolean,
  children: ReactNode,
  onOpenFull: () => void,
  onBack: () => void,
): ReactNode {
  if (showFull) {
    return (
      <div className="dl-legacy">
        <div style={{ marginBottom: 12 }}>
          <button type="button" className="btn" onClick={onBack} data-testid="demo-back-to-list">← 返回列表</button>
        </div>
        {children}
      </div>
    );
  }
  if (page === 'tasks') return <DemoTasksPage onOpenFull={onOpenFull} />;
  if (page === 'knowledge') return <DemoNotesPage onOpenFull={onOpenFull} />;
  return <DemoReportsPage onOpenFull={onOpenFull} />;
}

/**
 * 进入新布局（试用）时默认用「我的视角」（与演示一致），离开新布局（试用）时恢复原来的查看对象。
 * 只在这个外壳里设置默认值，不改 hooks 和 store：
 * - 进入时如果正在看某位成员（包括本人），保持原来的选择；只有处在「团队整体视图」时才改为只看本人。
 * - 用户在侧栏切到「管理者视角」后不会被改回来（只在进入时设置一次）。
 * - 卸载时（例如切回现有布局）恢复成进入前的「团队整体视图」，不给现有布局留下影响。
 */
function DemoDefaultView({ myId }: { myId: string }) {
  const { state, dispatch } = useStore();
  useEffect(() => {
    if (state.viewingMemberId !== null) return;
    dispatch({ type: 'SET_VIEWING_MEMBER', payload: myId });
    return () => { dispatch({ type: 'SET_VIEWING_MEMBER', payload: null }); };
    // 只在进入和离开时各执行一次：state 是进入那一刻的查看对象，不放进依赖里
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myId]);
  return null;
}
