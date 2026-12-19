/**
 * TBH · 团队共同记忆上云
 *
 * 团队原则、团队与模块 Agent、业务闭环状态以前只保存在各人的浏览器里：管理员设置的团队原则，别的成员看不到。
 * 打开「团队共同记忆上云」开关后，这些数据同时保存在云端（按团队隔离），成员打开应用或登录到某个团队时从云端读取最新的一份。
 *
 * - 开关关闭时：与原来完全相同，不读取也不上传。
 * - 写入：本机照常保存，然后再保存一份到云端；云端保存失败不影响本机，页面上会提示「有改动还没有同步到团队」。
 *   本次打开应用后还没有成功读取过云端这一种数据时（例如离线打开的），保存的内容先不直接上传：本机的内容可能比云端旧，
 *   留给同步按保存时间比较。网络恢复时会自动再同步一次。
 * - 读取：登录到某个团队时，云端有自己的内容且比本机新，就以云端为准更新本机（覆盖之前先把本机原来的内容另存一份，
 *   在管理中心里可以恢复）；本机的内容更新、或有改动还没同步上去时，保留本机并上传；
 *   云端没有记录（或只有自动生成的默认内容）时，把本机自己的内容上传（迁移，可重复执行）。读取失败时不改动本机、也不上传，避免用旧数据覆盖云端。
 * - 自动生成的默认内容（默认团队 Agent、默认原则）不算「自己的内容」，不会上传，也不会用来覆盖别的设备。
 *   只有本机的内容确实「从自定义变回默认」并保存时，才上传一份「空记录」（空数组或空对象），表示团队恢复为默认，其他设备随之恢复。
 * - 本机数据属于另一个团队时不上传。切换团队时，本机里上一个团队还没有同步出去的内容先暂存起来（切回去时取回），
 *   本机换成当前团队的内容（个人 Agent 始终保留），上一个团队的内容不会在当前团队里显示，也不会被上传到当前团队。
 * - 哪一边更新，是用本机的保存时间和云端记录的更新时间比较得出的，两个时间来自各自设备的时钟：
 *   时钟偏快的设备会被认为更新，时钟偏慢的设备上较新的修改可能被覆盖（覆盖前的内容有备份，可以在管理中心恢复）。
 * - 团队之间不串数据：本机只保存当前所在团队的数据。切换到另一个团队时，上一个团队留在本机的内容不会被上传到新团队。
 * - 业务闭环按「每个目标」合并：以最近一次改动为准，避免一位成员的保存覆盖掉另一位成员对其他目标的修改。
 * - 不上传的内容：个人层级的 Agent、外部信息渠道的个人开关、个人成长数据——这些属于个人，继续只保存在本人设备上。
 * - 权限由云端规则保证：团队原则和团队 Agent 只有管理员可以修改，业务闭环状态团队成员都可以修改。
 * - 已知限制：其他成员的修改要等对方重新打开应用或重新登录后才会看到，不是实时更新。
 */
import { getSupabaseClient } from '@/supabase/client';
import { loadTicket } from '@/lib/appTicket';
import { DEFAULT_PRINCIPLES, isDefaultAgent, type AgentDef, type Principle } from './agents';
import type { LoopStore } from './loop';
import { isFeatureOn, loadJSON, saveJSON } from './core';

export const TEAM_DATA_TABLE = 'assistant_team_data';
export const TEAM_DATA_KINDS = ['principles', 'agents', 'loop'] as const;
export type TeamDataKind = (typeof TEAM_DATA_KINDS)[number];
/** 每一种团队数据在本机保存的位置 */
export const TEAM_DATA_LOCAL_KEY: Record<TeamDataKind, string> = { principles: 'tbh-team-principles', agents: 'tbh-agents', loop: 'tbh-loop-state' };
/** 本机现在保存的是哪一个团队的数据 */
const OWNER_KEY = 'tbh-team-data-owner';
/** 用云端数据覆盖本机之前，把本机原来的内容另存到这里（键名后带保存时间，最多保留最近几份） */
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

