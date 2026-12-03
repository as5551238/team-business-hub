/**
 * MobileAssistant — 移动端「助手」Tab
 *
 * 对标 Slack "AI delivers action, not just answers"。
 * 顶部行动条提供 4 个确定性动作（无需 LLM、即时可靠）：
 *   建任务 / 记笔记 / 目标进度 / 总结昨日
 * 下方承载现有 AI 对话（ConversationalDashboard），其写操作已加入人工确认门。
 */
import { lazy, Suspense, Component, useState, useMemo, type ReactNode } from 'react';
import { useStore } from '@/store/useStore';
import { activeGoals, activeTasks } from '@/store/shared';
import { buildGoalProgress, buildYesterdaySummary } from '@/lib/mobileBriefing';
import { QuickCreateModal } from '@/components/QuickCreateModal';
import { RefreshCw, CheckSquare, StickyNote, Target, History, X } from 'lucide-react';
import type { Task } from '@/types';

const ConversationalDashboard = lazy(() => import('@/components/ConversationalDashboard').then(m => ({ default: m.ConversationalDashboard })));

class AssistantBoundary extends Component<{ children: ReactNode }, { hasError: boolean; message: string }> {
  state = { hasError: false, message: '' };
  static getDerivedStateFromError(e: Error) { return { hasError: true, message: e.message }; }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center h-full min-h-[60vh] gap-3 text-muted-foreground p-6 text-center">
          <div className="text-3xl">⚠️</div>
          <p className="text-sm">助手暂时不可用</p>
          <p className="text-xs opacity-70 break-all max-w-xs">{this.state.message}</p>
          <button onClick={() => this.setState({ hasError: false, message: '' })} className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-border rounded-lg hover:bg-muted">
            <RefreshCw size={14} /> 重试
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function MobileAssistant({ onOpenDetail }: { onOpenDetail?: (id: string, type: 'goal' | 'project' | 'task') => void }) {
  const { state } = useStore();
  const [quickOpen, setQuickOpen] = useState<null | 'task' | 'note'>(null);
  const [card, setCard] = useState<null | 'goals' | 'yesterday'>(null);

  const goals = useMemo(() => buildGoalProgress(activeGoals(state.goals), state.currentUser?.id), [state.goals, state.currentUser?.id]);
  const yesterday = useMemo(() => buildYesterdaySummary(activeTasks(state.tasks) as Task[], state.currentUser?.id), [state.tasks, state.currentUser?.id]);

  const actions = [
    { key: 'task' as const, label: '建任务', icon: <CheckSquare size={18} />, run: () => setQuickOpen('task') },
    { key: 'note' as const, label: '记笔记', icon: <StickyNote size={18} />, run: () => setQuickOpen('note') },
    { key: 'goals' as const, label: '目标进度', icon: <Target size={18} />, run: () => setCard(c => c === 'goals' ? null : 'goals') },
    { key: 'yesterday' as const, label: '总结昨日', icon: <History size={18} />, run: () => setCard(c => c === 'yesterday' ? null : 'yesterday') },
  ];

  return (
    <div className="flex flex-col h-full -mt-3 -mx-4">
      {/* 行动条 */}
      <div className="grid grid-cols-4 gap-2 px-4 pt-3 pb-2 border-b border-border bg-background sticky top-0 z-10" role="toolbar" aria-label="助手行动">
        {actions.map(a => (
          <button key={a.key} onClick={a.run} className={`flex flex-col items-center gap-1 py-2 rounded-xl text-[11px] font-medium transition-colors ${card === a.key ? 'bg-primary/10 text-primary' : 'bg-card border border-border active:bg-muted'}`}>
            {a.icon}{a.label}
          </button>
        ))}
      </div>

      {/* 行动结果卡 */}
      {card === 'goals' && (
        <div className="mx-4 mt-3 p-3 rounded-xl bg-card border border-border" role="region" aria-label="目标进度">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-semibold">我的目标进度（最需关注在前）</p>
            <button onClick={() => setCard(null)} className="p-1 rounded hover:bg-muted" aria-label="关闭"><X size={14} /></button>
          </div>
          {goals.length === 0 ? <p className="text-xs text-muted-foreground">暂无进行中的目标</p> : goals.map(g => (
            <button key={g.id} onClick={() => onOpenDetail?.(g.id, 'goal')} className="w-full text-left py-1.5" role="button">
              <div className="flex items-center justify-between text-xs"><span className="truncate">{g.title}</span><span className="text-primary font-medium ml-2">{g.progress}%</span></div>
              <div className="h-1.5 bg-muted rounded-full mt-1 overflow-hidden"><div className="h-full bg-primary rounded-full" style={{ width: `${g.progress}%` }} /></div>
            </button>
          ))}
        </div>
      )}
      {card === 'yesterday' && (
        <div className="mx-4 mt-3 p-3 rounded-xl bg-card border border-border text-xs" role="region" aria-label="昨日总结">
          <div className="flex items-center justify-between mb-1">
            <p className="font-semibold">昨日总结</p>
            <button onClick={() => setCard(null)} className="p-1 rounded hover:bg-muted" aria-label="关闭"><X size={14} /></button>
          </div>
          <p className="text-muted-foreground">{yesterday.text}</p>
          {yesterday.completed.length > 0 && <ul className="mt-2 space-y-1">{yesterday.completed.slice(0, 5).map(t => <li key={t.id} className="flex items-center gap-1.5"><CheckSquare size={12} className="text-emerald-600" /><span className="truncate">{t.title}</span></li>)}</ul>}
        </div>
      )}

      {/* AI 对话（写操作需人工确认） */}
      <div className="flex-1 min-h-0">
        <AssistantBoundary>
          <Suspense fallback={<div className="flex items-center justify-center h-[50vh] text-sm text-muted-foreground">助手加载中…</div>}>
            <ConversationalDashboard />
          </Suspense>
        </AssistantBoundary>
      </div>

      <QuickCreateModal open={quickOpen !== null} onClose={() => setQuickOpen(null)} initialType={quickOpen ?? 'task'} />
    </div>
  );
}
