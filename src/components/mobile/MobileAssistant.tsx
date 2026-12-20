/**
 * MobileAssistant — 移动端「助手」Tab
 *
 * 对标 Slack "AI delivers action, not just answers"。
 * 顶部行动条提供 4 个确定性动作（无需 LLM、即时可靠）：
 *   建任务 / 记笔记 / 目标进度 / 总结昨日
 * 下方承载现有 AI 对话（ConversationalDashboard），其写操作已加入人工确认门。
 *
 * 阶段 3 增强：
 * - 目标进度卡增加「本周目标推进」（复用 aiWeeklyReport 本地生成）
 * - 记笔记提供「质量模板」快选：现场过程审核记录 / 供应商会议纪要 / 8D 问题报告
 *   （复用 PRESET_NOTE_TEMPLATES，两步生成结构化质量文档）
 *
 * 手机宽度下减负（2026-12-19）：顶部的行动条占了一行多，把它和对话区的标题、快捷提问一起
 * 收进输入框左边的「更多」菜单；页面上只留对话，输入框和发送一眼可见。
 * 目标进度、昨日总结改成浮在对话上方的卡片；右侧的面板改成需要时再切过去（见 ConversationalDashboard）。
 */
import { Suspense, Component, useState, useMemo, useCallback, type ReactNode } from 'react';
import { useStore } from '@/store/useStore';
import { useViewingMember } from '@/store/hooks';
import { activeGoals, activeTasks } from '@/store/shared';
import { isFeatureOn, todayISO } from '@/lib/assistant/core';
import { itemsInScope } from '@/lib/assistant/scope';
import { buildGoalProgress, buildYesterdaySummary } from '@/lib/mobileBriefing';
import { generateWeeklyReportLocal } from '@/lib/ai/aiWeeklyReport';
import { PRESET_NOTE_TEMPLATES, type NoteTemplate } from '@/lib/noteTemplates';
import { NOTE_COLORS } from '@/pages/admin/constants';
import { QuickCreateModal } from '@/components/QuickCreateModal';
import { CheckSquare, StickyNote, Target, History, X, FileText, Plus, ChevronUp } from 'lucide-react';
import { useIsPhoneWidth } from '@/lib/mobileTasksView';
import { cn } from '@/lib/utils';
import type { Task } from '@/types';
import { lazyLoad } from '@/lib/lazyLoad';
import { LoadErrorNotice } from '@/components/LoadErrorNotice';

const ConversationalDashboard = lazyLoad(() => import('@/components/ConversationalDashboard').then(m => ({ default: m.ConversationalDashboard })));

class AssistantBoundary extends Component<{ children: ReactNode }, { hasError: boolean; error: Error | null }> {
  state = { hasError: false, error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { hasError: true, error }; }
  render() {
    if (this.state.hasError) {
      return <LoadErrorNotice name="助手" error={this.state.error} className="h-full min-h-[60vh]" onRetry={() => this.setState({ hasError: false, error: null })} />;
    }
    return this.props.children;
  }
}

interface Props {
  onOpenDetail?: (id: string, type: 'goal' | 'project' | 'task') => void;
  onNavigate?: (page: string) => void;
}

const STATUS_LABEL: Record<string, string> = { 'on-track': '正常', 'at-risk': '有风险', behind: '滞后' };

