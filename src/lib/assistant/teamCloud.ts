/**
 * TBH · 团队共同记忆上云
 *
 * 团队原则、团队与模块 Agent、业务闭环状态以前只保存在各人的浏览器里：管理员设置的团队原则，别的成员看不到。
 * 打开「团队共同记忆上云」开关后，这些数据同时保存在云端（按团队隔离），成员打开应用或登录到某个团队时从云端读取最新的一份。
 *
 * - 开关关闭时（默认）：与原来完全相同，不读取也不上传。
 * - 写入：本机照常保存，然后再保存一份到云端；云端保存失败不影响本机，页面上会提示「有改动还没有同步到团队」。
 * - 读取：登录到某个团队时，云端有记录就以云端为准更新本机（覆盖之前先把本机原来的内容另存一份，便于恢复）；
 *   云端没有记录时，把本机的数据上传（迁移，可重复执行）。读取失败时不改动本机、也不上传，避免用旧数据覆盖云端。
 * - 团队之间不串数据：本机只保存当前所在团队的数据。切换到另一个团队时，上一个团队留在本机的内容不会被上传到新团队。
 * - 业务闭环按「每个目标」合并：以最近一次改动为准，避免一位成员的保存覆盖掉另一位成员对其他目标的修改。
 * - 不上传的内容：个人层级的 Agent、外部信息渠道的个人开关、个人成长数据——这些属于个人，继续只保存在本人设备上。
 * - 权限由云端规则保证：团队原则和团队 Agent 只有管理员可以修改，业务闭环状态团队成员都可以修改。
 * - 已知限制：其他成员的修改要等对方重新打开应用或重新登录后才会看到，不是实时更新。
 */
import { getSupabaseClient } from '@/supabase/client';
import { loadTicket } from '@/lib/appTicket';
import type { AgentDef } from './agents';
import type { LoopStore } from './loop';
import { isFeatureOn, loadJSON, saveJSON } from './core';

export const TEAM_DATA_TABLE = 'assistant_team_data';
export const TEAM_DATA_KINDS = ['principles', 'agents', 'loop'] as const;
export type TeamDataKind = (typeof TEAM_DATA_KINDS)[number];
/** 每一种团队数据在本机保存的位置 */
export const TEAM_DATA_LOCAL_KEY: Record<TeamDataKind, string> = { principles: 'tbh-team-principles', agents: 'tbh-agents', loop: 'tbh-loop-state' };
/** 本机现在保存的是哪一个团队的数据 */
const OWNER_KEY = 'tbh-team-data-owner';
/** 用云端数据覆盖本机之前，把本机原来的内容另存到这里 */
const LOCAL_BACKUP_PREFIX = 'tbh-team-data-local-backup:';

export function teamCloudOn(): boolean { return isFeatureOn('teamMemory'); }

/** 当前登录人所在的团队；没有团队时返回空 */
export function currentTeamId(): string | null {
  try { return loadTicket()?.teamId || null; } catch { return null; }
}

/** 当前登录人的编号（写进「最后修改人」） */
function currentMemberId(): string {
  try { return loadTicket()?.memberId || ''; } catch { return ''; }
}

const listOf = (v: unknown): AgentDef[] => (Array.isArray(v) ? (v as AgentDef[]) : []);

/** Agent 里属于团队共同的部分：团队层级和模块层级；个人层级的不上传 */
export function teamSharedAgents(agents: unknown): AgentDef[] {
  return listOf(agents).filter(a => a && typeof a.id === 'string' && a.tier !== 'personal');
}

/** 把云端的团队 Agent 与本机的个人 Agent 合并：个人层级保留本机的 */
export function mergeAgents(remote: unknown, localAgents: unknown): AgentDef[] {
  const fromCloud = listOf(remote).filter(a => a && typeof a.id === 'string' && a.tier !== 'personal');
  const mine = listOf(localAgents).filter(a => a && a.tier === 'personal');
  return [...fromCloud, ...mine];
}

/** 一条业务闭环最近一次改动的时间；没有记录时为空 */
function lastChangeAt(state: unknown): number {
  const history = (state as { history?: { at?: string }[] } | null)?.history;
  if (!Array.isArray(history)) return 0;
  let latest = 0;
  for (const h of history) { const t = Date.parse(String(h?.at ?? '')); if (Number.isFinite(t) && t > latest) latest = t; }
  return latest;
}

/** 合并两份业务闭环：每个目标保留最近改动的那一份；时间相同或都无法判断时保留本机的 */
export function mergeLoop(remote: unknown, local: unknown): LoopStore {
  const r = remote && typeof remote === 'object' && !Array.isArray(remote) ? (remote as LoopStore) : {};
  const l = local && typeof local === 'object' && !Array.isArray(local) ? (local as LoopStore) : {};
  const out: LoopStore = {};
  for (const id of new Set([...Object.keys(r), ...Object.keys(l)])) {
    if (!r[id]) { out[id] = l[id]; continue; }
    if (!l[id]) { out[id] = r[id]; continue; }
    out[id] = lastChangeAt(r[id]) > lastChangeAt(l[id]) ? r[id] : l[id];
  }
  return out;
}

/** 上传到云端之前，按种类整理数据：个人层级的内容不上传 */
export function dataForCloud(kind: TeamDataKind, data: unknown): unknown {
  return kind === 'agents' ? teamSharedAgents(data) : data;
}

/** 云端的数据写回本机之前，按种类整理数据：个人层级的内容保留本机的 */
export function dataForLocal(kind: TeamDataKind, remote: unknown): unknown {
  if (kind === 'agents') return mergeAgents(remote, loadJSON<unknown>(TEAM_DATA_LOCAL_KEY.agents, []));
  if (kind === 'loop') return mergeLoop(remote, loadJSON<unknown>(TEAM_DATA_LOCAL_KEY.loop, {}));
  return remote;
}

