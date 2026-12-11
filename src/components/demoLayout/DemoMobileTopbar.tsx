/**
 * 新布局（试用）手机版的顶部标题栏（屏幕宽度小于 768 像素时显示，见 DemoShell）
 *
 * 只有两样：左边是品牌，右边是「布局」入口。点「布局」在标题栏下方展开一个小面板，
 * 可以在「现有布局 / 新布局（试用）」之间切换（切换方式与左侧栏相同，名称也取自同一处）。左侧栏里的两组切换控件和
 * 导航按钮不再平铺在顶部。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { NAV_LAYOUT_LABELS, type NavLayout } from '@/lib/navLayout';
import { useEscapeClose } from './DemoBoardView';

/** 两个布局选项：顺序是现有布局、新布局（试用），名称与应用其他地方相同（lib/navLayout） */
const LAYOUT_OPTIONS: ReadonlyArray<[NavLayout, string]> = [['current', NAV_LAYOUT_LABELS.current], ['optimized', NAV_LAYOUT_LABELS.optimized]];

interface DemoMobileTopbarProps {
  layout: NavLayout;
  /** 切换布局。选中的就是当前布局时，外壳不会重复切换 */
  onLayoutChange: (target: NavLayout) => void;
}

export function DemoMobileTopbar({ layout, onLayoutChange }: DemoMobileTopbarProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  /** 当前布局对应的选项：面板打开时焦点落在它上面 */
  const current = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    // 面板关闭后把焦点还给「布局」按钮
    trigger.current?.focus();
  }, []);

  useEscapeClose(open, close);

  useEffect(() => {
    if (open) current.current?.focus();
  }, [open]);

  return (
    <>
      <header className="dm-top">
        <div className="dm-brand"><b>T</b>TBH</div>
        <button
          ref={trigger}
          type="button"
          className="dm-top-btn"
          aria-haspopup="dialog"
          aria-expanded={open}
          data-testid="demo-mobile-layout"
          onClick={() => (open ? close() : setOpen(true))}
        >
          布局
        </button>
      </header>

      {open && (
        <>
          <div className="dm-mask" aria-hidden="true" onClick={close} />
          <div className="dm-pop" role="dialog" aria-label="布局" data-testid="demo-mobile-layout-panel">
            <div className="dm-sheet-h">
              <h2>布局</h2>
              <button type="button" className="dm-close" aria-label="关闭" onClick={close}><X size={18} /></button>
            </div>
            <div className="seg dm-seg">
              {LAYOUT_OPTIONS.map(([value, label]) => (
                <button
                  key={value}
                  ref={layout === value ? current : undefined}
                  type="button"
                  aria-pressed={layout === value}
                  className={layout === value ? 'on' : undefined}
                  data-testid={value === 'current' ? 'nav-layout-toggle-current' : 'nav-layout-toggle'}
                  onClick={() => {
                    close();
                    onLayoutChange(value);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </>
  );
}
