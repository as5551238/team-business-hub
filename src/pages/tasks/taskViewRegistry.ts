import { lazyLoad } from '@/lib/lazyLoad';
import { viewRegistry } from '@/lib/viewRegistry';
import { LayoutGrid, ListTodo, Table, TrendingUp, Clock } from 'lucide-react';

const TaskBoardView = lazyLoad(() =>
  import('@/pages/tasks/TaskBoardView').then(m => ({ default: m.TaskBoardView }))
);
const TaskListView = lazyLoad(() =>
  import('@/pages/tasks/TaskListView').then(m => ({ default: m.TaskListView }))
);
const TaskTableView = lazyLoad(() =>
  import('@/pages/tasks/TaskTableView').then(m => ({ default: m.TaskTableView }))
);
const TaskMatrixView = lazyLoad(() =>
  import('@/pages/tasks/TasksMatrix').then(m => ({ default: m.TaskMatrixView }))
);
const TaskTimelineView = lazyLoad(() =>
  import('@/pages/tasks/TasksTimeline').then(m => ({ default: m.TaskTimelineView }))
);

/** 任务中心视图命名空间 — 与项目中心隔离，防 id 冲突覆盖 */
export const TASKS_VIEW_NS = 'tasks';

export function registerTaskViews() {
  viewRegistry.register([
    { id: 'board', label: '看板', icon: LayoutGrid, component: TaskBoardView, order: 0 },
    { id: 'list', label: '清单', icon: ListTodo, component: TaskListView, order: 1 },
    { id: 'table', label: '全量', icon: Table, component: TaskTableView, order: 2 },
    { id: 'matrix', label: '四象限', icon: TrendingUp, component: TaskMatrixView, order: 3 },
    { id: 'timeline', label: '时间线', icon: Clock, component: TaskTimelineView, order: 4 },
  ], TASKS_VIEW_NS);
}

registerTaskViews();