export type TeamFetchResult = { status: 'ok'; data: unknown; updatedAt: number | null } | { status: 'missing' } | { status: 'error' };

/** 云端记录的更新时间（时间文字）换成毫秒数；换不出来时返回 null */
function toMs(v: unknown): number | null { return typeof v === 'string' && Number.isFinite(Date.parse(v)) ? Date.parse(v) : null; }
/** 空数组、空对象、null 都算「空」（明确把内容改回默认时上传的就是空记录） */
function isEmptyValue(v: unknown): boolean {
  return v === null || v === undefined || (Array.isArray(v) && v.length === 0) || (typeof v === 'object' && Object.keys(v as object).length === 0);
}
function parseJSON(raw: string | null): unknown { if (raw === null) return null; try { return JSON.parse(raw); } catch { return null; } }
function samePrinciples(a: unknown, b: Principle[]): boolean {
  const list = listOf(a) as unknown as Principle[];
  return list.length === b.length && list.every((p, i) => !!p && p.id === b[i].id && p.title === b[i].title && p.desc === b[i].desc);
}

/**
 * 这份数据里有没有「自己的内容」。自动生成的默认内容不算：
 * 新设备上自动生成的默认团队 Agent、默认原则如果也算，第一台登录的设备会先把默认内容存进云端，
 * 之后管理员自定义过的内容反而被它覆盖（2026-12-19 反馈「重新登录后自定义设置变回默认」的原因之一）。
 */
export function hasOwnContent(kind: TeamDataKind, data: unknown): boolean {
  if (kind === 'agents') return teamSharedAgents(data).some(a => !isDefaultAgent(a));
  if (kind === 'loop') return !!data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data as object).length > 0;
  return Array.isArray(data) && data.length > 0 && !samePrinciples(data, DEFAULT_PRINCIPLES);
}

/* ================= 本次打开应用期间，是否已经成功读取过云端的数据 ================= */

const seenKey = (team: string, kind: TeamDataKind) => `${team}:${kind}`;
const cloudSeen = new Set<string>();
/**
 * 保存时直接上传的前提：本次打开应用后已经成功读取过当前团队这一种数据的云端记录。
 * 没有读取过（例如离线打开的）时，本机的内容可能比云端旧，直接上传会把云端较新的内容覆盖掉；
 * 这时先不传，留给同步按保存时间比较。
 */
function markCloudSeen(team: string, kind: TeamDataKind): void { cloudSeen.add(seenKey(team, kind)); }
function hasCloudSeen(team: string, kind: TeamDataKind): boolean { return cloudSeen.has(seenKey(team, kind)); }
/** 仅供测试：清空「已经读取过云端」的记录 */
export function resetCloudSeenForTest(): void { cloudSeen.clear(); }

/**
 * 从云端读取某一种团队数据。区分「没有记录」和「读取失败」：读取失败时不能上传，否则可能用旧数据覆盖云端。
 * 只有「没有这一行」才算没有记录；空数组、空对象是明确保存的「空记录」，照常取回。同时取回云端的更新时间，用来判断哪一边更新。
 */
export async function fetchTeamData(kind: TeamDataKind): Promise<TeamFetchResult> {
  if (!teamCloudOn()) return { status: 'error' };
  const team = currentTeamId();
  const sb = getSupabaseClient();
  if (!team || !sb) return { status: 'error' };
  try {
    const res = await sb.from(TEAM_DATA_TABLE).select('data,updated_at').eq('team_id', team).eq('kind', kind).maybeSingle();
    if (res.error) return { status: 'error' };
    const row = res.data as { data?: unknown; updated_at?: unknown } | null;
    markCloudSeen(team, kind);
    if (!row || row.data === undefined || row.data === null) return { status: 'missing' };
    return { status: 'ok', data: row.data, updatedAt: toMs(row.updated_at) };
  } catch {
    return { status: 'error' };
  }
}

