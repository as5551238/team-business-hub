import { useMemo } from 'react';
import { useStore } from '@/store/useStore';
import { useAssistantFeatures } from '@/lib/assistant/core';
import { todayDueCount } from '@/lib/quadrantRange';
import { toLocalDateISO } from '@/lib/localDate';

/**
 * 手机端底部「任务」入口和电脑端侧栏「任务中心」上的数字（两端是同一个数）。
 *
 * 「手机端快捷操作与任务数量」开关关闭时与原来一致：本人还没有处理的逾期提醒数量（由调用方传入，规则见 hooks/useOverdueReminders）。
 * 开关打开时改为：今天到期和已逾期的待办任务数量，只统计本人负责或参与的任务。
 */
export function useTaskNavBadge(overdueCount: number): number {
  const { state } = useStore();
  const features = useAssistantFeatures();
  const uid = state.currentUser?.id;
  const tasks = state.tasks;
  const newStyle = features.master && features.on.mGest;
  const dueToday = useMemo(
    () => todayDueCount(tasks.filter(t => !t.deletedAt && (t.leaderId === uid || (t.supporterIds || []).includes(uid || ''))), toLocalDateISO(new Date())),
    [tasks, uid],
  );
  return newStyle ? dueToday : overdueCount;
}
