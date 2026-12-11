/**
 * 质量问题记录 · 供应商链接（不依赖界面，可直接测试）
 *
 * 记录本人生成一条链接和一个 6 位访问码发给供应商。供应商不用账号，打开链接、输入访问码后
 * 可以查看问题信息，并填写四个方面的内容；本人打开记录时，这些内容会合并进记录。
 *
 * 这里只放三类东西：
 *   1. 链接、访问码、有效期、供应商可以看到的内容、合并规则（纯计算）
 *   2. 五个云端函数的调用封装（参数名必须与云端一致；调用失败时返回「不可用」，不抛出异常）
 *   3. 从地址里认出供应商链接页面
 *
 * 供应商能看到什么，由 buildSupplierSnapshot 一个函数决定：它按固定的清单逐项取值，
 * 记录里的原因分析、原因说明、关闭结论、自定义字段等内部信息不会进入链接。
 */
import { isValidDate, qualityCaseToday, QCASE_MAX_PHOTOS, type QualityCaseData } from './qualityCase';
import { isImageDataUrl } from './qualityCasePhoto';

/* ==================== 随机串与访问码 ==================== */

/** 链接里的随机串：32 位字母和数字 */
export const SHARE_TOKEN_LENGTH = 32;
const TOKEN_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/** 访问码：6 位，不含容易看错的字符（0 和 O、1 和 I、L） */
export const ACCESS_CODE_LENGTH = 6;
export const ACCESS_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** 从 0 到 length-1 里取一个随机下标，每个下标的机会相同 */
function randomIndex(length: number): number {
  try {
    const cryptoApi = globalThis.crypto;
    if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
      // 丢弃尾部不整齐的一段，避免排在前面的下标机会略大
      const limit = Math.floor(4294967296 / length) * length;
      const buf = new Uint32Array(1);
      for (let i = 0; i < 64; i++) {
        cryptoApi.getRandomValues(buf);
        if (buf[0] < limit) return buf[0] % length;
      }
    }
  } catch { /* 浏览器不支持时改用下面的办法 */ }
  return Math.floor(Math.random() * length);
}

function randomString(alphabet: string, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[randomIndex(alphabet.length)];
  return out;
}

/** 生成链接里的随机串（32 位字母和数字） */
export function generateShareToken(): string {
  return randomString(TOKEN_ALPHABET, SHARE_TOKEN_LENGTH);
}

/** 生成访问码（6 位，不含容易看错的字符） */
export function generateAccessCode(): string {
  return randomString(ACCESS_CODE_ALPHABET, ACCESS_CODE_LENGTH);
}

/* ==================== 链接地址 ==================== */

/** 供应商链接页面在地址里的形式：#/q/随机串 */
export const SUPPLIER_SHARE_ROUTE = '#/q/';

/** 拼出供应商打开的链接地址：当前地址（不含 # 之后的部分）+ '#/q/' + 随机串 */
export function buildSupplierShareUrl(currentUrl: string, token: string): string {
  return `${currentUrl.split('#')[0]}${SUPPLIER_SHARE_ROUTE}${token}`;
}

/** 当前地址是不是供应商链接页面；是的话返回其中的随机串，否则返回 null */
export function supplierShareTokenFromHash(hash: string): string | null {
  const m = /^#\/q\/([^/?#]+)/.exec(hash);
  return m ? m[1] : null;
}

/** 当前地址是不是供应商链接页面（打开这个页面时不需要登录，也不连接云端） */
export function isSupplierShareAddress(hash: string): boolean {
  return supplierShareTokenFromHash(hash) !== null;
}

/* ==================== 有效期 ==================== */

export const SHARE_VALIDITY_OPTIONS: ReadonlyArray<{ days: number; label: string }> = [
  { days: 7, label: '7 天' },
  { days: 30, label: '30 天' },
  { days: 90, label: '90 天' },
];
export const DEFAULT_SHARE_VALIDITY_DAYS = 30;
/** 云端允许的最长有效期（天） */
const MAX_VALIDITY_DAYS = 90;