/* ================= 本机的保存时间、未同步的改动、暂存 ================= */

const LOCAL_SAVED_PREFIX = 'tbh-team-data-local-saved:';
const UNSYNCED_PREFIX = 'tbh-team-data-local-unsynced:';
/** 本机明确把内容改回默认、空记录还没有传上去的时间（毫秒）。联网后同步时补传 */
const PENDING_CLEAR_PREFIX = 'tbh-team-data-local-cleared:';
/** 切换团队时，上一个团队还没同步出去的内容暂存在这里（按团队分开），切回那个团队时取回 */
const STASH_PREFIX = 'tbh-team-data-stash:';
/** 这些标记都按团队分开保存：切换团队后，上一个团队的保存时间和「未同步」不会影响当前团队 */
const scopedKey = (prefix: string, kind: TeamDataKind, team: string) => `${prefix}${team}:${kind}`;
/** 本机保存团队数据时调用：记下保存时间，同步时用来和云端的更新时间比较 */
export function markLocalSaved(kind: TeamDataKind, now: number = Date.now()): void {
  const team = currentTeamId();
  if (team) saveJSON(scopedKey(LOCAL_SAVED_PREFIX, kind, team), now);
}
function localSavedAt(kind: TeamDataKind, team: string): number {
  const v = loadJSON<unknown>(scopedKey(LOCAL_SAVED_PREFIX, kind, team), 0);
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}
/** 在某个团队里，本机这一种数据有改动还没有成功保存到云端（断网、没有修改权限等）。保存在本机，重新打开应用后仍然记得 */
export function hasUnsyncedChange(kind: TeamDataKind, team: string | null = currentTeamId()): boolean {
  return !!team && loadJSON<unknown>(scopedKey(UNSYNCED_PREFIX, kind, team), false) === true;
}
function setUnsynced(kind: TeamDataKind, v: boolean, team: string): void { saveJSON(scopedKey(UNSYNCED_PREFIX, kind, team), v); }
function pendingClearAt(kind: TeamDataKind, team: string): number {
  const v = loadJSON<unknown>(scopedKey(PENDING_CLEAR_PREFIX, kind, team), 0);
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}
function setPendingClear(kind: TeamDataKind, at: number, team: string): void { saveJSON(scopedKey(PENDING_CLEAR_PREFIX, kind, team), at); }
function clearPendingClear(kind: TeamDataKind, team: string): void {
  try { localStorage.removeItem(scopedKey(PENDING_CLEAR_PREFIX, kind, team)); } catch { /* 存储不可用时忽略 */ }
}
interface Stashed { at: number; raw: string }
function readStash(team: string, kind: TeamDataKind): Stashed | null {
  const v = loadJSON<Stashed | null>(scopedKey(STASH_PREFIX, kind, team), null);
  return v && typeof v === 'object' && typeof v.raw === 'string' && typeof v.at === 'number' ? v : null;
}
/** 暂存是把本机的内容挪走（不是复制），不占额外空间，所以不设大小上限。返回是否写入成功 */
function writeStash(team: string, kind: TeamDataKind, value: Stashed | null): boolean {
  try {
    const key = scopedKey(STASH_PREFIX, kind, team);
    if (!value) { localStorage.removeItem(key); return true; }
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; /* 存储不可用：调用方不要清掉本机的内容 */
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

/** 「空记录」：团队共用的内容恢复为默认 */
const emptyRecord = (kind: TeamDataKind): unknown => (kind === 'loop' ? {} : []);
/** 清掉本机上团队共用的内容（切换团队时使用）；个人 Agent 属于个人，保留 */
function withoutTeamContent(kind: TeamDataKind, local: unknown): unknown {
  if (kind === 'agents') return listOf(local).filter(a => a && a.tier === 'personal');
  return emptyRecord(kind);
}

type PushOutcome = 'ok' | 'denied' | 'failed';

/**
 * 保存一份到云端（本机已经保存之后调用）。返回是否保存成功；失败不影响本机。
 * - 自动生成的默认内容不上传（见 hasOwnContent）。explicit 为 true 表示这是一次「把自定义内容改回默认」的保存：
 *   这时上传一份「空记录」，其他设备随之恢复默认。
 * - 保存失败时记下「本机有改动还没有同步上去」，下次同步时不会用云端的旧内容覆盖它；改回默认没传上去时另外记下时间，联网后补传。
 * - 业务闭环先取云端的一份按目标合并，避免覆盖其他成员对其他目标的修改；取不到云端的一份时不保存，等下次再试。
 */
export async function pushTeamData(kind: TeamDataKind, data: unknown, opts: { explicit?: boolean } = {}): Promise<boolean> {
  const own = hasOwnContent(kind, data);
  if (!teamCloudOn() || (!own && !opts.explicit)) return false;
  const team = currentTeamId();
  if (!team) { setPushFailed(true); return false; }
  // 本机的数据属于另一个团队时不上传（切换团队后、同步开始之前的那一小段时间里）：记为未同步，界面上有提示
  const owner = localDataOwner();
  if (owner !== null && owner !== team) { setPushFailed(true); setUnsynced(kind, true, team); return false; }
  // 本次打开应用后还没有成功读取过云端这一种数据（例如离线打开的）：本机的内容可能比云端旧，先不传，留给同步按保存时间比较
  if (!hasCloudSeen(team, kind)) {
    setPushFailed(true);
    setUnsynced(kind, true, team);
    if (opts.explicit && !own) setPendingClear(kind, Date.now(), team);
    return false;
  }
  return (await pushToCloud(kind, data, team, own, opts)) === 'ok';
}

/** 实际发起上传并记录结果。afterSync 为 true 表示这是同步过程中发起的（已经读取过云端） */
async function pushToCloud(kind: TeamDataKind, data: unknown, team: string, own: boolean, opts: { explicit?: boolean; afterSync?: boolean }): Promise<PushOutcome> {
  const sb = getSupabaseClient();
  const fail = (outcome: PushOutcome): PushOutcome => {
    setPushFailed(true);
    setUnsynced(kind, true, team);
    if (opts.explicit && !own) setPendingClear(kind, Date.now(), team);
    return outcome;
  };
  if (!sb) return fail('failed');
  let payload = own ? dataForCloud(kind, data) : emptyRecord(kind);
  if (kind === 'loop' && own) {
    const remote = await fetchTeamData(kind);
    if (remote.status === 'error') return fail('failed');
    if (remote.status === 'ok') payload = mergeLoop(remote.data, data);
  }
  try {
    const res = await sb.from(TEAM_DATA_TABLE).upsert(
      { team_id: team, kind, data: payload, updated_by: currentMemberId(), updated_at: new Date().toISOString() },
      { onConflict: 'team_id,kind' },
    );
    if (res.error) {
      // 42501（没有权限）、401、403：这位成员在这个团队里不能修改这一种数据
      const code = String((res.error as { code?: unknown }).code ?? '');
      const status = Number((res.error as { status?: unknown }).status ?? 0);
      return fail(code === '42501' || status === 401 || status === 403 ? 'denied' : 'failed');
    }
    // 上传成功：本机的内容已经在云端，「未同步」和「待补传的空记录」都不再需要。
    // 界面上「还没有同步到团队」的提示，要等这个团队几种数据都没有未同步的改动时才清除
    setUnsynced(kind, false, team);
    clearPendingClear(kind, team);
    setPushFailed(TEAM_DATA_KINDS.some(k => hasUnsyncedChange(k, team)));
    return 'ok';
  } catch {
    return fail('failed');
  }
}

export interface TeamSyncResult { updated: TeamDataKind[]; uploaded: TeamDataKind[]; skipped: TeamDataKind[] }

/* ================= 被覆盖之前的内容（可恢复） ================= */

const BACKUP_KEEP = 5;
/** 单份备份的最大字符数：更大的不备份（本机存储空间有限，存不下反而影响登录状态等数据的保存） */
const BACKUP_MAX_CHARS = 300_000;
const backupPrefix = (kind: TeamDataKind) => LOCAL_BACKUP_PREFIX + kind;
const backupKey = (kind: TeamDataKind, at: number) => `${backupPrefix(kind)}:${at}`;
/** 本机留存的「被云端覆盖之前的内容」，从新到旧。较早版本只留一份、键名不带时间，同样能读出来 */
export function listLocalBackups(kind: TeamDataKind): { key: string; at: number; raw: string }[] {
  const out: { key: string; at: number; raw: string }[] = [];
  try {
    const prefix = backupPrefix(kind);
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(prefix)) continue;
      const raw = localStorage.getItem(key);
      if (raw === null) continue;
      const at = Number(key.slice(prefix.length + 1));
      out.push({ key, at: Number.isFinite(at) ? at : 0, raw });
    }
  } catch { /* 存储不可用时按没有备份处理 */ }
  return out.sort((a, b) => b.at - a.at);
}
/** 用云端数据覆盖本机之前调用：把本机现在的内容留存一份（与最近一份相同时不重复保存），最多保留最近几份 */
function backupBeforeOverwrite(kind: TeamDataKind, raw: string | null, now: number = Date.now()): void {
  if (raw === null || raw.length > BACKUP_MAX_CHARS) return;
  const list = listLocalBackups(kind);
  if (list.length && list[0].raw === raw) return;
  try {
    // 同一毫秒内的两份内容依次保存时，时间戳可能相同：换一个不重复的键名，不覆盖上一份
    let key = backupKey(kind, now);
    for (let n = 1; localStorage.getItem(key) !== null; n++) key = backupKey(kind, now + n);
    localStorage.setItem(key, raw);
  } catch { return; /* 存不下就不另存 */ }
  for (const old of list.slice(BACKUP_KEEP - 1)) { try { localStorage.removeItem(old.key); } catch { /* ignore */ } }
}
function hasRestorableBackup(kind: TeamDataKind): boolean {
  let current: string | null = null;
  try { current = localStorage.getItem(TEAM_DATA_LOCAL_KEY[kind]); } catch { return false; }
  return listLocalBackups(kind).some(b => b.raw !== current);
}
/** 哪些种类的数据有可以恢复的「被覆盖之前的内容」 */
export function restorableKinds(): TeamDataKind[] { return TEAM_DATA_KINDS.filter(hasRestorableBackup); }
/**
 * 把最近一份与现在不同的备份写回本机。upload 为 true（默认）时照常保存到云端；管理中心会先请管理员确认再上传。
 * 没有可恢复的内容时返回 false
 */
