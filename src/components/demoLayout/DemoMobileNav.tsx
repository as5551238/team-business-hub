/**
 * 优化布局手机版的底部导航栏（屏幕宽度小于 768 像素时显示，见 DemoShell）
 *
 * 做法与现有布局的手机版一致：
 * - 高频入口不超过 5 个：工作台、目标、项目中心、伙伴直达，最后一个「更多」；
 * - 中间一个凸起的「＋」：打开快捷操作面板（记一条 / 新建项目 / 写进展）；
 * - 「更多」是从底部弹出的抽屉，收着其余入口（任务中心、知识库、报告、设置）
 *   和「我的视角 / 管理者视角」（只有管理层角色显示，判断与左侧栏相同）。
 *   外壳可以通过 extraItems 往里加入口（例如所有角色都能用的「帮助与更新说明」）。
 * 当前页面对应的入口高亮。可点区域都不小于 44 × 44 像素（样式在 DemoShellBase.css）。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BarChart3, BookOpen, Bot, CheckSquare, FolderKanban, LayoutDashboard, Menu, Plus, Settings, StickyNote, Target, X } from 'lucide-react';
import { useEscapeClose } from './DemoBoardView';
import type { DemoQuickAction, DemoViewSwitch } from './DemoMobileShell';

/** 底部直达的入口。页面标识与左侧栏传给 onPageChange 的相同 */
const TABS: ReadonlyArray<{ page: string; label: string; icon: ReactNode }> = [
  { page: 'dashboard', label: '工作台', icon: <LayoutDashboard size={22} /> },
  { page: 'goals', label: '目标', icon: <Target size={22} /> },
  { page: 'projects', label: '项目中心', icon: <FolderKanban size={22} /> },
  { page: 'partner', label: '伙伴', icon: <Bot size={22} /> },
];

/** 「＋」排在第几个直达入口之后 */
const CREATE_AFTER = 3;

/** 收在「更多」里的入口 */
const MORE: ReadonlyArray<{ page: string; label: string; icon: ReactNode }> = [
  { page: 'tasks', label: '任务中心', icon: <CheckSquare size={20} /> },
  { page: 'knowledge', label: '知识库', icon: <BookOpen size={20} /> },
  { page: 'insight', label: '报告', icon: <BarChart3 size={20} /> },
  { page: 'admin', label: '设置', icon: <Settings size={20} /> },
];

/** 「＋」面板里的三个动作 */
const QUICK_ACTIONS: ReadonlyArray<{ id: DemoQuickAction; label: string; desc: string; icon: ReactNode }> = [
  { id: 'capture', label: '记一条', desc: '进入工作台，光标放到「收进任何东西」的输入框', icon: <StickyNote size={20} /> },
  { id: 'project', label: '新建项目', desc: '进入项目中心', icon: <FolderKanban size={20} /> },
  { id: 'progress', label: '写进展', desc: '进入目标页', icon: <Target size={20} /> },
];