/** 有效期截止的时间。最长的一档提前几分钟，以免手机的时间比云端略快时被拒绝 */
export function shareExpiresAt(days: number, now: Date = new Date()): string {
  let ms = now.getTime() + days * 86400000;
  if (days >= MAX_VALIDITY_DAYS) ms -= 5 * 60000;
  return new Date(ms).toISOString();
}

/* ==================== 供应商可以看到的内容 ==================== */

/** 生成链接时放入链接、供应商打开后能看到的问题信息（只有下面这些字段） */
export interface SupplierSnapshot {
  v: 1;
  /** 编号 */
  no: string;
  /** 不良区分 */
  defect: string;
  /** 发生日期 */
  occurredOn: string;
  /** 产线 */
  line: string;
  /** 供应商 */
  supplier: string;
  /** 问题描述 */
  description: string;
  /** 照片（记录里内嵌的图片） */
  photos: string[];
  /** 照片太大、没有放进链接时为 true，页面上提示「照片请在电脑端查看」 */
  photosOmitted: boolean;
}

/** 供应商可以看到的内容最多约 200KB（照片是内嵌的图片，占绝大部分） */
export const SUPPLIER_SNAPSHOT_LIMIT_BYTES = 200 * 1024;

function snapshotBytes(snapshot: SupplierSnapshot): number {
  return new TextEncoder().encode(JSON.stringify(snapshot)).length;
}

/**
 * 根据一条记录生成供应商可以看到的内容。
 * 这里按固定的清单逐项取值，不整体复制记录：原因、原因说明、关闭结论、自定义字段等都不会带出去。
 * 照片加入后整体超过约 200KB 时不放入照片，并把 photosOmitted 标为 true。
 */
export function buildSupplierSnapshot(
  data: QualityCaseData,
  limitBytes: number = SUPPLIER_SNAPSHOT_LIMIT_BYTES,
): SupplierSnapshot {
  const candidates = (Array.isArray(data.photos) ? data.photos : [])
    .filter(p => typeof p === 'string' && isImageDataUrl(p))
    .slice(0, QCASE_MAX_PHOTOS);
  const base: SupplierSnapshot = {
    v: 1,
    no: data.no, defect: data.defect, occurredOn: data.occurredOn, line: data.line,
    supplier: data.supplier, description: data.description,
    photos: [], photosOmitted: false,
  };
  // 能放几张放几张：逐张加入，放不下的不再放入
  const photos: string[] = [];
  let omitted = false;
  for (const p of candidates) {
    if (snapshotBytes({ ...base, photos: [...photos, p] }) <= limitBytes) photos.push(p);
    else { omitted = true; break; }
  }
  return { ...base, photos, photosOmitted: omitted };
}

function text(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/** 读出云端返回的供应商可见内容；不是对象时返回 null。只保留清单里的字段 */
export function readSupplierSnapshot(v: unknown): SupplierSnapshot | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const photos = Array.isArray(o.photos) ? o.photos.filter((p): p is string => typeof p === 'string' && isImageDataUrl(p)) : [];
  return {
    v: 1,
    no: text(o.no), defect: text(o.defect), occurredOn: text(o.occurredOn), line: text(o.line),
    supplier: text(o.supplier), description: text(o.description),
    photos, photosOmitted: o.photosOmitted === true,
  };
}

/* ==================== 供应商提交的内容 ==================== */

/** 供应商可以填写的四个方面（长期措施和完成日期算一个方面） */
export type SupplierDataKey = 'interim' | 'action' | 'actionDate' | 'hoshin' | 'track';
export const SUPPLIER_DATA_KEYS: readonly SupplierDataKey[] = ['interim', 'action', 'actionDate', 'hoshin', 'track'];
export const SUPPLIER_FIELD_LABELS: Record<SupplierDataKey, string> = {
  interim: '临时措施',
  action: '长期措施',
  actionDate: '完成日期',
  hoshin: '水平展开结果',
  track: '跟踪结果',
};

/** 供应商在链接上填写的内容：五个字段，都是文字（完成日期是 YYYY-MM-DD） */
export interface SupplierData { interim: string; action: string; actionDate: string; hoshin: string; track: string }