export function restoreLocalBackup(kind: TeamDataKind, opts: { upload?: boolean } = {}): boolean {
  const key = TEAM_DATA_LOCAL_KEY[kind];
  let current: string | null = null;
  try { current = localStorage.getItem(key); } catch { return false; }
  const backup = listLocalBackups(kind).find(b => b.raw !== current);
  if (!backup) return false;
  try { localStorage.setItem(key, backup.raw); } catch { return false; }
  markLocalSaved(kind);
  const data = parseJSON(backup.raw);
  if (data !== null && opts.upload !== false) void pushTeamData(kind, data, { explicit: true });
  try { window.dispatchEvent(new CustomEvent('tbh-assistant-changed')); } catch { /* 环境不支持时忽略 */ }
  return true;
}

/* ================= 网络恢复后再同步一次 ================= */

let onlineRetryOn = false;
function ensureOnlineRetry(): void {
  if (onlineRetryOn || typeof window === 'undefined' || !window.addEventListener) return;
  onlineRetryOn = true;
  window.addEventListener('online', () => { void syncTeamData(); });
}

/* ================= 同步第一步：本机还是另一个团队的数据时，先归还并取回 ================= */

/** 本次打开应用期间，哪几种数据没能暂存下来（本机存储不可写）：这几种数据先不上传到当前团队 */
const stashFailed = new Set<TeamDataKind>();
/** 没能暂存下来的那几种数据原来属于哪个团队：下次同步时再试着暂存到那个团队名下 */
const stashRetry = new Map<TeamDataKind, string>();

