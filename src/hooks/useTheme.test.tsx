/**
 * 主题钩子
 * - 循环切换的顺序：浅色、深色、跟随系统、施耐德风格主题、施耐德2027，再回到浅色
 * - 施耐德2027：根元素带 data-theme="se2027"，按浅色显示；它的图层开关见 lib/themeLayers
 * - 保存到本机、从本机恢复（键名不变）
 * - 页面根元素上的标记：深色主题带 dark 类名；施耐德风格主题带 data-theme="schneider"，不带 dark 类名
 * - 施耐德风格主题按浅色显示；原来的三种主题行为不变
 * - 界面上显示的主题名称（themeDisplayName）：四种主题都写出自己的名字，浅色、深色可以带上「模式」两个字
 * - 页面上多处（主题菜单、手机「更多」抽屉等）共用同一份主题选择，任何一处切换后其余各处立即一致
 * - 读取、写入本机存储出错时的处理
 * - 施耐德风格主题的配色对比度（直接检查 index.css）
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { THEMES, themeDisplayName, useTheme } from './useTheme';
import { ThemeMenu } from '@/components/ThemeMenu';
import { setThemeLayer } from '@/lib/themeLayers';
import { startThemeRootSync } from './useTheme';

const STORAGE_KEY = 'tbh-theme';
const root = () => document.documentElement;

// jsdom 没有 matchMedia：这里替换成可以设置「系统是否偏好深色」、并且能通知变化的空实现
let systemPrefersDark = false;
const systemListeners = new Set<() => void>();
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockImplementation(() => ({
    get matches() { return systemPrefersDark; },
    addEventListener: (_type: string, listener: () => void) => { systemListeners.add(listener); },
    removeEventListener: (_type: string, listener: () => void) => { systemListeners.delete(listener); },
  })),
});

/** 系统的深色偏好发生变化 */
function systemPreferenceChanges() {
  act(() => { systemListeners.forEach(listener => listener()); });
}

beforeEach(() => {
  localStorage.clear();
  systemPrefersDark = false;
  systemListeners.clear();
  root().classList.remove('dark');
  root().removeAttribute('data-theme');
  root().removeAttribute('data-se27');
});
afterEach(() => { cleanup(); localStorage.clear(); });

describe('循环切换', () => {
  it('顺序是浅色、深色、跟随系统、施耐德风格主题、施耐德2027，再回到浅色', () => {
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme('light'));
    const seen: string[] = [];
    for (let step = 0; step < 6; step++) {
      act(() => result.current.toggleTheme());
      seen.push(result.current.theme);
    }
    expect(seen).toEqual(['dark', 'system', 'schneider', 'se2027', 'light', 'dark']);
  });

  it('主题列表的顺序与循环切换的顺序相同', () => {
    expect(THEMES).toEqual(['light', 'dark', 'system', 'schneider', 'se2027']);
  });
});

describe('保存到本机、从本机恢复', () => {
  it('选择的主题用原来的键名 tbh-theme 保存', () => {
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme('dark'));
    expect(localStorage.getItem(STORAGE_KEY)).toBe('dark');
    act(() => result.current.setTheme('schneider'));
    expect(localStorage.getItem(STORAGE_KEY)).toBe('schneider');
  });

  it.each(['light', 'dark', 'system', 'schneider', 'se2027'] as const)('打开页面时恢复上次保存的主题（%s）', saved => {
    localStorage.setItem(STORAGE_KEY, saved);
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe(saved);
  });

  it('没有保存过、或者保存的值不认识时，用跟随系统', () => {
    expect(renderHook(() => useTheme()).result.current.theme).toBe('system');
    cleanup();
    localStorage.setItem(STORAGE_KEY, 'something-else');
    expect(renderHook(() => useTheme()).result.current.theme).toBe('system');
  });

  it('保存的值无法识别时（大小写不同、带空格、空字符串、不是主题名）都按「跟随系统」处理', () => {
    for (const raw of ['', 'LIGHT', ' dark', 'null', '2', '"dark"']) {
      localStorage.setItem(STORAGE_KEY, raw);
      cleanup();
      expect(renderHook(() => useTheme()).result.current.theme).toBe('system');
    }
  });
});

