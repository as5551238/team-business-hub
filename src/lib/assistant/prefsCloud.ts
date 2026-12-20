/**
 * 个人设置跟随账号（2026-12-19 用户确认）。
 *
 * 主题、布局、文字大小、功能开关这些个人设置原来只保存在当前浏览器里。浏览器清除了网站数据，或者换了一个入口打开
 * （另一个浏览器、桌面图标、应用内浏览器各有一份独立的存储），设置就变回默认。现在把它们同时保存到团队云端
 * （每位成员一份），登录后如果本机还没有、或者本机的比较旧，就从云端恢复。
 *
 * - 只包含界面偏好。登录状态、通行凭证、密码、AI 密钥、邮件配置这些内容不上传。
 * - 由「个人设置跟随账号」开关控制：关闭的设备不上传，也不从云端恢复。
 * - 哪一边更新：用本机最后一次改动的时间与云端记录的更新时间比较。本机有改动还没传上去时，以本机为准。
 * - 从云端恢复后页面会重新加载一次（主题、开关这些是在应用启动时读取的）。
 */
import { getSupabaseClient } from '@/supabase/client';
import { isFeatureOn } from './core';
import { loadTicket } from '@/lib/appTicket';
import { currentTeamId } from './teamCloud';

/** 当前登录人的编号 */
function currentMemberId(): string { try { return loadTicket()?.memberId || ''; } catch { return ''; } }

export const PREFS_TABLE = 'member_preferences';
/** 跟随账号的设置：本机存储里的键名 → 内容 */
export const PREFS_KEYS = [
  'tbh-theme',
  'tbh-theme-layers-2027',
  'tbh-se27-sidebar',
  'tbh-ui-density',
  'tbh-nav-layout',
  'tbh-sidebar-mode',
  'tbh-density',
  'tbh-tasks-view-mode',
  'tbh-tasks-view-chosen',
  'tbh-tasks-quad-range',
  'tbh-assistant-master',
  'tbh-assistant-features',
] as const;
/** 本机最后一次改动这些设置的时间 */
const SAVED_AT_KEY = 'tbh-prefs-saved-at';
/** 本机有改动还没有传到云端 */
const UNSYNCED_KEY = 'tbh-prefs-unsynced';
/** 本机现在保存的是哪位成员的设置（几个人共用一台设备时，换人登录后不把上一个人的设置传到新成员的云端） */
const OWNER_KEY = 'tbh-prefs-owner';
/** 两台设备的时钟可能相差几十秒：相差不到这个数时认为两边同时改动 */
const CLOCK_TOLERANCE_MS = 60_000;
const PUSH_DELAY_MS = 2000;

/** 重新加载页面：从云端恢复设置后调用。测试里可以替换 */
let reloader: () => void = () => { try { window.location.reload(); } catch { /* 环境不支持时忽略 */ } };
/** 仅供测试：替换「重新加载页面」的做法 */
export function setPrefsReloaderForTest(fn: () => void): void { reloader = fn; }

/** 本机现在的这些设置（只列出已经保存过的） */
export function collectPrefs(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of PREFS_KEYS) {
    try { const value = localStorage.getItem(key); if (value !== null) out[key] = value; } catch { /* 读取失败时跳过 */ }
  }
  return out;
}

function currentOwner(): string { try { return localStorage.getItem(OWNER_KEY) || ''; } catch { return ''; } }
function setOwner(memberId: string): void { try { localStorage.setItem(OWNER_KEY, memberId); } catch { /* 忽略 */ } }
/** 清掉本机的这些设置（恢复为默认值） */
function clearLocalPrefs(): void {
  for (const key of PREFS_KEYS) { try { localStorage.removeItem(key); } catch { /* 忽略 */ } }
  try { localStorage.removeItem(SAVED_AT_KEY); localStorage.removeItem(UNSYNCED_KEY); } catch { /* 忽略 */ }
}
function markSaved(now: number = Date.now()): void {
  try { localStorage.setItem(SAVED_AT_KEY, String(now)); localStorage.setItem(UNSYNCED_KEY, '1'); } catch { /* 浏览器不允许写入时忽略 */ }
  const memberId = currentMemberId();
  if (memberId) setOwner(memberId);
}
/** 本机有改动还没有传到云端 */
export function hasUnsyncedPrefs(): boolean { try { return localStorage.getItem(UNSYNCED_KEY) === '1'; } catch { return false; } }

