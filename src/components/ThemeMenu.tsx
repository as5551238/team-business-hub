/**
 * 「主题」菜单：顶栏上一个带文字的「主题」按钮，点开后选择主题
 *
 * 列出五种主题：浅色、深色、跟随系统、施耐德风格主题、施耐德2027，当前选中的那一项有勾选标记。
 * 选了施耐德2027 时，菜单下方（菜单之外的一块）列出它的五个图层开关。
 * 点一项立即生效并收起；点击菜单外面、按 Esc 键、或者按 Tab 把焦点移到别处时收起。
 * 用键盘时：焦点在「主题」按钮上时按向下键打开菜单并落到当前项，上下键在各项之间移动。
 * 选了哪个主题由 useTheme 负责保存，这个组件自己不保存。
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Leaf, Monitor, Moon, Palette, Sun, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { THEME_LABELS, THEMES, type Theme, useTheme } from '@/hooks/useTheme';
import { SeLayerSwitches } from '@/components/se2027/SeLayerSwitches';

const THEME_ICONS: Record<Theme, LucideIcon> = { light: Sun, dark: Moon, system: Monitor, schneider: Leaf, se2027: Palette };

interface ThemeMenuProps {
  /** 加在「主题」按钮上的样式，例如指定它在多宽的屏幕上显示 */
  className?: string;
}

/** 菜单里的全部选项 */
function itemsOf(menu: HTMLDivElement | null): HTMLButtonElement[] {
  return menu ? Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')) : [];
}

/**
 * 把焦点移到菜单里的某一项。direction 是 1（向下）或 -1（向上），到头后绕到另一头。
 * 焦点还不在菜单里时，落到当前选中的那一项
 */
function focusItem(menu: HTMLDivElement | null, direction: 1 | -1) {
  const items = itemsOf(menu);
  if (items.length === 0) return;
  const current = items.findIndex(item => item === document.activeElement);
  if (current === -1) {
    const checked = items.findIndex(item => item.getAttribute('aria-checked') === 'true');
    (checked === -1 ? items[0] : items[checked])?.focus();
    return;
  }
  items[(current + direction + items.length) % items.length]?.focus();
}

export function ThemeMenu({ className }: ThemeMenuProps) {
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // 用键盘打开菜单时，菜单出现后把焦点移进去；用鼠标点开时不移，焦点留在按钮上
  const focusMenuRef = useRef(false);
  const triggerId = useId();
  const menuId = useId();
  const CurrentIcon = THEME_ICONS[theme];

  const close = useCallback((backToTrigger: boolean) => {
    setOpen(false);
    if (backToTrigger) triggerRef.current?.focus();
  }, []);

  // 点击菜单外面时收起（与项目里其他下拉菜单的做法相同）
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) setOpen(false);
    }
    if (open) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  // 按 Esc 键收起，焦点回到「主题」按钮
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') close(true); };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, close]);

  // 菜单出现后，如果是用键盘打开的，把焦点落到当前选中的那一项
  useEffect(() => {
    if (!open || !focusMenuRef.current) return;
    focusMenuRef.current = false;
    focusItem(menuRef.current, 1);
  }, [open]);

  function choose(value: Theme) {
    setTheme(value);
    close(true);
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        ref={triggerRef}
        id={triggerId}
        data-testid="theme-menu-trigger"
        aria-label="主题"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title="切换主题"
        className={cn(
          'inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-sm text-foreground hover:bg-muted transition-colors cursor-pointer whitespace-nowrap',
          className,
        )}
        onClick={() => setOpen(current => !current)}
        onKeyDown={e => {
          if (e.key !== 'ArrowDown') return;
          e.preventDefault();
          if (open) {
            focusItem(menuRef.current, 1);
          } else {
            focusMenuRef.current = true;
            setOpen(true);
          }
        }}
      >
        <CurrentIcon size={16} className="text-muted-foreground" aria-hidden="true" />
        <span>主题</span>
        <ChevronDown size={14} className="text-muted-foreground" aria-hidden="true" />
      </button>

      {open && (
        <div
          className={cn('absolute right-0 top-full mt-1 z-50', theme === 'se2027' ? 'min-w-[272px]' : 'min-w-[176px]')}
          // 键盘处理挂在整个下拉区域上：主题列表和下方的图层开关两部分都能响应
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); focusItem(menuRef.current, 1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); focusItem(menuRef.current, -1); }
            else if (e.key === 'Tab') {
              // 没有图层开关时与原来一样：按 Tab（含 Shift+Tab）离开时收起。
              // 有图层开关时，开关在菜单下方的另一块里：从最后一个开关再按 Tab、或在第一项上按 Shift+Tab（焦点离开整个下拉区域）时才收起
              const focusable = rootRef.current ? Array.from(rootRef.current.querySelectorAll<HTMLElement>('[role="menu"] button, [role="switch"]')) : [];
              const leaving = e.shiftKey ? e.target === focusable[0] : e.target === focusable[focusable.length - 1];
              if (theme !== 'se2027' || leaving) close(false);
            }
          }}
        >
        {/* 菜单里只放主题选项（读屏软件的菜单规范要求这样）；选了施耐德2027 时，图层开关放在菜单下方的另一块里 */}
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-labelledby={triggerId}
          data-testid="theme-menu"
          className="bg-card border border-border rounded-lg shadow-lg py-1"
        >
          {THEMES.map(value => {
            const isCurrent = value === theme;
            const Icon = THEME_ICONS[value];
            return (
              <button
                key={value}
                type="button"
                role="menuitemradio"
                aria-checked={isCurrent}
                data-testid={`theme-option-${value}`}
                className={cn(
                  'w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent transition-colors cursor-pointer',
                  isCurrent && 'text-primary font-medium',
                )}
                onClick={() => choose(value)}
              >
                <Icon size={16} className="shrink-0" aria-hidden="true" />
                <span className="flex-1">{THEME_LABELS[value]}</span>
                {/* 当前选中的主题：勾选标记只起装饰作用，读屏软件通过 aria-checked 得知 */}
                {isCurrent && <Check size={16} className="shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        {/* 选了施耐德2027：菜单下方列出它的图层开关。换到别的主题后开关不显示，但主题列表里始终有「施耐德2027」这一项 */}
        {theme === 'se2027' && (
          <div className="mt-1 bg-card border border-border rounded-lg shadow-lg px-3 py-2" data-testid="theme-menu-layers">
            <SeLayerSwitches testId="se27-layer-switches" />
          </div>
        )}
        </div>
      )}
    </div>
  );
}