describe('多处共用同一份主题选择', () => {
  it('一个地方选择了主题，另一个地方立即跟着变化；反过来也一样', () => {
    const { result } = renderHook(() => ({ menu: useTheme(), sheet: useTheme() }));
    expect(result.current.sheet.theme).toBe('system');

    // 在主题菜单里选择深色
    act(() => result.current.menu.setTheme('dark'));
    expect(result.current.menu.theme).toBe('dark');
    expect(result.current.sheet.theme).toBe('dark');

    // 在另一处循环切换：深色的下一种是跟随系统
    act(() => result.current.sheet.toggleTheme());
    expect(result.current.menu.theme).toBe('system');
    expect(result.current.sheet.theme).toBe('system');
  });

  it('页面上显示主题名称的地方，在主题菜单里选择后立即显示新的名称', () => {
    function ThemeLabel() {
      const { theme } = useTheme();
      return <span data-testid="theme-label">{themeDisplayName(theme)}</span>;
    }
    render(
      <>
        <ThemeMenu />
        <ThemeLabel />
      </>,
    );
    expect(screen.getByTestId('theme-label').textContent).toBe('跟随系统');

    fireEvent.click(screen.getByTestId('theme-menu-trigger'));
    fireEvent.click(screen.getByRole('menuitemradio', { name: '深色' }));

    expect(screen.getByTestId('theme-label').textContent).toBe('深色');
    // 已经收起的菜单再打开时，勾选的也是深色
    fireEvent.click(screen.getByTestId('theme-menu-trigger'));
    expect(screen.getByRole('menuitemradio', { name: '深色' }).getAttribute('aria-checked')).toBe('true');
  });

  it('主题菜单没有打开时，别处切换了主题，再打开菜单显示的是新的主题', () => {
    function ThemeSwitch() {
      const { toggleTheme } = useTheme();
      return <button type="button" onClick={toggleTheme}>切换主题</button>;
    }
    render(
      <>
        <ThemeMenu />
        <ThemeSwitch />
      </>,
    );

    // 跟随系统切换到施耐德风格主题
    fireEvent.click(screen.getByRole('button', { name: '切换主题' }));
    fireEvent.click(screen.getByTestId('theme-menu-trigger'));

    expect(screen.getByRole('menuitemradio', { name: '施耐德风格主题' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('menuitemradio', { name: '跟随系统' }).getAttribute('aria-checked')).toBe('false');
  });

  it('一个地方不再使用主题（例如关掉了窗口）后，其余地方照常一起变化', () => {
    const first = renderHook(() => useTheme());
    const second = renderHook(() => useTheme());
    first.unmount();

    act(() => second.result.current.setTheme('dark'));

    expect(localStorage.getItem(STORAGE_KEY)).toBe('dark');
    // 之后新打开的地方读到的也是深色
    cleanup();
    expect(renderHook(() => useTheme()).result.current.theme).toBe('dark');
  });
});

describe('本机存储出错时的处理', () => {
  it('浏览器不允许读取本机存储时按「跟随系统」处理，不抛出错误', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('不允许读取'); });
    try {
      const { result } = renderHook(() => useTheme());
      expect(result.current.theme).toBe('system');
      expect(result.current.resolved).toBe('light');
    } finally {
      getItem.mockRestore();
    }
  });

  it('浏览器不允许写入时，选择仍然生效（各个地方一致），不抛出错误', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('存储已满'); });
    const { result } = renderHook(() => ({ menu: useTheme(), sheet: useTheme() }));
    try {
      expect(() => act(() => result.current.menu.setTheme('dark'))).not.toThrow();
      expect(result.current.menu.theme).toBe('dark');
      expect(result.current.sheet.theme).toBe('dark');
      expect(root().classList.contains('dark')).toBe(true);
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    } finally {
      setItem.mockRestore();
      // 存储恢复可用后重新保存一次，免得这次没写进去的选择留到后面的测试里
      act(() => result.current.menu.setTheme('light'));
      cleanup();
    }
    expect(localStorage.getItem(STORAGE_KEY)).toBe('light');
    expect(renderHook(() => useTheme()).result.current.theme).toBe('light');
  });
});