let timer: number | null = null;
/** 设置改动之后调用：稍等片刻，把本机的设置传到云端（连续改动只传最后一次） */
export function schedulePrefsPush(delayMs: number = PUSH_DELAY_MS): void {
  if (!isFeatureOn('prefsCloud')) return;
  markSaved();
  if (timer !== null) window.clearTimeout(timer);
  timer = window.setTimeout(() => { timer = null; void pushPrefs(); }, delayMs);
}
/** 立即把本机的设置传到云端（如果有还没传的改动）。返回是否传成功 */
export async function pushPrefs(): Promise<boolean> {
  if (!isFeatureOn('prefsCloud')) return false;
  const memberId = currentMemberId();
  const sb = getSupabaseClient();
  if (!memberId || !sb) return false;
  if (!hasUnsyncedPrefs()) return true;
  // 本机保存的是另一位成员的设置（几个人共用一台设备）：不把它们传到当前成员的云端
  const owner = currentOwner();
  if (owner && owner !== memberId) return false;
  try {
    const res = await sb.from(PREFS_TABLE).upsert({ member_id: memberId, team_id: currentTeamId() ?? '', data: collectPrefs() }, { onConflict: 'member_id' }).select('updated_at');
    if (res.error) return false;
    try { localStorage.removeItem(UNSYNCED_KEY); } catch { /* 忽略 */ }
    setOwner(memberId);
    // 保存时间用数据库返回的时间：两台设备的时钟可能不一致，比较新旧时两边都用数据库的时间
    const savedAt = Date.parse(String(res.data?.[0]?.updated_at || ''));
    if (Number.isFinite(savedAt)) { try { localStorage.setItem(SAVED_AT_KEY, String(savedAt)); } catch { /* 忽略 */ } }
    return true;
  } catch {
    return false;
  }
}

/** 把云端的一份设置写回本机。返回有没有改动 */
export function applyPrefs(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  let changed = false;
  for (const key of PREFS_KEYS) {
    const value = (data as Record<string, unknown>)[key];
    if (typeof value !== 'string') continue;
    try {
      if (localStorage.getItem(key) !== value) { localStorage.setItem(key, value); changed = true; }
    } catch { /* 浏览器不允许写入时忽略 */ }
  }
  return changed;
}

/**
 * 登录到团队之后调用（打开应用、切换团队时）：与云端比较，决定是从云端恢复，还是把本机的传上去。
 * 返回做了什么：none 没有变化；applied 从云端恢复了设置（随后页面会重新加载）；pushed 把本机的设置传了上去。
 */
export async function pullPrefs(): Promise<'none' | 'applied' | 'pushed'> {
  if (!isFeatureOn('prefsCloud')) return 'none';
  const memberId = currentMemberId();
  const sb = getSupabaseClient();
  if (!memberId || !sb) return 'none';
  // 本机保存的是另一位成员的设置：以当前成员的云端为准，云端没有就从默认值开始，不上传本机的内容
  const foreign = (() => { const owner = currentOwner(); return !!owner && owner !== memberId; })();
  let row: { data?: unknown; updated_at?: string } | null = null;
  try {
    const res = await sb.from(PREFS_TABLE).select('data,updated_at').eq('member_id', memberId).maybeSingle();
    if (res.error) return 'none';
    row = res.data as { data?: unknown; updated_at?: string } | null;
  } catch {
    return 'none';
  }
  const remoteData = row?.data;
  const cloudEmpty = !remoteData || typeof remoteData !== 'object' || Object.keys(remoteData as object).length === 0;
  const remoteAt = Date.parse(row?.updated_at || '') || 0;
  if (cloudEmpty) {
    if (foreign) {
      // 本机恢复为默认值，并重新加载页面：主题、功能开关这些在内存里还是上一位成员的
      clearLocalPrefs();
      setOwner(memberId);
      reloader();
      return 'applied';
    }
    // 云端还没有这份设置：本机保存过的话传上去
    if (Object.keys(collectPrefs()).length > 0) { try { localStorage.setItem(UNSYNCED_KEY, '1'); } catch { /* 忽略 */ } if (await pushPrefs()) return 'pushed'; }
    return 'none';
  }
  if (foreign) {
    // 先把本机恢复为默认值，再写回当前成员在云端保存的设置，然后重新加载页面（内存里还是上一位成员的设置）
    clearLocalPrefs();
    applyPrefs(remoteData);
    try { localStorage.setItem(SAVED_AT_KEY, String(remoteAt || Date.now())); localStorage.removeItem(UNSYNCED_KEY); } catch { /* 忽略 */ }
    setOwner(memberId);
    reloader();
    return 'applied';
  }
  const localAt = Number(localStorage.getItem(SAVED_AT_KEY) || '0') || 0;
  // 本机有改动还没传上去，或者本机的改动比云端新：以本机为准
  if (hasUnsyncedPrefs() || localAt > remoteAt + CLOCK_TOLERANCE_MS) {
    try { localStorage.setItem(UNSYNCED_KEY, '1'); } catch { /* 忽略 */ }
    return (await pushPrefs()) ? 'pushed' : 'none';
  }
  // 云端的比本机新（或者本机从来没有保存过）：从云端恢复
  if (remoteAt > localAt + CLOCK_TOLERANCE_MS || localAt === 0) {
    if (applyPrefs(remoteData)) {
      try { localStorage.setItem(SAVED_AT_KEY, String(remoteAt || Date.now())); localStorage.removeItem(UNSYNCED_KEY); } catch { /* 忽略 */ }
      setOwner(memberId);
      reloader();
      return 'applied';
    }
  }
  return 'none';
}
