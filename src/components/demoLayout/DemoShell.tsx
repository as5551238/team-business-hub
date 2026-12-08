/**
 * 优化布局的外壳（演示里的 .app、.side、renderSide）
 *
 * 左侧栏：品牌、布局切换、视角切换、导航入口、底部说明；右侧是页面内容。
 * 工作台、目标、项目中心、伙伴、设置显示按演示做的页面；其余页面（任务中心、知识库、报告等）显示应用原有的页面。
 * 演示的样式在 demo.css 里，这里只引入一次。
 */
import { useEffect, type ReactNode } from 'react';
import { NAV_LAYOUT_PARALLEL_UNTIL, useNavLayout, type NavLayout } from '@/lib/navLayout';
import type { CollabUser } from '@/lib/collab';
import { useStore } from '@/store/useStore';
import { useViewingMember } from '@/store/hooks';
import { isManagerRole } from '@/lib/roleUtils';
import { recordAction } from '@/lib/progressiveDisclosure';
import { TabErrorBoundary } from '@/components/TabErrorBoundary';
import DemoTodayPage from './DemoTodayPage';
import DemoGoalsPage from './DemoGoalsPage';
import { DemoProjectsPage } from './DemoProjectsPage';
import { DemoPartnerPage } from './DemoPartnerPage';
import { DemoSettingsPage } from './DemoSettingsPage';
import './demo.css';
import './DemoShellBase.css';

/** 导航入口（演示优化布局的 NAV_OPT）：页面标识沿用应用里现有的写法 */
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
};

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
  const { viewingMemberId, isTeamView, setViewingMember } = useViewingMember();
  const me = state.currentUser;

  // 同目录的其他演示页面通过 tbh-demo-nav 事件请求跳转（见 DemoShared 里的 demoNav）
  useEffect(() => {
    const onNav = (event: Event) => {
      const page = (event as CustomEvent).detail;
      if (typeof page !== 'string' || !page) return;
      onPageChange(page);
      recordAction();
      window.scrollTo(0, 0);
    };
    window.addEventListener('tbh-demo-nav', onNav);
    return () => window.removeEventListener('tbh-demo-nav', onNav);
  }, [onPageChange]);

  function go(page: string) {
    onPageChange(page);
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

  const [year, month, day] = NAV_LAYOUT_PARALLEL_UNTIL.split('-').map(Number);
  const sideNote = `两种布局并行到 ${year} 年 ${month} 月 ${day} 日，每个人可以自选。现在看到的是优化后的界面。`;

  let content: ReactNode;
  if (currentPage === 'dashboard') content = <DemoTodayPage onPageChange={onPageChange} onlineUsers={onlineUsers} />;
  else if (currentPage === 'goals') content = <DemoGoalsPage />;
  else if (currentPage === 'projects') content = <DemoProjectsPage />;
  else if (currentPage === 'partner') content = <DemoPartnerPage />;
  else if (currentPage === 'admin') content = <DemoSettingsPage />;
  // 其余页面（任务中心、知识库、报告等）：应用原有的页面
  else content = <div className="dl-legacy">{children}</div>;

  const isDemoPage = currentPage in DEMO_PAGE_TITLE;

  return (
    <div className="dl">
      {/* 进入优化布局时默认用「我的视角」 */}
      {me && <DemoDefaultView myId={me.id} />}
      <div className="app">
        <aside className="side">
          <div className="brand"><b>T</b>TBH</div>
          <div className="seg" style={{ margin: 0 }}>
            <button
              type="button"
              data-testid="nav-layout-toggle-current"
              className={layout === 'current' ? 'on' : undefined}
              onClick={() => switchLayout('current')}
            >
              现有布局
            </button>
            <button
              type="button"
              data-testid="nav-layout-toggle"
              className={layout === 'optimized' ? 'on' : undefined}
              onClick={() => switchLayout('optimized')}
            >
              优化布局
            </button>
          </div>
          {isManagerRole(me?.role) && (
            <div className="seg" style={{ margin: '8px 0 0' }}>
              <button type="button" className={viewingMemberId === me?.id ? 'on' : undefined} onClick={() => switchView('me')}>我的视角</button>
              <button type="button" className={isTeamView ? 'on' : undefined} onClick={() => switchView('team')}>管理者视角</button>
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
            <button
              type="button"
              className={'nav-btn' + (currentPage === 'admin' ? ' active' : '')}
              style={{ marginTop: 'auto' }}
              aria-current={currentPage === 'admin' ? 'page' : undefined}
              data-testid="nav-settings"
              onClick={() => go('admin')}
            >
              <span>⚙</span>设置
            </button>
          </div>
          <div style={{ marginTop: 'auto', fontSize: 11, color: 'var(--mute)', padding: '8px 8px 0' }}>{sideNote}</div>
        </aside>

        <main id="main-content" tabIndex={-1} className="main">
          {isDemoPage ? <TabErrorBoundary key={currentPage} name={DEMO_PAGE_TITLE[currentPage]}>{content}</TabErrorBoundary> : content}
        </main>
      </div>
    </div>
  );
}

/**
 * 进入优化布局时默认用「我的视角」（与演示一致），离开优化布局时恢复原来的查看对象。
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
