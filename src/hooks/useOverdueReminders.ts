/**
 * 逾期提醒：电脑端侧栏的「任务中心」角标、通知下拉里的「提醒」一节，以及手机端外壳里对应的两处，共用的数据和操作
 * 规则见 lib/sidebarReminders
 */
import { useCallback, useMemo, useState } from 'react';
import { useStore } from '@/store/useStore';
import { useAssistantFeatures } from '@/lib/assistant/core';
import { isItemDeleted } from '@/lib/deletedItems';
import { toLocalDateISO } from '@/lib/localDate';
import { dismissItem, inboxStorage, snoozeItem, type InboxItem } from '@/lib/inboxModel';
import { acknowledgeReminders, overdueReminders } from '@/lib/sidebarReminders';
import { useMinuteClock } from '@/hooks/useMinuteClock';

export function useOverdueReminders() {
  const { state, dispatch } = useStore();
  const assistantFeatures = useAssistantFeatures();
  const userId = state.currentUser?.id;
  // 「逾期提醒」受同名功能开关控制；关闭后恢复原来的做法（角标只是本人逾期任务的数量，通知里没有「提醒」一节）
  const remindersOn = assistantFeatures.master && !!assistantFeatures.on.reminders;
  const [version, setVersion] = useState(0);
  // 当前时间每分钟更新一次：到了「稍后提醒」的时间、或者跨天后有新的逾期任务时，角标会跟着变化
  const now = useMinuteClock();
  const today = toLocalDateISO(new Date(now));
  const refresh = useCallback(() => setVersion(value => value + 1), []);

  /** 还没有处理的逾期提醒（开关关闭时为空） */
  const reminderItems = useMemo(() => {
    void version;
    if (!userId || !remindersOn) return [] as InboxItem[];
    return overdueReminders({ tasks: state.tasks, goals: state.goals, comments: state.comments, risks: [], userId, isAdmin: false, today }, now, userId);
  }, [state.tasks, state.goals, state.comments, userId, version, remindersOn, now, today]);

  // 原来的角标算法：本人负责或参与的、未完成的逾期任务数量（「逾期提醒」开关关闭时使用）。
  // 侧边栏上的数量只统计没有删除的事项（删除后的事项仍留在列表里，带有 deletedAt）
  const plainOverdueCount = useMemo(() => {
    return state.tasks.filter(t => !isItemDeleted(t) && (t.leaderId === userId || (t.supporterIds ?? []).includes(userId || '')) && t.status !== 'done' && t.status !== 'cancelled' && !!t.dueDate && t.dueDate < today).length;
  }, [state.tasks, userId, today]);

  /** 「全部已读」：通知全部标为已读；当时的逾期提醒也记为已读（一段时间内不再计数） */
  const markAllRead = useCallback(() => {
    dispatch({ type: 'MARK_ALL_NOTIFICATIONS_READ' });
    if (!remindersOn || reminderItems.length === 0) return;
    acknowledgeReminders(reminderItems.map(item => item.taskId).filter((id): id is string => !!id), userId, now);
    refresh();
  }, [dispatch, reminderItems, remindersOn, userId, now, refresh]);

  const snoozeReminder = useCallback((item: InboxItem, key: string) => { snoozeItem(item, key, inboxStorage(userId)); refresh(); }, [userId, refresh]);
  const dismissReminder = useCallback((item: InboxItem) => { dismissItem(item, inboxStorage(userId)); refresh(); }, [userId, refresh]);

  return {
    remindersOn,
    reminderItems,
    /** 「任务」上显示的角标 */
    overdueCount: remindersOn ? reminderItems.length : plainOverdueCount,
    markAllRead,
    snoozeReminder,
    dismissReminder,
  };
}
