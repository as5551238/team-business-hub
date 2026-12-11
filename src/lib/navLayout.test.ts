import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  getNavLayout, setNavLayout, toggleNavLayout, inMainNav, navLabel,
  NAV_LAYOUT_KEY, NAV_LAYOUT_LABELS, NAV_LAYOUT_PARALLEL_UNTIL, NAV_V2_ENABLED,
} from './navLayout';

describe('navLayout 布局切换', () => {
  beforeEach(() => localStorage.clear());

  it('没有设置构建变量时（正式版和测试版的默认情况），新布局是开放的', () => {
    expect(NAV_V2_ENABLED).toBe(true);
  });

  it('没有保存过选择的人看到现有布局', () => {
    expect(getNavLayout()).toBe('current');
  });

  it('之前明确选择过新布局的人保留他们的选择', () => {
    localStorage.setItem(NAV_LAYOUT_KEY, 'optimized');
    expect(getNavLayout()).toBe('optimized');
  });

  it('选择过现有布局的人保持现有布局', () => {
    localStorage.setItem(NAV_LAYOUT_KEY, 'current');
    expect(getNavLayout()).toBe('current');
  });

  it('保存的内容无法识别时，按没有保存过处理，显示现有布局', () => {
    localStorage.setItem(NAV_LAYOUT_KEY, 'v2');
    expect(getNavLayout()).toBe('current');
  });

  it('切换：从现有布局切到新布局，再切回现有布局，每次的选择都会保存', () => {
    expect(toggleNavLayout()).toBe('optimized');
    expect(localStorage.getItem(NAV_LAYOUT_KEY)).toBe('optimized');
    expect(getNavLayout()).toBe('optimized');
    expect(toggleNavLayout()).toBe('current');
    expect(localStorage.getItem(NAV_LAYOUT_KEY)).toBe('current');
    expect(getNavLayout()).toBe('current');
  });

  it('可以直接选用某一种布局，并保存这个选择', () => {
    setNavLayout('optimized');
    expect(getNavLayout()).toBe('optimized');
    setNavLayout('current');
    expect(getNavLayout()).toBe('current');
  });

  it('现有布局：所有入口都在主导航里，名称不变', () => {
    expect(inMainNav('admin', 'current')).toBe(true);
    expect(navLabel('dashboard', 'current', '对话')).toBe('对话');
    expect(navLabel('admin', 'current', '管理中心')).toBe('管理中心');
  });

  it('新布局（试用）的规则：首页入口显示为工作台，管理中心不在主导航里', () => {
    expect(inMainNav('admin', 'optimized')).toBe(false);
    expect(inMainNav('dashboard', 'optimized')).toBe(true);
    expect(navLabel('dashboard', 'optimized', '对话')).toBe('工作台');
    expect(navLabel('admin', 'optimized', '管理中心')).toBe('设置');
    expect(navLabel('goals', 'optimized', '目标')).toBe('目标');
  });

  it('两个选项并排显示：名称是「现有布局」和「新布局（试用）」；并行期截止日是约定的值', () => {
    expect(NAV_LAYOUT_LABELS.current).toBe('现有布局');
    expect(NAV_LAYOUT_LABELS.optimized).toBe('新布局（试用）');
    expect(NAV_LAYOUT_PARALLEL_UNTIL).toBe('2027-03-05');
  });
});

describe('navLayout 总开关（构建时设置 VITE_NAV_V2=0 时收回新布局）', () => {
  // 每个用例都重新加载模块：总开关在模块加载时读取构建变量，已经加载过的模块不会跟着变
  beforeEach(() => { localStorage.clear(); vi.resetModules(); });
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

  it('显式设置为 0 时关闭：所有人都是现有布局，即使之前选择过新布局', async () => {
    vi.stubEnv('VITE_NAV_V2', '0');
    localStorage.setItem(NAV_LAYOUT_KEY, 'optimized');
    const mod = await import('./navLayout');
    expect(mod.NAV_V2_ENABLED).toBe(false);
    expect(mod.getNavLayout()).toBe('current');
  });

  it('关闭时切换不起作用，也不会写入选择', async () => {
    vi.stubEnv('VITE_NAV_V2', '0');
    const mod = await import('./navLayout');
    expect(mod.toggleNavLayout()).toBe('current');
    expect(localStorage.getItem(NAV_LAYOUT_KEY)).toBeNull();
    mod.setNavLayout('optimized');
    expect(localStorage.getItem(NAV_LAYOUT_KEY)).toBeNull();
  });

  it('设置为 1 时与不设置一样：新布局开放，按每个人保存的选择显示', async () => {
    vi.stubEnv('VITE_NAV_V2', '1');
    const mod = await import('./navLayout');
    expect(mod.NAV_V2_ENABLED).toBe(true);
    expect(mod.getNavLayout()).toBe('current');
    mod.setNavLayout('optimized');
    expect(mod.getNavLayout()).toBe('optimized');
  });
});
