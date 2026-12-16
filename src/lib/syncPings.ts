/**
 * 设备之间的数据同步通知（不依赖「数据变更订阅」）
 *
 * 背景：从 2026-12-16 上午 9 点起，云端的权限策略只认可靠的身份凭证，原有的「数据变更订阅」（postgres_changes）
 * 在那之后收不到同事的变化。这里新增一条并行的通知方式，原有的订阅保留不动：
 * - 一台设备保存数据之后（src/store/supabase.ts 的五个写入函数）调用 announceChange，在团队的通知通道里广播一条通知；
 * - 团队里其他人的设备通过 startSyncPings 加入同一个通道，收到通知后按编号读取这一条最新的数据（src/store/useStore.tsx）。
 *
 * - 通道名称由团队的密钥组成（app-sync- 加上密钥）。密钥保存在通行凭证里（见 src/lib/appTicket.ts），没有密钥的人进不了通道。
 * - 通道里只传递「哪张表的哪一条数据变了」，不传递任何数据内容。
 * - 发送失败不会抛出异常，也不影响已经保存的数据：收不到通知的设备由每 120 秒一次的兜底刷新补齐。
 *
 * 通道名称怎么组成、消息是否合法、通知怎样合并，都写成不依赖界面的纯函数（见下文），方便单独测试。
 */

/** 通知通道名称的前缀，后面接团队的密钥 */
export const SYNC_CHANNEL_PREFIX = 'app-sync-';
/** 通知在通道里使用的事件名称 */
export const SYNC_PING_EVENT = 'db-change';
/** 发送端合并：同一条数据在这段时间内的多次通知只发出最后一次 */
export const ANNOUNCE_WINDOW_MS = 300;
/** 发送端合并：通道还没准备好时最多暂存的通知条数 */
export const MAX_PENDING_PINGS = 200;
/** 接收端合并：同一条数据在这段时间内只从云端读取一次 */
export const PING_FETCH_COALESCE_MS = 500;
/** 接收端合并：这段时间内的通知超过 PING_BURST_LIMIT 条时，改为一次整体刷新 */
export const PING_BURST_WINDOW_MS = 2000;
export const PING_BURST_LIMIT = 30;
/** 接收端合并：改为一次整体刷新之后，这段时间内收到的通知不再逐条处理 */
export const PING_BURST_COOLDOWN_MS = 2000;

/** 通知说明的变化类型 */
export const SYNC_PING_EVENT_TYPES = ['INSERT', 'UPDATE', 'UPSERT', 'DELETE'] as const;
export type SyncPingEventType = (typeof SYNC_PING_EVENT_TYPES)[number];

/** 一条通知：哪张表的哪一条数据变了。只有这四项，不含数据内容 */
export interface SyncPing {
  /** 数据表的名称，例如 tasks */
  table: string;
  eventType: SyncPingEventType;
  /** 这一条数据的编号 */
  id: string;
  /** 发出通知的时间：距 1970-01-01 00:00:00 的毫秒数 */
  at: number;
}

/* ================= 通道名称 ================= */

/** 团队密钥能否用来组成通道名称：有内容，长度不超过 200，只含字母、数字和 . _ - */
export function isUsableSyncKey(syncKey: unknown): syncKey is string {
  return typeof syncKey === 'string' && syncKey.length > 0 && syncKey.length <= 200 && !/[^A-Za-z0-9._-]/.test(syncKey);
}

/** 通知通道的名称：app-sync- 加上团队密钥。密钥不能用来组成通道名称时返回空 */
export function syncChannelName(syncKey: unknown): string | null {
  return isUsableSyncKey(syncKey) ? `${SYNC_CHANNEL_PREFIX}${syncKey}` : null;
}

/* ================= 消息是否合法 ================= */

/** 数据表的名称：小写字母开头，只含小写字母、数字和下划线，不超过 63 个字符 */
function isTableName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 63 && /^[a-z]/.test(value) && !/[^a-z0-9_]/.test(value);
}

/** 数据的编号：有内容，不超过 512 个字符 */
function isRecordId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 512;
}

export function isSyncPingEventType(value: unknown): value is SyncPingEventType {
  return (SYNC_PING_EVENT_TYPES as readonly string[]).includes(value as string);
}

/** 用四项内容组成一条通知；任何一项不合格时返回空 */
export function makeSyncPing(fields: { table: unknown; eventType: unknown; id: unknown; at: unknown }): SyncPing | null {
  const { table, eventType, id, at } = fields;
  if (!isTableName(table) || !isSyncPingEventType(eventType) || !isRecordId(id)) return null;
  if (typeof at !== 'number' || !Number.isFinite(at) || at < 0) return null;
  return { table, eventType, id, at };
}

