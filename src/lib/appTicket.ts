/**
 * 通行凭证：登录后从云端取得，保存在本机，之后的每次请求都通过请求头带上（见 src/supabase/client.ts）。
 *
 * - 登录时调用 obtainTicket：向云端取得凭证并保存到本机。成功后调用 refreshSupabaseHeaders()（src/supabase/client.ts），
 *   云端客户端之后的请求（包括离线补写、数据同步）都会带上它。
 * - 退出登录时调用 discardTicket：作废凭证（失败也没有关系），清除本机保存的凭证；
 *   接着调用 refreshSupabaseHeaders()，云端客户端去掉请求头。
 * - loadTicket 只返回有效的凭证（没有过期、内容完整）；过期或者损坏的会顺手清掉。
 * - 凭证保存在浏览器的本地存储里，换一台设备需要重新登录。
 * - 云端调用失败（网络故障、没有连接云端、等待超时、返回的内容对不上）时返回「不可用」，不会抛出异常，
 *   由调用方决定怎样处理。
 * - 凭证里带着团队的通知通道密钥（syncKey）：同一个团队的成员拿到的是同一个密钥，设备之间用它组成互相通知「数据有更新」的通道
 *   （见 src/lib/syncPings.ts）。较早保存的凭证里没有这一项，可以用 refreshSyncKey 补取。
 * 
 * 保护范围（界面和文档中都必须如实说明）：凭证只说明「持有它的这台设备登录时通过了身份确认」，
 * 不核实此刻操作的人是谁。登录状态如果没有有效凭证，打开应用时按已退出登录处理。
 */

/** 请求头的名称：权限策略通过它读取凭证 */
export const TICKET_HEADER = 'x-app-ticket';
/** 凭证保存在浏览器本地存储里的键名 */
export const TICKET_STORAGE_KEY = 'tbh-app-ticket';
/** 单次云端调用最多等待的时间，超过后按「不可用」处理 */
export const TICKET_CALL_TIMEOUT_MS = 6000;
/** 取不到凭证、不能进入应用时显示的提示 */
export const TICKET_UNAVAILABLE_TEXT = '暂时无法登录，请稍后重试';

export interface AppTicket {
  /** 凭证本身，也就是请求头里的值 */
  ticket: string;
  /** 过期时间：距 1970-01-01 00:00:00 的毫秒数 */
  expiresAt: number;
  /** 这张凭证属于哪位成员 */
  memberId: string;
  /** 这张凭证属于哪个团队；成员还没有团队时是空字符串 */
  teamId: string;
  /** 团队的通知通道密钥：同一个团队的成员相同。较早保存的凭证里没有这一项 */
  syncKey?: string;
}

/* ================= 本机保存 ================= */

function readRaw(): string | null {
  try { return localStorage.getItem(TICKET_STORAGE_KEY); } catch { return null; }
}
function removeRaw(): void {
  try { localStorage.removeItem(TICKET_STORAGE_KEY); } catch { /* 存储不可用 */ }
}

/** 能安全地放进请求头的文字：有内容，并且不含空格、换行和其他控制字符 */
function isHeaderSafe(value: string): boolean {
  return /^[\x21-\x7e]+$/.test(value);
}

/** 把本地存储里的内容解释成一张凭证；内容不完整或者已经过期时返回空 */
function parseTicket(raw: string, now: number): AppTicket | null {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  const { ticket, expiresAt, memberId, teamId } = data;
  if (typeof ticket !== 'string' || !isHeaderSafe(ticket)) return null;
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || expiresAt <= now) return null;
  if (typeof memberId !== 'string' || !memberId) return null;
  if (typeof teamId !== 'string') return null;
  // 团队的通知通道密钥：只有是一项文字时才采用；较早保存的凭证里没有，内容不对时也按没有处理，凭证本身仍然有效
  const syncKey = typeof data.syncKey === 'string' && data.syncKey ? data.syncKey : undefined;
  return { ticket, expiresAt, memberId, teamId, ...(syncKey ? { syncKey } : {}) };
}

/**
 * 读取本机保存的凭证。只在凭证有效（没有过期、内容完整）时返回它；
 * 没有凭证、已经过期或者内容损坏时返回空，并清掉这条存储。
 */