describe('页面根元素上的标记', () => {
  it('深色主题：根元素带 dark 类名，没有 data-theme 标记', () => {
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme('dark'));
    expect(root().classList.contains('dark')).toBe(true);
    expect(root().getAttribute('data-theme')).toBeNull();
  });

  it('浅色主题：根元素不带 dark 类名', () => {
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme('light'));
    expect(root().classList.contains('dark')).toBe(false);
    expect(result.current.resolved).toBe('light');
  });

  it('施耐德风格主题：根元素带 data-theme="schneider"，不带 dark 类名', () => {
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme('schneider'));
    expect(root().getAttribute('data-theme')).toBe('schneider');
    expect(root().classList.contains('dark')).toBe(false);
  });

  it('从施耐德风格主题换回其他主题后，data-theme 标记被去掉', () => {
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme('schneider'));
    act(() => result.current.setTheme('light'));
    expect(root().getAttribute('data-theme')).toBeNull();
  });
});

describe('施耐德风格主题按浅色显示', () => {
  it('系统偏好是深色时，实际显示仍然是浅色', () => {
    systemPrefersDark = true;
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme('schneider'));
    expect(result.current.resolved).toBe('light');
    expect(root().classList.contains('dark')).toBe(false);
  });

  it('跟随系统时，系统偏好是深色就显示深色（原来的行为不变）', () => {
    systemPrefersDark = true;
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('system');
    expect(result.current.resolved).toBe('dark');
    expect(root().classList.contains('dark')).toBe(true);
  });

  it('系统的深色偏好发生变化时，只有跟随系统的主题跟着变', () => {
    const { result } = renderHook(() => useTheme());
    // 跟随系统：系统偏好深色后变成深色
    systemPrefersDark = true;
    systemPreferenceChanges();
    expect(root().classList.contains('dark')).toBe(true);

    // 换成施耐德风格主题：系统偏好再变化也不受影响
    act(() => result.current.setTheme('schneider'));
    systemPrefersDark = false;
    systemPreferenceChanges();
    systemPrefersDark = true;
    systemPreferenceChanges();
    expect(root().classList.contains('dark')).toBe(false);
    expect(root().getAttribute('data-theme')).toBe('schneider');

    // 换成浅色：同样不受影响
    act(() => result.current.setTheme('light'));
    systemPreferenceChanges();
    expect(root().classList.contains('dark')).toBe(false);
  });
});

/* ================= 界面上显示的主题名称 ================= */

describe('主题显示的名称', () => {
  it('五种主题都显示自己的名字，施耐德风格主题和施耐德2027 不会显示成别的主题', () => {
    expect(THEMES.map(theme => themeDisplayName(theme))).toEqual(['浅色', '深色', '跟随系统', '施耐德风格主题', '施耐德2027']);
  });

  it('说「模式」时，只有浅色、深色后面加「模式」，其余三种不变', () => {
    expect(THEMES.map(theme => themeDisplayName(theme, true))).toEqual(['浅色模式', '深色模式', '跟随系统', '施耐德风格主题', '施耐德2027']);
  });
});

/* ================= 施耐德风格主题的配色 ================= */

interface Rgb { r: number; g: number; b: number }

/** 从样式表里取出一个选择器块里定义的全部变量 */
function blockOf(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  if (start === -1) throw new Error(`样式表里没有找到 ${selector}`);
  const open = css.indexOf('{', start);
  const end = css.indexOf('}', open);
  const vars: Record<string, string> = {};
  for (const part of css.slice(open + 1, end).split(';')) {
    const match = part.match(/(--[\w-]+)\s*:\s*(.+?)\s*$/);
    if (match) vars[match[1]] = match[2];
  }
  return vars;
}

/** 「色相 饱和度 亮度」（不含逗号）或 #rrggbb 的颜色换成红绿蓝 */
function parse(color: string): Rgb {
  if (color.startsWith('#')) {
    return { r: parseInt(color.slice(1, 3), 16), g: parseInt(color.slice(3, 5), 16), b: parseInt(color.slice(5, 7), 16) };
  }
  const [h, s, l] = color.split(/\s+/).map(part => Number(part.replace('%', '')));
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const value = l / 100 - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
    return Math.round(value * 255);
  };
  return { r: channel(0), g: channel(8), b: channel(4) };
}