/**
 * 判断收到的消息是不是一条合法的通知：合法时返回这条通知（只保留四项内容），不合法时返回空。
 * 广播的回调收到的参数形如 { payload: 发送的内容, ... }，这里逐项核对 payload 里的内容。
 */
export function parseSyncPing(message: unknown): SyncPing | null {
  if (message === null || typeof message !== 'object' || Array.isArray(message)) return null;
  const payload = (message as Record<string, unknown>).payload;
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const { table, eventType, id, at } = payload as Record<string, unknown>;
  return makeSyncPing({ table, eventType, id, at });
}

/* ================= 发送端的合并规则 ================= */

/** 暂存的一条通知 */
export interface PendingPing {
  ping: SyncPing;
  /** 这条通知第一次等待发出的时间：合并的时间从这里算起 */
  firstAt: number;
}

/** 同一条数据的标识：表的名称加数据的编号 */
export function pingKey(table: string, id: string): string {
  return `${table}\u0001${id}`;
}

/**
 * 把一条通知并入待发列表：同一张表同一条数据只保留最后一次，等待时间仍从第一次算起。
 * 列表最多保留 max 条，超出时去掉等待最久的那条。
 */
export function mergePendingPing(pending: readonly PendingPing[], next: PendingPing, max = MAX_PENDING_PINGS): PendingPing[] {
  const key = pingKey(next.ping.table, next.ping.id);
  const earlier = pending.find(item => pingKey(item.ping.table, item.ping.id) === key);
  const rest = pending.filter(item => pingKey(item.ping.table, item.ping.id) !== key);
  const result = [...rest, earlier ? { ping: next.ping, firstAt: earlier.firstAt } : next];
  while (result.length > max) {
    let oldest = 0;
    result.forEach((item, index) => { if (item.firstAt < result[oldest].firstAt) oldest = index; });
    result.splice(oldest, 1);
  }
  return result;
}

/** 把到了发出时间的通知从待发列表里取出来：due 是可以发出的（按等待的先后），rest 是还要继续等的 */
export function takeDuePings(
  pending: readonly PendingPing[],
  now: number,
  windowMs = ANNOUNCE_WINDOW_MS,
): { due: PendingPing[]; rest: PendingPing[] } {
  const due: PendingPing[] = [];
  const rest: PendingPing[] = [];
  for (const item of pending) (item.firstAt + windowMs <= now ? due : rest).push(item);
  return { due, rest };
}

/* ================= 接收端的合并规则 ================= */

/** 只保留最近 windowMs 毫秒内的记录（按从早到晚的顺序） */
export function keepRecentTimes(times: readonly number[], now: number, windowMs = PING_BURST_WINDOW_MS): number[] {
  const cutoff = now - windowMs;
  return times.filter(t => t > cutoff);
}

/** 最近一段时间内的通知是否多到应当改为一次整体刷新 */
export function isPingBurst(times: readonly number[], limit = PING_BURST_LIMIT): boolean {
  return times.length > limit;
}

/* ================= 通道 ================= */

/** 这里只用到实时通道的这几个能力；云端客户端创建的通道满足它 */
export interface SyncPingChannel {
  on(type: 'broadcast', filter: { event: string }, callback: (message: unknown) => void): SyncPingChannel;
  subscribe(callback?: (status: unknown, err?: unknown) => void): unknown;
  send(args: { type: 'broadcast'; event: string; payload: SyncPing }): unknown;
  unsubscribe(): unknown;
}

/** 这里只用到云端客户端的一个能力：创建一个通道；云端客户端（SupabaseClient）满足它 */
export interface SyncPingClient {
  channel(name: string, options?: { config?: { broadcast?: { self?: boolean } } }): SyncPingChannel;
}

interface ActiveChannel {
  channel: SyncPingChannel;
  /** 云端确认已经加入通道；确认之前发出的通知不会被同事收到，所以先暂存 */
  ready: boolean;
}

/** 发送失败后的自行重试间隔（毫秒）：重试这几次仍然失败，才留在待发列表里等下一次机会 */
export const SEND_RETRY_DELAYS_MS = [1000, 1000, 2000];

/* ================= 通道健康状态（供界面显示和兜底刷新的间隔判断使用） ================= */