/**
 * 本机保存的还是另一个团队的数据时调用：
 * - 本机里团队共用的自定义内容暂存到原来团队的名下（记下当时的保存时间；Agent 只暂存团队共用的部分，个人 Agent 始终留在本机）；
 * - 本机换成当前团队名下的暂存内容（切回来时取回），没有暂存内容时换成默认内容；
 * - 归属改为当前团队。
 * 返回有改动的数据种类。
 */
function handOverLocalData(team: string): TeamDataKind[] {
  const owner = localDataOwner();
  if (owner === null) return [];
  const changed: TeamDataKind[] = [];
  for (const kind of TEAM_DATA_KINDS) {
    // 这一种数据原来属于哪个团队：切换过来的那个团队，或者上次没能暂存下来时记下的那个团队
    const from = owner !== team ? owner : stashRetry.get(kind);
    if (!from) continue;
    const raw = readLocalRaw(kind);
    const local = parseJSON(raw);
    if (raw !== null && hasOwnContent(kind, local)) {
      const leaving = kind === 'agents' ? teamSharedAgents(local) : local;
      const ok = writeStash(from, kind, { at: localSavedAt(kind, from), raw: kind === 'agents' ? JSON.stringify(leaving) : String(raw) });
      // 没能暂存下来（本机存储不可写）：这一种数据先保持原样、不上传到当前团队，下次同步再试
      stashFailed.delete(kind);
      stashRetry.delete(kind);
      if (!ok) { stashFailed.add(kind); stashRetry.set(kind, from); continue; }
    }
    const back = readStash(team, kind);
    if (back) {
      const fromStash = parseJSON(back.raw);
      const restored = kind === 'agents' ? [...listOf(fromStash), ...listOf(local).filter(a => a && a.tier === 'personal')] : fromStash;
      writeLocal(kind, restored);
      saveJSON(scopedKey(LOCAL_SAVED_PREFIX, kind, team), back.at);
    } else {
      writeLocal(kind, withoutTeamContent(kind, local));
      saveJSON(scopedKey(LOCAL_SAVED_PREFIX, kind, team), 0);
    }
    writeStash(team, kind, null);
    changed.push(kind);
  }
  if (owner !== team) saveJSON(OWNER_KEY, team);
  return changed;
}
function readLocalRaw(kind: TeamDataKind): string | null { try { return localStorage.getItem(TEAM_DATA_LOCAL_KEY[kind]); } catch { return null; } }
function writeLocal(kind: TeamDataKind, data: unknown): void { saveJSON(TEAM_DATA_LOCAL_KEY[kind], data); }