export function loadTicket(now: number = Date.now()): AppTicket | null {
  const raw = readRaw();
  if (raw === null) return null;
  const ticket = parseTicket(raw, now);
  if (ticket) return ticket;
  removeRaw();
  return null;
}

let _lastSaveFailed = false;
/** 最近一次保存凭证是否没有保存成功（供登录流程提示本人：下次打开需要重新登录） */
export function ticketSaveFailed(): boolean { return _lastSaveFailed; }
/**
 * 把凭证保存在本机，返回是否保存成功。
 * 存储不可用（存储已满、隐私模式）时保存不上：这次登录仍然有效，但刷新页面后需要重新登录。
 */
export function saveTicket(ticket: AppTicket): boolean {
  const syncKey = typeof ticket.syncKey === 'string' && ticket.syncKey ? ticket.syncKey : undefined;
  const value = { ticket: ticket.ticket, expiresAt: ticket.expiresAt, memberId: ticket.memberId, teamId: ticket.teamId, ...(syncKey ? { syncKey } : {}) };
  try { localStorage.setItem(TICKET_STORAGE_KEY, JSON.stringify(value)); _lastSaveFailed = false; return true; } catch { _lastSaveFailed = true; return false; }
}

/** 清除本机保存的凭证。本来就没有凭证时不出错 */
export function clearTicket(): void {
  removeRaw();
}

/* ================= 云端调用 ================= */

type RpcOutcome = { ok: true; data: unknown } | { ok: false };
const TIMED_OUT = Symbol('超时');

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/**
 * 把云端给出的过期时间换算成毫秒数：可以是时间的文字（例如 2027-01-10T13:00:00+00:00），
 * 也可以是秒数或毫秒数。换算不出来时返回空。
 */
