/**
 * 批量操作里几个文件共用的类型和称呼。
 * 具体实现按职责分在这些文件里：
 * items（事项整理）、showDone（显示已完成）、plan（操作计划）、snapshot（操作前后的记录）、undo（撤销与核对）。
 * 这些文件由 src/lib/batchOps.ts 统一转出，其他文件仍然从 `@/lib/batchOps` 引入。
 */
import type { Category, Goal, Project, Task } from '@/types';

export type BatchKind = 'task' | 'goal' | 'project';
export type BatchOp = 'complete' | 'restore' | 'delete' | 'edit' | 'move' | 'status';

/** 界面上对三类事项的称呼 */
export const BATCH_KIND_LABEL: Record<BatchKind, string> = { task: '任务', goal: '目标', project: '项目' };

/** 批量操作会读取的状态。完整的 AppState 可以直接传入 */
export interface BatchStateSlice {
  tasks: Task[];
  goals: Goal[];
  projects: Project[];
  categories?: Category[];
}

/** 事项在批量操作里用得到的字段。三类事项统一成同一种形状 */
export interface BatchItem {
  id: string;
  title: string;
  status: string;
  leaderId: string;
  /** 任务的截止日期；目标和项目的结束日期。格式 YYYY-MM-DD，没有则为空 */
  endDate: string | null;
  category: string;
}

/**
 * 操作前后要对比的字段。
 * 归属、上级、依赖、删除时间也记在内：删除时状态管理会连带改动这些字段，撤销后靠它们核对是否恢复。
 */
export type TrackedTask = Pick<Task, 'id' | 'status' | 'completedAt' | 'leaderId' | 'dueDate' | 'goalId' | 'projectId' | 'priority' | 'krId' | 'blockedBy' | 'deletedAt'>;
export type TrackedGoal = Pick<Goal, 'id' | 'status' | 'leaderId' | 'endDate' | 'category' | 'priority' | 'keyResults' | 'parentId' | 'level' | 'deletedAt'>;
export type TrackedProject = Pick<Project, 'id' | 'status' | 'leaderId' | 'endDate' | 'goalId' | 'priority' | 'taskCount' | 'deletedAt'>;

export interface BatchSnapshot {
  tasks: TrackedTask[];
  goals: TrackedGoal[];
  projects: TrackedProject[];
}

/** 一项事项在这次操作里被改动的字段，以及它原来的值 */
export type BatchChange =
  | { kind: 'task'; id: string; before: Partial<TrackedTask> }
  | { kind: 'goal'; id: string; before: Partial<TrackedGoal> }
  | { kind: 'project'; id: string; before: Partial<TrackedProject> };