/* ================= 同步第二步：决定某一种数据怎么处理（纯判断，便于逐条核对） ================= */

/** 某一种数据在同步时的处理决定 */
export type SyncDecision =
  | { action: 'skip'; why: 'read-error' | 'same' | 'nothing-to-upload' | 'blocked' }
  | { action: 'upload'; why: 'local-newer' | 'cloud-missing' }
  | { action: 'clear' }
  | { action: 'use-cloud' };

export interface SyncInputs {
  kind: TeamDataKind;
  /** 云端的读取结果 */
  remote: TeamFetchResult;
  /** 本机有自定义的内容 */
  localOwn: boolean;
  /** 云端有自定义的内容（只在读取成功时有意义） */
  cloudOwn: boolean;
  /** 云端是明确保存的空记录 */
  cloudEmpty: boolean;
  /** 按合并规则用云端数据得到的结果与本机现在的内容相同 */
  sameAsLocal: boolean;
  /** 本机有改动还没有同步上去 */
  unsynced: boolean;
  /** 本机的保存时间（毫秒） */
  savedAt: number;
  /** 本机明确改回默认、空记录还没有传上去的时间（毫秒，0 表示没有） */
  pendingClearAt: number;
  /** 上一个团队的内容没能暂存下来：这一种数据先不上传 */
  blocked: boolean;
}

