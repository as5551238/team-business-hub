/**
 * 施耐德2027 · 图层开关
 *
 * 「施耐德2027」是每个人自己选择的主题（见 hooks/useTheme），不选的人界面不变。选了它之后界面分两层：
 * - 基础层：颜色、字体、圆角，只要选了这个主题就生效；
 * - 五个可以单独关闭的图层：导航外观、工作台横幅、我的成长面板、快捷入口、报告与模版外观。
 *
 * 做法与「新功能开关」（lib/assistant/core.ts）相同：
 * - 保存在浏览器本地存储，默认全部开启；
 * - 用 useSyncExternalStore 订阅，任何一处切换后界面立即更新，不需要刷新；
 * - 存储损坏或浏览器不允许读写时，按默认值处理，不抛出错误。
 *
 * 换成别的主题时五个图层都不显示；开关的选择保留，下次选回时还在。
 * 本模块只管「分项开关」；「总开关」就是主题选择本身。
 */
import { useSyncExternalStore } from 'react';
import { schedulePrefsPush } from '@/lib/assistant/prefsCloud';

export type ThemeLayerKey = 'nav' | 'band' | 'growth' | 'hub' | 'charts';

export const THEME_LAYER_KEYS: readonly ThemeLayerKey[] = ['nav', 'band', 'growth', 'hub', 'charts'];

/** 各图层在界面上显示的名字 */
export const THEME_LAYER_LABELS: Record<ThemeLayerKey, string> = {
  nav: '导航外观',
  band: '工作台横幅',
  growth: '我的成长面板',
  hub: '快捷入口',
  charts: '报告与模版外观',
};

/** 各图层包含什么（读屏软件和说明文字用） */
export const THEME_LAYER_DESCRIPTIONS: Record<ThemeLayerKey, string> = {
  nav: '胶囊形搜索框、AI 按钮改用品牌绿、侧栏当前项加亮绿下划线',
  band: '工作台顶部的深色横幅：问候、今日要点、今日完成情况',
  growth: '六个数据格，只有本人可见',
  hub: '去目标、项目、任务、知识、成长的快捷入口',
  charts: '报告页的深色指标带和绿色图表，知识库模版的封面卡片',
};

export type ThemeLayerState = Record<ThemeLayerKey, boolean>;

const KEY = 'tbh-theme-layers-2027';

/** 页面根元素上标记当前显示哪些图层的属性名，样式表按它显示对应内容 */
export const LAYER_ATTRIBUTE = 'data-se27';
/** 页面根元素上标记侧栏风格的属性名 */
export const SIDEBAR_ATTRIBUTE = 'data-se27-sidebar';

/** 侧栏风格：黑色品牌（默认，墨黑底）或白色门户（白底） */
export type SidebarStyle = 'dark' | 'light';
const SIDEBAR_KEY = 'tbh-se27-sidebar';
function readSidebarStyle(): SidebarStyle {
  try { return localStorage.getItem(SIDEBAR_KEY) === 'light' ? 'light' : 'dark'; } catch { return 'dark'; }
}
let sidebarStyle: SidebarStyle = readSidebarStyle();
export function getSidebarStyle(): SidebarStyle { return sidebarStyle; }
/** 切换侧栏风格并保存在本机；换到别的主题时风格不显示，但选择保留 */
export function setSidebarStyle(style: SidebarStyle): void {
  sidebarStyle = style;
  try { localStorage.setItem(SIDEBAR_KEY, style); schedulePrefsPush(); } catch { /* 浏览器不允许写入：这次切换仍然生效，只在这次打开期间保留 */ }
  listeners.forEach(listener => listener());
}
/** React 钩子：侧栏风格变化时重新渲染 */
export function useSidebarStyle(): SidebarStyle {
  return useSyncExternalStore(subscribeThemeLayers, getSidebarStyle, getSidebarStyle);
}

function load(): ThemeLayerState {
  const on = {} as ThemeLayerState;
  for (const k of THEME_LAYER_KEYS) on[k] = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') for (const k of THEME_LAYER_KEYS) if (typeof parsed[k] === 'boolean') on[k] = parsed[k];
    }
  } catch {
    // 存储损坏或浏览器不允许读取：按默认值处理
  }
  return on;
}

let state: ThemeLayerState = load();
const listeners = new Set<() => void>();
function commit(next: ThemeLayerState) {
  state = next;
  listeners.forEach(listener => listener());
}

export function getThemeLayers(): ThemeLayerState {
  return state;
}

/** 只看分项开关本身。某个图层当前是否显示，还要结合主题判断（见 hooks/useSe27） */
export function isLayerOn(key: ThemeLayerKey): boolean {
  return state[key];
}

export function setThemeLayer(key: ThemeLayerKey, value: boolean): void {
  const next = { ...state, [key]: value };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    schedulePrefsPush();
  } catch {
    // 浏览器不允许写入：这次切换仍然生效，只在这次打开期间保留
  }
  commit(next);
}

export function subscribeThemeLayers(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** React 钩子：开关变化时重新渲染 */
export function useThemeLayers(): ThemeLayerState {
  return useSyncExternalStore(subscribeThemeLayers, getThemeLayers, getThemeLayers);
}

/** 当前显示的图层，写成属性值（空格分隔）；没有显示的图层时返回空字符串 */
export function layerAttributeValue(theme: string): string {
  return theme === 'se2027' ? THEME_LAYER_KEYS.filter(key => state[key]).join(' ') : '';
}

/**
 * 把当前显示的图层写到页面根元素上。主题不是施耐德2027、或图层全部关闭时，把属性去掉。
 * 主题切换和图层切换之后都会调用，所以调用方只需要在主题变化时订阅一次图层的变化。
 */
export function syncLayerAttribute(theme: string): void {
  const root = document.documentElement;
  const value = layerAttributeValue(theme);
  if (value) root.setAttribute(LAYER_ATTRIBUTE, value);
  else root.removeAttribute(LAYER_ATTRIBUTE);
  if (theme === 'se2027') root.setAttribute(SIDEBAR_ATTRIBUTE, sidebarStyle);
  else root.removeAttribute(SIDEBAR_ATTRIBUTE);
}
