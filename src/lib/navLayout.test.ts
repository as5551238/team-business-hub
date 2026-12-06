import { describe, it, expect, beforeEach } from 'vitest';
import {
  getNavLayout, setNavLayout, toggleNavLayout, inMainNav, navLabel,
  NAV_LAYOUT_KEY, NAV_LAYOUT_LABELS, NAV_LAYOUT_PARALLEL_UNTIL, NAV_V2_ENABLED,
} from './navLayout';

describe('navLayout 布局开关', () => {
  beforeEach(() => localStorage.clear());

  it('总开关目前是关闭的：所有人都是现有布局', () => {
    expect(NAV_V2_ENABLED).toBe(false);
    expect(getNavLayout()).toBe('current');
  });

  it('总开关关闭时，即使之前选择过优化布局，也显示现有布局', () => {
    localStorage.setItem(NAV_LAYOUT_KEY, 'optimized');
    expect(getNavLayout()).toBe('current');
  });

  it('总开关关闭时，切换不起作用，也不会写入选择', () => {
    expect(toggleNavLayout()).toBe('current');
    expect(localStorage.getItem(NAV_LAYOUT_KEY)).toBeNull();
    setNavLayout('optimized');
    expect(localStorage.getItem(NAV_LAYOUT_KEY)).toBeNull();
  });

  it('现有布局：所有入口都在主导航里，名称不变', () => {
    expect(inMainNav('admin', 'current')).toBe(true);
    expect(navLabel('dashboard', 'current', '对话')).toBe('对话');
    expect(navLabel('admin', 'current', '管理中心')).toBe('管理中心');
  });

  it('优化布局的规则保留（供重新放开后使用）：首页入口显示为工作台，管理中心不在主导航里', () => {
    expect(inMainNav('admin', 'optimized')).toBe(false);
    expect(inMainNav('dashboard', 'optimized')).toBe(true);
    expect(navLabel('dashboard', 'optimized', '对话')).toBe('工作台');
    expect(navLabel('admin', 'optimized', '管理中心')).toBe('设置');
    expect(navLabel('goals', 'optimized', '目标')).toBe('目标');
  });

  it('并行期截止日与显示名称是约定的值', () => {
    expect(NAV_LAYOUT_PARALLEL_UNTIL).toBe('2027-03-05');
    expect(NAV_LAYOUT_LABELS.current).toBe('现有布局');
    expect(NAV_LAYOUT_LABELS.optimized).toBe('优化布局');
  });
});