/**
 * 判断规则（从上到下，命中即止）：
 * 1. 云端读取失败：这一种数据不处理。
 * 2. 云端没有有效的记录（没有这一行，或只有自动生成的默认内容）：本机有自定义的内容就上传，否则不处理。
 * 3. 云端有有效的记录（自定义内容或空记录）：
 *    - 离线时改回默认、这次改动比云端的内容新、并且本机之后没有再写自定义内容：补传空记录；
 *    - 云端的内容与本机相同，或者云端是空记录而本机也只有默认内容：不处理；
 *    - 本机的内容更新（保存时间晚于云端，或有改动还没同步上去），并且不是业务闭环：上传本机的内容；
 *      （业务闭环总是按目标合并，不单独判断哪一边更新）
 *    - 其余情况：以云端为准更新本机。
 */
export function decideSync(input: SyncInputs): SyncDecision {
  const { kind, remote, localOwn, cloudOwn, cloudEmpty, sameAsLocal, unsynced, savedAt, pendingClearAt, blocked } = input;
  if (remote.status === 'error') return { action: 'skip', why: 'read-error' };
  const cloudHasRecord = remote.status === 'ok' && (cloudOwn || cloudEmpty);
  if (!cloudHasRecord) {
    if (!localOwn) return { action: 'skip', why: 'nothing-to-upload' };
    return blocked ? { action: 'skip', why: 'blocked' } : { action: 'upload', why: 'cloud-missing' };
  }
  const cloudAt = remote.status === 'ok' ? (remote.updatedAt ?? 0) : 0;
  if (pendingClearAt > 0 && !localOwn && cloudOwn && pendingClearAt > cloudAt) return { action: 'clear' };
  if (sameAsLocal || (cloudEmpty && !localOwn)) return { action: 'skip', why: 'same' };
  if (kind !== 'loop' && localOwn && (unsynced || savedAt > cloudAt)) return { action: 'upload', why: 'local-newer' };
  return { action: 'use-cloud' };
}

/* ================= 同步第三步：按决定执行 ================= */

/** 用云端的数据更新本机：留存备份、写入、把本机的保存时间记成与云端相同，并清掉「未同步」「待补传」的标记 */
function applyCloudToLocal(kind: TeamDataKind, remote: Extract<TeamFetchResult, { status: 'ok' }>, localRaw: string | null, localOwn: boolean, keepUnsynced: boolean, team: string): void {
  // 本机有自定义的内容时，覆盖之前留存一份（只有自动生成的默认内容时不留）
  if (localOwn) backupBeforeOverwrite(kind, localRaw);
  writeLocal(kind, dataForLocal(kind, remote.data));
  saveJSON(scopedKey(LOCAL_SAVED_PREFIX, kind, team), remote.updatedAt ?? Date.now());
  if (!keepUnsynced) setUnsynced(kind, false, team);
  clearPendingClear(kind, team);
}

/**
 * 登录到某个团队之后调用（打开应用、切换团队、网络恢复时各做一次）。规则见 decideSync、handOverLocalData 和文件开头的说明。
 * 返回更新了本机的、上传到云端的、没有处理的数据种类。
 */