/** 底部导航栏的入口：上面的图标和下面的名称，整块都能点 */
function NavButton({ active, label, icon, testId, expanded, onClick }: {
  active: boolean;
  label: string;
  icon: ReactNode;
  testId: string;
  /** 会弹出面板的入口（「更多」）：是否已展开；普通入口不传 */
  expanded?: boolean;
  onClick: (trigger: HTMLButtonElement) => void;
}) {
  return (
    <button
      type="button"
      className="dm-nav-btn"
      aria-current={active ? 'page' : undefined}
      aria-haspopup={expanded === undefined ? undefined : 'dialog'}
      aria-expanded={expanded}
      data-testid={testId}
      onClick={event => onClick(event.currentTarget)}
    >
      <span className="dm-nav-ico" aria-hidden="true">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

/** 从底部弹出的面板：标题行带关闭按钮，打开时焦点落在关闭按钮上 */
function Sheet({ label, onClose, testId, children }: {
  label: string;
  onClose: () => void;
  testId?: string;
  children: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
  }, []);
  return (
    <div className="dm-sheet" role="dialog" aria-modal="true" aria-label={label} data-testid={testId}>
      <div className="dm-sheet-h">
        <h2>{label}</h2>
        <button ref={closeRef} type="button" className="dm-close" aria-label="关闭" onClick={onClose}><X size={18} /></button>
      </div>
      {children}
    </div>
  );
}

interface DemoMobileNavProps {
  currentPage: string;
  onNavigate: (page: string) => void;
  onQuickAction: (action: DemoQuickAction) => void;
  /** 「我的视角 / 管理者视角」；不传（当前用户不是管理层）时「更多」里没有这一项 */
  viewSwitch?: DemoViewSwitch;
  /** 「更多」最下方的说明文字 */
  note?: string;
  /** 不显示的入口（例如只对管理员开放的「设置」） */
  hiddenPages?: readonly string[];
  /** 追加到「更多」里的入口，例如「帮助与更新说明」 */
  extraItems?: ReadonlyArray<{ page: string; label: string; icon: ReactNode }>;
}

export function DemoMobileNav({ currentPage, onNavigate, onQuickAction, viewSwitch, hiddenPages = [], extraItems = [], note }: DemoMobileNavProps) {
  /** 当前打开的面板：没有、「＋」的面板、「更多」抽屉 */
  const [panel, setPanel] = useState<'none' | 'quick' | 'more'>('none');
  /** 打开面板的按钮：面板关闭后把焦点还给它 */
  const opener = useRef<HTMLElement | null>(null);

  const close = useCallback(() => {
    setPanel('none');
    opener.current?.focus();
    opener.current = null;
  }, []);

  function openWith(next: 'quick' | 'more', trigger: HTMLButtonElement) {
    opener.current = trigger;
    setPanel(next);
  }

  useEscapeClose(panel !== 'none', close);

  // 面板打开时不让背后的页面跟着滚动；关闭或卸载时恢复
  useEffect(() => {
    if (panel === 'none') return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [panel]);

  const moreItems = [...MORE, ...extraItems].filter(item => !hiddenPages.includes(item.page));
  const moreActive = moreItems.some(item => item.page === currentPage);

  return (
    <>
      <nav className="dm-nav" aria-label="主导航">
        {TABS.slice(0, CREATE_AFTER).map(({ page, label, icon }) => (
          <NavButton key={page} active={currentPage === page} label={label} icon={icon} testId="demo-nav-entry" onClick={() => onNavigate(page)} />
        ))}

        {/* 凸起的「＋」：可点范围是整格，并向上延伸，罩住凸出的部分 */}
        <button
          type="button"
          className="dm-nav-btn dm-create"
          aria-haspopup="dialog"
          aria-expanded={panel === 'quick'}
          data-testid="demo-nav-create"
          onClick={event => openWith('quick', event.currentTarget)}
        >
          <span className="dm-fab" aria-hidden="true"><Plus size={26} /></span>
          <span>新建</span>
        </button>

        {TABS.slice(CREATE_AFTER).map(({ page, label, icon }) => (
          <NavButton key={page} active={currentPage === page} label={label} icon={icon} testId="demo-nav-entry" onClick={() => onNavigate(page)} />
        ))}

        <NavButton
          active={moreActive}
          label="更多"
          icon={<Menu size={22} />}
          testId="demo-nav-entry"
          expanded={panel === 'more'}
          onClick={trigger => openWith('more', trigger)}
        />
      </nav>

      {panel !== 'none' && <div className="dm-mask" aria-hidden="true" onClick={close} />}

      {panel === 'quick' && (
        <Sheet label="快速新建" onClose={close} testId="demo-quick-sheet">
          {QUICK_ACTIONS.map(action => (
            <button
              key={action.id}
              type="button"
              className="dm-row"
              data-testid="demo-quick-action"
              onClick={() => {
                close();
                onQuickAction(action.id);
              }}
            >
              <span className="dm-row-ico" aria-hidden="true">{action.icon}</span>
              <span className="dm-row-text">
                {action.label}
                <span className="dm-row-desc">{action.desc}</span>
              </span>
            </button>
          ))}
        </Sheet>
      )}

      {panel === 'more' && (
        <Sheet label="更多" onClose={close} testId="demo-more-sheet">
          {moreItems.map(({ page, label, icon }) => (
            <button
              key={page}
              type="button"
              className="dm-row"
              aria-current={currentPage === page ? 'page' : undefined}
                data-testid={page === 'admin' ? 'nav-settings' : page === 'help' ? 'nav-help' : undefined}
              onClick={() => {
                close();
                onNavigate(page);
              }}
            >
              <span className="dm-row-ico" aria-hidden="true">{icon}</span>
              <span className="dm-row-text">{label}</span>
            </button>
          ))}

          {viewSwitch && (
            <div className="dm-sec">
              <div className="dm-sec-title">视角</div>
              <div className="seg dm-seg">
                <button
                  type="button"
                  aria-pressed={viewSwitch.current === 'me'}
                  className={viewSwitch.current === 'me' ? 'on' : undefined}
                  onClick={() => viewSwitch.onChange('me')}
                >
                  我的视角
                </button>
                <button
                  type="button"
                  aria-pressed={viewSwitch.current === 'team'}
                  className={viewSwitch.current === 'team' ? 'on' : undefined}
                  onClick={() => viewSwitch.onChange('team')}
                >
                  管理者视角
                </button>
              </div>
            </div>
          )}

          {note && <div className="dm-note">{note}</div>}
        </Sheet>
      )}
    </>
  );
}