export function emptySupplierData(): SupplierData {
  return { interim: '', action: '', actionDate: '', hoshin: '', track: '' };
}

/** 逐项校验云端返回的供应商提交内容：不是文字的按空值处理，清单之外的内容一律不要 */
export function readSupplierData(v: unknown): SupplierData {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  return {
    interim: text(o.interim), action: text(o.action), actionDate: text(o.actionDate),
    hoshin: text(o.hoshin), track: text(o.track),
  };
}

/** 供应商是否填写过内容（五项里只要有一项不是空白） */
export function hasSupplierContent(d: SupplierData): boolean {
  return SUPPLIER_DATA_KEYS.some(k => (d[k] || '').trim() !== '');
}

/** 保存前的检查：有问题时返回提示文字，没有问题时返回 null */
export function checkSupplierData(d: SupplierData): string | null {
  const date = d.actionDate.trim();
  if (date && !isValidDate(date)) return '完成日期不是真实的日期，请检查后再保存';
  return null;
}

/** 提交给云端的内容：只包含五个字段，每项最多 2000 字（与云端的保存上限一致） */
export function toSupplierPayload(d: SupplierData): Record<SupplierDataKey, string> {
  const clip = (s: string) => s.trim().slice(0, 2000);
  return { interim: clip(d.interim), action: clip(d.action), actionDate: clip(d.actionDate), hoshin: clip(d.hoshin), track: clip(d.track) };
}

/* ==================== 本人的链接 ==================== */

export type QualityShareState = 'active' | 'expired' | 'revoked' | 'locked';
const SHARE_STATES: readonly QualityShareState[] = ['active', 'expired', 'revoked', 'locked'];
export const QUALITY_SHARE_STATE_LABELS: Record<QualityShareState, string> = {
  active: '有效', expired: '已过期', revoked: '已作废', locked: '已锁定',
};

/** 一条已经生成的链接（本人查看自己的链接时看到的内容，不含访问码） */
export interface QualityShareLink {
  id: string;
  token: string;
  noteId: string;
  caseNo: string;
  supplierName: string;
  defect: string;
  /** 有效期至（UTC 的时间字符串） */
  expiresAt: string;
  state: QualityShareState;
  /** 供应商在这条链接上提交的内容 */
  supplierData: SupplierData;
  createdAt: string;
  /** 最近一次变动的时间；供应商提交后就是最近一次提交的时间（作废也会更新它） */
  updatedAt: string;
}

/* ==================== 时间 ==================== */

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}(?::?\d{2})?)?$/;

/** 把时间字符串换算成毫秒；读不出来时返回 null。云端返回的时间可能带 6 位小数，这里都能读 */
export function toTimeMs(iso: string): number | null {
  if (typeof iso !== 'string' || !iso.trim()) return null;
  const m = ISO_RE.exec(iso.trim());
  if (!m) {
    const parsed = Date.parse(iso);
    return Number.isFinite(parsed) ? parsed : null;
  }
  const [, y, mo, d, h, mi, s = '0', frac = '', zone] = m;
  const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s), Math.floor(Number(`0.${frac}`) * 1000));
  if (zone && zone !== 'Z') {
    const sign = zone[0] === '-' ? -1 : 1;
    const zh = Number(zone.slice(1, 3));
    const zm = Number(zone.slice(3).replace(':', ''));
    return ms - sign * (zh * 60 + (Number.isFinite(zm) ? zm : 0)) * 60000;
  }
  return ms;
}

function pad2(n: number): string { return String(n).padStart(2, '0'); }

