/**
 * 账号密码（所有设备一致）：规则和对云端函数的调用，不依赖界面。
 *
 * - 从 2026-12-14 起，需要密码的成员登录时必须输入密码；还没有密码的，先设置密码才能继续。
 * - 密码保存在云端，换一台设备登录时同样要输入。管理员不在此列（不强制设置密码）。
 * - 管理员另有一个「管理密码」，用于重置成员密码：重置时云端会核对它。管理员登录时本来不需要密码；
 *   但设置管理密码之后，登录时要输入它，因为云端要核对它才发给通行凭证（见 src/lib/appTicket.ts）。
 * - 云端调用失败（网络故障、云端函数缺失、没有连接云端、等待超时）时一律返回「不可用」，
 *   由调用方决定怎样处理，这里不抛出异常。
 * - 保护范围（界面和文档中都必须如实说明）：登录时只核对「输入的密码是否正确」，并不核实操作的人是谁。
 *   在成员本人设置密码之前，任何人都可以用这位成员的姓名首次登录，并替他设置密码。
 */
import { isFeatureOnNoMaster, loadJSON, saveJSON, todayISO } from './assistant/core';

/** 从这一天起，需要密码的成员登录时必须输入密码 */
export const PASSWORD_ENFORCE_FROM = '2026-12-14';
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 64;
/** 单次云端调用最多等待的时间，超过后按「不可用」处理 */
export const PASSWORD_CALL_TIMEOUT_MS = 6000;
/** 云端没有返回等待时间时，锁定提示里使用的秒数 */
export const LOCKED_WAIT_FALLBACK_SECONDS = 300;

/** 查不到密码状态、或者核对不了密码，已按原方式登录时显示的提示 */
export const PASSWORD_UNAVAILABLE_NOTICE = '密码功能暂时不可用，已按原方式登录';
/** 设置密码没有保存成功（包括云端找不到这位成员），已按原方式登录时显示的提示 */
export const PASSWORD_SAVE_FAILED_NOTICE = '暂时无法保存密码，已按原方式登录，下次登录时会再次提示';

/**
 * 这位成员现在是否必须使用密码登录。
 * 开关关闭、没有成员信息、成员是管理员、本地日期早于 2026-12-14 时都不需要。
 * 只看「账号密码」分项开关，不受界面总开关影响。
 * 设置了管理密码的管理员不经过这里：云端要求核对密码才发给通行凭证时，登录流程会请他输入（见 src/App.tsx）。
 */
export function passwordRequired(member: { role?: string | null } | null | undefined, today: string = todayISO()): boolean {
  if (!isFeatureOnNoMaster('acpwd')) return false;
  if (!member) return false;
  if (member.role === 'admin') return false;
  return today >= PASSWORD_ENFORCE_FROM;
}

/** 密码是否符合要求：6 到 64 位。符合时返回空字符串，否则返回给成员看的说明 */
export function passwordProblem(password: string): string {
  // 按字符数计算，一个表情算一个字符
  const length = Array.from(password).length;
  if (length < PASSWORD_MIN_LENGTH) return `密码至少 ${PASSWORD_MIN_LENGTH} 位`;
  if (length > PASSWORD_MAX_LENGTH) return `密码最多 ${PASSWORD_MAX_LENGTH} 位`;
  return '';
}

/* ================= 本机记录：这位成员已经核对过密码 ================= */

/** 本机记录的键名，内容是已经核对过密码的成员编号 */
const CHECKED_KEY = 'tbh-acct-password-checked';

function loadChecked(): string[] {
  const value = loadJSON<unknown>(CHECKED_KEY, null);
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
}
/**
 * 打开应用时，本机是否记着「这位成员已经核对过密码」。
 * 只用于打开应用时的检查，免得每次都等云端回答；重新登录时不看这条记录，仍然要查询并核对密码。
 */
export function hasPasswordChecked(memberId: string): boolean {
  return loadChecked().includes(memberId);
}
/** 云端确认这位成员已经设置了密码之后，在本机记下。没有成员编号时不记录 */
export function markPasswordChecked(memberId: string): void {
  if (!memberId || hasPasswordChecked(memberId)) return;
  saveJSON(CHECKED_KEY, [...loadChecked(), memberId]);
}
/** 清掉本机关于这位成员的记录（例如密码刚被重置） */
export function clearPasswordChecked(memberId: string): void {
  if (!hasPasswordChecked(memberId)) return;
  saveJSON(CHECKED_KEY, loadChecked().filter(id => id !== memberId));
}

/* ================= 云端调用 ================= */

type RpcOutcome = { ok: true; data: unknown } | { ok: false };
const TIMED_OUT = Symbol('超时');

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** 把云端给出的等待时间换算成提示里用的秒数：向上取整、至少 1 秒；没有给出或者数值不对时使用默认值 */
function waitSecondsOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.max(1, Math.ceil(value)) : LOCKED_WAIT_FALLBACK_SECONDS;
}

/**
 * 调用一个账号密码相关的云端函数。
 * 参数名必须与云端函数的定义完全一致。任何失败（没有客户端、网络错误、返回了错误、等待超时）
 * 都返回 { ok: false }，不会抛出异常。
 */
async function callPasswordFunction(name: string, args: Record<string, unknown>, timeoutMs: number): Promise<RpcOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { getSupabaseClient } = await import('@/supabase/client');
    const client = getSupabaseClient();
    if (!client) return { ok: false };
    const timeout = new Promise<typeof TIMED_OUT>(resolve => { timer = setTimeout(() => resolve(TIMED_OUT), timeoutMs); });
    const outcome = await Promise.race([client.rpc(name, args), timeout]);
    if (outcome === TIMED_OUT) return { ok: false };
    if (outcome.error) return { ok: false };
    return { ok: true, data: outcome.data };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

