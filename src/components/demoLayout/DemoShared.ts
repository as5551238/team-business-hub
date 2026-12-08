/**
 * 优化布局三个页面（项目中心、伙伴、设置）共用的小工具。
 *
 * 只被同目录的 Demo* 文件使用，不改动任何已有文件：
 * - 页面之间跳转：派发 tbh-demo-nav 事件，由外壳组件切换页面
 * - 屏幕下方的提示条（与演示的 toast 相同）
 * - 「伙伴做过什么」：写进应用已有的本机清单（lib/suggestions）
 * - 几个只保存在本设备上的界面标记（项目的 SPC 跟踪、设置页的「保留原入口」、风险与行动的对应关系）
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AppState } from '@/types';
import { appendPartnerLog, type PartnerLogKind } from '@/lib/suggestions';
import type { PartnerData } from '@/lib/partnerAgents';

/** 应用里现有的页面标识 */
export type DemoPage =
  | 'dashboard' | 'goals' | 'projects' | 'tasks' | 'knowledge'
  | 'insight' | 'partner' | 'admin' | 'biz' | 'agents';

/** 跳到另一个页面：外壳组件监听 tbh-demo-nav 事件 */
export function demoNav(page: DemoPage): void {
  window.dispatchEvent(new CustomEvent('tbh-demo-nav', { detail: page }));
}

// ── 提示条 ──

let toastMessage: string | null = null;
let toastTimer: number | undefined;
const toastListeners = new Set<() => void>();

function emitToast(): void {
  toastListeners.forEach(listener => listener());
}

function subscribeToast(listener: () => void): () => void {
  toastListeners.add(listener);
  return () => {
    toastListeners.delete(listener);
  };
}

function readToast(): string | null {
  return toastMessage;
}

/** 屏幕下方的提示条，2.6 秒后消失（与演示的 toast 相同） */
export function demoToast(message: string): void {
  toastMessage = message;
  emitToast();
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastMessage = null;
    emitToast();
  }, 2600);
}

/** 当前显示的提示文字；没有提示时为 null */
export function useDemoToastMessage(): string | null {
  return useSyncExternalStore(subscribeToast, readToast, readToast);
}

// ── 伙伴做过什么 ──

/**
 * 记进「伙伴做过什么」。这份清单是应用已有的（保存在本设备上，见 lib/suggestions）。
 * 那里的种类只列了已有的几种，清单读出时会原样保留其他种类，所以这里按字符串写入。
 * 没有登录用户时不记录。
 */
export function demoLog(userId: string | undefined, kind: string, text: string): void {
  if (!userId) return;
  appendPartnerLog(userId, { kind: kind as PartnerLogKind, text });
}

// ── 本设备的界面标记 ──

export function readDemoStorage(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeDemoStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 存储不可用时只在本次页面内有效 */
  }
}

const SPC_ON_PREFIX = 'tbh-demo-spc-on-';
const spcOnThisSession = new Set<string>();

/** 项目是否添加了「SPC 控制图」跟踪（只保存在本设备） */
export function isSpcOn(projectId: string): boolean {
  if (!projectId) return false;
  return spcOnThisSession.has(projectId) || readDemoStorage(SPC_ON_PREFIX + projectId) === '1';
}

/** 给项目添加「SPC 控制图」跟踪 */
export function turnSpcOn(projectId: string): void {
  if (!projectId) return;
  spcOnThisSession.add(projectId);
  writeDemoStorage(SPC_ON_PREFIX + projectId, '1');
}

const LEGACY_KEY = 'tbh-demo-legacy-entries';

/** 设置页是否打开了「保留原入口」 */
export function readLegacyEntries(): boolean {
  return readDemoStorage(LEGACY_KEY) === '1';
}

export function writeLegacyEntries(on: boolean): void {
  if (on) writeDemoStorage(LEGACY_KEY, '1');
  else {
    try {
      localStorage.removeItem(LEGACY_KEY);
    } catch {
      /* 存储不可用时忽略 */
    }
  }
}

const RISK_ACTION_PREFIX = 'tbh-demo-risk-actions-';

/** 某条回顾风险对应哪一条行动：「风险 → 行动 id」。内容损坏时返回空对象 */
export function readRiskActionLinks(scope: string): Record<string, string> {
  const raw = readDemoStorage(RISK_ACTION_PREFIX + scope);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const links: Record<string, string> = {};
    for (const [key, id] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof id === 'string' && id) links[key] = id;
    }
    return links;
  } catch {
    return {};
  }
}

export function writeRiskActionLinks(scope: string, links: Record<string, string>): void {
  writeDemoStorage(RISK_ACTION_PREFIX + scope, JSON.stringify(links));
}

// ── 数据与时间 ──

/** 把 store 里相关的几项数据整理成 lib/partnerAgents 各计算函数需要的入参 */
export function partnerDataOf(state: Pick<AppState, 'tasks' | 'goals' | 'projects' | 'members' | 'comments'>): PartnerData {
  return { tasks: state.tasks, goals: state.goals, projects: state.projects, members: state.members, comments: state.comments };
}

const DAY_MS = 86400000;

/** 某个时间所在「本地日历日」的序号，与 lib/partnerAgents 里「本周」的口径一致；无法解析时返回 null */
export function localDayIndex(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const time = new Date(value.trim().replace(' ', 'T')).getTime();
  if (!Number.isFinite(time)) return null;
  const date = new Date(time);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
}

/** 本地日期 YYYY-MM-DD */
export function localDayText(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** 时间显示到分钟，例如 14:05；无法识别时为空 */
export function clockText(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

/**
 * 当前时间，每分钟更新一次。
 * 跨过零点后「今天」「明天」「本周」的判断要跟着变，所以不能只在挂载时取一次。
 */
export function useDemoNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}
