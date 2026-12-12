/**
 * 施耐德2027 的图层开关：默认全部开启、可以单独关闭并保存在本机、保存的内容损坏时不出错。
 * 这些规则不依赖界面，所以直接测试模块本身。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  THEME_LAYER_DESCRIPTIONS, THEME_LAYER_KEYS, THEME_LAYER_LABELS,
  getThemeLayers, isLayerOn, layerAttributeValue, setThemeLayer, syncLayerAttribute,
} from './themeLayers';
import { getSidebarStyle, setSidebarStyle } from './themeLayers';

const KEY = 'tbh-theme-layers-2027';
const root = () => document.documentElement;

beforeEach(() => {
  localStorage.clear();
  root().removeAttribute('data-se27');
  for (const key of THEME_LAYER_KEYS) setThemeLayer(key, true);
});

describe('施耐德2027 的图层开关', () => {
  it('一共五个图层，每个都有名字和说明', () => {
    expect([...THEME_LAYER_KEYS]).toEqual(['nav', 'band', 'growth', 'hub', 'charts']);
    for (const key of THEME_LAYER_KEYS) {
      expect(THEME_LAYER_LABELS[key].length).toBeGreaterThan(1);
      expect(THEME_LAYER_DESCRIPTIONS[key].length).toBeGreaterThan(4);
    }
  });

  it('没有保存过时默认全部开启（重新加载模块，模拟刚打开应用）', async () => {
    vi.resetModules();
    const fresh = await import('./themeLayers');
    for (const key of THEME_LAYER_KEYS) expect(fresh.isLayerOn(key)).toBe(true);
  });

  it('每个图层可以单独关闭，不影响其他图层，并保存在本机', () => {
    setThemeLayer('band', false);
    expect(isLayerOn('band')).toBe(false);
    expect(getThemeLayers().nav).toBe(true);
    expect(getThemeLayers().growth).toBe(true);
    expect(JSON.parse(localStorage.getItem(KEY) || '{}')).toMatchObject({ band: false, nav: true });
    setThemeLayer('band', true);
    expect(isLayerOn('band')).toBe(true);
  });

  it('打开页面时读取本机保存的值；不是布尔值的内容被忽略', async () => {
    localStorage.setItem(KEY, JSON.stringify({ band: false, nav: 'yes', growth: false }));
    vi.resetModules();
    const fresh = await import('./themeLayers');
    expect(fresh.getThemeLayers().band).toBe(false);
    expect(fresh.getThemeLayers().growth).toBe(false);
    expect(fresh.getThemeLayers().nav).toBe(true);
  });

  it('本机保存的内容损坏时按默认值处理，不抛出错误', async () => {
    localStorage.setItem(KEY, '{不是完整的内容');
    vi.resetModules();
    const broken = await import('./themeLayers');
    for (const key of THEME_LAYER_KEYS) expect(broken.getThemeLayers()[key]).toBe(true);
  });

  it('只有选了施耐德2027 时才列出显示中的图层；换成别的主题时为空', () => {
    setThemeLayer('hub', false);
    expect(layerAttributeValue('se2027')).toBe('nav band growth charts');
    expect(layerAttributeValue('schneider')).toBe('');
    expect(layerAttributeValue('light')).toBe('');
    setThemeLayer('hub', true);
  });

  it('把显示中的图层写到根元素上；五个图层全部关闭时把属性去掉', () => {
    syncLayerAttribute('se2027');
    expect(root().getAttribute('data-se27')).toBe('nav band growth hub charts');
    for (const key of THEME_LAYER_KEYS) setThemeLayer(key, false);
    syncLayerAttribute('se2027');
    expect(root().getAttribute('data-se27')).toBeNull();
    for (const key of THEME_LAYER_KEYS) setThemeLayer(key, true);
    syncLayerAttribute('light');
    expect(root().getAttribute('data-se27')).toBeNull();
  });
});

describe('侧栏风格', () => {
  it('默认是黑色品牌；可以切换为白色门户并保存在本机；换到别的主题后标记去掉', () => {
    setSidebarStyle('dark');
    expect(getSidebarStyle()).toBe('dark');
    setSidebarStyle('light');
    expect(getSidebarStyle()).toBe('light');
    expect(localStorage.getItem('tbh-se27-sidebar')).toBe('light');
    syncLayerAttribute('se2027');
    expect(root().getAttribute('data-se27-sidebar')).toBe('light');
    syncLayerAttribute('light');
    expect(root().getAttribute('data-se27-sidebar')).toBeNull();
    setSidebarStyle('dark');
    localStorage.removeItem('tbh-se27-sidebar');
  });

  it('重新加载时读取本机保存的选择；保存的内容不是预期值时按默认处理', async () => {
    localStorage.setItem('tbh-se27-sidebar', 'light');
    vi.resetModules();
    const fresh = await import('./themeLayers');
    expect(fresh.getSidebarStyle()).toBe('light');
    localStorage.setItem('tbh-se27-sidebar', '别的值');
    vi.resetModules();
    expect((await import('./themeLayers')).getSidebarStyle()).toBe('dark');
  });
});