/** 把时间字符串写成「2026-12-18 14:30」（按本机时区）；读不出来时显示「—」 */
export function formatShareTime(iso: string): string {
  const ms = toTimeMs(iso);
  if (ms === null) return '—';
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/* ==================== 合并规则 ==================== */

/** 供应商提交的某一项没有填入记录（本人在供应商提交之后修改过这一栏） */
export interface KeptItem {
  shareId: string;
  key: SupplierDataKey;
  /** 供应商提交的内容 */
  value: string;
  /** 供应商提交的时间 */
  submittedAt: string;
}

export interface MergeOutcome {
  /** 合并后的记录内容；没有变化时与传入的内容是同一个对象 */
  data: QualityCaseData;
  /** 已经填入或更新的方面 */
  applied: SupplierDataKey[];
  /** 没有覆盖、留给本人决定的项目 */
  kept: KeptItem[];
}

/** 供应商填写的四个文字字段分别写入记录的哪一栏 */
const TEXT_FIELDS: ReadonlyArray<[SupplierDataKey, 'interimAction' | 'permanentAction' | 'actionDueDate' | 'horizontalSpread']> = [
  ['interim', 'interimAction'],
  ['action', 'permanentAction'],
  ['actionDate', 'actionDueDate'],
  ['hoshin', 'horizontalSpread'],
];

export interface MergeOptions {
  /** 传入后不再比较时间，供应商填写的内容直接覆盖记录（本人明确决定采用时使用） */
  force?: boolean;
  now?: Date;
}

/**
 * 把链接上的供应商提交内容合并进记录。
 * 规则：
 *   - 只处理供应商填写了的项；记录里对应的一栏还是空白时直接填入。
 *   - 记录的这一栏已经有内容时不覆盖，列在 kept 里由本人决定是否采用（本人点“采用”后才写入）。
 *   - 跟踪结果追加为一条跟踪记录，日期取供应商提交的日期；内容相同的跟踪记录不重复追加。
 *   - 已作废的链接例外：作废会刷新链接上的时间，无法判断供应商是在本人修改之前还是之后提交的。
 *     所以已作废链接上的内容只填入空白栏目，不覆盖已有内容，跟踪结果也不自动追加，都列在 kept 里由本人决定。
 * 多条链接按提交时间从早到晚依次合并。
 */
export function mergeSupplierSubmissions(
  data: QualityCaseData,
  recordUpdatedAt: string,
  shares: ReadonlyArray<Pick<QualityShareLink, 'id' | 'updatedAt' | 'supplierData'> & Partial<Pick<QualityShareLink, 'state'>>>,
  options: MergeOptions = {},
): MergeOutcome {
  const now = options.now ?? new Date();
  const force = options.force === true;
  void recordUpdatedAt; // 保留参数以兼容调用方；合并不再依赖记录的更新时间
  const patch: Partial<QualityCaseData> = {};
  const trackPoints = [...(Array.isArray(data.trackPoints) ? data.trackPoints : [])];
  const applied: SupplierDataKey[] = [];
  const kept: KeptItem[] = [];
  const ordered = [...shares].sort((a, b) => (toTimeMs(a.updatedAt) ?? 0) - (toTimeMs(b.updatedAt) ?? 0));

  const mark = (key: SupplierDataKey) => { if (!applied.includes(key)) applied.push(key); };

  for (const share of ordered) {
    const submittedMs = toTimeMs(share.updatedAt);
    // 已作废链接上的时间是作废的时间，不能用来判断提交的先后
    const timeTrusted = share.state !== 'revoked';
    for (const [key, field] of TEXT_FIELDS) {
      const value = (share.supplierData[key] || '').trim();
      if (!value) continue;
      if (key === 'actionDate' && !isValidDate(value)) continue;
      const current = (patch[field] ?? data[field] ?? '').trim();
      if (current === value) continue; // 记录里已经是同样的内容
      const hasOwn = current !== '';
      // 记录的这一栏已经有内容时一律不覆盖，列在 kept 里由本人决定是否采用。
      // 原因：供应商每次保存都是整表提交，如果本人在这期间改过这一栏，自动覆盖会冲掉本人的修改；
      // 而且记录的更新时间来自本人的设备，不能可靠地用来判断先后。
      const cannotOverwrite = hasOwn;
      if (!force && cannotOverwrite) {
        kept.push({ shareId: share.id, key, value, submittedAt: share.updatedAt });
        continue;
      }
      patch[field] = value;
      mark(key);
    }

    const track = (share.supplierData.track || '').trim();
    if (track) {
      const date = submittedMs === null ? qualityCaseToday(now) : qualityCaseToday(new Date(submittedMs));
      if (!trackPoints.some(p => p.date === date && p.result.trim() === track)) {
        if (!force && !timeTrusted) {
          kept.push({ shareId: share.id, key: 'track', value: track, submittedAt: share.updatedAt });
        } else {
          trackPoints.push({ date, result: track });
          mark('track');
        }
      }
    }
  }

  const changed = applied.length > 0;
  return {
    data: changed ? { ...data, ...patch, trackPoints } : data,
    applied,
    kept,
  };
}

/* ==================== 已经看过的供应商提交 ==================== */

const SEEN_KEY = 'tbh-qshare-seen';

/** 本人已经看过的供应商提交：链接编号 -> 当时的最近提交时间。供应商再次提交后会被视为新的提交 */
export function loadSeenShares(): Record<string, string> {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    const out: Record<string, string> = {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) if (typeof v === 'string') out[k] = v;
    }
    return out;
  } catch { return {}; }
}

