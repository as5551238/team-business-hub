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

/** 当前的通知通道；同一时间只加入一个团队的通知通道 */
let active: ActiveChannel | null = null;
/** 等待发出的通知 */
let pending: PendingPing[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
/** 有通知发送没有成功：留在待发列表里，但不自行反复重试，等下一条通知到来或者通道重新连上时再一起发出 */
let retryLater = false;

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

function sendPing(entry: ActiveChannel, ping: SyncPing): void {
  let outcome: unknown;
  try {
    outcome = entry.channel.send({ type: 'broadcast', event: SYNC_PING_EVENT, payload: ping });
  } catch {
    return; // 发不出去就算了，收不到的设备由兜底刷新补齐
  }
  if (outcome !== null && typeof outcome === 'object' && typeof (outcome as PromiseLike<unknown>).then === 'function') {
    Promise.resolve(outcome)
      .then(result => afterSend(entry, ping, result), () => afterSend(entry, ping, 'error'))
      .catch(() => { /* 忽略 */ });
  } else if (typeof outcome === 'string') {
    afterSend(entry, ping, outcome);
  }
}

/**
 * 加入团队的通知通道并监听事件 db-change。收到合法的通知时调用 onPing（只带四项内容），不合法的忽略；
 * onPing 抛出异常不影响后面的通知。返回一个停止函数：调用后离开通道，不再接收通知。
 * 密钥不能用来组成通道名称、或者没有客户端时什么都不做，返回的停止函数同样是空操作。
 */
export function startSyncPings(client: SyncPingClient | null | undefined, syncKey: unknown, onPing: (ping: SyncPing) => void): () => void {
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
        if (entry.ready) {
          // 通道准备好了（包括断开后重新连上）：之前暂存的通知不再等待，一起发出
          retryLater = false;
          pending = pending.map(item => ({ ...item, firstAt: 0 }));
          flushDuePings();
        }
      });
  } catch {
    // 通道用不了：不留在这条通道里，通知也不会发出去
    if (active === entry) {
      active = null;
      pending = [];
      retryLater = false;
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
