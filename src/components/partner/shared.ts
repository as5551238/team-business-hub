/**
 * 伙伴页面各面板共用的非组件内容：按钮样式、取数辅助、当前时间
 * （与 Panel.tsx 分开存放，Panel.tsx 只导出组件）
 */
import { useEffect, useState } from 'react';
import type { AppState, Comment } from '@/types';
import type { PartnerData } from '@/lib/partnerAgents';

export const BTN_PRIMARY = 'inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-primary/30 bg-primary/5 text-primary hover:bg-primary/10 disabled:opacity-50 disabled:cursor-not-allowed transition-colors';
export const BTN_SECONDARY = 'inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-border hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed transition-colors';

type PartnerStateSlice = Pick<AppState, 'tasks' | 'goals' | 'projects' | 'members'> & { comments?: Comment[] };

/** 把 store 里相关的几项数据整理成计算函数需要的入参 */
export function dataOf(slice: PartnerStateSlice): PartnerData {
  return { tasks: slice.tasks, goals: slice.goals, projects: slice.projects, members: slice.members, comments: slice.comments };
}

/**
 * 当前时间，每分钟更新一次。
 * 跨过零点后「今天」「明天」「本周」的判断要跟着变，所以不能只在挂载时取一次。
 */
export function usePartnerNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(id);
  }, []);
  return now;
}