/** 通道的状态：没有加入、正在加入、已加入、已断开 */
export type SyncChannelState = 'none' | 'connecting' | 'subscribed' | 'down';
export interface SyncHealth {
  channel: SyncChannelState;
  /** 最近一次发送通知是否失败（已经重试过仍然失败） */
  sendFailed: boolean;
  /** 最近一次整体刷新是否成功；还没有刷新过时为 null */
  lastPollOk: boolean | null;
  /** 状态最近一次变化的时间 */
  updatedAt: number;
}
let health: SyncHealth = { channel: 'none', sendFailed: false, lastPollOk: null, updatedAt: 0 };
const healthListeners = new Set<() => void>();
function setHealth(patch: Partial<SyncHealth>): void {
  health = { ...health, ...patch, updatedAt: Date.now() };
  healthListeners.forEach(l => { try { l(); } catch { /* 单个监听出错不影响其他 */ } });
}
/** 当前的通道健康状态 */
export function getSyncHealth(): SyncHealth { return health; }
/** 订阅通道健康状态的变化；返回取消订阅的函数 */
export function subscribeSyncHealth(fn: () => void): () => void { healthListeners.add(fn); return () => { healthListeners.delete(fn); }; }
/** 记录最近一次整体刷新是否成功（由状态仓库在刷新之后调用） */
export function recordSyncPoll(ok: boolean): void { if (health.lastPollOk !== ok) setHealth({ lastPollOk: ok }); }
/** 通道畅通时，整体刷新的间隔 */
export const FULL_POLL_MS = 120000;
/** 通道不畅通时，先刷新最常用几张表的间隔 */
export const QUICK_POLL_MS = 30000;
/** 通道不畅通时优先刷新的表：同事的修改最常落在这些表里 */
export const QUICK_POLL_TABLES: readonly string[] = ['tasks', 'goals', 'projects', 'comments', 'notifications'];
/**
 * 兜底刷新的下一步：到整体刷新的时间就整体刷新；通道不畅通时，到了时间先刷新最常用的几张表。
 * 通道畅通时不做快速刷新，避免增加云端请求。
 */
export function nextPollAction(now: number, lastFullAt: number, lastQuickAt: number, live: boolean): 'full' | 'quick' | 'none' {
  if (now - lastFullAt >= FULL_POLL_MS) return 'full';
  if (!live && now - lastQuickAt >= QUICK_POLL_MS) return 'quick';
  return 'none';
}
/** 通道现在是否畅通：已加入通道、最近一次发送成功、最近一次刷新没有失败、网络在线 */
/** 按一份健康状态判断通道是否畅通（界面显示和兜底刷新共用这一条规则） */
export function isSyncHealthLive(h: SyncHealth): boolean {
  return h.channel === 'subscribed' && !h.sendFailed && h.lastPollOk !== false;
}
export function isSyncLive(): boolean {
  return (typeof navigator === 'undefined' || navigator.onLine !== false) && isSyncHealthLive(health);
}

/** 当前的通知通道；同一时间只加入一个团队的通知通道 */
let active: ActiveChannel | null = null;
/** 等待执行的重试（发送失败后的自行重试）；停止监听时全部取消 */
const retryTimers = new Set<ReturnType<typeof setTimeout>>();
/** 等待发出的通知 */
let pending: PendingPing[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
/** 有通知发送没有成功：留在待发列表里，但不自行反复重试，等下一条通知到来或者通道重新连上时再一起发出 */
let retryLater = false;

function cancelRetryTimers(): void {
  retryTimers.forEach(t => clearTimeout(t));
  retryTimers.clear();
}

function cancelFlushTimer(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}

/** 有通知在等待时，安排在最早的一条到了发出时间的时候尝试发出 */
function scheduleFlush(): void {
  if (flushTimer !== null || pending.length === 0 || retryLater) return;
  const earliest = Math.min(...pending.map(item => item.firstAt));
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushDuePings();
  }, Math.max(0, earliest + ANNOUNCE_WINDOW_MS - Date.now()));
}

/** 发出所有到了时间的通知；通道还没准备好时通知继续暂存 */
function flushDuePings(): void {
  cancelFlushTimer();
  const entry = active;
  if (!entry || !entry.ready) return;
  const { due, rest } = takeDuePings(pending, Date.now());
  pending = rest;
  for (const item of due) sendPing(entry, item.ping);
  scheduleFlush();
}

/** 一条通知发送之后的处理：没有发送成功的放回待发列表，等下一次有通知要发出时一起发出 */
function afterSend(entry: ActiveChannel, ping: SyncPing, result: unknown): void {
  if (active !== entry || result === 'ok') return;
  pending = mergePendingPing(pending, { ping, firstAt: Date.now() });
  retryLater = true;
}

