/**
 * TBH · 团队共同记忆上云
 *
 * 团队原则、团队与模块 Agent、业务闭环状态以前只保存在各人的浏览器里：管理员设置的团队原则，别的成员看不到。
 * 打开「团队共同记忆上云」开关后，这些数据同时保存在云端（按团队隔离），每位成员打开应用时从云端读取最新的一份。
 *
 * - 开关关闭时（默认）：与原来完全相同，不读取也不上传。
 * - 写入：本机照常保存，然后再保存一份到云端；云端保存失败不影响本机（界面上会提示「还没有同步到团队」）。
 * - 读取：应用启动时从云端读取；云端有记录就以云端为准更新本机；云端还没有记录时，把本机的数据上传（迁移，可重复执行）。
 * - 不上传的内容：个人层级的 Agent、外部信息渠道的个人开关、个人成长数据——这些属于个人，继续只保存在本人设备上。
 * - 权限由云端规则保证：团队原则和团队 Agent 只有管理员可以修改，业务闭环状态团队成员都可以修改。
 */
import { getSupabaseClient } from '@/supabase/client';
import { loadTicket } from '@/lib/appTicket';
import type { AgentDef } from './agents';
import { isFeatureOn, loadJSON, saveJSON } from './core';

export const TEAM_DATA_TABLE = 'assistant_team_data';
export const TEAM_DATA_KINDS = ['principles', 'agents', 'loop'] as const;
export type TeamDataKind = (typeof TEAM_DATA_KINDS)[number];
/** 每一种团队数据在本机保存的位置 */
export const TEAM_DATA_LOCAL_KEY: Record<TeamDataKind, string> = { principles: 'tbh-team-principles', agents: 'tbh-agents', loop: 'tbh-loop-state' };

export function teamCloudOn(): boolean { return isFeatureOn('teamMemory'); }

/** 当前登录人所在的团队；没有团队时返回空 */
export function currentTeamId(): string | null {
  try { return loadTicket()?.teamId || null; } catch { return null; }
}

/** 当前登录人的编号（写进「最后修改人」） */
function currentMemberId(): string {
  try { return loadTicket()?.memberId || ''; } catch { return ''; }
}

/** Agent 里属于团队共同的部分：团队层级和模块层级；个人层级的不上传 */
export function teamSharedAgents(agents: readonly AgentDef[] | null | undefined): AgentDef[] {
  return (agents ?? []).filter(a => a && a.tier !== 'personal');
}

/** 把云端的团队 Agent 与本机的个人 Agent 合并：个人层级保留本机的 */
export function mergeAgents(remote: unknown, localAgents: readonly AgentDef[] | null | undefined): AgentDef[] {
  const fromCloud = Array.isArray(remote) ? (remote as AgentDef[]).filter(a => a && typeof a.id === 'string' && a.tier !== 'personal') : [];
  const mine = (localAgents ?? []).filter(a => a && a.tier === 'personal');
  return [...fromCloud, ...mine];
}

/** 上传到云端之前，按种类整理数据：个人层级的内容不上传 */
export function dataForCloud(kind: TeamDataKind, data: unknown): unknown {
  return kind === 'agents' ? teamSharedAgents(data as AgentDef[]) : data;
}

/** 云端的数据写回本机之前，按种类整理数据：个人层级的内容保留本机的 */
export function dataForLocal(kind: TeamDataKind, remote: unknown): unknown | null {
  if (kind === 'agents') return mergeAgents(remote, loadJSON<AgentDef[]>(TEAM_DATA_LOCAL_KEY.agents, []));
  return remote;
}

/** 从云端读取某一种团队数据。开关关闭、没有团队、云端没有记录或读取失败时返回 null */
export async function fetchTeamData(kind: TeamDataKind): Promise<unknown | null> {
  if (!teamCloudOn()) return null;
  const team = currentTeamId();
  const sb = getSupabaseClient();
  if (!team || !sb) return null;
  try {
    const res = await sb.from(TEAM_DATA_TABLE).select('data').eq('team_id', team).eq('kind', kind).maybeSingle();
    if (res.error) return null;
    const row = res.data as { data?: unknown } | null;
    return row && row.data !== undefined && row.data !== null ? row.data : null;
  } catch {
    return null;
  }
}

/** 保存一份到云端（本机已经保存之后调用）。返回是否保存成功；失败不影响本机 */
export async function pushTeamData(kind: TeamDataKind, data: unknown): Promise<boolean> {
  if (!teamCloudOn()) return false;
  const team = currentTeamId();
  const sb = getSupabaseClient();
  if (!team || !sb) return false;
  try {
    const res = await sb.from(TEAM_DATA_TABLE).upsert(
      { team_id: team, kind, data: dataForCloud(kind, data), updated_by: currentMemberId(), updated_at: new Date().toISOString() },
      { onConflict: 'team_id,kind' },
    );
    return !res.error;
  } catch {
    return false;
  }
}

export interface TeamSyncResult { updated: TeamDataKind[]; uploaded: TeamDataKind[]; failed: TeamDataKind[] }

/**
 * 应用启动、登录或切换团队之后调用：
 * - 云端有记录的，以云端为准更新本机；
 * - 云端还没有记录的，把本机的数据上传（只在开关打开时执行；可以重复执行，不会产生重复记录）。
 */
export async function syncTeamData(): Promise<TeamSyncResult | null> {
  if (!teamCloudOn() || !currentTeamId()) return null;
  const result: TeamSyncResult = { updated: [], uploaded: [], failed: [] };
  for (const kind of TEAM_DATA_KINDS) {
    const remote = await fetchTeamData(kind);
    if (remote !== null) {
      const local = dataForLocal(kind, remote);
      if (local !== null) { saveJSON(TEAM_DATA_LOCAL_KEY[kind], local); result.updated.push(kind); }
      continue;
    }
    // 云端没有记录（或者读取失败）：本机有内容时上传。读取失败与「没有记录」在这里分不开，所以上传失败只记录、不报错
    const local = loadJSON<unknown>(TEAM_DATA_LOCAL_KEY[kind], null);
    const hasContent = kind === 'agents' ? teamSharedAgents(local as AgentDef[]).length > 0 : Array.isArray(local) ? local.length > 0 : local && typeof local === 'object' ? Object.keys(local as object).length > 0 : false;
    if (hasContent) { if (await pushTeamData(kind, local)) result.uploaded.push(kind); else result.failed.push(kind); }
  }
  if (result.updated.length) {
    try { window.dispatchEvent(new CustomEvent('tbh-assistant-changed')); } catch { /* 环境不支持时忽略 */ }
  }
  return result;
}
