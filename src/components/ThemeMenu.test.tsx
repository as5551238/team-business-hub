/**
 * 顶栏上的「主题」菜单
 * - 展示：按钮上写着「主题」；点开后列出四种主题，当前选中的那一项有标记
 * - 选择：点一项立即生效（页面根元素、本机保存）并收起
 * - 收起：再点一下按钮、点击菜单外面、按 Esc 键、按 Tab 键
 * - 键盘：焦点在按钮上时按向下键打开菜单并落到当前项，上下键在各项之间移动
 * - 主题选择只有一份：在菜单里选择后，页面上其他显示主题的地方立即一致；其他地方切换后，菜单里打勾的一项也立即更新
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeMenu } from './ThemeMenu';
import { themeDisplayName, useTheme } from '@/hooks/useTheme';
import { setThemeLayer } from '@/lib/themeLayers';

const STORAGE_KEY = 'tbh-theme';

// jsdom 没有 matchMedia：主题钩子会用到，这里替换成空实现（系统偏好浅色）
Object.defineProperty(window, 'matchMedia', {
  writable: true, configurable: true,
  value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
});

const root = () => document.documentElement;
const trigger = () => screen.getByTestId('theme-menu-trigger');
const menu = () => screen.getByTestId('theme-menu');
const option = (name: string) => screen.getByRole('menuitemradio', { name });
const optionNames = () => screen.getAllByRole('menuitemradio').map(item => item.textContent);
/** 带选中标记的选项 */
const checkedNames = () => screen.getAllByRole('menuitemradio').filter(item => item.getAttribute('aria-checked') === 'true').map(item => item.textContent);

beforeEach(() => {
  localStorage.clear();
  root().classList.remove('dark');
  root().removeAttribute('data-theme');
});
afterEach(() => { cleanup(); localStorage.clear(); });

