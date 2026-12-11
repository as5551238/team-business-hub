import { useEffect, useState, useCallback } from 'react';

/**
 * 主题：
 * - light、dark、system 是原来的三种，行为不变（仍然用同一个键名保存在本机）。
 * - schneider 是施耐德风格主题，每个人自己选择才会生效，默认主题不变。
 *   选择后会在页面根元素上标记 data-theme="schneider"，样式表按这个标记换一套颜色；
 *   它只有浅色一种样子，不带深色主题的类名，系统偏好是深色时也按浅色显示。
 *
 * 主题选择只有一份，保存在浏览器本地存储里。顶栏的主题菜单、手机「更多」抽屉、H5 页面都通过 useTheme 读取和保存：
 * 任何一处切换后，其余各处立即重新读取，显示保持一致。
 */
export type Theme = 'light' | 'dark' | 'system' | 'schneider';

/** 循环切换的顺序：浅色、深色、跟随系统、施耐德风格主题，再回到浅色 */
export const THEMES: readonly Theme[] = ['light', 'dark', 'system', 'schneider'];

/** 各主题在界面上显示的名字 */
export const THEME_LABELS: Record<Theme, string> = {
  light: '浅色',
  dark: '深色',
  system: '跟随系统',
  schneider: '施耐德风格主题',
};

/**
 * 主题在界面上显示的名字，界面上写到当前主题名称的地方都用它，新增主题时只改上面一张表。
 * withMode 为 true 时，浅色、深色后面加「模式」（手机「更多」抽屉里的说法）；
 * 跟随系统和施耐德风格主题在哪种说法下都不加。
 */
export function themeDisplayName(theme: Theme, withMode = false): string {
  if (withMode && (theme === 'light' || theme === 'dark')) return `${THEME_LABELS[theme]}模式`;
  return THEME_LABELS[theme];
}

/** 本机存储能用时，主题选择以它为准，所有地方读到的都是同一份 */
const STORAGE_KEY = 'tbh-theme';

/** 是不是认识的主题；本机保存的值不认识时按「跟随系统」处理 */
function isTheme(value: string | null): value is Theme {
  return THEMES.some(theme => theme === value);
}

/** 没能写进本机存储的选择（浏览器不允许写入时记在这里），只在这次打开期间有效 */
let unwrittenTheme: Theme | null = null;

/** 正在使用主题的地方。任何一处切换主题后，通知其余各处重新读取 */
const listeners = new Set<() => void>();

/**
 * 读取保存的主题。没有保存过、保存的值无法识别、或者浏览器不允许读取本机存储时，
 * 按「跟随系统」处理，不会抛出错误。
 */
function readTheme(): Theme {
  if (unwrittenTheme) return unwrittenTheme;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isTheme(stored)) return stored;
  } catch {
    // 浏览器不允许读取本机存储
  }
  return 'system';
}

function saveTheme(theme: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
    unwrittenTheme = null;
  } catch {
    // 浏览器不允许写入（隐私模式、存储已满）：这次选择仍然生效，但只在这次打开期间保留
    unwrittenTheme = theme;
  }
}

function getSystemTheme(): 'light' | 'dark' {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * 把主题写到页面根元素上：实际显示为深色时加上 dark 类名；
 * 施耐德风格主题另外加 data-theme 标记，其余主题把这个标记去掉
 */
function applyTheme(theme: Theme, resolved: 'light' | 'dark') {
  const root = document.documentElement;
  root.classList.toggle('dark', resolved === 'dark');
  if (theme === 'schneider') {
    root.setAttribute('data-theme', 'schneider');
  } else {
    root.removeAttribute('data-theme');
  }
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(readTheme);

  // 别的地方（主题菜单、手机「更多」抽屉等）切换了主题：重新读取，保证各处显示一致
  useEffect(() => {
    const refresh = () => setThemeState(readTheme());
    listeners.add(refresh);
    return () => { listeners.delete(refresh); };
  }, []);

  // 实际显示的样子：跟随系统时看系统偏好；施耐德风格主题只有浅色
  const resolved: 'light' | 'dark' = theme === 'system' ? getSystemTheme() : theme === 'schneider' ? 'light' : theme;

  useEffect(() => {
    applyTheme(theme, resolved);
  }, [theme, resolved]);

  // Listen for system preference changes
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => {
      if (theme === 'system') {
        applyTheme(theme, getSystemTheme());
      }
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [theme]);

  /** 选择主题：保存到本机，并通知其余各处重新读取 */
  const setTheme = useCallback((t: Theme) => {
    saveTheme(t);
    setThemeState(t);
    listeners.forEach(listener => listener());
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(THEMES[(THEMES.indexOf(readTheme()) + 1) % THEMES.length]);
  }, [setTheme]);

  return { theme, resolved, setTheme, toggleTheme };
}
