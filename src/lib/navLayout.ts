/**
 * 侧栏布局开关（两种布局并行）
 *
 * 背景：现有布局与优化布局并行到 2027-03-05，每个人可以自选。
 * 默认为优化布局：没有做过选择时（包括首次打开）显示优化布局；选择过的人保持自己的选择。
 * 本模块只负责「读、写、判定」，不依赖其他业务模块，方便单独测试。
 *
 * 优化布局与现有布局的差别（第一阶段）：
 * - 首页入口显示为「工作台」，默认打开「我的今日」
 * - 「管理中心」不在主导航里显示，改由侧栏底部的「设置」进入（页面本身不变）
 */
import { useState, useEffect, useCallback } from 'react';

export type NavLayout = 'current' | 'optimized';

export const NAV_LAYOUT_KEY = 'tbh-nav-layout';

export const NAV_LAYOUT_LABELS: Record<NavLayout, string> = {
  current: '现有布局',
  optimized: '优化布局',
};

/** 并行期截止日（含）。到期后由团队按约定依据决定最终布局。 */
export const NAV_LAYOUT_PARALLEL_UNTIL = '2027-03-05';

export function getNavLayout(): NavLayout {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(NAV_LAYOUT_KEY) === 'current') return 'current';
  } catch {
    /* localStorage 不可用时按默认处理 */
  }
  return 'optimized';
}

const listeners = new Set<(layout: NavLayout) => void>();

export function setNavLayout(layout: NavLayout): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(NAV_LAYOUT_KEY, layout);
  } catch {
    /* 写入失败不影响使用：本次会话内仍然生效 */
  }
  listeners.forEach(fn => fn(layout));
}

export function toggleNavLayout(): NavLayout {
  const next: NavLayout = getNavLayout() === 'optimized' ? 'current' : 'optimized';
  setNavLayout(next);
  return next;
}

/** 某个入口是否显示在主导航里 */
export function inMainNav(page: string, layout: NavLayout): boolean {
  return !(layout === 'optimized' && page === 'admin');
}

/** 入口显示名称 */
export function navLabel(page: string, layout: NavLayout, fallback: string): string {
  if (layout !== 'optimized') return fallback;
  if (page === 'dashboard') return '工作台';
  if (page === 'admin') return '设置';
  return fallback;
}

/** 在组件里使用：返回当前布局和切换函数 */
export function useNavLayout(): [NavLayout, () => void] {
  const [layout, setLayout] = useState<NavLayout>(getNavLayout);
  useEffect(() => {
    const onChange = (next: NavLayout) => setLayout(next);
    listeners.add(onChange);
    const onStorage = (e: StorageEvent) => {
      if (e.key === NAV_LAYOUT_KEY) setLayout(getNavLayout());
    };
    window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  const toggle = useCallback(() => toggleNavLayout(), []);
  return [layout, toggle];
}