describe('主题菜单：展示', () => {
  it('按钮上写着「主题」，说明点开后是一个菜单；平时菜单不显示', () => {
    render(<ThemeMenu />);
    expect(trigger().textContent).toContain('主题');
    expect(trigger().getAttribute('aria-label')).toBe('主题');
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('点一下展开，列出五种主题：浅色、深色、跟随系统、施耐德风格主题、施耐德2027', () => {
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    expect(menu()).toBeTruthy();
    expect(optionNames()).toEqual(['浅色', '深色', '跟随系统', '施耐德风格主题', '施耐德2027']);
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    // 菜单的名字来自「主题」按钮
    expect(menu().getAttribute('aria-labelledby')).toBe(trigger().id);
  });

  it('没有选择过时，当前是跟随系统', () => {
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    expect(option('跟随系统').getAttribute('aria-checked')).toBe('true');
    expect(checkedNames()).toEqual(['跟随系统']);
  });

  it('当前选中的主题有标记，其余四项没有', () => {
    localStorage.setItem(STORAGE_KEY, 'schneider');
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    expect(option('施耐德风格主题').getAttribute('aria-checked')).toBe('true');
    for (const name of ['浅色', '深色', '跟随系统', '施耐德2027']) expect(option(name).getAttribute('aria-checked')).toBe('false');
  });

  it('可以指定按钮在多宽的屏幕上显示（电脑顶栏用）', () => {
    render(<ThemeMenu className="hidden md:flex" />);
    expect(trigger().className).toContain('hidden');
    expect(trigger().className).toContain('md:flex');
  });
});

describe('主题菜单：选择', () => {
  it('点一项立即生效并收起：页面变成对应的主题，并且保存到本机', () => {
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    fireEvent.click(option('深色'));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(root().classList.contains('dark')).toBe(true);
    expect(localStorage.getItem(STORAGE_KEY)).toBe('dark');
  });

  it('再次打开时，刚才选的那一项有标记', () => {
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    fireEvent.click(option('深色'));
    fireEvent.click(trigger());
    expect(option('深色').getAttribute('aria-checked')).toBe('true');
    expect(option('跟随系统').getAttribute('aria-checked')).toBe('false');
  });

  it('选施耐德风格主题：根元素带上标记，不带深色主题的类名', () => {
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    fireEvent.click(option('施耐德风格主题'));
    expect(root().getAttribute('data-theme')).toBe('schneider');
    expect(root().classList.contains('dark')).toBe(false);
    expect(localStorage.getItem(STORAGE_KEY)).toBe('schneider');

    // 再换成浅色：标记被去掉
    fireEvent.click(trigger());
    fireEvent.click(option('浅色'));
    expect(root().getAttribute('data-theme')).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBe('light');
  });

  it('选择之后焦点回到「主题」按钮', () => {
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    fireEvent.click(option('浅色'));
    expect(document.activeElement).toBe(trigger());
  });
});

describe('主题菜单：收起', () => {
  it('再点一下「主题」按钮收起', () => {
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    expect(menu()).toBeTruthy();
    fireEvent.click(trigger());
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('点击菜单外面时收起；点在菜单里面不收起', () => {
    render(
      <>
        <div data-testid="outside">页面上的其他内容</div>
        <ThemeMenu />
      </>,
    );
    fireEvent.click(trigger());
    fireEvent.mouseDown(menu());
    expect(menu()).toBeTruthy();
    fireEvent.mouseDown(screen.getByTestId('outside'));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('按 Esc 键收起，焦点回到「主题」按钮', () => {
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    act(() => option('深色').focus());
    expect(document.activeElement).toBe(option('深色'));

    fireEvent.keyDown(option('深色'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('菜单没打开时，按 Esc 键不做任何事', () => {
    render(<ThemeMenu />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
  });

  it('按 Tab 键把焦点移到别处时收起', () => {
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    act(() => option('深色').focus());
    fireEvent.keyDown(option('深色'), { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('没有图层开关时：在第一项上按 Shift+Tab 离开，也收起', () => {
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    act(() => option('浅色').focus());
    fireEvent.keyDown(option('浅色'), { key: 'Tab', shiftKey: true });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('选了施耐德2027 时：从主题列表的最后一项按 Tab，焦点移到下方的图层开关，菜单不收起；在最后一个开关上再按 Tab 才收起', () => {
    localStorage.setItem(STORAGE_KEY, 'se2027');
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    act(() => option('施耐德2027').focus());
    fireEvent.keyDown(option('施耐德2027'), { key: 'Tab' });
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(screen.getByTestId('theme-menu-layers')).toBeTruthy();
    const lastSwitch = screen.getByTestId('se27-layer-charts');
    act(() => lastSwitch.focus());
    fireEvent.keyDown(lastSwitch, { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByTestId('theme-menu-layers')).toBeNull();
  });

  it('选了施耐德2027 时：在第一项上按 Shift+Tab 离开，菜单收起', () => {
    localStorage.setItem(STORAGE_KEY, 'se2027');
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    act(() => option('浅色').focus());
    fireEvent.keyDown(option('浅色'), { key: 'Tab', shiftKey: true });
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('主题菜单：主题选择只有一份', () => {
  /** 页面上另一处显示当前主题名称的地方 */
  function ThemeLabel() {
    const { theme } = useTheme();
    return <output data-testid="theme-label">{themeDisplayName(theme)}</output>;
  }
  /** 页面上另一处可以切换主题的地方 */
  function ThemeToggle() {
    const { toggleTheme } = useTheme();
    return <button type="button" onClick={toggleTheme}>切换主题</button>;
  }

  it('在菜单里选择主题后，页面上另一处显示的主题名称立即一致', () => {
    render(
      <>
        <ThemeMenu />
        <ThemeLabel />
      </>,
    );
    expect(screen.getByTestId('theme-label').textContent).toBe('跟随系统');

    fireEvent.click(trigger());
    fireEvent.click(option('施耐德风格主题'));

    expect(screen.getByTestId('theme-label').textContent).toBe('施耐德风格主题');
  });

  it('在页面的其他地方切换了主题，菜单里打勾的一项立即更新', () => {
    render(
      <>
        <ThemeMenu />
        <ThemeToggle />
      </>,
    );
    fireEvent.click(trigger());
    expect(checkedNames()).toEqual(['跟随系统']);
    // 页面另一处切换：跟随系统的下一种是施耐德风格主题
    fireEvent.click(screen.getByRole('button', { name: '切换主题' }));

    expect(checkedNames()).toEqual(['施耐德风格主题']);
    expect(localStorage.getItem(STORAGE_KEY)).toBe('schneider');
  });
});

describe('主题菜单：用键盘操作', () => {
  it('焦点在「主题」按钮上时按向下键，打开菜单并落到当前选中的那一项', () => {
    localStorage.setItem(STORAGE_KEY, 'dark');
    render(<ThemeMenu />);
    act(() => trigger().focus());
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    expect(menu()).toBeTruthy();
    expect(document.activeElement).toBe(option('深色'));
  });

  it('菜单已经打开时，在按钮上按向下键，焦点落到当前选中的那一项', () => {
    localStorage.setItem(STORAGE_KEY, 'light');
    render(<ThemeMenu />);
    act(() => trigger().focus());
    fireEvent.click(trigger());
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(option('浅色'));
  });

  it('上下键在各项之间移动，到头后绕到另一头', () => {
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    act(() => option('深色').focus());
    fireEvent.keyDown(option('深色'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(option('跟随系统'));
    fireEvent.keyDown(option('跟随系统'), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(option('深色'));
    fireEvent.keyDown(option('深色'), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(option('浅色'));
    // 已经是第一项，再向上就绕到最后一项
    fireEvent.keyDown(option('浅色'), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(option('施耐德2027'));
    // 按回车选择
    fireEvent.click(option('施耐德2027'));
    expect(localStorage.getItem(STORAGE_KEY)).toBe('se2027');
  });

  it('选了施耐德2027：菜单下方列出五个图层开关，可以单独关闭并保存在本机；换到别的主题后开关不显示，但选择保留', () => {
    localStorage.setItem(STORAGE_KEY, 'se2027');
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    // 图层开关在菜单下方的另一块里，不混在菜单的选项中
    expect(menu().querySelector('[role="switch"]')).toBeNull();
    const switches = screen.getByTestId('theme-menu-layers').querySelectorAll('[role="switch"]');
    expect(switches.length).toBe(5);
    expect(screen.getByTestId('se27-layer-band').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByTestId('se27-layer-band'));
    expect(screen.getByTestId('se27-layer-band').getAttribute('aria-checked')).toBe('false');
    expect(JSON.parse(localStorage.getItem('tbh-theme-layers-2027') || '{}').band).toBe(false);
    // 菜单还开着（点开关不算点菜单外面）
    expect(menu()).toBeTruthy();
    fireEvent.click(option('浅色'));
    expect(localStorage.getItem(STORAGE_KEY)).toBe('light');
    expect(JSON.parse(localStorage.getItem('tbh-theme-layers-2027') || '{}').band).toBe(false);
    act(() => { setThemeLayer('band', true); });
  });

  it('没有选施耐德2027 时，菜单里只有主题列表，没有图层开关', () => {
    render(<ThemeMenu />);
    fireEvent.click(trigger());
    expect(menu().querySelectorAll('[role="switch"]').length).toBe(0);
  });
});
