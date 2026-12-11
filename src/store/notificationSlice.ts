import type { AppState, ItemType, Notification } from '@/types';
import { isSupabaseConfigured } from '@/supabase/client';
import type { Action } from './types';
import { supabaseUpsert, supabaseUpdate, supabaseInsert, supabaseInsertSilent, supabaseDelete } from './supabase';
import { needMutate } from './shared';

/** 这条通知是否与某个事项相关：事项类型相同，并且关联的编号就是这条事项的编号 */
export function isNotificationRelatedTo(notification: Pick<Notification, 'relatedId' | 'relatedType'>, itemId: string, itemType: ItemType): boolean {
  return notification.relatedId === itemId && notification.relatedType === itemType;
}

/**
 * 删除事项时一并移除与它相关的通知（任务提醒、已逾期、指派等）。
 * 本地立即移除，同时在数据服务里删除对应的记录，这样刷新页面或同步之后它们不会再回来。
 * 以后撤销删除（恢复这条事项）时不需要恢复通知：仍然适用的提醒会由定时检查重新生成。
 *
 * 传入的 s 必须是本次操作新产生的状态对象，并且 notifications 已经复制过一份，所以这里直接在上面改。
 * 返回移除的条数。
 */
export function removeNotificationsForItem(s: AppState, itemId: string, itemType: ItemType): number {
  const related = s.notifications.filter(n => isNotificationRelatedTo(n, itemId, itemType));
  if (related.length === 0) return 0;
  s.notifications = s.notifications.filter(n => !isNotificationRelatedTo(n, itemId, itemType));
  related.forEach(n => { if (n.id) supabaseDelete('notifications', n.id); });
  return related.length;
}

export function notificationReducer(state: AppState, action: Action): AppState | null {
  switch (action.type) {
    case 'MARK_NOTIFICATION_READ': {
      const s = needMutate(state, ['notifications']);
      const now = new Date().toISOString();
      const idx = s.notifications.findIndex(n => n.id === action.payload);
      if (idx !== -1) { s.notifications[idx].read = true; s.notifications[idx].updatedAt = now; supabaseUpdate('notifications', action.payload, { read: true, updated_at: now }); }
      return s;
    }
    case 'MARK_ALL_NOTIFICATIONS_READ': {
      const s = needMutate(state, ['notifications']);
      const now = new Date().toISOString();
      const unread = s.notifications.filter(n => !n.read);
      if (unread.length === 0) return state;
      unread.forEach(n => { n.read = true; n.updatedAt = now; });
      if (isSupabaseConfigured()) supabaseUpsert('notifications', unread.map(n => ({ ...n, updated_at: now })));
      return s;
    }
    case 'ADD_NOTIFICATION': {
      const s = needMutate(state, ['notifications']);
      const n = { ...action.payload, read: action.payload.read ?? false };
      if (n.id && s.notifications.some(x => x.id === n.id)) return state;
      s.notifications.unshift(n);
      // SYNC-03: system error notifications (err- prefix) write silently — a failed write of
      // an error notification must never dispatch another error notification (infinite loop).
      if (typeof n.id === 'string' && n.id.startsWith('err-')) {
        supabaseInsertSilent('notifications', n);
      } else {
        supabaseInsert('notifications', n);
      }
      return s;
    }
  }
  return null;
}