function sendPing(entry: ActiveChannel, ping: SyncPing, attempt = 0): void {
  // 重试的间隔里可能已经停止监听或换了通道：不再发送
  if (active !== entry) return;
  const succeed = (): void => { if (health.sendFailed) setHealth({ sendFailed: false }); };
  const fail = (result: unknown): void => {
    // 先自行重试几次；仍然失败时放回待发列表（等下一条通知到来或通道重新连上时再发），并记下最近一次发送失败
    if (active !== entry) return;
    if (attempt < SEND_RETRY_DELAYS_MS.length) {
      const timer = setTimeout(() => { retryTimers.delete(timer); sendPing(entry, ping, attempt + 1); }, SEND_RETRY_DELAYS_MS[attempt]);
      retryTimers.add(timer);
      return;
    }
    setHealth({ sendFailed: true });
    afterSend(entry, ping, result);
  };
  let outcome: unknown;
  try {
    outcome = entry.channel.send({ type: 'broadcast', event: SYNC_PING_EVENT, payload: ping });
  } catch {
    fail('error'); // 发送时出错：与其他失败一样先重试，不再直接丢弃
    return;
  }
  if (outcome !== null && typeof outcome === 'object' && typeof (outcome as PromiseLike<unknown>).then === 'function') {
    Promise.resolve(outcome)
      .then((result: unknown) => { if (result === 'ok') succeed(); else fail(result); }, () => fail('error'))
      .catch(() => { /* 忽略 */ });
  } else if (typeof outcome === 'string') {
    if (outcome === 'ok') succeed(); else fail(outcome);
  }
}

/**
 * 加入团队的通知通道并监听事件 db-change。收到合法的通知时调用 onPing（只带四项内容），不合法的忽略；
 * onPing 抛出异常不影响后面的通知。返回一个停止函数：调用后离开通道，不再接收通知。
 * 密钥不能用来组成通道名称、或者没有客户端时什么都不做，返回的停止函数同样是空操作。
 */
export function startSyncPings(client: SyncPingClient | null | undefined, syncKey: unknown, onPing: (ping: SyncPing) => void, opts: { onReconnected?: () => void } = {}): () => void {
  const name = syncChannelName(syncKey);
  if (!name || !client) return () => {};
  let channel: SyncPingChannel;
  try {
    channel = client.channel(name, { config: { broadcast: { self: false } } });
  } catch {
    return () => {};
  }
  if (!channel) return () => {};
  const entry: ActiveChannel = { channel, ready: false };
  active = entry;
  let wasReady = false;
  setHealth({ channel: 'connecting', sendFailed: false });
  try {
    channel
      .on('broadcast', { event: SYNC_PING_EVENT }, (message: unknown) => {
        if (active !== entry) return;
        try {
          const ping = parseSyncPing(message);
          if (ping) onPing(ping);
        } catch { /* 这一条通知处理出错，不影响后面的通知 */ }
      })
      .subscribe((status: unknown) => {
        if (active !== entry) return;
        entry.ready = status === 'SUBSCRIBED';
        setHealth({ channel: entry.ready ? 'subscribed' : status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' ? 'down' : 'connecting' });
        if (entry.ready) {
          // 通道准备好了（包括断开后重新连上）：之前暂存的通知不再等待，一起发出
          retryLater = false;
          pending = pending.map(item => ({ ...item, firstAt: 0 }));
          flushDuePings();
          // 断开期间错过的通知不会补发：重新连上后立刻整体刷新一次，把这段时间的变化补齐
          // 重新连上：清除「最近一次发送失败」的标记（之后如果仍然发送失败，会再次记下）
          if (wasReady) { if (health.sendFailed) setHealth({ sendFailed: false }); try { opts.onReconnected?.(); } catch { /* 刷新失败由兜底刷新补齐 */ } }
          wasReady = true;
        }
      });
  } catch {
    // 通道用不了：不留在这条通道里，通知也不会发出去
    if (active === entry) {
      active = null;
      pending = [];
      retryLater = false;
      cancelRetryTimers();
      setHealth({ channel: 'none' });
    }
    try { void channel.unsubscribe(); } catch { /* 忽略 */ }
    return () => {};
  }
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    // 停止之后不再保留暂存的通知：它们属于这个团队，不能发到之后加入的另一个团队的通道里
    if (active === entry) {
      active = null;
      pending = [];
      retryLater = false;
      cancelFlushTimer();
      cancelRetryTimers();
      setHealth({ channel: 'none' });
    }
    try { void channel.unsubscribe(); } catch { /* 忽略 */ }
  };
}

/**
 * 保存数据之后调用：通知同事的设备「哪张表的哪一条数据变了」。参数不合格时什么都不做。
 * - 同一张表同一条数据在 300 毫秒内的多次通知只发出最后一次。
 * - 通道还没准备好（还没有加入、云端还没有确认）时先把通知暂存，准备好之后一起发出，最多保留 200 条。
 * - 发送失败不会抛出异常，也不会影响已经保存的数据。
 */
export function announceChange(table: string, eventType: SyncPingEventType, id: string): void {
  try {
    const now = Date.now();
    const ping = makeSyncPing({ table, eventType, id, at: now });
    if (!ping) return;
    // 新的通知到来：之前没有发送成功的通知跟着一起再发出一次
    retryLater = false;
    pending = mergePendingPing(pending, { ping, firstAt: now });
    scheduleFlush();
  } catch { /* 通知发不出去不影响已经保存的数据 */ }
}
