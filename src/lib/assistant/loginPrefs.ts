/**
 * TBH 助手层 · 登录自主（第一阶段：只在本机生效，不改数据库）
 *
 * - 保持登录由本人选择：不保持（关闭浏览器后即退出）、1 天、7 天（默认）、30 天。
 *   功能关闭时沿用原来的固定 8 小时。
 * - 可选的本机密码：在这台设备的浏览器上设置后，登录时需要输入密码。
 *   密码用浏览器自带的 Web Crypto（PBKDF2-SHA-256，随机盐，10 万次迭代）处理后再保存，不保存明文。
 *   连续输错 5 次暂停 1 分钟。
 *
 * 保护范围（界面和文档中都必须如实说明）：本机密码只对这台设备的浏览器有效；
 * 换设备或清除浏览器数据后需要重新设置；也无法阻止别人用别的设备输入你的姓名进入。
 * 要实现所有设备一致的保护，需要接入扫码或验证码登录（第二阶段）。
 */
import { loadJSON, saveJSON } from './core';

export type KeepChoice = 'none' | '1' | '7' | '30';
export const KEEP_OPTIONS: { k: KeepChoice; n: string; hours: number }[] = [
  { k: 'none', n: '不保持（关闭浏览器后即退出）', hours: 0 },
  { k: '1', n: '保持 1 天', hours: 24 },
  { k: '7', n: '保持 7 天', hours: 168 },
  { k: '30', n: '保持 30 天', hours: 720 },
];
export const DEFAULT_KEEP: KeepChoice = '7';
export const LEGACY_TTL_MS = 8 * 60 * 60 * 1000;

export const MIN_PASSWORD_LENGTH = 4;
export const MAX_ATTEMPTS = 5;
export const LOCKOUT_MS = 60 * 1000;
export const PBKDF2_ITERATIONS = 100_000;

const PREFS_KEY = 'tbh-login-prefs';
const LOCK_KEY = 'tbh-device-lock';
const ATTEMPTS_KEY = 'tbh-device-lock-attempts';
export const LOGIN_USER_KEY = 'tbh-current-user';
export const LOGIN_TIME_KEY = 'tbh-login-time';
export const LOGIN_TEAM_KEY = 'tbh-current-team';

/* ================= 保持登录 ================= */
export function getKeepChoice(): KeepChoice {
  const v = loadJSON<{ keep?: unknown } | null>(PREFS_KEY, null);
  return v && typeof v === 'object' && KEEP_OPTIONS.some(o => o.k === v.keep) ? (v.keep as KeepChoice) : DEFAULT_KEEP;
}
export function setKeepChoice(k: KeepChoice): void { saveJSON(PREFS_KEY, { keep: k }); }
/**
 * 修改「保持登录」的选择，并让它对当前这次登录立即生效：
 * 把登录状态搬到对应的位置（「不保持」放会话存储，其余放本地存储），登录时间保持不变，时长仍从登录时算起。
 */
export function applyKeepChoice(k: KeepChoice): void {
  const st = readLoginState();
  const teamId = (typeof localStorage !== 'undefined' ? localStorage.getItem(LOGIN_TEAM_KEY) : null) ?? (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(LOGIN_TEAM_KEY) : null) ?? '';
  setKeepChoice(k);
  if (!st) return;
  try { clearLoginState({ team: true }); } catch { /* ignore */ }
  const store = k === 'none' ? sessionStorage : localStorage;
  if (!store) return;
  store.setItem(LOGIN_USER_KEY, st.userId);
  store.setItem(LOGIN_TIME_KEY, String(st.loginTime));
  if (teamId) store.setItem(LOGIN_TEAM_KEY, teamId);
}
export function keepLabel(k: KeepChoice): string { return KEEP_OPTIONS.find(o => o.k === k)?.n ?? ''; }
/** 登录状态的有效时长；「不保持」为 0 */
export function sessionTtlMs(k: KeepChoice = getKeepChoice()): number { return (KEEP_OPTIONS.find(o => o.k === k)?.hours ?? 0) * 3600000; }

