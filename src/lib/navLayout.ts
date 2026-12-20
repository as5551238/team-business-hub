/**
 * 侧栏布局切换（两种布局并行）
 *
 * 背景：现有布局与新布局（试用）并行到 2027-03-05，每个人可以自选。
 * 本模块只负责「读、写、判定」，不依赖其他业务模块，方便单独测试。
 *
 * 新布局（试用）与现有布局的差别：
 * - 首页入口显示为「工作台」，默认打开「我的今日」
 * - 「管理中心」不在主导航里显示，改由侧栏底部的「设置」进入（页面本身不变）
 *
 * 默认显示现有布局：没有保存过选择的人看到现有布局；之前明确选择过新布局的人保留他们的选择。
 *
 * 【总开关】新布局默认开放（正式版和测试版都不需要设置构建变量）。
 * 需要暂时收回新布局时，在构建时设置 VITE_NAV_V2=0：
 * - 所有人都显示现有布局，即使之前选择过新布局
 * - 侧栏不显示布局切换按钮
 * 去掉这个变量（或者设置为其他值）即可重新放开，不需要改动其他文件。
 */
import { useState, useEffect, useCallback } from 'react';
import { schedulePrefsPush } from '@/lib/assistant/prefsCloud';

/**
 * 新布局总开关。由构建时的环境变量 VITE_NAV_V2 决定：不设置或设置为 '1' 时开放，只有显式设置为 '0' 时关闭。
 */
export const NAV_V2_ENABLED = import.meta.env.VITE_NAV_V2 !== '0';

export type NavLayout = 'current' | 'optimized';

export const NAV_LAYOUT_KEY = 'tbh-nav-layout';

export const NAV_LAYOUT_LABELS: Record<NavLayout, string> = {
  current: '现有布局',
  optimized: '新布局（试用）',
};

/** 并行期截止日（含）。到期后由团队按约定依据决定最终布局。 */
export const NAV_LAYOUT_PARALLEL_UNTIL = '2027-03-05';

const listeners = new Set<(layout: NavLayout) => void>();

export function getNavLayout(): NavLayout {
  if (!NAV_V2_ENABLED) return 'current';
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(NAV_LAYOUT_KEY);
      // 只有明确保存过选择才按保存的来；没有保存过，或者保存的内容无法识别时，默认是现有布局
      if (saved === 'current' || saved === 'optimized') return saved;
    }
  } catch {
    /* localStorage 不可用时按默认处理 */
  }
  return 'current';
}

export function setNavLayout(layout: NavLayout): void {
  if (!NAV_V2_ENABLED) return;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(NAV_LAYOUT_KEY, layout);
    schedulePrefsPush();
  } catch {
    /* 写入失败不影响使用：本次会话内仍然生效 */
  }
  listeners.forEach(fn => fn(layout));
}

export function toggleNavLayout(): NavLayout {
  if (!NAV_V2_ENABLED) return 'current';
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
