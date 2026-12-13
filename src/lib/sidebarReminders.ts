/**
 * 侧栏「任务中心」角标和通知里「提醒」一节共用的逾期提醒
 *
 * 规则：
 * - 只算本人负责或参与的、已经逾期、还没有完成的任务（与手机端「今日」页的提醒用同一套计算）。
 * - 被「稍后提醒」或「忽略」的任务不计数，直到稍后提醒的时间到了才重新出现（忽略的不再出现）。
 * - 点过「全部已读」之后，当时的那批提醒在 24 小时内不再计数；期间如果有新的任务逾期，新任务照常计数。
 *   24 小时后如果这些任务仍然逾期，会重新计数，避免被忘记。
 * - 「已读」「稍后提醒」「忽略」的记录按账号分开保存（见 inboxModel 的 inboxStorage），共用一台电脑时互不影响。
 */
import { accountStorageKey, buildInboxItems, getDismissMap, getSnoozeMap, inboxStorage, isDismissed, isSnoozed, type InboxItem, type InboxSource } from './inboxModel';

const ACK_KEY = 'tbh-reminders-ack';
/** 「全部已读」之后多久重新提醒仍未处理的逾期任务 */
export const ACK_VALID_MS = 24 * 60 * 60 * 1000;

/** 「已读」记录按账号分开保存（键名的写法与稍后提醒、忽略的记录相同）。它只认现在的记法，不与旧记录合并 */
const ackKey = (userId?: string) => accountStorageKey(ACK_KEY, userId);

/** 一批「已读」的提醒：什么时候点的「全部已读」，以及当时有哪些任务 */
interface AckBatch { at: number; ids: string[] }

/** 上一次写入没有成功的账号：改用内存里的记录，这次「全部已读」至少在当前页面有效 */
const memoryOnly = new Set<string>();
const memoryBatches = new Map<string, AckBatch[]>();

const stillValid = (batches: AckBatch[], now: number) => batches.filter(batch => now - batch.at < ACK_VALID_MS);

/** 从本机存储读出还有效的「已读」记录；读不出来时按没有记录处理 */
function readStoredAck(userId: string, now: number): AckBatch[] {
  try {
    const raw = localStorage.getItem(ackKey(userId));
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return stillValid(list
      .filter((batch): batch is { at: number; ids: unknown[] } => !!batch && typeof batch.at === 'number' && Array.isArray(batch.ids))
      .map(batch => ({ at: batch.at, ids: batch.ids.map(String) })), now);
  } catch {
    return [];
  }
}

/** 还在有效期内的「已读」记录（过期的批次不再保留） */
function readAck(userId: string, now: number): AckBatch[] {
  return memoryOnly.has(userId) ? stillValid(memoryBatches.get(userId) ?? [], now) : readStoredAck(userId, now);
}

/**
 * 把当前这批提醒记为「已读」：在一段时间内不再计数。
 * 上一次「全部已读」仍在有效期内的那批会一并保留，所以连续点两次「全部已读」不会让之前的提醒重新出现。
 */
export function acknowledgeReminders(ids: string[], userId?: string, now: number = Date.now()): void {
  const owner = userId ?? '';
  const batches = readAck(owner, now);
  if (ids.length > 0) batches.push({ at: now, ids: Array.from(new Set(ids)) });
  memoryBatches.set(owner, batches);
  try {
    localStorage.setItem(ackKey(userId), JSON.stringify(batches));
    memoryOnly.delete(owner);
  } catch {
    // 浏览器不允许写入（例如存储空间已满）：改用内存里的记录，这次「全部已读」在当前页面有效
    memoryOnly.add(owner);
  }
}

/**
 * 当前需要显示的逾期提醒。
 * src 的 isAdmin 传 false：这里只统计与当前用户有关的任务。
 */
export function overdueReminders(src: InboxSource, now: number = Date.now(), userId?: string): InboxItem[] {
  const owner = userId ?? '';
  const storage = inboxStorage(userId);
  const snooze = getSnoozeMap(storage);
  const dismiss = getDismissMap(storage);
  const acknowledged = readAck(owner, now);
  return buildInboxItems(src, snooze, dismiss, now).filter(item => {
    if (item.kind !== 'overdue' || !item.taskId) return false;
    if (isSnoozed(item, snooze, now) || isDismissed(item, dismiss)) return false;
    // 点过「全部已读」的批次里有的任务，在有效期内的那批不再计数
    return !acknowledged.some(batch => batch.ids.includes(item.taskId as string));
  });
}