export interface LoginState { userId: string; loginTime: number }
/** 读取登录状态：先看本地存储，再看会话存储（「不保持」时登录状态只存在会话存储里） */
export function readLoginState(): LoginState | null {
  for (const store of [typeof localStorage !== 'undefined' ? localStorage : null, typeof sessionStorage !== 'undefined' ? sessionStorage : null]) {
    if (!store) continue;
    try {
      const userId = store.getItem(LOGIN_USER_KEY); const t = store.getItem(LOGIN_TIME_KEY);
      if (userId && t && Number.isFinite(Number(t))) return { userId, loginTime: Number(t) };
    } catch { /* 存储不可用（如隐私模式） */ }
  }
  return null;
}
export function isLoginValid(st: LoginState | null, featureOn: boolean, now: number = Date.now()): boolean {
  if (!st) return false;
  // 「不保持」：登录状态只存在会话存储里，浏览器会话结束（关闭浏览器）后随之消失
  if (featureOn && getKeepChoice() === 'none') return true;
  const ttl = featureOn ? sessionTtlMs() : LEGACY_TTL_MS;
  return ttl > 0 && now - st.loginTime < ttl;
}
/**
 * 保存登录状态。返回是否保存成功：存储不可用（空间已满、隐私模式、禁止网站数据）时保存不上，
 * 这次登录仍然有效，但下次打开需要重新登录，调用方据此提示本人。
 * keep 为 null 表示功能关闭（保持原来的做法：本地存储，固定 8 小时）。
 */
export function persistLogin(userId: string, teamId: string, keep: KeepChoice | null, now: number = Date.now()): boolean {
  try { clearLoginState({ team: true }); } catch { /* ignore */ }
  const store = keep === 'none' ? sessionStorage : localStorage;
  if (!store) return false;
  try {
    store.setItem(LOGIN_USER_KEY, userId);
    store.setItem(LOGIN_TIME_KEY, String(now));
    if (teamId) store.setItem(LOGIN_TEAM_KEY, teamId);
  } catch { return false; }
  if (keep) setKeepChoice(keep);
  return true;
}
/** 清除登录状态。默认只清除用户与登录时间（与改动前退出登录的做法一致）；team 为 true 时同时清除团队标识 */
export function clearLoginState(opts: { team?: boolean } = {}): void {
  for (const store of [typeof localStorage !== 'undefined' ? localStorage : null, typeof sessionStorage !== 'undefined' ? sessionStorage : null]) {
    if (!store) continue;
    try { store.removeItem(LOGIN_USER_KEY); store.removeItem(LOGIN_TIME_KEY); if (opts.team) store.removeItem(LOGIN_TEAM_KEY); } catch { /* ignore */ }
  }
}

/* ================= 退出原因记录 ================= */
const LOGOUT_REASON_KEY = 'tbh-last-logout';
export type LogoutReason = 'explicit' | 'expired' | 'state_missing' | 'ticket_missing' | 'restore_invalid' | 'user_missing';
const LOGOUT_REASON_TEXT: Record<LogoutReason, string> = {
  explicit: '本人点了退出登录',
  expired: '登录状态超过了保持登录的时长',
  state_missing: '登录状态已不在（选择了不保持登录后重新打开，或在这台设备的其他标签页退出了登录）',
  ticket_missing: '本机没有有效的通行凭证',
  restore_invalid: '打开应用时登录状态或凭证已经无效',
  user_missing: '内存里找不到当前登录人的成员记录',
};
/**
 * 记录最近一次回到登录页的原因和时间，只保存在本机。
 * 成员反馈“莫名其妙回到登录界面”时，可以据此查明是哪一种情况，不必靠猜。
 */