/** WCAG 对比度：1 表示没有差别，越大越看得清 */
function contrast(first: string, second: string): number {
  const luminance = ({ r, g, b }: Rgb) => {
    const channel = (v: number) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const [high, low] = [luminance(parse(first)), luminance(parse(second))].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

// 测试从项目根目录运行：直接读取 src/index.css
const css = readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
const schneider = blockOf(css, ':root[data-theme="schneider"]');

describe('施耐德风格主题的配色', () => {
  it('样式表里有这套主题，变量与默认主题一一对应，没有遗漏', () => {
    const defaults = Object.keys(blockOf(css, ':root'));
    expect(defaults.length).toBeGreaterThan(20);
    for (const name of defaults) expect(schneider[name]).toBeTruthy();
  });

  it('默认主题和深色主题的主色没有变', () => {
    expect(blockOf(css, ':root')['--primary']).toBe('221.2 83.2% 53.3%');
    expect(blockOf(css, '.dark')['--primary']).toBe('217.2 91.2% 59.8%');
  });

  it('主按钮上的白字对比度足够（不低于 7）', () => {
    expect(contrast(schneider['--primary'], schneider['--primary-foreground'])).toBeGreaterThanOrEqual(7);
  });

  it.each(['success', 'warning', 'info', 'destructive'])('状态色 %s：上面的白字、白底上的彩色字都看得清', name => {
    expect(contrast(schneider[`--${name}`], schneider[`--${name}-foreground`])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(schneider[`--${name}`], schneider['--card'])).toBeGreaterThanOrEqual(4.5);
  });

  it('正文、次要文字和主色文字在页面底色、卡片上都看得清', () => {
    expect(contrast(schneider['--foreground'], schneider['--background'])).toBeGreaterThanOrEqual(7);
    expect(contrast(schneider['--foreground'], schneider['--card'])).toBeGreaterThanOrEqual(7);
    expect(contrast(schneider['--muted-foreground'], schneider['--card'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(schneider['--muted-foreground'], schneider['--background'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(schneider['--muted-foreground'], schneider['--muted'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(schneider['--primary'], schneider['--card'])).toBeGreaterThanOrEqual(4.5);
  });

  it('侧边栏是深绿色，上面的浅色字看得清', () => {
    expect(contrast(schneider['--sidebar-foreground'], schneider['--sidebar'])).toBeGreaterThanOrEqual(7);
    expect(contrast(schneider['--sidebar-foreground'], schneider['--sidebar-accent'])).toBeGreaterThanOrEqual(7);
    // 侧边栏里选中的那一项，文字颜色是写死的白色
    expect(contrast(schneider['--primary-foreground'], schneider['--sidebar-accent'])).toBeGreaterThanOrEqual(4.5);
  });
});


/* ================= 施耐德2027 ================= */

describe('施耐德2027', () => {
  it('选择后根元素带 data-theme="se2027"，不带 dark 类名', () => {
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme('se2027'));
    expect(root().getAttribute('data-theme')).toBe('se2027');
    expect(root().classList.contains('dark')).toBe(false);
    expect(localStorage.getItem(STORAGE_KEY)).toBe('se2027');
  });

  it('按浅色显示：系统偏好是深色时也不带 dark 类名，系统偏好再变化也不受影响', () => {
    systemPrefersDark = true;
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme('se2027'));
    expect(result.current.resolved).toBe('light');
    expect(root().classList.contains('dark')).toBe(false);
    systemPreferenceChanges();
    expect(root().classList.contains('dark')).toBe(false);
  });

  it('从施耐德2027 换回其他主题后，data-theme 标记被去掉', () => {
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme('se2027'));
    act(() => result.current.setTheme('light'));
    expect(root().getAttribute('data-theme')).toBeNull();
  });

  it('根元素上的 data-se27 列出当前显示的图层：关闭某一层后立即更新，换到别的主题后去掉，开关的选择保留', () => {
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme('se2027'));
    expect(root().getAttribute('data-se27')).toBe('nav band growth hub charts');
    act(() => { setThemeLayer('band', false); });
    expect(root().getAttribute('data-se27')).toBe('nav growth hub charts');
    act(() => result.current.setTheme('light'));
    expect(root().getAttribute('data-se27')).toBeNull();
    act(() => result.current.setTheme('se2027'));
    expect(root().getAttribute('data-se27')).toBe('nav growth hub charts');
    act(() => { setThemeLayer('band', true); });
    expect(root().getAttribute('data-se27')).toBe('nav band growth hub charts');
  });

  it('应用启动时的同步：不依赖界面上显示了哪个组件，启动后根元素就带上主题和图层标记，之后跟着变化；取消后不再跟着变化', () => {
    localStorage.setItem(STORAGE_KEY, 'se2027');
    const stop = startThemeRootSync();
    expect(root().getAttribute('data-theme')).toBe('se2027');
    expect(root().getAttribute('data-se27')).toBe('nav band growth hub charts');
    act(() => { setThemeLayer('band', false); });
    expect(root().getAttribute('data-se27')).toBe('nav growth hub charts');
    act(() => { setThemeLayer('band', true); });
    stop();
    act(() => { setThemeLayer('nav', false); });
    expect(root().getAttribute('data-se27')).toBe('nav band growth hub charts');
    act(() => { setThemeLayer('nav', true); });
  });

  it('应用启动时的同步：系统偏好是深色、主题是跟随时，启动后带 dark 类名', () => {
    systemPrefersDark = true;
    localStorage.setItem(STORAGE_KEY, 'system');
    const stop = startThemeRootSync();
    expect(root().classList.contains('dark')).toBe(true);
    expect(root().getAttribute('data-theme')).toBeNull();
    stop();
  });

  it('没有选施耐德2027 时，根元素上没有 data-se27', () => {
    const { result } = renderHook(() => useTheme());
    act(() => { setThemeLayer('band', false); });
    act(() => result.current.setTheme('schneider'));
    expect(root().getAttribute('data-se27')).toBeNull();
    act(() => { setThemeLayer('band', true); });
  });
});

describe('施耐德2027 的配色', () => {
  const se2027 = blockOf(css, ':root[data-theme="se2027"]');

  it('样式表里有这套主题，变量与默认主题一一对应，没有遗漏', () => {
    const defaults = Object.keys(blockOf(css, ':root'));
    expect(defaults.length).toBeGreaterThan(20);
    for (const name of defaults) expect(se2027[name]).toBeTruthy();
  });

  it('页面底色是浅灰、侧栏是墨黑；按钮和绿色文字用深绿（亮绿不用作白底上的文字）', () => {
    expect(se2027['--primary']).toBe('140 100% 18%');
    expect(se2027['--ring']).toBe('139 100% 25.1%');
  });

  it('主按钮上的白字对比度足够（不低于 7）', () => {
    expect(contrast(se2027['--primary'], se2027['--primary-foreground'])).toBeGreaterThanOrEqual(7);
  });

  it.each(['success', 'warning', 'info', 'destructive'])('状态色 %s：上面的白字、白底上的彩色字都看得清', name => {
    expect(contrast(se2027[`--${name}`], se2027[`--${name}-foreground`])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(se2027[`--${name}`], se2027['--card'])).toBeGreaterThanOrEqual(4.5);
  });

  it('正文、次要文字和主色文字在页面底色、卡片上都看得清', () => {
    expect(contrast(se2027['--foreground'], se2027['--background'])).toBeGreaterThanOrEqual(7);
    expect(contrast(se2027['--foreground'], se2027['--card'])).toBeGreaterThanOrEqual(7);
    expect(contrast(se2027['--muted-foreground'], se2027['--card'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(se2027['--muted-foreground'], se2027['--background'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(se2027['--muted-foreground'], se2027['--muted'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(se2027['--primary'], se2027['--card'])).toBeGreaterThanOrEqual(4.5);
  });

  it('侧边栏是墨黑色，上面的浅色字看得清', () => {
    expect(contrast(se2027['--sidebar-foreground'], se2027['--sidebar'])).toBeGreaterThanOrEqual(7);
    expect(contrast(se2027['--sidebar-foreground'], se2027['--sidebar-accent'])).toBeGreaterThanOrEqual(7);
    expect(contrast(se2027['--primary-foreground'], se2027['--sidebar-accent'])).toBeGreaterThanOrEqual(4.5);
  });
});
