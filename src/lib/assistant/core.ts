/**
 * TBH 助手层 · 核心：功能开关 + 事件总线 + 本地存储工具
 *
 * 设计原则（原地进化）：
 * - 原有 7 个模块不变；本文件之后的所有新能力都受这里的开关控制。
 * - 总开关关闭时，所有新增内容从界面上消失，系统回到原来的样子。
 */
import { useSyncExternalStore } from 'react';
import { toLocalDateISO } from '@/lib/localDate';

export type FeatureKey = 'greet' | 'prio' | 'align' | 'prog' | 'succ' | 'grow' | 'ext' | 'biz' | 'agents' | 'login' | 'greetPlus' | 'layers' | 'rhythm' | 'focus' | 'qcase' | 'tpl' | 'help' | 'batch' | 'wbmerge' | 'acpwd' | 'qshare' | 'appearance' | 'sideCounts' | 'reminders' | 'itemTpl' | 'syncStatus' | 'aiQuota' | 'errReport' | 'teamMemory' | 'teamBackup' | 'qHome' | 'mGest' | 'batchEntry' | 'verInfo' | 'prefsCloud';

export const FEATURE_KEYS: readonly FeatureKey[] = ['greet', 'prio', 'align', 'prog', 'succ', 'grow', 'ext', 'biz', 'agents', 'login', 'greetPlus', 'layers', 'rhythm', 'focus', 'qcase', 'tpl', 'help', 'batch', 'wbmerge', 'acpwd', 'qshare', 'appearance', 'sideCounts', 'reminders', 'itemTpl', 'syncStatus', 'aiQuota', 'errReport', 'teamMemory', 'teamBackup', 'qHome', 'mGest', 'batchEntry', 'verInfo', 'prefsCloud'];

export const FEATURE_LABELS: Record<FeatureKey, string> = {
  greet: '开场问候',
  prio: '我的业务优先级',
  align: '主业务贴合度',
  prog: '进步可视化',
  succ: '成功可视化',
  grow: '我的成长',
  ext: '外部信息连接',
  biz: '整体业务',
  agents: 'Agent 协作',
  login: '登录自主',
  greetPlus: '问候自选',
  layers: '界面分层',
  rhythm: '团队节奏与沟通',
  focus: '个人聚焦与可见范围',
  qcase: '质量问题库',
  tpl: '模版库',
  help: '帮助与更新说明',
  batch: '列表批量操作（新）',
  wbmerge: '工作台合并',
  acpwd: '账号密码',
  qshare: '供应商链接',
  appearance: '「外观」入口（新布局）',
  sideCounts: '侧栏显示进行中的目标、项目数量',
  reminders: '逾期提醒（任务中心角标与通知里的「提醒」）',
  itemTpl: '事项模板（把目标、项目、任务存为模板，整组创建）',
  syncStatus: '连接状态细分显示（实时 / 仅轮询 / 离线）',
  aiQuota: 'AI 每日次数上限（每台设备每天 100 次）',
  errReport: '线上错误上报（上报地址由构建配置提供）',
  teamMemory: '团队共同记忆上云（团队原则、团队 Agent、业务闭环）',
  teamBackup: '个人成长备份（导出、导入本人的成长数据）',
  qHome: '四象限新样式与手机端四象限首页（打开后直接进入任务四象限）',
  mGest: '手机端快捷操作与任务数量（悬浮新建按钮、滑动、长按；底部「任务」和侧栏「任务中心」显示今天待处理的数量）',
  batchEntry: '批量操作入口改进（带文字的按钮、醒目的全选、进入批量模式就出现的操作栏、回收站全部恢复、撤销保留 24 小时）',
  verInfo: '版本号与检查更新',
  prefsCloud: '个人设置跟随账号（主题、布局、文字大小、功能开关等界面偏好保存在团队云端，换设备或换入口后登录即恢复；不含密码和密钥）',
};

const FLAGS_KEY = 'tbh-assistant-features';
const MASTER_KEY = 'tbh-assistant-master';
/** 默认关闭的分项：它们不是提醒，或者会限制原有行为，需要本人打开 */
const DEFAULT_OFF: ReadonlyArray<FeatureKey> = ['sideCounts', 'aiQuota'];
/** 默认值的版本号。调过默认值之后，已保存过旧状态的设备按下面的一次性更新处理 */
const DEFAULTS_VERSION_KEY = 'tbh-assistant-defaults-version';
const DEFAULTS_VERSION = 2;

