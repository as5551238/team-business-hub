/**
 * 施耐德2027 的图层开关界面，几处共用同一套：
 * - 电脑端顶栏的主题菜单（选了施耐德2027 时显示在菜单下方）；
 * - 新布局（试用）的「外观」弹窗（侧栏和手机「更多」里的入口，所有角色都能打开）；
 * - 管理中心 › 设置页末尾、手机「我的 › 外观」。
 * 开关在关闭状态时轨道用较深的灰色（与白底对比度 4.8:1），每一行的高度不小于 36 像素，方便手指点按。
 *
 * 不论当前选的是哪个主题，开关都能操作：换到别的主题时图层不显示，但选择保留。
 * 开关状态由 lib/themeLayers 保存，这个组件自己不保存。
 */
import { useEffect, useId, useRef } from 'react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { THEME_LABELS, THEMES, useTheme, type Theme } from '@/hooks/useTheme';
import { THEME_LAYER_DESCRIPTIONS, THEME_LAYER_KEYS, THEME_LAYER_LABELS, setSidebarStyle, setThemeLayer, useSidebarStyle, useThemeLayers, type SidebarStyle } from '@/lib/themeLayers';
import { UiDensityPicker } from '@/components/UiDensityPicker';

function Switch({ on, onChange, label, testId }: { on: boolean; onChange: (value: boolean) => void; label: string; testId: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      data-testid={testId}
      onClick={() => onChange(!on)}
      style={{ width: 38, height: 22, borderRadius: 999, background: on ? '#008029' : '#64748b', position: 'relative', border: 0, cursor: 'pointer', flex: '0 0 auto', padding: 0 }}
    >
      <span style={{ position: 'absolute', top: 2, left: on ? 18 : 2, width: 18, height: 18, borderRadius: '50%', background: '#fff', transition: 'left .15s' }} />
    </button>
  );
}

/** 侧栏风格：黑色品牌（默认）或白色门户。只在选了施耐德2027 时显示 */
function SidebarStylePicker() {
  const sidebar = useSidebarStyle();
  const options: [SidebarStyle, string][] = [['dark', '黑色品牌'], ['light', '白色门户']];
  return (
    <div className="mb-3" data-testid="se27-sidebar-style">
      <p className="text-sm mb-1.5">侧栏风格</p>
      <div role="radiogroup" aria-label="侧栏风格" className="grid grid-cols-2 gap-2">
        {options.map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={sidebar === value}
            data-testid={`se27-sidebar-${value}`}
            onClick={() => setSidebarStyle(value)}
            className={`text-left text-sm px-3 py-2 rounded-lg border ${sidebar === value ? 'border-primary text-primary bg-primary/5 font-medium' : 'border-border hover:bg-muted'}`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 五个图层的开关列表 */
export function SeLayerSwitches({ testId = 'se27-layer-switches' }: { testId?: string }) {
  const layers = useThemeLayers();
  const { theme } = useTheme();
  return (
    <div data-testid={testId} className="space-y-2">
      <p className="text-xs text-muted-foreground">
        {theme === 'se2027'
          ? '每一层都可以单独关闭，关闭后对应内容从界面上消失。设置只保存在本机。'
          : '选择「施耐德2027」主题后生效；现在也可以先把各层调好。'}
      </p>
      {/* 侧栏风格属于「导航外观」图层：这一层关闭时选择它没有效果，所以不显示 */}
      {theme === 'se2027' && layers.nav && <SidebarStylePicker />}
      {THEME_LAYER_KEYS.map(key => (
        <label key={key} className="flex min-h-9 items-center justify-between gap-3 text-sm">
          <span>{THEME_LAYER_LABELS[key]}<span className="sr-only">：{THEME_LAYER_DESCRIPTIONS[key]}</span></span>
          <Switch on={layers[key]} onChange={value => setThemeLayer(key, value)} label={THEME_LAYER_LABELS[key]} testId={`se27-layer-${key}`} />
        </label>
      ))}
    </div>
  );
}

/** 「外观」弹窗：选择主题、调整施耐德2027 的图层 */
export function ThemeAppearanceDialog({ onClose }: { onClose: () => void }) {
  const { theme, setTheme } = useTheme();
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // 模态弹窗：焦点留在弹窗里（按 Tab 不会跑到弹窗后面），关闭后回到打开它的位置；按 Esc 关闭
  useFocusTrap(dialogRef, true, { initialFocusSelector: '[data-appearance-close]' });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4"
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      data-testid="appearance-overlay"
    >
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="appearance-dialog" className="w-full max-w-md max-h-[86vh] overflow-y-auto rounded-2xl bg-card text-card-foreground border border-border p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-base font-semibold">外观</h2>
          <button type="button" data-appearance-close onClick={onClose} className="text-sm px-3 py-1.5 rounded-lg border border-border hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">关闭</button>
        </div>
        <div>
          <p className="text-sm font-medium mb-2">主题</p>
          <div role="radiogroup" aria-label="主题" className="grid grid-cols-2 gap-2">
            {THEMES.map((value: Theme) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={theme === value}
                data-testid={`appearance-theme-${value}`}
                onClick={() => setTheme(value)}
                className={`text-left text-sm px-3 py-2 rounded-lg border ${theme === value ? 'border-primary text-primary bg-primary/5 font-medium' : 'border-border hover:bg-muted'}`}
              >
                {THEME_LABELS[value]}
              </button>
            ))}
          </div>
        </div>
        <div>
          <UiDensityPicker />
          <p className="text-xs text-muted-foreground mt-1.5">紧凑时文字和间距约小 6%，一屏能看到更多内容；觉得小可以改回舒适大小。</p>
        </div>
        <div className="border-t border-border pt-4">
          <p className="text-sm font-medium mb-2">施耐德2027 的图层</p>
          <SeLayerSwitches />
        </div>
      </div>
    </div>
  );
}

/** 管理中心 › 设置页里的一节 */
export function SeLayerSwitchSection() {
  return (
    <section className="bg-card border border-border rounded-xl p-4 space-y-3" data-testid="se27-section">
      <div className="text-sm font-semibold">文字大小与施耐德2027 的图层</div>
      <UiDensityPicker />
      <SeLayerSwitches />
    </section>
  );
}