export type PasswordStatus = { kind: 'set' } | { kind: 'none' } | { kind: 'unavailable' };

/** 这位成员是否已经设置了登录密码 */
export async function fetchPasswordStatus(memberId: string, timeoutMs: number = PASSWORD_CALL_TIMEOUT_MS): Promise<PasswordStatus> {
  const outcome = await callPasswordFunction('member_password_status', { p_member_id: memberId }, timeoutMs);
  if (!outcome.ok) return { kind: 'unavailable' };
  if (outcome.data === true) return { kind: 'set' };
  if (outcome.data === false) return { kind: 'none' };
  return { kind: 'unavailable' };
}

export type SavePasswordResult =
  | { kind: 'ok' }
  | { kind: 'bad_password' }
  | { kind: 'no_member' }
  | { kind: 'old_password_wrong' }
  | { kind: 'locked'; waitSeconds: number }
  | { kind: 'unavailable' };

/**
 * 设置登录密码。还没有密码时不需要旧密码；已经有密码时必须提供正确的旧密码。
 * 新密码明显不符合要求时直接返回 bad_password，不再请求云端。
 * 管理员设置管理密码用的也是这一个函数，保存的是管理员自己的密码。
 */
export async function savePassword(memberId: string, newPassword: string, oldPassword?: string, timeoutMs: number = PASSWORD_CALL_TIMEOUT_MS): Promise<SavePasswordResult> {
  if (passwordProblem(newPassword)) return { kind: 'bad_password' };
  const args: Record<string, unknown> = { p_member_id: memberId, p_new_password: newPassword };
  if (oldPassword !== undefined) args.p_old_password = oldPassword;
  const outcome = await callPasswordFunction('member_password_set', args, timeoutMs);
  if (!outcome.ok) return { kind: 'unavailable' };
  const data = asRecord(outcome.data);
  if (!data) return { kind: 'unavailable' };
  if (data.ok === true) return { kind: 'ok' };
  const error = data.error;
  if (data.ok === false && (error === 'bad_password' || error === 'no_member' || error === 'old_password_wrong')) return { kind: error };
  // 已经有密码、又连续多次没通过旧密码核对：云端会锁定一段时间
  if (data.ok === false && error === 'locked') return { kind: 'locked', waitSeconds: waitSecondsOf(data.waitSeconds) };
  return { kind: 'unavailable' };
}

export type CheckPasswordResult =
  | { kind: 'ok' }
  | { kind: 'wrong' }
  | { kind: 'locked'; waitSeconds: number }
  | { kind: 'none' }
  | { kind: 'unavailable' };

/**
 * 核对登录密码。none 表示这位成员现在没有密码（例如密码刚被管理员重置）。
 * 没有输入密码时直接按不正确处理，不请求云端，也不会计入云端的错误次数。
 */
export async function checkPassword(memberId: string, password: string, timeoutMs: number = PASSWORD_CALL_TIMEOUT_MS): Promise<CheckPasswordResult> {
  if (!password) return { kind: 'wrong' };
  const outcome = await callPasswordFunction('member_password_verify', { p_member_id: memberId, p_password: password }, timeoutMs);
  if (!outcome.ok) return { kind: 'unavailable' };
  const data = asRecord(outcome.data);
  if (!data) return { kind: 'unavailable' };
  if (data.result === 'ok') return { kind: 'ok' };
  if (data.result === 'wrong') return { kind: 'wrong' };
  if (data.result === 'none') return { kind: 'none' };
  if (data.result === 'locked') return { kind: 'locked', waitSeconds: waitSecondsOf(data.waitSeconds) };
  return { kind: 'unavailable' };
}

export type ResetPasswordResult =
  | { kind: 'ok' }
  | { kind: 'not_admin' }
  | { kind: 'no_member' }
  | { kind: 'admin_password_required' }
  | { kind: 'admin_password_wrong' }
  | { kind: 'locked'; waitSeconds: number }
  | { kind: 'audit_failed' }
  | { kind: 'unavailable' };

/**
 * 管理员清除一位成员的登录密码，这位成员下次登录时需要重新设置。
 * 必须提供管理员自己的管理密码，由云端核对通过后才执行；只凭管理员编号不能重置。
 * 没有输入管理密码时直接按不正确处理，不请求云端，也不会计入云端的错误次数。
 */
export async function resetPasswordByAdmin(memberId: string, adminId: string, adminPassword: string, timeoutMs: number = PASSWORD_CALL_TIMEOUT_MS): Promise<ResetPasswordResult> {
  if (!adminPassword) return { kind: 'admin_password_wrong' };
  const outcome = await callPasswordFunction('member_password_reset', { p_member_id: memberId, p_admin_id: adminId, p_admin_password: adminPassword }, timeoutMs);
  if (!outcome.ok) return { kind: 'unavailable' };
  const data = asRecord(outcome.data);
  if (!data) return { kind: 'unavailable' };
  if (data.ok === true) return { kind: 'ok' };
  const error = data.error;
  if (data.ok === false && (error === 'not_admin' || error === 'no_member' || error === 'admin_password_required' || error === 'admin_password_wrong' || error === 'audit_failed')) return { kind: error };
  if (data.ok === false && error === 'locked') return { kind: 'locked', waitSeconds: waitSecondsOf(data.waitSeconds) };
  return { kind: 'unavailable' };
}
