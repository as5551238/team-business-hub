/**
 * QuickCreateModal — 快速创建对话框
 * E3: 交互3次操作原则
 *
 * 使用方式：Ctrl+N 弹出 → 输入标题 → Tab 切换字段 → Enter 提交
 * 3步完成：创建任务→指定负责人→设定截止日期
 */
import React, { useState, useEffect, useRef } from 'react';
import { useStore } from '@/store/useStore';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import type { TaskStatus, TaskPriority, GoalType } from '@/types';
import { cn } from '@/lib/utils';
import { X, Plus, Target, FolderKanban, CheckSquare, StickyNote } from 'lucide-react';

import { NOTE_COLORS } from '@/pages/admin/constants';
import { parseNaturalCapture, describeMatched } from '@/lib/naturalLanguage';

type ItemType = 'task' | 'goal' | 'project' | 'note';

interface QuickCreateModalProps {
  open: boolean;
  onClose: () => void;
  initialType?: ItemType;
}

export function QuickCreateModal({ open, onClose, initialType = 'task' }: QuickCreateModalProps) {
  const { state, dispatch } = useStore();
  const [type, setType] = useState<ItemType>(initialType);
  const [title, setTitle] = useState('');
  const [leaderId, setLeaderId] = useState(state.currentUser?.id || '');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [noteFolder, setNoteFolder] = useState('工作');
  const titleRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(containerRef, open, { initialFocusSelector: 'input[type="text"]' });

  useEffect(() => { if (open) { setTitle(''); setType(initialType); setLeaderId(state.currentUser?.id || ''); setDueDate(''); setPriority('medium'); } }, [open, initialType]);
  useEffect(() => { if (open) { setType(initialType); } }, [initialType]);

  if (!open) return null;

  const activeMembers = state.members.filter(m => m.status === 'active');

  // 自然语言快速捕获：输入一句话自动识别日期 / @负责人 / 优先级（对标 Todoist Quick Add）
  // 只在识别到对应字段时才预填，避免覆盖用户手动选择
  const parsed = parseNaturalCapture(title, new Date(), activeMembers.map(m => m.name));
  const matchedHint = type === 'note' ? '' : describeMatched(parsed.matched);

  function handleTitleChange(v: string) {
    setTitle(v);
    if (type === 'note') return;
    const p = parseNaturalCapture(v, new Date(), activeMembers.map(m => m.name));
    if (p.dueDate) setDueDate(p.dueDate);
    if (p.leaderName) {
      const m = activeMembers.find(x => x.name === p.leaderName);
      if (m) setLeaderId(m.id);
    }
    if (p.priority) setPriority(p.priority);
  }

  function handleSubmit() {
    // 提交时使用去掉已识别标记后的标题；若清理后为空则回退原始输入
    const cleanTitle = type === 'note' ? title.trim() : (parseNaturalCapture(title, new Date(), activeMembers.map(m => m.name)).title || title.trim());
    if (!cleanTitle) return;
    const now = new Date().toISOString();
    const submitTitle = cleanTitle;
    if (type === 'task') {
      dispatch({ type: 'ADD_TASK', payload: { title: submitTitle, description: '', projectId: null, goalId: null, parentId: null, status: 'todo' as TaskStatus, priority, leaderId, supporterIds: [], tags: [], category: '', startDate: dueDate || null, dueDate: dueDate || null, reminderDate: null, completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none', summary: '', appType: 'personal' as const, discussionThreadId: null, teamId: '__default__', blockedBy: [], sprintId: null } });
    } else if (type === 'goal') {
      dispatch({ type: 'ADD_GOAL', payload: { title: submitTitle, description: '', type: 'okr' as GoalType, status: 'todo' as TaskStatus, priority, parentId: null, level: 0, category: '', startDate: dueDate || '', endDate: dueDate || '', leaderId, supporterIds: [], tags: [], keyResults: [], selectedKRIds: [], attachments: [], trackingRecords: [], repeatCycle: 'none', summary: '', appType: 'personal' as const, discussionThreadId: null, teamId: '__default__' } });
    } else if (type === 'note') {
      // P2-10 全局快速捕获：2秒内从任意页面存入笔记
      dispatch({ type: 'ADD_NOTE', payload: { title: submitTitle, content: '', folder: noteFolder, color: NOTE_COLORS[0], isPinned: false, category: '', tags: [], linkedItemId: null, linkedItemType: null, createdBy: state.currentUser?.id || '', updatedBy: state.currentUser?.id || '' } });
    } else {
      dispatch({ type: 'ADD_PROJECT', payload: { title: submitTitle, description: '', goalId: null, parentId: null, status: 'todo' as TaskStatus, priority, leaderId, supporterIds: [], tags: [], category: '', startDate: dueDate || '', endDate: dueDate || '', attachments: [], trackingRecords: [], repeatCycle: 'none', taskCount: 0, appType: 'personal' as const, discussionThreadId: null, summary: '', teamId: '__default__' } });
    }
    onClose();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
    if (e.key === 'Escape') {
      onClose();
    }
    // Tab through fields naturally
  }

  const typeIcon = type === 'task' ? <CheckSquare size={14} /> : type === 'goal' ? <Target size={14} /> : type === 'note' ? <StickyNote size={14} /> : <FolderKanban size={14} />;
  const typeLabel = type === 'task' ? '任务' : type === 'goal' ? '目标' : type === 'note' ? '笔记' : '项目';

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center pt-[10vh] md:pt-[15vh] bg-black/30" onClick={onClose}>
      <div ref={containerRef} role="dialog" aria-modal="true" aria-label="快速创建" className="bg-card rounded-2xl shadow-2xl w-full max-w-[480px] mx-4 overflow-hidden mb-[300px] md:mb-0" onClick={e => e.stopPropagation()} onKeyDown={handleKeyDown}>
        {/* Header with type switcher */}
        <div className="flex items-center gap-1 px-4 pt-4 pb-2">
          {(['task', 'goal', 'project', 'note'] as ItemType[]).map(t => (
            <button key={t} onClick={() => setType(t)} className={cn('flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors', type === t ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted')}>
              {t === 'task' ? <CheckSquare size={12} /> : t === 'goal' ? <Target size={12} /> : t === 'note' ? <StickyNote size={12} /> : <FolderKanban size={12} />}
              {t === 'task' ? '任务' : t === 'goal' ? '目标' : t === 'note' ? '笔记' : '项目'}
            </button>
          ))}
          <button onClick={onClose} className="ml-auto p-1 hover:bg-muted rounded-lg" aria-label="关闭"><X size={16} /></button>
        </div>

        {/* Title input — auto-focused */}
        <div className="px-4 pb-2">
          <input ref={titleRef} type="text" className="w-full text-lg font-medium border-none outline-none placeholder:text-muted-foreground/50" placeholder={`${typeLabel}标题... 支持"明天 / 周五 / @姓名 / !紧急"`} value={title} onChange={e => handleTitleChange(e.target.value)} onFocus={e => { setTimeout(() => e.target.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100); }} />
        </div>

        {/* 已识别提示：让用户看到哪三个字段被自动填了 */}
        {matchedHint && (
          <div className="px-4 pb-1 -mt-1" aria-live="polite">
            <span className="inline-flex items-center gap-1 text-[11px] text-primary bg-primary/10 rounded-full px-2 py-0.5">已识别：{matchedHint}</span>
          </div>
        )}

        {/* Quick fields — Tab navigable */}
        <div className="px-4 pb-3 flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-1.5">
            <label className="text-[10px] text-muted-foreground">负责人</label>
            <select className="text-xs border border-input rounded-lg px-2 py-1 bg-card" value={leaderId} onChange={e => setLeaderId(e.target.value)} disabled={type === 'note'}>
              {activeMembers.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <label className="text-[10px] text-muted-foreground">优先级</label>
            <select className="text-xs border border-input rounded-lg px-2 py-1 bg-card" value={priority} onChange={e => setPriority(e.target.value as TaskPriority)} disabled={type === 'note'}>
              <option value="urgent">紧急(S)</option>
              <option value="high">高(A)</option>
              <option value="medium">中(B)</option>
              <option value="low">低(C)</option>
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <label className="text-[10px] text-muted-foreground">{type === 'task' ? '截止日期' : type === 'note' ? '文件夹' : '结束日期'}</label>
            {type === 'note' ? (
              <select className="text-xs border border-input rounded-lg px-2 py-1 bg-card" value={noteFolder} onChange={e => setNoteFolder(e.target.value)}>
                {['工作', '个人', '学习', '其他'].map(f => <option key={f} value={f}>{f}</option>)}
              </select>
            ) : (
              <input type="date" className="text-xs border border-input rounded-lg px-2 py-1" value={dueDate} onChange={e => setDueDate(e.target.value)} />
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-border bg-muted/30 flex items-center justify-between">
          <span className="text-[10px] text-muted-foreground">Ctrl+N 任务 | Ctrl+Shift+N 目标 | Ctrl+Shift+P 项目 | Enter 提交 | Esc 关闭</span>
          <button onClick={handleSubmit} disabled={!title.trim()} className="flex items-center gap-1 px-4 py-1.5 bg-primary text-primary-foreground rounded-lg text-xs font-medium hover:bg-primary/90 disabled:opacity-50">
            <Plus size={12} />创建{typeLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
