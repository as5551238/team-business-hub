import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '@/store/useStore';
import { usePermissions } from '@/store/hooks';
import type { Task, TaskStatus, TaskPriority } from '@/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { TaskCard } from './TasksComponents';
import {
  STATUS_CONFIG, BOARD_COLUMNS, getTodayStr, priorityToBP,
  type BatchProps, type KanbanGroupBy
} from './constants';
import { useCollabBroadcast } from '@/lib/collab';
import { toLocalDateISO } from '@/lib/localDate';

export interface TaskBoardViewProps {
  filteredTasks: Task[];
  tags: any[];
  commentCounts: Record<string, number>;
  batchProps: BatchProps;
  getName: (id: string) => string;
  getAvatar: (id: string) => string;
  setDetailItem: (item: { type: 'task'; id: string } | null) => void;
}

export function TaskBoardView({
  filteredTasks, tags, commentCounts, batchProps, getName, getAvatar, setDetailItem
}: TaskBoardViewProps) {
  const { state, dispatch } = useStore();
  const { can } = usePermissions();
  const { broadcastOp } = useCollabBroadcast(state.currentUser?.id || '');

  const KANBAN_LS_KEY = 'tbh-tasks-kanban';
  const [kanbanCustomMode, setKanbanCustomMode] = useState(() => {
    try { return (JSON.parse(localStorage.getItem(KANBAN_LS_KEY) || '{}')).customMode || false; } catch { return false; }
  });
  const [customColumns, setCustomColumns] = useState<string[]>(() => {
    try { return (JSON.parse(localStorage.getItem(KANBAN_LS_KEY) || '{}')).columns || ['待处理', '进行中', '已完成']; } catch { return ['待处理', '进行中', '已完成']; }
  });
  const [kanbanGroupBy, setKanbanGroupBy] = useState<KanbanGroupBy>(() => {
    try { return (JSON.parse(localStorage.getItem(KANBAN_LS_KEY) || '{}')).groupBy || 'status'; } catch { return 'status'; }
  });
  const [newColName, setNewColName] = useState('');
  useEffect(() => { try { localStorage.setItem(KANBAN_LS_KEY, JSON.stringify({ customMode: kanbanCustomMode, columns: customColumns, groupBy: kanbanGroupBy })); } catch {} }, [kanbanCustomMode, customColumns, kanbanGroupBy]);

  const onOpenDetail = (task: Task) => setDetailItem({ type: 'task', id: task.id });

  const kanbanUsedCategories = useMemo(() => {
    const set = new Set<string>();
    filteredTasks.forEach(t => { if (t.category) set.add(t.category); });
    return [...set].sort();
  }, [filteredTasks]);

  const kanbanUsedPersons = useMemo(() => {
    const map = new Map<string, string>();
    filteredTasks.forEach(t => {
      if (t.leaderId && !map.has(t.leaderId)) {
        const name = getName(t.leaderId);
        if (name && name !== '未知') map.set(t.leaderId, name);
      }
    });
    return [...map.entries()];
  }, [filteredTasks, getName]);

  const usedTagNames = useMemo(() => {
    const set = new Set<string>();
    filteredTasks.forEach(t => (t.tags || []).forEach(tag => set.add(tag)));
    return [...set].sort();
  }, [filteredTasks]);

  const GROUP_OPTIONS: Array<{ key: KanbanGroupBy; label: string }> = [
    { key: 'status', label: '状态' }, { key: 'tag', label: '标签' },
    { key: 'priority', label: '紧急程度' }, { key: 'category', label: '分类' },
    { key: 'level', label: '等级' }, { key: 'person', label: '人员' },
    { key: 'time', label: '时间' },
  ];

  const groupByBtns = (
    <div className="flex items-center gap-1 overflow-x-auto pb-1 -mx-1 px-1">
      {GROUP_OPTIONS.map(opt => (
        <button key={opt.key} className={`text-xs px-2.5 py-1 rounded-md transition-colors whitespace-nowrap flex-shrink-0 ${kanbanGroupBy === opt.key ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`} onClick={() => setKanbanGroupBy(opt.key)}>{opt.label}</button>
      ))}
    </div>
  );

  function renderKanbanColumns(cols: Array<{ key: string; label: string; color?: string }>, getItems: (col: string) => Task[], showStatus?: boolean, enableDrag?: boolean, onDropCustom?: (taskId: string, colKey: string) => void) {
    // 各张卡片的显示顺序：从左到右一列一列地数，每列里的卡片从上到下（与看板的阅读顺序一致）
    const rowOrder = () => cols.flatMap(col => getItems(col.key).map(task => task.id));
    return (
      <div className="overflow-x-auto -mx-4 px-4 pb-2"><div className="flex gap-4 min-w-max">
        {cols.map(col => {
          const items = getItems(col.key);
          return (
            <div key={col.key} className={`w-[260px] sm:w-[300px] flex-shrink-0 bg-muted/30 rounded-xl border border-border pt-3`} onDragOver={(e: React.DragEvent) => e.preventDefault()} onDrop={(e: React.DragEvent) => { e.preventDefault(); const taskId = e.dataTransfer.getData('text/plain'); if (!taskId || !can('tasks_edit')) return; if (onDropCustom) { onDropCustom(taskId, col.key); return; } if (enableDrag) { const validStatuses: Record<string, TaskStatus> = { todo: 'todo', in_progress: 'in_progress', done: 'done', blocked: 'blocked', cancelled: 'cancelled' }; const newStatus = validStatuses[col.key]; if (newStatus) { const t = state.tasks.find(x => x.id === taskId); dispatch({ type: 'UPDATE_TASK', payload: { id: taskId, updates: { status: newStatus } } }); broadcastOp({ type: 'update', entity: 'task', entityId: taskId, field: 'status', oldValue: t?.status || '', newValue: newStatus }); } } }}>
              <div className={`flex items-center gap-2 px-4 pb-2 border-b-2 mx-3 mb-3 ${col.color || 'border-t-gray-400'}`}><span className="font-semibold text-sm">{col.label}</span><span className="text-xs text-muted-foreground ml-auto">{items.length}</span></div>
              <div className="px-3 pb-3 space-y-2 max-h-[calc(100vh-320px)] overflow-y-auto">{items.length === 0 && <EmptyState title="暂无任务" compact />}{items.map(task => <TaskCard key={task.id} task={task} compact tags={tags} commentCounts={commentCounts} batchProps={batchProps} onOpenDetail={onOpenDetail} getName={getName} getAvatar={getAvatar} enableDrag={!!enableDrag || !!onDropCustom} rowOrder={rowOrder} />)}</div>
            </div>
          );
        })}
      </div></div>
    );
  }

  if (kanbanGroupBy === 'tag') {
    const tagColumns = usedTagNames.length > 0 ? [...usedTagNames, '未分类'] : ['未分类'];
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-2 flex-wrap">{groupByBtns}</div>
        {renderKanbanColumns(tagColumns.map(t => ({ key: t, label: t, color: 'border-t-gray-400' })), col => filteredTasks.filter(t => t.status !== 'done' && t.status !== 'cancelled' && (col === '未分类' ? (t.tags || []).length === 0 : (t.tags || []).includes(col))))}
      </div>
    );
  }

  if (kanbanGroupBy === 'priority') {
    const priorityCols = [
      { key: 'urgent', label: '紧急', color: 'border-t-red-500' },
      { key: 'high', label: '高', color: 'border-t-orange-500' },
      { key: 'medium', label: '中', color: 'border-t-yellow-500' },
      { key: 'low', label: '低', color: 'border-t-blue-500' },
    ];
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-2 flex-wrap">{groupByBtns}</div>
        {renderKanbanColumns(priorityCols, col => filteredTasks.filter(t => t.priority === col), true, undefined, (taskId, colKey) => { const pMap: Record<string, TaskPriority> = { urgent: 'urgent', high: 'high', medium: 'medium', low: 'low' }; if (pMap[colKey]) dispatch({ type: 'UPDATE_TASK', payload: { id: taskId, updates: { priority: pMap[colKey] } } }); })}
      </div>
    );
  }

  if (kanbanGroupBy === 'category') {
    const catCols = kanbanUsedCategories.length > 0 ? [...kanbanUsedCategories, '未分类'] : ['未分类'];
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-2 flex-wrap">{groupByBtns}</div>
        {renderKanbanColumns(catCols.map(c => ({ key: c, label: c, color: 'border-t-gray-400' })), col => filteredTasks.filter(t => col === '未分类' ? !t.category : t.category === col), true)}
      </div>
    );
  }

  if (kanbanGroupBy === 'level') {
    const levelCols = [
      { key: 'S', label: 'S 紧急', color: 'border-t-red-600' },
      { key: 'A', label: 'A 高', color: 'border-t-orange-500' },
      { key: 'B', label: 'B 中', color: 'border-t-yellow-500' },
      { key: 'C', label: 'C 低', color: 'border-t-green-500' },
    ];
    const bpMap2: Record<string, string> = { urgent: 'S', high: 'A', medium: 'B', low: 'C' };
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-2 flex-wrap">{groupByBtns}</div>
        {renderKanbanColumns(levelCols, col => filteredTasks.filter(t => bpMap2[t.priority] === col), true, undefined, (taskId, colKey) => { const bpToP: Record<string, TaskPriority> = { S: 'urgent', A: 'high', B: 'medium', C: 'low' }; if (bpToP[colKey]) dispatch({ type: 'UPDATE_TASK', payload: { id: taskId, updates: { priority: bpToP[colKey] } } }); })}
      </div>
    );
  }

  if (kanbanGroupBy === 'person') {
    const personCols = kanbanUsedPersons.map(([id, name]) => ({ key: id, label: name, color: 'border-t-gray-400' }));
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-2 flex-wrap">{groupByBtns}</div>
        {personCols.length > 0 ? renderKanbanColumns(personCols, col => filteredTasks.filter(t => t.leaderId === col), true) : <EmptyState title="暂无数据" compact />}
      </div>
    );
  }

  if (kanbanGroupBy === 'time') {
    const weekEnd = new Date(); weekEnd.setDate(weekEnd.getDate() + 7);
    const weekEndStr = toLocalDateISO(weekEnd);
    const timeCols = [
      { key: 'overdue', label: '已逾期', color: 'border-t-red-500' },
      { key: 'today', label: '今天', color: 'border-t-orange-500' },
      { key: 'week', label: '本周', color: 'border-t-blue-500' },
      { key: 'later', label: '更晚', color: 'border-t-gray-400' },
      { key: 'none', label: '无截止', color: 'border-t-gray-300' },
    ];
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-2 flex-wrap">{groupByBtns}</div>
        {renderKanbanColumns(timeCols, col => filteredTasks.filter(t => {
          if (col === 'overdue') return t.dueDate && t.dueDate < getTodayStr() && t.status !== 'done' && t.status !== 'cancelled';
          if (col === 'today') return t.dueDate === getTodayStr();
          if (col === 'week') return t.dueDate! > getTodayStr() && t.dueDate! <= weekEndStr;
          if (col === 'later') return t.dueDate! > weekEndStr;
          if (col === 'none') return !t.dueDate;
          return false;
        }), true)}
      </div>
    );
  }

  if (kanbanCustomMode) {
    // 自定义列不超过 3 列时按状态分列；列数更多时每一列都显示全部任务（与原来的做法一致）
    const customColumnItems = (col: string) => (customColumns.length <= 3 ? filteredTasks.filter(t => { const statusMap: Record<string, string> = { '待处理': 'todo', '进行中': 'in_progress', '已完成': 'done' }; return statusMap[col] ? t.status === statusMap[col] : false; }) : filteredTasks);
    const rowOrder = () => customColumns.flatMap(col => customColumnItems(col).map(task => task.id));
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          {groupByBtns}
          <button className="text-xs px-3 py-1.5 rounded-lg border border-border hover:bg-muted transition-colors" onClick={() => setKanbanCustomMode(false)}>默认看板</button>
          {customColumns.map((col, idx) => <span key={col} className="text-xs px-2 py-1 bg-muted rounded-lg flex items-center gap-1">{col}<button className="hover:text-red-500" onClick={() => { const n = [...customColumns]; n.splice(idx, 1); setCustomColumns(n); }}>✕</button></span>)}
          <input type="text" placeholder="列名" value={newColName} onChange={e => setNewColName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { const n = newColName.trim(); if (n && !customColumns.includes(n)) { setCustomColumns(prev => [...prev, n]); setNewColName(''); } } }} className="text-xs border border-border rounded-lg px-2 py-1 w-20 focus:outline-none focus:ring-1 focus:ring-primary/20" />
          <button className="text-xs px-2 py-1 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90" onClick={() => { const n = newColName.trim(); if (n && !customColumns.includes(n)) { setCustomColumns(prev => [...prev, n]); setNewColName(''); } }}>+</button>
        </div>
        <div className="overflow-x-auto -mx-4 px-4 pb-2"><div className="flex gap-4 min-w-max">
          {customColumns.map(col => (
            <div key={col} className="w-[260px] sm:w-[300px] flex-shrink-0 bg-muted/30 rounded-xl border border-border pt-3">
              <div className="flex items-center gap-2 px-4 pb-2 border-b-2 mx-3 mb-3 border-t-blue-400"><span className="font-semibold text-sm">{col}</span></div>
              <div className="px-3 pb-3 space-y-2 max-h-[calc(100vh-320px)] overflow-y-auto">{customColumnItems(col).map(task => <TaskCard key={task.id} task={task} compact tags={tags} commentCounts={commentCounts} batchProps={batchProps} onOpenDetail={onOpenDetail} getName={getName} getAvatar={getAvatar} rowOrder={rowOrder} />)}{filteredTasks.length === 0 && <EmptyState title="暂无任务" compact />}</div>
            </div>
          ))}
        </div></div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        {groupByBtns}
        <button className="text-xs px-3 py-1.5 rounded-lg border border-border hover:bg-muted transition-colors" onClick={() => setKanbanCustomMode(true)}>自定义看板</button>
      </div>
      {renderKanbanColumns(BOARD_COLUMNS.map(c => ({ key: c.key, label: c.label, color: c.color })), col => filteredTasks.filter(t => t.status === col), true, true)}
    </div>
  );
}
