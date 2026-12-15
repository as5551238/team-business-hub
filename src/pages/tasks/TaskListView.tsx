import React from 'react';
import type { Task, TaskStatus } from '@/types';
import { Calendar, FileText } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { TaskRow } from './TasksComponents';
import { showInlineSelectAll } from '@/components/batch/batchRow';
import { getTodayStr, type BatchProps } from './constants';

export interface TaskListViewProps {
  sortedTasks: Task[];
  topTasks: Task[];
  childMap: Record<string, Task[]>;
  filteredTasks: Task[];
  listGroups: { key: string; label: string; tasks: Task[] }[];
  groupByDate: boolean;
  expandedTask: string | null;
  commentCounts: Record<string, number>;
  batchProps: BatchProps;
  getName: (id: string) => string;
  getAvatar: (id: string) => string;
  getProjectTitle: (id: string | null) => string;
  setDetailItem: (item: { type: 'task'; id: string } | null) => void;
  dispatch: React.Dispatch<any>;
  setExpandedTask: React.Dispatch<React.SetStateAction<string | null>>;
}

export function TaskListView({
  topTasks, childMap, listGroups, groupByDate, expandedTask,
  commentCounts, batchProps, getName, getAvatar, getProjectTitle,
  setDetailItem, dispatch, setExpandedTask
}: TaskListViewProps) {
  const shownIds = groupByDate ? new Set(listGroups.flatMap(g => g.tasks.map(t => t.id))) : null;
  const onOpenDetail = (task: Task) => setDetailItem({ type: 'task', id: task.id });
  const onToggleExpand = (id: string) => setExpandedTask(prev => prev === id ? null : id);
  const onToggleSubtask = (taskId: string, subtaskId: string) => dispatch({ type: 'TOGGLE_SUBTASK', payload: { taskId, subtaskId } });
  const onUpdateStatus = (taskId: string, status: TaskStatus) => { dispatch({ type: 'UPDATE_TASK', payload: { id: taskId, updates: { status } } }); };
  const allShownTaskIds = topTasks.filter(t => !shownIds || shownIds.has(t.id)).map(t => t.id);
  const allSelected = allShownTaskIds.length > 0 && allShownTaskIds.every(id => batchProps.selectedIds.has(id));
  const someSelected = allShownTaskIds.some(id => batchProps.selectedIds.has(id));
  // 功能开关打开时，全选统一放在标题行，这里原来的全选行不再显示
  const inlineSelectAll = showInlineSelectAll();

  function getAllDescendants(parentId: string, visited = new Set<string>()): Task[] {
    if (visited.has(parentId)) return [];
    visited.add(parentId);
    const ch = childMap[parentId] || [];
    let res: Task[] = [];
    ch.forEach(c => { res.push(c); res = res.concat(getAllDescendants(c.id, visited)); });
    return res;
  }

  // 各行的显示顺序，与下面渲染各行的顺序相同：按日期分组时只算显示出来的分组；父任务在前，子任务紧随其后
  const rowOrder = (): string[] => {
    const ids: string[] = [];
    const walk = (task: Task) => {
      ids.push(task.id);
      (childMap[task.id] || []).forEach(walk);
    };
    topTasks.forEach(task => {
      if (shownIds && !shownIds.has(task.id)) return;
      if (shownIds) { const desc = [task, ...getAllDescendants(task.id)]; if (!desc.every(d => shownIds.has(d.id))) return; }
      walk(task);
    });
    return ids;
  };

  return (
    <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden">
      {inlineSelectAll && listGroups.length > 0 && listGroups[0].tasks.length > 0 && (
        <div className="px-4 py-2 border-b border-border flex items-center gap-2 bg-muted/30" data-testid="task-list-select-all">
          <span onClick={e => e.stopPropagation()}><input type="checkbox" checked={allSelected} ref={el => { if (el) el.indeterminate = someSelected && !allSelected; }} onChange={e => { e.stopPropagation(); if (allSelected) batchProps.onToggleSelect && allShownTaskIds.forEach(id => batchProps.selectedIds.has(id) && batchProps.onToggleSelect(id)); else allShownTaskIds.forEach(id => { if (!batchProps.selectedIds.has(id)) batchProps.onToggleSelect(id); }); }} className="cursor-pointer" /></span>
          <span className="text-xs text-muted-foreground">{allSelected ? '取消全选' : '全选'} ({listGroups.flatMap(g => g.tasks).length})</span>
        </div>
      )}
      {listGroups.length === 0 && <div className="px-2"><EmptyState icon={FileText} title="暂无匹配任务" compact /></div>}
      {listGroups.map(group => (
        <div key={group.key}>
          {group.label && <div className="px-4 py-2 bg-muted/50 border-b border-border/50 flex items-center gap-2"><Calendar className="w-3.5 h-3.5 text-muted-foreground" /><span className="text-xs font-semibold text-muted-foreground">{group.label === getTodayStr() ? '今天' : group.label}</span><span className="text-xs text-muted-foreground">({group.tasks.length})</span></div>}
          {topTasks.map(task => {
            if (shownIds && !shownIds.has(task.id)) return null;
            if (shownIds) { const desc = [task, ...getAllDescendants(task.id)]; if (!desc.every(d => shownIds.has(d.id))) return null; }
            return <TaskRow key={task.id} task={task} depth={0} childMap={childMap} expandedTask={expandedTask} commentCounts={commentCounts} batchProps={batchProps} onOpenDetail={onOpenDetail} onToggleExpand={onToggleExpand} onToggleSubtask={onToggleSubtask} onUpdateStatus={onUpdateStatus} getName={getName} getAvatar={getAvatar} getProjectTitle={getProjectTitle} rowOrder={rowOrder} />;
          })}
        </div>
      ))}
    </div>
  );
}
