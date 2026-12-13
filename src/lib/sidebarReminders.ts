/**
 * 侧栏「任务中心」角标和通知下拉里「提醒」一节共用的逾期提醒
 *
 * 规则：
 * - 只算本人负责或参与的、已经逾期、还没有完成的任务（与手机端「今日」页的提醒用同一套计算）。
 * - 被「稍后提醒」或「忽略」的任务不计数，直到稍后提醒的时间到了才重新出现（忽略的不再出现）。
 * - 点过「全部已读」之后，当时的那批提醒在 24 小时内不再计数；期间如果有新的任务逾期，新任务照常计数。
 *   24 小时后如果这些任务仍然逾期，会重新计数，避免被忘记。
 */
import { buildInboxItems, getDismissMap, getSnoozeMap, isDismissed, isSnoozed, type InboxItem, type InboxSource } from './inboxModel';

const ACK_KEY = 'tbh-reminders-ack';
/** 「全部已读」之后多久重新提醒仍未处理的逾期任务 */
export const ACK_VALID_MS = 24 * 60 * 60 * 1000;

interface Acknowledged { at: number; ids: string[] }

function readAck(): Acknowledged | null {
  try {
    const raw = localStorage.getItem(ACK_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (!value || typeof value.at !== 'number' || !Array.isArray(value.ids)) return null;
    return { at: value.at, ids: value.ids.map(String) };
  } catch {
    return null;
  }
}

/** 把当前这批提醒记为「已读」：在一段时间内不再计数 */
export function acknowledgeReminders(ids: string[], now: number = Date.now()): void {
  try {
    localStorage.setItem(ACK_KEY, JSON.stringify({ at: now, ids }));
  } catch {
    // 浏览器不允许写入：这次「全部已读」只在当前页面有效
  }
}

/**
 * 当前需要显示的逾期提醒。
 * src 的 isAdmin 传 false：这里只统计与当前用户有关的任务。
 */
export function overdueReminders(src: InboxSource, now: number = Date.now()): InboxItem[] {
  const snooze = getSnoozeMap();
  const dismiss = getDismissMap();
  const ack = readAck();
  const acknowledgedRecently = !!ack && now - ack.at < ACK_VALID_MS;
  return buildInboxItems(src, snooze, dismiss, now).filter(item => {
    if (item.kind !== 'overdue' || !item.taskId) return false;
    if (isSnoozed(item, snooze, now) || isDismissed(item, dismiss)) return false;
    // 点过「全部已读」的那一批，在有效期内不计数
    if (acknowledgedRecently && ack!.ids.includes(item.taskId)) return false;
    return true;
  });
}