/** 本机现在保存的是哪一个团队的数据 */
export function localDataOwner(): string | null {
  const v = loadJSON<string | null>(OWNER_KEY, null);
  return typeof v === 'string' && v ? v : null;
}

export type TeamFetchResult = { status: 'ok'; data: unknown } | { status: 'missing' } | { status: 'error' };

/** 从云端读取某一种团队数据。区分「没有记录」和「读取失败」：读取失败时不能上传，否则可能用旧数据覆盖云端 */
export async function fetchTeamData(kind: TeamDataKind): Promise<TeamFetchResult> {
  if (!teamCloudOn()) return { status: 'error' };
  const team = currentTeamId();
  const sb = getSupabaseClient();
  if (!team || !sb) return { status: 'error' };
  try {
    const res = await sb.from(TEAM_DATA_TABLE).select('data').eq('team_id', team).eq('kind', kind).maybeSingle();
    if (res.error) return { status: 'error' };
    const row = res.data as { data?: unknown } | null;
    return row && row.data !== undefined && row.data !== null ? { status: 'ok', data: row.data } : { status: 'missing' };
  } catch {
    return { status: 'error' };
  }
}

/* ================= 同步状态（界面上提示「还没有同步到团队」） ================= */

let lastPushFailed = false;
const listeners = new Set<() => void>();
function setPushFailed(v: boolean): void {
  if (lastPushFailed === v) return;
  lastPushFailed = v;
  listeners.forEach(l => { try { l(); } catch { /* 单个监听出错不影响其他 */ } });
}
/** 最近一次保存到云端是否失败（例如断网、还没有建表、没有修改权限） */
export function getTeamSyncFailed(): boolean { return lastPushFailed; }
export function subscribeTeamSync(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }

/**
 * 保存一份到云端（本机已经保存之后调用）。返回是否保存成功；失败不影响本机。
 * 业务闭环先取云端的一份按目标合并，避免覆盖其他成员对其他目标的修改；取不到云端的一份时不保存，等下次再试。
 */
export async function pushTeamData(kind: TeamDataKind, data: unknown): Promise<boolean> {
  if (!teamCloudOn()) return false;
  const team = currentTeamId();
  const sb = getSupabaseClient();
  if (!team || !sb) { setPushFailed(true); return false; }
  let payload = dataForCloud(kind, data);
  if (kind === 'loop') {
    const remote = await fetchTeamData(kind);
    if (remote.status === 'error') { setPushFailed(true); return false; }
    if (remote.status === 'ok') payload = mergeLoop(remote.data, data);
  }
  try {
    const res = await sb.from(TEAM_DATA_TABLE).upsert(
      { team_id: team, kind, data: payload, updated_by: currentMemberId(), updated_at: new Date().toISOString() },
      { onConflict: 'team_id,kind' },
    );
    const ok = !res.error;
    setPushFailed(!ok);
    return ok;
  } catch {
    setPushFailed(true);
    return false;
  }
}

export interface TeamSyncResult { updated: TeamDataKind[]; uploaded: TeamDataKind[]; skipped: TeamDataKind[] }

const hasContent = (kind: TeamDataKind, local: unknown): boolean => {
  if (kind === 'agents') return teamSharedAgents(local).length > 0;
  if (local && typeof local === 'object') return Object.keys(local as object).length > 0;
  return false;
};

/**
 * 登录到某个团队之后调用：
 * - 云端有记录的，以云端为准更新本机（覆盖之前另存本机原来的内容）；
 * - 云端还没有记录的，把本机的数据上传（可重复执行，不会产生重复记录）；
 * - 读取失败的不处理；本机的数据属于另一个团队时不带到当前团队。
 */
export async function syncTeamData(): Promise<TeamSyncResult | null> {
  if (!teamCloudOn()) return null;
  const team = currentTeamId();
  if (!team) return null;
  const result: TeamSyncResult = { updated: [], uploaded: [], skipped: [] };
  const owner = localDataOwner();
  for (const kind of TEAM_DATA_KINDS) {
    const remote = await fetchTeamData(kind);
    if (remote.status === 'error') { result.skipped.push(kind); continue; }
    if (remote.status === 'ok') {
      // 覆盖之前把本机原来的内容另存一份，需要时可以据此恢复
      const before = localStorage.getItem(TEAM_DATA_LOCAL_KEY[kind]);
      if (before !== null) { try { localStorage.setItem(LOCAL_BACKUP_PREFIX + kind, before); } catch { /* 存不下就不另存 */ } }
      saveJSON(TEAM_DATA_LOCAL_KEY[kind], dataForLocal(kind, remote.data));
      result.updated.push(kind);
      continue;
    }
    // 云端还没有记录：只有本机现在保存的就是这个团队的数据（或者还没有归属）时才上传，避免把另一个团队留在本机的数据带过来
    if (owner !== null && owner !== team) { result.skipped.push(kind); continue; }
    const local = loadJSON<unknown>(TEAM_DATA_LOCAL_KEY[kind], null);
    if (hasContent(kind, local)) { if (await pushTeamData(kind, local)) result.uploaded.push(kind); }
  }
  if (result.updated.length || result.uploaded.length) saveJSON(OWNER_KEY, team);
  if (result.updated.length) {
    try { window.dispatchEvent(new CustomEvent('tbh-assistant-changed')); } catch { /* 环境不支持时忽略 */ }
  }
  return result;
}