export interface FeatureState { master: boolean; on: Record<FeatureKey, boolean> }

function load(): FeatureState {
  const on = {} as Record<FeatureKey, boolean>;
  // 默认全部开启，只有 DEFAULT_OFF 里的几项例外
  for (const k of FEATURE_KEYS) on[k] = !DEFAULT_OFF.includes(k);
  try {
    const raw = localStorage.getItem(FLAGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') for (const k of FEATURE_KEYS) if (typeof parsed[k] === 'boolean') on[k] = parsed[k];
      // 一次性更新（默认值第 2 版，2026-12-18）：「线上错误上报」「团队共同记忆上云」「个人成长备份」由默认关闭改为默认打开。
      // 旧状态里这三项保存的是 false，这里改为打开并重新保存；之后仍然可以在管理中心手动关闭。
      const savedVersion = Number(localStorage.getItem(DEFAULTS_VERSION_KEY) || '1');
      if (savedVersion < DEFAULTS_VERSION) {
        for (const k of ['errReport', 'teamMemory', 'teamBackup'] as FeatureKey[]) on[k] = true;
        localStorage.setItem(FLAGS_KEY, JSON.stringify(on));
      }
    }
    localStorage.setItem(DEFAULTS_VERSION_KEY, String(DEFAULTS_VERSION));
  } catch { /* 忽略损坏的存储 */ }
  let master = true;
  try { master = localStorage.getItem(MASTER_KEY) !== '0'; } catch { /* ignore */ }
  return { master, on };
}

let state: FeatureState = load();
const listeners = new Set<() => void>();
function commit(next: FeatureState) { state = next; listeners.forEach(l => l()); }

export function getFeatureState(): FeatureState { return state; }
export function isFeatureOn(k: FeatureKey): boolean { return state.master && state.on[k]; }
/** 只看分项开关本身，不受总开关影响。用于账号密码这类不应随界面总开关一起关闭的功能。 */
export function isFeatureOnNoMaster(k: FeatureKey): boolean { return state.on[k]; }

export function setMaster(v: boolean): void {
  const next = { ...state, master: v };
  try { localStorage.setItem(MASTER_KEY, v ? '1' : '0'); } catch { /* ignore */ }
  commit(next);
  // 这些开关也跟随账号保存（见 prefsCloud）
  void import('./prefsCloud').then(m => m.schedulePrefsPush()).catch(() => { /* 模块加载失败时忽略 */ });
}
export function setFeature(k: FeatureKey, v: boolean): void {
  const on = { ...state.on, [k]: v };
  try { localStorage.setItem(FLAGS_KEY, JSON.stringify(on)); } catch { /* ignore */ }
  commit({ ...state, on });
  // 这些开关也跟随账号保存（见 prefsCloud）
  void import('./prefsCloud').then(m => m.schedulePrefsPush()).catch(() => { /* 模块加载失败时忽略 */ });
}
export function subscribeFeatures(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }

/** React 钩子：开关变化时重新渲染 */
export function useAssistantFeatures(): FeatureState {
  return useSyncExternalStore(subscribeFeatures, getFeatureState, getFeatureState);
}

/* ================= 事件总线 ================= */
export type AssistantEvent =
  | { type: 'task.completed'; taskId: string; title: string; category?: string; goalId?: string | null }
  | { type: 'task.uncompleted'; taskId: string }
  | { type: 'loop.advance'; goalId: string; goalTitle: string; stage: string }
  | { type: 'loop.verify'; goalId: string; goalTitle: string; passed: boolean }
  | { type: 'loop.close'; goalId: string; goalTitle: string }
  | { type: 'coordination.confirmed'; goalId: string; goalTitle: string }
  | { type: 'inbox.processed'; itemId: string; title: string };

const eventListeners = new Set<(e: AssistantEvent) => void>();
export function emitAssistant(e: AssistantEvent): void { eventListeners.forEach(l => { try { l(e); } catch { /* 单个监听器出错不影响其他 */ } }); }
export function onAssistant(fn: (e: AssistantEvent) => void): () => void { eventListeners.add(fn); return () => { eventListeners.delete(fn); }; }

/* ================= 存储工具 ================= */
export function loadJSON<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
}
export function saveJSON(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 存储已满或隐私模式 */ }
}
export function uid(prefix = 'id'): string { return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`; }
export function todayISO(d: Date = new Date()): string { return toLocalDateISO(d); }