export async function syncTeamData(): Promise<TeamSyncResult | null> {
  if (!teamCloudOn()) return null;
  const team = currentTeamId();
  if (!team) return null;
  ensureOnlineRetry();
  const result: TeamSyncResult = { updated: [], uploaded: [], skipped: [] };
  // 第一步：本机还是另一个团队的数据时，先归还上一个团队的内容、取回当前团队的暂存内容
  result.updated.push(...handOverLocalData(team));

  for (const kind of TEAM_DATA_KINDS) {
    // 第二步：读取云端，判断怎么处理
    const remote = await fetchTeamData(kind);
    const localRaw = readLocalRaw(kind);
    const local = parseJSON(localRaw);
    const localOwn = hasOwnContent(kind, local);
    // 业务闭环有还没同步上去的改动：先上传一次（上传前会与云端按目标合并），再按判断结果处理
    let keepUnsynced = false;
    let uploadedAlready = false;
    if (kind === 'loop' && localOwn && hasUnsyncedChange(kind, team)) {
      const outcome = await pushToCloud(kind, local, team, true, { afterSync: true });
      if (outcome === 'ok') { result.uploaded.push(kind); uploadedAlready = true; }
      // 网络原因没有传上去：本机的改动还没有同步，合并之后仍然记为未同步；没有权限时不保留（与原则、Agent 的做法一致）
      else keepUnsynced = outcome !== 'denied';
    }
    const clearAt = pendingClearAt(kind, team);
    const decision = decideSync({
      kind, remote, localOwn,
      cloudOwn: remote.status === 'ok' && hasOwnContent(kind, remote.data),
      cloudEmpty: remote.status === 'ok' && isEmptyValue(remote.data),
      sameAsLocal: remote.status === 'ok' && JSON.stringify(dataForLocal(kind, remote.data)) === localRaw,
      unsynced: hasUnsyncedChange(kind, team), savedAt: localSavedAt(kind, team), pendingClearAt: clearAt,
      blocked: stashFailed.has(kind),
    });

    // 第三步：按判断结果执行
    // 「改回默认」的标记只在需要补传时才有用；读取成功之后判断为不用补传的，把标记清掉
    if (clearAt > 0 && decision.action !== 'clear' && !(decision.action === 'skip' && decision.why === 'read-error')) clearPendingClear(kind, team);
    // 「没有处理」只统计因为读取失败、上传没有成功或暂时不能上传而搁下的；本来就不需要处理的（例如云端与本机相同）不算
    if (decision.action === 'skip') {
      // 云端的内容与本机相同：本机没有需要同步的改动
      if (decision.why === 'same') setUnsynced(kind, false, team);
      if (decision.why !== 'same' && decision.why !== 'nothing-to-upload') result.skipped.push(kind);
      continue;
    }
    if (decision.action === 'clear') {
      const outcome = await pushToCloud(kind, emptyRecord(kind), team, false, { explicit: true, afterSync: true });
      if (outcome === 'ok') { result.uploaded.push(kind); continue; }
      // 网络等原因没有传上去：标记留着，下次同步再补传
      if (outcome !== 'denied') { result.skipped.push(kind); continue; }
      // 没有修改权限：按云端为准更新本机
    } else if (decision.action === 'upload') {
      if (uploadedAlready) continue;
      const outcome = await pushToCloud(kind, local, team, localOwn, { afterSync: true });
      if (outcome === 'ok') { result.uploaded.push(kind); continue; }
      // 云端还没有记录时传不上去，或者因为网络等原因没有传上去：保留本机的修改（仍然记为未同步），等下次同步
      if (decision.why === 'cloud-missing' || outcome !== 'denied') { result.skipped.push(kind); continue; }
      // 本机较新、但没有修改权限：按云端为准更新本机
    }
    if (remote.status !== 'ok') { result.skipped.push(kind); continue; }
    applyCloudToLocal(kind, remote, localRaw, localOwn, keepUnsynced, team);
    result.updated.push(kind);
  }
  if (result.updated.length || result.uploaded.length) saveJSON(OWNER_KEY, team);
  // 这个团队的几种数据都没有未同步的改动了，界面上不再提示「还没有同步到团队」
  if (!TEAM_DATA_KINDS.some(kind => hasUnsyncedChange(kind, team))) setPushFailed(false);
  if (result.updated.length) {
    try { window.dispatchEvent(new CustomEvent('tbh-assistant-changed')); } catch { /* 环境不支持时忽略 */ }
  }
  return result;
}
