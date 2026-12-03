/**
 * 通知纪律（纯逻辑）
 *
 * 对标 Linear "Realtime notifications (but not all the time)" + 通知排期：
 * - 安静时段：期间不弹任何通知，进入摘要队列
 * - 最低优先级：低于阈值的（如同步状态）直接丢弃
 * - 每日摘要：开启后所有通知先入队，由摘要统一呈现（"一次而非十次"）
 */

export type NotifyPriority = 'important' | 'normal' | 'low';

export interface NotifyPolicy {
  quietEnabled: boolean;
  /** "HH:MM" */
  quietStart: string;
  quietEnd: string;
  digestEnabled: boolean;
  /** 低于此优先级的通知被抑制 */
  minPriority: NotifyPriority;
}

export const POLICY_KEY = 'tbh-notify-policy';
export const QUEUE_KEY = 'tbh-notify-queue';

export const DEFAULT_POLICY: NotifyPolicy = {
  quietEnabled: true,
  quietStart: '22:00',
  quietEnd: '07:30',
  digestEnabled: false,
  minPriority: 'low',
};

const PRIORITY_RANK: Record<NotifyPriority, number> = { low: 0, normal: 1, important: 2 };

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function loadPolicy(storage?: StorageLike): NotifyPolicy {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    const raw = s?.getItem(POLICY_KEY);
    if (!raw) return { ...DEFAULT_POLICY };
    const parsed = JSON.parse(raw) as Partial<NotifyPolicy>;
    return { ...DEFAULT_POLICY, ...parsed };
  } catch {
    return { ...DEFAULT_POLICY };
  }
}

export function savePolicy(policy: NotifyPolicy, storage?: StorageLike): void {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    s?.setItem(POLICY_KEY, JSON.stringify(policy));
  } catch { /* 隐私模式等忽略 */ }
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

/** 是否处于安静时段；支持跨夜区间（如 22:00–07:30） */
export function isQuietNow(policy: NotifyPolicy, now: Date = new Date()): boolean {
  if (!policy.quietEnabled) return false;
  const cur = now.getHours() * 60 + now.getMinutes();
  const start = toMinutes(policy.quietStart);
  const end = toMinutes(policy.quietEnd);
  if (start === end) return false;
  if (start < end) return cur >= start && cur < end;
  // 跨夜：22:00–07:30 → cur >= 22:00 或 cur < 07:30
  return cur >= start || cur < end;
}

export type DeliveryDecision = 'deliver' | 'queue' | 'suppress';

/**
 * 决定一条通知的去向：
 * - 优先级低于阈值 → suppress
 * - 安静时段 或 开启摘要 → queue
 * - 否则 → deliver
 */
export function decideDelivery(policy: NotifyPolicy, priority: NotifyPriority, now: Date = new Date()): DeliveryDecision {
  if (PRIORITY_RANK[priority] < PRIORITY_RANK[policy.minPriority]) return 'suppress';
  if (isQuietNow(policy, now)) return 'queue';
  if (policy.digestEnabled) return 'queue';
  return 'deliver';
}

/** 由业务通知类型推断优先级 */
export function priorityForType(type: string): NotifyPriority {
  if (type === 'overdue' || type === 'mentioned' || type === 'error') return 'important';
  if (type === 'assigned' || type === 'reminder') return 'normal';
  return 'low';
}

export interface QueuedNotification {
  title: string;
  body: string;
  priority: NotifyPriority;
  type: string;
  ts: number;
}

export function loadQueue(storage?: StorageLike): QueuedNotification[] {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    const raw = s?.getItem(QUEUE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function pushQueue(item: QueuedNotification, storage?: StorageLike): void {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    const q = loadQueue(s).slice(-49); // 最多保留 50 条
    q.push(item);
    s?.setItem(QUEUE_KEY, JSON.stringify(q));
  } catch { /* ignore */ }
}

export function clearQueue(storage?: StorageLike): void {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    s?.removeItem(QUEUE_KEY);
  } catch { /* ignore */ }
}

const TYPE_LABEL: Record<string, string> = {
  overdue: '逾期', mentioned: '@我', assigned: '分配', reminder: '提醒', sync: '同步', error: '异常',
};

/** 生成摘要文案："你有 5 条通知：逾期 2、@我 2、提醒 1" */
export function buildDigestText(queue: QueuedNotification[]): string {
  if (queue.length === 0) return '';
  const counts = new Map<string, number>();
  for (const q of queue) {
    const k = TYPE_LABEL[q.type] ?? '其他';
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const detail = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join('、');
  const top = [...queue].sort((a, b) => PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority])[0];
  return `你有 ${queue.length} 条通知：${detail}。最需关注：${top.title}`;
}

/** 摘要是否应当此刻送达：不在安静时段且队列非空 */
export function shouldFlushDigest(policy: NotifyPolicy, queue: QueuedNotification[], now: Date = new Date()): boolean {
  return queue.length > 0 && !isQuietNow(policy, now);
}
