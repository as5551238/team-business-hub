import React from 'react';
import type { Task } from '@/types';
import { cn } from '@/lib/utils';
import { ChevronRight } from 'lucide-react';
import { TaskCard, StatusBadge, PriorityBadge } from './TasksComponents';
import { isOverdue, type BatchProps } from './constants';
import { useVirtualScroll } from '@/hooks/useVirtualScroll';
import { batchRowAriaLabel, batchRowHandler, batchRowState } from '@/components/batch/batchRow';
import { BatchRowHitArea } from '@/components/batch/BatchRowHitArea';

export interface TaskTableViewProps {
  sortedTasks: Task[];
  commentCounts: Record<string, number>;
  batchProps: BatchProps;
  getName: (id: string) => string;
  getAvatar: (id: string) => string;
  getTaskTitle: (id?: string) => string;
  getProjectTitle: (id?: string) => string;
  sortField: string;
  sortDir: 'asc' | 'desc';
  setDetailItem: (item: { type: 'task'; id: string } | null) => void;
  handleSort: (field: string) => void;
}

export function TaskTableView({
  sortedTasks, commentCounts, batchProps, getName, getAvatar,
  getTaskTitle, getProjectTitle, sortField, sortDir, setDetailItem, handleSort
}: TaskTableViewProps) {
  const TASK_TABLE_ROW_H = 42;
  const needsVirtual = sortedTasks.length > 50;
  const virtual = useVirtualScroll({ itemCount: sortedTasks.length, rowHeight: TASK_TABLE_ROW_H });
  const visibleTasks = needsVirtual ? sortedTasks.slice(virtual.startIdx, virtual.endIdx) : sortedTasks;
  // 各行的显示顺序：与排序后的表格一致。列表很长时只渲染了其中一部分，顺序仍然按全部记录计算
  const rowOrder = () => sortedTasks.map(task => task.id);

  return (
    <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden">
      <div className={`overflow-x-auto${needsVirtual ? ' overflow-y-auto' : ''}`} style={needsVirtual ? { maxHeight: 'calc(100vh - 220px)' } : undefined} ref={needsVirtual ? virtual.scrollRef : undefined} onScroll={needsVirtual ? virtual.onScroll : undefined}>
        <table className="w-full text-sm">
          <thead className={`bg-muted/50 border-b border-border${needsVirtual ? ' sticky top-0 z-10' : ''}`}>
            <tr>
              {batchProps.batchMode && <th className="w-10 px-2"><input type="checkbox" checked={sortedTasks.length > 0 && batchProps.selectedIds.size === sortedTasks.length} className="rounded" onChange={e => { e.stopPropagation(); if (sortedTasks.length > 0 && batchProps.selectedIds.size === sortedTasks.length) { /* deselect all handled by parent */ } else { /* select all handled by parent */ } }} /></th>}
              {[
                { field: 'title', label: '任务名称' }, { field: 'status', label: '状态' }, { field: 'priority', label: '紧急程度' },
                { field: 'category', label: '分类' }, { field: 'leaderId', label: '主导人' }, { field: 'dueDate', label: '截止日期' },
                { field: 'projectId', label: '所属项目' }, { field: 'createdAt', label: '创建时间' },
              ].map(col => <th key={col.field} className="text-left px-4 py-3 font-medium text-xs text-muted-foreground whitespace-nowrap cursor-pointer hover:text-foreground select-none" onClick={() => handleSort(col.field)}><span className="flex items-center gap-1">{col.label}{sortField === col.field && <span>{sortDir === 'asc' ? '\u2191' : '\u2193'}</span>}</span></th>)}
              <th className="text-left px-3 py-3 font-medium text-xs text-muted-foreground whitespace-nowrap">@</th>
            </tr>
          </thead>
          <tbody>
            {sortedTasks.length === 0 && <tr><td colSpan={9} className="text-center py-12 text-muted-foreground text-sm">暂无匹配任务</td></tr>}
            {needsVirtual && virtual.startIdx > 0 && <tr style={{ height: virtual.startIdx * TASK_TABLE_ROW_H }} />}
            {visibleTasks.map(task => {
              const od = isOverdue(task);
              // 批量模式下点击这一行切换选中（不再打开详情）；其他时候点击这一行打开详情
              const row = batchRowState(batchProps, task.id);
              return (
                <tr data-batch-row-id={task.id} key={task.id} data-batch-selected={row.active && row.selected || undefined} className={cn('border-b border-border/50 hover:bg-muted/30 cursor-pointer transition-colors', od && 'bg-red-50/30', row.className)} onClick={batchRowHandler(batchProps, task.id, () => setDetailItem({ type: 'task', id: task.id }), rowOrder)}>
                  {batchProps.batchMode && <td className="px-2" onClick={e => e.stopPropagation()}><BatchRowHitArea onHit={() => batchProps.onToggleSelect(task.id)}><input type="checkbox" checked={row.selected} aria-label={batchRowAriaLabel(task.title)} className="rounded" onChange={() => batchProps.onToggleSelect(task.id)} /></BatchRowHitArea></td>}
                  <td className="px-4 py-2.5"><div className="flex items-center gap-2 min-w-[200px]">{task.parentId && <ChevronRight className="w-3.5 h-3.5 text-purple-400 flex-shrink-0" />}<span className={cn('truncate', task.status === 'done' && 'line-through text-muted-foreground')}>{task.title}</span>{getTaskTitle(task.parentId || undefined) && <span className="text-[10px] text-purple-600 bg-purple-50 px-1 py-0.5 rounded whitespace-nowrap flex-shrink-0">{getTaskTitle(task.parentId || undefined)}</span>}</div></td>
                  <td className="px-4 py-2.5"><StatusBadge status={task.status} /></td>
                  <td className="px-4 py-2.5"><PriorityBadge priority={task.priority} /></td>
                  <td className="px-4 py-2.5 text-xs text-muted-foreground">{task.category || '-'}</td>
                  <td className="px-4 py-2.5"><div className="flex items-center gap-1.5"><div className="w-4 h-4 rounded-full bg-primary/10 text-primary flex items-center justify-center text-[8px] font-bold flex-shrink-0">{getAvatar(task.leaderId)}</div><span className="text-xs">{getName(task.leaderId)}</span></div></td>
                  <td className="px-4 py-2.5"><span className={cn('text-xs whitespace-nowrap', od ? 'text-red-500 font-medium' : 'text-muted-foreground')}>{task.dueDate || '-'}</span></td>
                  <td className="px-4 py-2.5 text-xs text-muted-foreground whitespace-nowrap">{getProjectTitle(task.projectId || undefined) || '-'}</td>
                  <td className="px-4 py-2.5 text-xs text-muted-foreground whitespace-nowrap">{task.createdAt?.split('T')[0] || '-'}</td>
                  <td className="px-3 py-2.5 text-xs text-muted-foreground">{commentCounts[task.id] || 0}</td>
                </tr>
              );
            })}
            {needsVirtual && virtual.endIdx < sortedTasks.length && <tr style={{ height: (sortedTasks.length - virtual.endIdx) * TASK_TABLE_ROW_H }} />}
          </tbody>
        </table>
      </div>
      {sortedTasks.length > 50 && (
        <div className="px-4 py-2 border-t border-border text-xs text-muted-foreground flex items-center justify-between bg-muted/30">
          <span>共 {sortedTasks.length} 条记录（虚拟滚动已启用）</span>
          <span>已显示 {visibleTasks.length} 条</span>
        </div>
      )}
    </div>
  );
}
