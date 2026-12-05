import { describe, it, expect, beforeEach } from 'vitest';
import {
  getNavLayout, setNavLayout, toggleNavLayout, inMainNav, navLabel,
  NAV_LAYOUT_KEY, NAV_LAYOUT_LABELS, NAV_LAYOUT_PARALLEL_UNTIL,
} from './navLayout';

describe('navLayout 布局开关', () => {
  beforeEach(() => localStorage.clear());

  it('默认是现有布局（并行期内不改变任何人的界面）', () => {
    expect(getNavLayout()).toBe('current');
  });

  it('写入后可以读回，且只接受约定的两个值', () => {
    setNavLayout('optimized');
    expect(getNavLayout()).toBe('optimized');
    localStorage.setItem(NAV_LAYOUT_KEY, 'something-else');
    expect(getNavLayout()).toBe('current');
  });

  it('切换会在两种布局之间来回', () => {
    expect(toggleNavLayout()).toBe('optimized');
    expect(toggleNavLayout()).toBe('current');
  });

  it('现有布局：所有入口都在主导航里，名称不变', () => {
    expect(inMainNav('admin', 'current')).toBe(true);
    expect(navLabel('dashboard', 'current', '对话')).toBe('对话');
    expect(navLabel('admin', 'current', '管理中心')).toBe('管理中心');
  });

  it('优化布局：对话显示为伙伴，管理中心不在主导航里', () => {
    expect(inMainNav('admin', 'optimized')).toBe(false);
    expect(inMainNav('dashboard', 'optimized')).toBe(true);
    expect(navLabel('dashboard', 'optimized', '对话')).toBe('伙伴');
    expect(navLabel('admin', 'optimized', '管理中心')).toBe('设置');
    expect(navLabel('goals', 'optimized', '目标')).toBe('目标');
  });

  it('并行期截止日与显示名称是约定的值', () => {
    expect(NAV_LAYOUT_PARALLEL_UNTIL).toBe('2027-03-05');
    expect(NAV_LAYOUT_LABELS.current).toBe('现有布局');
    expect(NAV_LAYOUT_LABELS.optimized).toBe('优化布局');
  });
});