/** 记下某条链接上的供应商提交已经看过 */
export function markShareSeen(shareId: string, updatedAt: string): void {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify({ ...loadSeenShares(), [shareId]: updatedAt })); } catch { /* 存储不可用时下次再提示 */ }
}

/* ==================== 云端调用 ==================== */

type UnavailableReason = 'no_client' | 'network' | 'not_deployed' | 'unknown';
/** 云端调用不可用：没有连上、网络出错，或者浏览器里还没有云端客户端 */
export interface UnavailableResult {
  ok: false;
  unavailable: true;
  reason: UnavailableReason;
  /** 给使用者看的说明 */
  message: string;
  /** 出错的原委，便于排查 */
  detail: string;
}

const UNAVAILABLE_MESSAGES: Record<UnavailableReason, string> = {
  no_client: '当前环境无法连接云端，请稍后再试',
  network: '暂时无法连接，请检查网络后稍后再试',
  not_deployed: '这个功能还没有在云端准备好，请稍后再试',
  unknown: '出了一个问题，请稍后再试',
};

function unavailable(reason: UnavailableReason, detail = ''): UnavailableResult {
  return { ok: false, unavailable: true, reason, message: UNAVAILABLE_MESSAGES[reason], detail };
}

function errorText(e: unknown): string {
  if (e && typeof e === 'object') {
    const message = (e as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return typeof e === 'string' ? e : e ? String(e) : '';
}

function asObject(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

interface RpcResponse { data: unknown; error: unknown }

/** 调用一个云端函数。任何失败（没有客户端、网络错误、云端没有这个函数、返回内容异常）都不会抛出异常 */
async function callRpc(fn: string, args: Record<string, unknown>): Promise<{ ok: true; data: unknown } | UnavailableResult> {
  try {
    const mod = await import('@/supabase/client');
    let sb = mod.getSupabaseClient();
    if (!sb) {
      // 供应商打开链接时，团队的状态仓库没有挂载，云端客户端还没有创建。
      // 这里只创建客户端用于调用下面几个接口，不会触发团队数据的连接与同步。
      if (typeof mod.initSupabase !== 'function') return unavailable('no_client');
      const cfg = (await import('@/lib/cloudConfig')).defaultCloudConfig();
      sb = mod.initSupabase(cfg.url, cfg.anonKey);
    }
    if (!sb) return unavailable('no_client');
    const res: RpcResponse = await sb.rpc(fn, args);
    if (res.error) {
      const detail = errorText(res.error);
      return unavailable(/could not find the function/i.test(detail) ? 'not_deployed' : 'network', detail);
    }
    return { ok: true, data: res.data };
  } catch (e) {
    return unavailable('unknown', errorText(e));
  }
}

/* ---------- 生成链接 ---------- */

const CREATE_ERRORS = ['bad_token', 'bad_code', 'no_owner', 'no_note', 'bad_expiry', 'duplicate'] as const;
export type CreateShareError = (typeof CREATE_ERRORS)[number] | 'unknown';

export type CreateShareResult = { ok: true } | { ok: false; error: CreateShareError } | UnavailableResult;

export interface CreateShareInput {
  token: string;
  accessCode: string;
  ownerId: string;
  teamId: string;
  noteId: string;
  caseNo: string;
  supplierName: string;
  snapshot: SupplierSnapshot;
  /** 有效期截止时间 */
  expiresAt: string;
}

/** 生成链接的失败原因说明 */
export function describeCreateError(error: CreateShareError): string {
  switch (error) {
    case 'bad_token':
    case 'bad_code': return '生成的链接或访问码不符合要求，请再点一次「生成」';
    case 'no_owner': return '没有找到你的成员信息，请重新登录后再试';
    case 'no_note': return '这条记录还没有保存，请先保存后再生成链接';
    case 'bad_expiry': return '选择的有效期不合适，请重新选择后再生成';
    case 'duplicate': return '生成的链接与已有的一条重复了，请再点一次「生成」';
    default: return '生成没有成功，请稍后再试';
  }
}

/** 生成一条供应商链接（记录本人使用） */
export async function createQualityShare(input: CreateShareInput): Promise<CreateShareResult> {
  const r = await callRpc('qcs_create', {
    p_token: input.token,
    p_access_code: input.accessCode,
    p_owner_id: input.ownerId,
    p_team_id: input.teamId,
    p_note_id: input.noteId,
    p_case_no: input.caseNo,
    p_supplier_name: input.supplierName,
    p_snapshot: input.snapshot,
    p_expires_at: input.expiresAt,
  });
  if (!r.ok) return r;
  const o = asObject(r.data);
  if (o.ok === true) return { ok: true };
  const error = text(o.error);
  return { ok: false, error: (CREATE_ERRORS as readonly string[]).includes(error) ? (error as CreateShareError) : 'unknown' };
}

/* ---------- 查看自己的链接 ---------- */

export type ListSharesResult = { ok: true; shares: QualityShareLink[] } | UnavailableResult;

function readShareLink(v: unknown): QualityShareLink | null {
  const o = asObject(v);
  const id = text(o.id);
  const state = text(o.state);
  if (!id || !(SHARE_STATES as readonly string[]).includes(state)) return null;
  if (toTimeMs(text(o.updatedAt)) === null) return null; // 合并时要比较时间，读不出时间的链接不能用
  return {
    id,
    token: text(o.token),
    noteId: text(o.noteId),
    caseNo: text(o.caseNo),
    supplierName: text(o.supplierName),
    defect: text(o.defect),
    expiresAt: text(o.expiresAt),
    state: state as QualityShareState,
    supplierData: readSupplierData(o.supplierData),
    createdAt: text(o.createdAt),
    updatedAt: text(o.updatedAt),
  };
}

/** 查看某位成员生成的全部链接（云端只返回本人的；访问码不会返回） */
export async function listMyQualityShares(ownerId: string): Promise<ListSharesResult> {
  const r = await callRpc('qcs_list_mine', { p_owner_id: ownerId });
  if (!r.ok) return r;
  const shares: QualityShareLink[] = [];
  if (Array.isArray(r.data)) {
    for (const item of r.data) {
      const share = readShareLink(item);
      if (share) shares.push(share);
    }
  }
  return { ok: true, shares };
}

/* ---------- 作废链接 ---------- */

export type RevokeShareResult = { ok: true } | { ok: false } | UnavailableResult;

/** 作废一条链接。链接已经作废或不存在时返回 ok: false */
export async function revokeQualityShare(id: string, ownerId: string): Promise<RevokeShareResult> {
  const r = await callRpc('qcs_revoke', { p_id: id, p_owner_id: ownerId });
  if (!r.ok) return r;
  return asObject(r.data).ok === true ? { ok: true } : { ok: false };
}

/* ---------- 供应商打开链接、提交内容 ---------- */

export type ShareAccessError =
  | { code: 'not_found' }
  | { code: 'revoked' }
  | { code: 'expired' }
  | { code: 'bad_data' }
  | { code: 'bad_date' }
  /** 输错次数过多，链接被暂时锁定；waitSeconds 为 null 表示云端没有给出要等多久 */
  | { code: 'locked'; waitSeconds: number | null }
  /** 访问码不正确；remaining 为 null 表示云端没有给出还能试几次 */
  | { code: 'wrong_code'; remaining: number | null }
  | { code: 'unknown'; error: string };

function readCount(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : null;
}

function readAccessError(o: Record<string, unknown>): ShareAccessError {
  switch (o.error) {
    case 'not_found': return { code: 'not_found' };
    case 'revoked': return { code: 'revoked' };
    case 'expired': return { code: 'expired' };
    case 'bad_data': return { code: 'bad_data' };
    case 'bad_date': return { code: 'bad_date' };
    case 'locked': return { code: 'locked', waitSeconds: readCount(o.waitSeconds) };
    case 'wrong_code': return { code: 'wrong_code', remaining: readCount(o.remaining) };
    default: return { code: 'unknown', error: text(o.error) };
  }
}

/** 打开链接或提交内容失败时，给供应商看的说明 */
export function describeAccessError(error: ShareAccessError): string {
  switch (error.code) {
    case 'not_found': return '链接不存在，请向对方确认链接是否完整';
    case 'revoked': return '这条链接已经作废，请联系对方重新生成';
    case 'expired': return '这条链接已经超过有效期，请联系对方重新生成';
    case 'locked': return error.waitSeconds === null ? '尝试次数过多，请稍后再试' : `尝试次数过多，请 ${error.waitSeconds} 秒后再试`;
    case 'wrong_code':
      // 云端给出的次数不包含触发锁定的那一次，所以为 0 时如实说明再输错一次就会锁定
      return error.remaining === null ? '访问码不正确，请重新输入'
        : error.remaining > 0 ? `访问码不正确，还可以尝试 ${error.remaining} 次`
          : '访问码不正确。再输错一次，链接会被锁定 5 分钟';
    case 'bad_data': return '填写的内容无法保存，请刷新页面后再试';
    case 'bad_date': return '完成日期的格式不对，请按 2026-12-31 这样的格式填写';
    default: return '出了一个问题，请稍后再试';
  }
}

export interface OpenedShare {
  snapshot: SupplierSnapshot;
  /** 供应商上次在这条链接上提交的内容（没有提交过时各项为空） */
  data: SupplierData;
  supplierName: string;
  /** 有效期至 */
  expiresAt: string;
}

export type OpenShareResult = { ok: true; share: OpenedShare } | { ok: false; error: ShareAccessError } | UnavailableResult;

/** 供应商打开链接：核对访问码，通过后返回供应商可以看到的问题信息和上次提交的内容 */
export async function openQualityShare(token: string, accessCode: string): Promise<OpenShareResult> {
  const r = await callRpc('qcs_open', { p_token: token, p_access_code: accessCode });
  if (!r.ok) return r;
  const o = asObject(r.data);
  if (o.ok !== true) return { ok: false, error: readAccessError(o) };
  const snapshot = readSupplierSnapshot(o.case);
  if (!snapshot) return { ok: false, error: { code: 'unknown', error: '云端返回的问题信息无法读取' } };
  return {
    ok: true,
    share: { snapshot, data: readSupplierData(o.data), supplierName: text(o.supplierName), expiresAt: text(o.expiresAt) },
  };
}

export type SubmitShareResult = { ok: true } | { ok: false; error: ShareAccessError } | UnavailableResult;

/** 供应商提交填写的内容（只有四个方面的五个字段） */
export async function submitQualityShare(token: string, accessCode: string, data: SupplierData): Promise<SubmitShareResult> {
  const r = await callRpc('qcs_submit', { p_token: token, p_access_code: accessCode, p_data: toSupplierPayload(data) });
  if (!r.ok) return r;
  const o = asObject(r.data);
  if (o.ok === true) return { ok: true };
  return { ok: false, error: readAccessError(o) };
}