export function recordLogoutReason(reason: LogoutReason, now: number = Date.now()): void {
  try { localStorage.setItem(LOGOUT_REASON_KEY, JSON.stringify({ reason, text: LOGOUT_REASON_TEXT[reason], at: now })); } catch { /* 存储不可用时忽略 */ }
}
/** 读出最近一次回到登录页的记录；没有记录或记录损坏时返回空 */
export function readLastLogout(): { reason: LogoutReason; text: string; at: number } | null {
  try {
    const raw = localStorage.getItem(LOGOUT_REASON_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { reason?: unknown; at?: unknown };
    if (typeof v.reason !== 'string' || !(v.reason in LOGOUT_REASON_TEXT) || typeof v.at !== 'number') return null;
    return { reason: v.reason as LogoutReason, text: LOGOUT_REASON_TEXT[v.reason as LogoutReason], at: v.at };
  } catch { return null; }
}

/** 清除「上一次回到登录页」的记录（登录成功时调用） */
export function clearLastLogoutRecord(): void {
  try { localStorage.removeItem(LOGOUT_REASON_KEY); } catch { /* 存储不可用时忽略 */ }
}

/* ================= 登录页上的说明：为什么回到了登录页 ================= */

/** 登录页上显示的说法（给使用的人看，比上面记录用的文字更直白）；本人主动退出的不显示 */
const LOGOUT_NOTICE_TEXT: Record<LogoutReason, string> = {
  explicit: '',
  expired: '距离上次登录已经超过保持登录的时长',
  state_missing: '这台设备选择的是「不保持登录」，关闭浏览器或应用后就需要重新登录',
  ticket_missing: '本机保存的登录凭证已经失效，重新登录即可',
  restore_invalid: '上次的登录已经过期',
  user_missing: '本机保存的成员名单里暂时找不到这位成员，常见原因是本机存储空间不足、数据没有保存成功',
};
/** 用过这台设备（同意过隐私说明），却没有留下登录状态 */
const NO_LOGIN_STATE_NOTICE = '这台设备没有保留登录状态。常见原因：选择了「不保持登录」、使用了隐私模式，或浏览器清除了网站数据。要免去每次登录，可在「隐私与设置 › 账号与登录」里选择保持 7 天或 30 天，并每次从同一个入口打开应用。';
const pad2 = (n: number) => String(n).padStart(2, '0');
/**
 * 登录页上显示的一句说明：最近一次为什么回到登录页、大约几点。
 * 只读本机已有的记录，不改变任何登录行为。本人主动退出的不显示。
 */
export function lastLogoutNotice(now: number = Date.now()): string | null {
  const rec = readLastLogout();
  if (!rec) return null;
  const text = LOGOUT_NOTICE_TEXT[rec.reason];
  if (!text) return null;
  const t = new Date(rec.at);
  const n = new Date(now);
  const sameDay = t.getFullYear() === n.getFullYear() && t.getMonth() === n.getMonth() && t.getDate() === n.getDate();
  const when = sameDay ? `今天 ${pad2(t.getHours())}:${pad2(t.getMinutes())}` : `${t.getMonth() + 1}月${t.getDate()}日 ${pad2(t.getHours())}:${pad2(t.getMinutes())}`;
  return `上次回到登录页（${when}）：${text}。`;
}
/** 用过这台设备（同意过隐私说明）、却没有留下登录状态时显示的说明；第一次使用的设备不显示 */
export function noLoginStateNotice(): string | null {
  try { return localStorage.getItem('tbh-privacy-consented') ? NO_LOGIN_STATE_NOTICE : null; } catch { return null; }
}

/* ================= 本机密码 ================= */
interface LockRecord { salt: string; hash: string; iterations: number; setAt: string }
type LockStore = Record<string, LockRecord>;
interface Attempts { count: number; firstAt?: number; lockedUntil?: number }

function loadLocks(): LockStore {
  const v = loadJSON<LockStore | null>(LOCK_KEY, null);
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}
function loadAttempts(): Record<string, Attempts> {
  const v = loadJSON<Record<string, Attempts> | null>(ATTEMPTS_KEY, null);
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}
export function hasDevicePassword(userId: string): boolean {
  const r = loadLocks()[userId];
  return !!r && typeof r.salt === 'string' && typeof r.hash === 'string' && typeof r.iterations === 'number';
}
export function clearDevicePassword(userId: string): void {
  const locks = loadLocks(); delete locks[userId]; saveJSON(LOCK_KEY, locks);
  const attempts = loadAttempts(); delete attempts[userId]; saveJSON(ATTEMPTS_KEY, attempts);
}
const toHex = (buf: ArrayBuffer | Uint8Array) => Array.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
function subtle(): SubtleCrypto | null { return typeof crypto !== 'undefined' && crypto.subtle ? crypto.subtle : null; }

async function derive(password: string, saltHex: string, iterations: number): Promise<string> {
  const s = subtle();
  if (!s) throw new Error('当前浏览器不支持安全加密');
  const key = await s.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await s.deriveBits({ name: 'PBKDF2', salt: Uint8Array.from(saltHex.match(/.{2}/g) || [], h => parseInt(h, 16)), iterations, hash: 'SHA-256' }, key, 256);
  return toHex(bits);
}
export function passwordProblem(password: string): string {
  if (!password || password.length < MIN_PASSWORD_LENGTH) return `密码至少 ${MIN_PASSWORD_LENGTH} 位`;
  if (password.length > 64) return '密码最多 64 位';
  return '';
}
/** 设置或修改本机密码 */
export async function setDevicePassword(userId: string, password: string): Promise<void> {
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await derive(password, salt, PBKDF2_ITERATIONS);
  const locks = loadLocks();
  locks[userId] = { salt, hash, iterations: PBKDF2_ITERATIONS, setAt: new Date().toISOString() };
  saveJSON(LOCK_KEY, locks);
  const attempts = loadAttempts(); delete attempts[userId]; saveJSON(ATTEMPTS_KEY, attempts);
}
/** 当前是否因输错次数过多而暂停 */
export function lockState(userId: string, now: number = Date.now()): { locked: boolean; remainingMs: number } {
  const a = loadAttempts()[userId];
  const until = a && typeof a.lockedUntil === 'number' ? a.lockedUntil : 0;
  return until > now ? { locked: true, remainingMs: until - now } : { locked: false, remainingMs: 0 };
}
export type VerifyResult = 'ok' | 'wrong' | 'locked' | 'none';
// 同一个人的验证按顺序进行：否则同时发起多次验证时，输错次数只会计到一次，限速就形同虚设
const inflight: Record<string, Promise<unknown>> = {};
export function verifyDevicePassword(userId: string, password: string, now: number = Date.now()): Promise<VerifyResult> {
  const run = () => verifySerialized(userId, password, now);
  const next = (inflight[userId] ?? Promise.resolve()).then(run, run);
  inflight[userId] = next.catch(() => {});
  next.finally(() => { if (inflight[userId] === next) delete inflight[userId]; }).catch(() => {});
  return next as Promise<VerifyResult>;
}
/** 验证本机密码。逐字节比较，不因比较顺序泄露信息 */
async function verifySerialized(userId: string, password: string, now: number): Promise<VerifyResult> {
  const rec = loadLocks()[userId];
  if (!rec || typeof rec.salt !== 'string' || typeof rec.hash !== 'string') return 'none';
  const attempts = loadAttempts();
  const a = attempts[userId] ?? { count: 0 };
  if (typeof a.lockedUntil === 'number' && a.lockedUntil > now) return 'locked';
  let ok = false;
  try {
    const got = await derive(password, rec.salt, rec.iterations);
    if (got.length === rec.hash.length) { let diff = 0; for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ rec.hash.charCodeAt(i); ok = diff === 0; }
  } catch { ok = false; }
  if (ok) { delete attempts[userId]; saveJSON(ATTEMPTS_KEY, attempts); return 'ok'; }
  a.count = (typeof a.count === 'number' ? a.count : 0) + 1;
  if (a.count >= MAX_ATTEMPTS) { a.lockedUntil = now + LOCKOUT_MS; a.count = 0; }
  attempts[userId] = a; saveJSON(ATTEMPTS_KEY, attempts);
  return 'wrong';
}
