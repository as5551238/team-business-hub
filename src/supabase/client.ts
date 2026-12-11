import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { loadTicket, TICKET_HEADER } from '@/lib/appTicket';

let supabaseInstance: SupabaseClient | null = null;
// 创建客户端时使用的地址和公钥：本机保存的凭证变化后，用它们重新创建客户端
let supabaseUrl: string | null = null;
let supabaseAnonKey: string | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  return supabaseInstance;
}

/** 每个请求都会带上的请求头：本机保存着有效的通行凭证时带上它，没有时不带 */
function globalHeaders(): Record<string, string> {
  const ticket = loadTicket();
  return ticket ? { [TICKET_HEADER]: ticket.ticket } : {};
}

export function initSupabase(url: string, anonKey: string): SupabaseClient {
  supabaseUrl = url;
  supabaseAnonKey = anonKey;
  supabaseInstance = createClient(url, anonKey, { global: { headers: globalHeaders() } });
  return supabaseInstance;
}

/**
 * 本机保存的通行凭证发生变化后调用（登录取得凭证、退出登录）：
 * 用同样的地址和公钥重新创建客户端，并按当前本机保存的凭证带上或去掉请求头。
 * 之后的请求（包括离线补写、数据同步）都会使用新的客户端。
 * 还没有创建过客户端时什么都不做，返回空；之后创建客户端时会按本机的凭证决定带不带请求头。
 *
 * 这里不卸载原来那个客户端上的实时订阅：状态仓库只在团队或连接方式变化时重新订阅，
 * 卸载它们会让同一位成员或者同一个团队重新登录后收不到实时更新。原来的客户端只被这些订阅继续使用。
 */
export function refreshSupabaseHeaders(): SupabaseClient | null {
  if (!supabaseInstance || !supabaseUrl || !supabaseAnonKey) return null;
  supabaseInstance = createClient(supabaseUrl, supabaseAnonKey, { global: { headers: globalHeaders() } });
  return supabaseInstance;
}

export function isSupabaseConfigured(): boolean {
  return supabaseInstance !== null;
}

export function resetSupabase(): void {
  // P3#26 fix: remove all Realtime channels before nulling instance to prevent leaks
  if (supabaseInstance) {
    try { supabaseInstance.removeAllChannels(); } catch {}
  }
  supabaseInstance = null;
}

/** Set RLS context for current session.
 *  Uses Supabase RPC set_app_context() which sets session-level Postgres variables.
 *  Since we use anon key, this relies on the RPC being security definer (which it is in schema.sql).
 *  If RPC fails (e.g. RLS not yet applied), silently continues — queries still work via team_id filter. */
export async function setRLSContext(teamId: string, userId: string): Promise<void> {
  const sb = supabaseInstance;
  if (!sb) return;
  try {
    const { error } = await sb.rpc('set_app_context', {
      p_team_id: teamId,
      p_user_id: userId,
    });
    if (error) {
      // Expected: RPC may fail if not yet deployed to Supabase.
      // Frontend queries already filter by team_id, so this is non-blocking.
      console.info('[RLS] set_app_context skipped (not deployed or permission issue):', error.message);
    }
  } catch (e) {
    console.info('[RLS] set_app_context skipped:', String(e));
  }
}