export function MobileAssistant({ onOpenDetail, onNavigate }: Props) {
  const { state, dispatch } = useStore();
  const { viewingMemberId } = useViewingMember();
  const [quickOpen, setQuickOpen] = useState<null | 'task' | 'note'>(null);
  const [noteSheet, setNoteSheet] = useState(false);
  const [card, setCard] = useState<null | 'goals' | 'yesterday'>(null);

  const goals = useMemo(() => buildGoalProgress(activeGoals(state.goals), state.currentUser?.id), [state.goals, state.currentUser?.id]);
  const yesterday = useMemo(() => buildYesterdaySummary(activeTasks(state.tasks) as Task[], state.currentUser?.id), [state.tasks, state.currentUser?.id]);
  // 本周目标推进：复用周报引擎的本地生成（无需 LLM）。
  // 个人聚焦：只使用个人界面的人（员工和经理）只统计自己的目标
  const weekGoalProgress = useMemo(() => {
    try {
      const goals = isFeatureOn('focus') ? itemsInScope(state.goals, state.currentUser, viewingMemberId) : state.goals;
      return generateWeeklyReportLocal({ ...state, goals }).goalProgress.slice(0, 6);
    } catch { return []; }
  }, [state, viewingMemberId]);

  // 三个预置质量模板（category 分别为 审核/会议/质量，按 ID 取更稳妥）
  const qualityTemplates = useMemo(() => {
    const ids = ['tpl-audit', 'tpl-supplier-meeting', 'tpl-8d'];
    return ids.map(id => PRESET_NOTE_TEMPLATES.find(t => t.id === id)).filter((t): t is NoteTemplate => !!t);
  }, []);

  const createFromTemplate = useCallback((tpl: NoteTemplate) => {
    dispatch({
      type: 'ADD_NOTE',
      payload: {
        title: `${tpl.title} · ${todayISO().slice(5, 10).replace('-', '')}`,
        content: tpl.contentHtml,
        folder: tpl.folder || '工作',
        color: NOTE_COLORS[0],
        isPinned: false,
        category: tpl.category,
        tags: ['模板', tpl.id],
        linkedItemId: null,
        linkedItemType: null,
        createdBy: state.currentUser?.id || '',
        updatedBy: state.currentUser?.id || '',
      },
    });
    setNoteSheet(false);
    onNavigate?.('knowledge');
  }, [dispatch, state.currentUser?.id, onNavigate]);

  // 手机宽度：行动条收进输入框旁的「更多」菜单，卡片浮在对话上方
  const phone = useIsPhoneWidth();

  const actions = [
    { key: 'task' as const, label: '建任务', icon: <CheckSquare size={18} />, run: () => setQuickOpen('task') },
    { key: 'note' as const, label: '记笔记', icon: <StickyNote size={18} />, run: () => setNoteSheet(true) },
    { key: 'goals' as const, label: '目标进度', icon: <Target size={18} />, run: () => setCard(c => c === 'goals' ? null : 'goals') },
    { key: 'yesterday' as const, label: '总结昨日', icon: <History size={18} />, run: () => setCard(c => c === 'yesterday' ? null : 'yesterday') },
  ];

  /** 「更多」菜单里的四个行动：点一下先关菜单，再打开对应的内容 */
  const toolMenu = (close: () => void) => (
    <>
      {actions.map(a => (
        <button
          key={a.key}
          type="button"
          role="menuitem"
          data-testid={`assistant-tool-${a.key}`}
          className="w-full flex items-center gap-3 min-h-[48px] px-3 py-2 rounded-lg text-sm text-left hover:bg-muted active:bg-muted transition-colors"
          onClick={() => { close(); a.run(); }}
        >
          <span className="text-primary">{a.icon}</span>{a.label}
        </button>
      ))}
    </>
  );

  const cardClass = cn('mx-4 mt-3 p-3 rounded-xl bg-card border border-border', phone && 'absolute left-4 right-4 top-0 z-20 mt-2 max-h-[70vh] overflow-y-auto shadow-lg');

  return (
    <div className={cn('flex flex-col h-full -mt-3 -mx-4', phone && 'relative')}>
      {/* 行动条（电脑宽度；手机上在输入框旁的「更多」菜单里） */}
      {!phone && <div className="grid grid-cols-4 gap-2 px-4 pt-3 pb-2 border-b border-border bg-background sticky top-0 z-10" role="toolbar" aria-label="助手行动">
        {actions.map(a => (
          <button key={a.key} onClick={a.run} className={`flex flex-col items-center gap-1 py-2 rounded-xl text-[11px] font-medium transition-colors ${card === a.key ? 'bg-primary/10 text-primary' : 'bg-card border border-border active:bg-muted'}`}>
            {a.icon}{a.label}
          </button>
        ))}
      </div>}

      {/* 目标进度 + 本周推进（手机上是浮在对话上方的卡片，输入框仍然看得见） */}
      {card === 'goals' && (
        <div className={cardClass} role="region" aria-label="目标进度">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-semibold">我的目标进度（最需关注在前）</p>
            <button onClick={() => setCard(null)} className="p-1 rounded hover:bg-muted" aria-label="关闭"><X size={14} /></button>
          </div>
          {goals.length === 0 ? <p className="text-xs text-muted-foreground">暂无进行中的目标</p> : goals.map(g => (
            <button key={g.id} onClick={() => onOpenDetail?.(g.id, 'goal')} className={cn('w-full text-left py-1.5', phone && 'min-h-[44px]')} role="button">
              <div className="flex items-center justify-between text-xs"><span className="truncate">{g.title}</span><span className="text-primary font-medium ml-2">{g.progress}%</span></div>
              <div className="h-1.5 bg-muted rounded-full mt-1 overflow-hidden"><div className="h-full bg-primary rounded-full" style={{ width: `${g.progress}%` }} /></div>
            </button>
          ))}
          {weekGoalProgress.length > 0 && (
            <>
              <p className="text-[10px] font-semibold text-muted-foreground mt-3 mb-1 flex items-center gap-1"><ChevronUp size={12} />本周目标推进</p>
              {weekGoalProgress.map(g => (
                <div key={g.id} className="flex items-center justify-between text-[11px] py-1">
                  <span className="truncate flex-1">{g.title}</span>
                  <span className={`ml-2 font-medium ${g.delta > 0 ? 'text-emerald-600' : g.delta < 0 ? 'text-red-500' : 'text-muted-foreground'}`}>{g.delta > 0 ? '+' : ''}{g.delta}%</span>
                  <span className="ml-2 text-muted-foreground">{STATUS_LABEL[g.status] ?? g.status}</span>
                </div>
              ))}
            </>
          )}
        </div>
      )}
      {card === 'yesterday' && (
        <div className={cardClass} role="region" aria-label="昨日总结">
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
            {phone ? <ConversationalDashboard phone tools={toolMenu} /> : <ConversationalDashboard />}
          </Suspense>
        </AssistantBoundary>
      </div>

      <QuickCreateModal open={quickOpen !== null} onClose={() => setQuickOpen(null)} initialType={quickOpen ?? 'task'} />

      {/* 记笔记：空白 + 质量模板快选 */}
      {noteSheet && (
        <div className="fixed inset-0 z-[90] bg-black/40 flex items-end justify-center" onClick={() => setNoteSheet(false)} role="dialog" aria-modal="true" aria-label="记笔记">
          <div className="bg-card w-full max-w-lg rounded-t-2xl p-4 pb-[max(env(safe-area-inset-bottom,0px),1rem)] shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-semibold">记笔记</p>
              <button onClick={() => setNoteSheet(false)} className="p-1 rounded hover:bg-muted" aria-label="关闭"><X size={16} /></button>
            </div>
            <button
              onClick={() => { setNoteSheet(false); setQuickOpen('note'); }}
              className="w-full flex items-center gap-3 p-3 rounded-xl border border-border text-left text-sm active:bg-muted"
            >
              <Plus size={18} className="text-primary" />空白笔记
            </button>
            <p className="text-[10px] font-semibold text-muted-foreground mt-3 mb-1.5 px-1">质量模板（两步生成结构化文档）</p>
            <div className="space-y-2">
              {qualityTemplates.map(tpl => (
                <button key={tpl.id} onClick={() => createFromTemplate(tpl)} className="w-full flex items-start gap-3 p-3 rounded-xl border border-border text-left active:bg-muted">
                  <FileText size={18} className="text-emerald-600 mt-0.5 shrink-0" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium">{tpl.title}</span>
                    <span className="block text-[11px] text-muted-foreground">{tpl.description}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