function toEpochMs(value: unknown): number | null {
  if (typeof value === 'number') {
    // 小于 10^12 的数字按秒数算：毫秒数在 2001 年就已经超过 10^12
    return Number.isFinite(value) ? (value < 1e12 ? value * 1000 : value) : null;
  }
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = Date.parse(value.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * 调用一个与凭证有关的云端函数。参数名必须与云端函数的定义完全一致。
 * 任何失败（没有客户端、网络错误、返回了错误、等待超时）都返回 { ok: false }，不会抛出异常。
 */
async function callTicketFunction(name: string, args: Record<string, unknown>, timeoutMs: number): Promise<RpcOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // 按需加载：云端客户端模块会读取这里保存的凭证，两个模块不互相静态引用
    const { getSupabaseClient } = await import('@/supabase/client');
    const client = getSupabaseClient();
    if (!client) return { ok: false };
    const timeout = new Promise<typeof TIMED_OUT>(resolve => { timer = setTimeout(() => resolve(TIMED_OUT), timeoutMs); });
    const outcome = await Promise.race([client.rpc(name, args), timeout]);
    if (outcome === TIMED_OUT || outcome.error) return { ok: false };
    return { ok: true, data: outcome.data };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

/** 取不到凭证的原因。unavailable 表示云端调用失败或者返回的内容对不上 */
export type IssueTicketFailure = 'unavailable' | 'no_member' | 'not_team_member' | 'password_required' | 'password';

export type IssueTicketResult = { ok: true; ticket: AppTicket } | { ok: false; failure: IssueTicketFailure };

/**
 * 向云端取得一张凭证（app_issue_ticket）。参数名与云端函数一致。
 * 这位成员设置了密码时必须提供正确的密码；没有密码的成员不需要。
 * password_required 表示云端要求密码而没有收到；password 表示密码不正确或者已经锁定。
 */
export async function issueTicket(memberId: string, teamId: string, password = '', timeoutMs: number = TICKET_CALL_TIMEOUT_MS): Promise<IssueTicketResult> {
  if (!memberId) return { ok: false, failure: 'no_member' };
  const args: Record<string, unknown> = { p_member_id: memberId, p_team_id: teamId };
  if (password) args.p_password = password;
  const outcome = await callTicketFunction('app_issue_ticket', args, timeoutMs);
  if (!outcome.ok) return { ok: false, failure: 'unavailable' };
  const data = asRecord(outcome.data);
  if (!data) return { ok: false, failure: 'unavailable' };
  if (data.ok === true) {
    const expiresAt = toEpochMs(data.expiresAt);
    // 返回的内容不完整时不能当作取得了凭证
    if (typeof data.ticket !== 'string' || !isHeaderSafe(data.ticket) || expiresAt === null) return { ok: false, failure: 'unavailable' };
    // 团队的通知通道密钥：云端返回了才带上
    const syncKey = typeof data.syncKey === 'string' && data.syncKey ? data.syncKey : undefined;
    return { ok: true, ticket: { ticket: data.ticket, expiresAt, memberId, teamId, ...(syncKey ? { syncKey } : {}) } };
  }
  if (data.ok === false) {
    const error = data.error;
    if (error === 'no_member' || error === 'not_team_member' || error === 'password_required' || error === 'password') return { ok: false, failure: error };
  }
  return { ok: false, failure: 'unavailable' };
}

/** 作废一张凭证（app_revoke_ticket），之后它不能再使用。成功时返回 true；调用失败时返回 false，不会抛出异常 */
export async function revokeTicket(ticket: string, timeoutMs: number = TICKET_CALL_TIMEOUT_MS): Promise<boolean> {
  if (!ticket) return false;
  const outcome = await callTicketFunction('app_revoke_ticket', { p_ticket: ticket }, timeoutMs);
  return outcome.ok;
}

/* ================= 取得后保存、退出时清除 ================= */

/**
 * 登录时取得凭证：向云端取得一张凭证并保存到本机；取不到时本机原来保存的内容保持不变。
 * 成功后请接着调用 refreshSupabaseHeaders()（src/supabase/client.ts），让云端客户端立即带上它。
 */
export async function obtainTicket(memberId: string, teamId: string, password = '', timeoutMs: number = TICKET_CALL_TIMEOUT_MS): Promise<IssueTicketResult> {
  const result = await issueTicket(memberId, teamId, password, timeoutMs);
  if (result.ok) saveTicket(result.ticket);
  return result;
}

/**
 * 退出登录时调用：作废本机的凭证（调用失败也没有关系），并清除本机保存的凭证。
 * 接着请调用 refreshSupabaseHeaders()，让云端客户端去掉请求头。
 */
export function discardTicket(): void {
  const current = loadTicket();
  clearTicket();
  if (current) void revokeTicket(current.ticket);
}

/* ================= 补取团队的通知通道密钥 ================= */

/** 补取的结果。password_required 表示云端要求密码，需要重新登录；unavailable 表示调用失败，或者返回的内容里没有团队密钥 */
export type SyncKeyRefreshResult = { ok: true; ticket: AppTicket } | { ok: false; failure: 'password_required' | 'unavailable' };

/**\n * 本机的凭证里没有团队的通知通道密钥时调用：用这张凭证对应的成员和团队，重新向云端索取一张带密钥的凭证（调用 app_issue_ticket，不传密码），\n * 并保存到本机，替换原来那张。原来的凭证没有被作废，仍然有效：已经创建的云端客户端继续带着它，\n * 下一次创建客户端时（例如刷新页面、重新登录）才带上新的凭证；需要立即换用时由调用方调用 refreshSupabaseHeaders()（src/supabase/client.ts）。\n * - 云端要求密码（password_required）时这位成员需要重新登录：本机原来保存的凭证保持不变。\n * - 调用失败、或者返回的内容里没有团队密钥时，本机原来保存的凭证同样保持不变，并且不会抛出异常。\n * - 本机没有有效的凭证时无从补取，按不可用处理，不请求云端。\n * - 调用期间本机的凭证变了（例如退出登录、换了成员登录）时，索取到的凭证不属于现在的登录状态，不保存。\n */
export async function refreshSyncKey(timeoutMs: number = TICKET_CALL_TIMEOUT_MS): Promise<SyncKeyRefreshResult> {
  const current = loadTicket();
  if (!current) return { ok: false, failure: 'unavailable' };
  if (current.syncKey) return { ok: true, ticket: current };
  const result = await issueTicket(current.memberId, current.teamId, '', timeoutMs);
  if (!result.ok) return { ok: false, failure: result.failure === 'password_required' ? 'password_required' : 'unavailable' };
  const fresh = result.ticket;
  if (!fresh.syncKey) return { ok: false, failure: 'unavailable' };
  if (loadTicket()?.ticket !== current.ticket) return { ok: false, failure: 'unavailable' };
  saveTicket(fresh);
  return { ok: true, ticket: fresh };
}
