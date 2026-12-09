/**
 * 工作台和目标两个演示页面共用的钩子：当前视角下能看到的数据、个人内容、按 Esc 关闭浮层。
 */
import { useEffect, useMemo, useState } from 'react';
import type { AppState, Goal, Member, Project, Task } from '@/types';
import { useStore } from '@/store/useStore';
import { useViewingMember } from '@/store/hooks';
import { isManagerRole } from '@/lib/roleUtils';
import { dayKey } from '@/lib/interactions';
import { canViewMember, rangeFromViewing, visibleTasks, type DataRange } from '@/lib/assistant/visibility';
import { canUseTeamFeatures } from '@/lib/assistant/scope';
import {
  isoToday, listCountdowns, listGrowthGoals, listHabits, shouldNudge,
  type Countdown, type GrowthGoal, type Habit,
} from '@/lib/personalSpace';
import { countKpis, type KpiCounts } from './DemoBoardData';

// ── 视角与数据范围 ──

/** 当前视角下可以看到的任务、目标、项目，以及「今天」 */
export interface DemoView {
  state: AppState;
  me: Member | null;
  /** 本地日期 YYYY-MM-DD */
  today: string;
  /** 「我的视角」：只看本人。没有视角切换的角色（不是 admin / manager / leader）始终按本人处理 */
  mine: boolean;
  /** 正在查看另一位成员 */
  viewingOther: boolean;
  /** 当前视角下可以看到的任务、目标、项目（已删除的不含） */
  tasks: Task[];
  goals: Goal[];
  projects: Project[];
}

/** 按视角筛选目标或项目：团队整体视图看全部；否则只看某人负责或参与的 */
function scopeRows<T extends { id: string; deletedAt?: string; leaderId: string; supporterIds?: string[] | null }>(
  rows: T[] | null | undefined, range: DataRange, viewer: { id?: string; role?: string }, who: string | undefined,
): T[] {
  const alive = (rows ?? []).filter(row => row && row.id && !row.deletedAt);
  if (range === 'team') return alive;
  if (!who) return [];
  if (range === 'member' && !canViewMember(viewer, who)) return [];
  return alive.filter(row => row.leaderId === who || (row.supporterIds ?? []).includes(who));
}

/**
 * 演示页面用到的数据和视角。
 * 「管理者视角」对应应用里的团队整体视图，「我的视角」对应只看本人（与应用其他页面用同一套可见范围规则）。
 */
export function useDemoView(): DemoView {
  const { state } = useStore();
  const { viewingMemberId } = useViewingMember();
  const me = state.currentUser;
  const today = dayKey();
  const viewerId = me?.id;
  const viewerRole = me?.role;

  // 个人聚焦：「我的视角 / 管理者视角」的切换只对管理员开放；其他角色始终按本人处理
  const canSwitch = isManagerRole(viewerRole) && canUseTeamFeatures(me);
  const mine = !!me && (viewingMemberId ? viewingMemberId === me.id : !canSwitch);
  const viewingOther = !!me && !!viewingMemberId && viewingMemberId !== me.id;

  const range = rangeFromViewing(viewingMemberId, viewerId);
  const who: string | undefined = range === 'member' ? viewingMemberId ?? undefined : viewerId;
  const { tasks, goals, projects } = state;

  const scopedTasks = useMemo(
    () => visibleTasks(tasks, { id: viewerId, role: viewerRole }, range, viewingMemberId) as Task[],
    [tasks, viewerId, viewerRole, range, viewingMemberId],
  );
  const scopedGoals = useMemo(
    () => scopeRows(goals, range, { id: viewerId, role: viewerRole }, who),
    [goals, range, viewerId, viewerRole, who],
  );
  const scopedProjects = useMemo(
    () => scopeRows(projects, range, { id: viewerId, role: viewerRole }, who),
    [projects, range, viewerId, viewerRole, who],
  );

  return { state, me, today, mine, viewingOther, tasks: scopedTasks, goals: scopedGoals, projects: scopedProjects };
}

// ── 个人内容（只保存在本人设备上） ──

export interface DemoPersonal {
  today: string;
  goals: GrowthGoal[];
  habits: Habit[];
  countdowns: Countdown[];
  /** 是否显示「把成长目标挂到团队目标上」的提示 */
  nudge: boolean;
  setGoals: (next: GrowthGoal[]) => void;
  setHabits: (next: Habit[]) => void;
  setNudge: (next: boolean) => void;
}

/** 成长目标、习惯、倒数日（lib/personalSpace，只存在本人设备的 localStorage 里） */
export function useDemoPersonal(uid: string): DemoPersonal {
  const [today, setToday] = useState(isoToday);
  const [goals, setGoals] = useState<GrowthGoal[]>(() => listGrowthGoals(uid));
  const [habits, setHabits] = useState<Habit[]>(() => listHabits(uid));
  const [countdowns, setCountdowns] = useState<Countdown[]>(() => listCountdowns(uid));
  const [nudge, setNudge] = useState(() => shouldNudge(uid, today));

  // 页面切回前台时重新取「今天」并重读个人内容：避免过了零点还按前一天计算，也能看到在另一个页面刚添加的内容
  useEffect(() => {
    const refresh = () => {
      const next = isoToday();
      setToday(next);
      setGoals(listGrowthGoals(uid));
      setHabits(listHabits(uid));
      setCountdowns(listCountdowns(uid));
      setNudge(shouldNudge(uid, next));
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [uid]);

  return { today, goals, habits, countdowns, nudge, setGoals, setHabits, setNudge };
}

/** 有浮层打开时，按 Esc 关闭（与演示一致） */
export function useEscapeClose(active: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, onClose]);
}

/** 计算顶部四个数字（当前视角下的任务） */
export function useKpis(tasks: Task[] | null | undefined, today: string): KpiCounts {
  return useMemo(() => countKpis(tasks, today), [tasks, today]);
}
