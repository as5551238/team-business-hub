/**
 * MobileToday — 移动端「今日」首屏（个人指挥台）
 *
 * 对标：Todoist "Today"（只显示此刻相关）+ Linear "Inbox"（只呈现需要我处理的）。
 * 结构：Hero（今日 x/y + AI 一句话建议）→ 逾期 → 今日到期 → 进行中 → 需要关注（@我 / 阻塞）
 * 每个任务行可直接勾选完成；点击行打开详情。
 */
import { useMemo, useState, type ReactNode } from 'react';
import { useStore } from '@/store/useStore';
import { activeTasks, activeGoals } from '@/store/shared';
import { generateMorningBriefingLocal } from '@/lib/ai/aiMorningBriefing';
import { CheckCircle2, Circle, AlertTriangle, Clock, PlayCircle, AtSign, Lock, ChevronRight, Target } from 'lucide-react';
import type { Task } from '@/types';

interface Props {
  onOpenDetail: (id: string, type: 'goal' | 'project' | 'task') => void;
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

type DetailType = 'goal' | 'project' | 'task';
type Tone = 'red' | 'blue' | 'gray';
interface Row { id: string; title: string; goalId: string | null; sub?: string; tone: Tone }

export function MobileToday({ onOpenDetail }: Props) {
  const { state, dispatch } = useStore();
  // 刚勾选的任务先本地标记为完成，避免从列表瞬间消失造成跳动
  const [justDone, setJustDone] = useState<Set<string>>(() => new Set());
  const userId = state.currentUser?.id;
  const today = todayISO();

  const tasks = activeTasks(state.tasks) as Task[];
  const goals = activeGoals(state.goals);
  const goalById = useMemo(() => new Map(goals.map(g => [g.id, g])), [goals]);

  const isMine = (t: Task) => t.leaderId === userId || (t.supporterIds ?? []).includes(userId ?? '');
  const isOpen = (t: Task) => t.status !== 'done' && t.status !== 'cancelled';

  const overdue = useMemo(() => tasks.filter(t => isMine(t) && isOpen(t) && !!t.dueDate && t.dueDate < today), [tasks, userId, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const dueToday = useMemo(() => tasks.filter(t => isMine(t) && isOpen(t) && t.dueDate === today), [tasks, userId, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const inProgress = useMemo(() => tasks.filter(t => isMine(t) && t.status === 'in_progress' && t.dueDate !== today && !(!!t.dueDate && t.dueDate < today)), [tasks, userId, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const blocked = useMemo(() => tasks.filter(t => isMine(t) && t.status === 'blocked'), [tasks, userId]); // eslint-disable-line react-hooks/exhaustive-deps
  const unreadMentions = useMemo(() => (state.comments || []).filter(c => !!userId && (c.mentionedMemberIds ?? []).includes(userId) && !c.isRead), [state.comments, userId]);

  const doneToday = useMemo(() => tasks.filter(t => t.leaderId === userId && t.status === 'done' && ((t.completedAt || t.updatedAt || '').slice(0, 10) === today)).length, [tasks, userId, today]);
  const visibleJustDone = [...overdue, ...dueToday].filter(t => justDone.has(t.id)).length;
  const doneCount = doneToday + visibleJustDone;
  const remaining = overdue.filter(t => !justDone.has(t.id)).length + dueToday.filter(t => !justDone.has(t.id)).length;
  const totalCount = doneCount + remaining;
  const pct = totalCount === 0 ? 100 : Math.round((doneCount / totalCount) * 100);

  // AI 晨间简报（本地生成，无需 LLM）：复用已有生成器，只取风险信号
  const briefing = useMemo(() => generateMorningBriefingLocal(state), [state]);
  const myRisks = briefing.riskAlerts.filter(r => {
    const t = tasks.find(x => x.id === r.itemId);
    return t ? isMine(t) : true;
  });

  const suggestion = useMemo(() => {
    const parts: string[] = [];
    if (overdue.length) parts.push(`有 ${overdue.length} 项逾期任务需优先处理`);
    if (myRisks.length) parts.push(`检测到 ${myRisks.length} 个风险信号`);
    if (!parts.length && dueToday.length) parts.push(`今天有 ${dueToday.length} 项到期，按节奏推进`);
    if (!parts.length) parts.push('今日无紧急事项，适合推进中长期目标');
    return parts.join('；') + '。';
  }, [overdue.length, myRisks.length, dueToday.length]);

  function complete(id: string) {
    setJustDone(prev => { const n = new Set(prev); n.add(id); return n; });
    dispatch({ type: 'UPDATE_TASK', payload: { id, updates: { status: 'done' } } });
  }

  const hour = new Date().getHours();
  const greeting = hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好';
  const firstName = (state.currentUser?.name || '').slice(0, 3);

  const toRows = (list: Task[], sub: (t: Task) => string, tone: Tone): Row[] =>
    list.map(t => ({ id: t.id, title: t.title, goalId: t.goalId ?? null, sub: sub(t), tone }));

  const sections: { key: string; title: string; icon: ReactNode; rows: Row[]; empty?: string }[] = [
    { key: 'overdue', title: `逾期 (${overdue.length})`, icon: <AlertTriangle size={15} className="text-red-600" />, rows: toRows(overdue, t => `逾期 ${t.dueDate?.slice(5) ?? ''}`, 'red'), empty: '没有逾期，保持得很好' },
    { key: 'due', title: `今日到期 (${dueToday.length})`, icon: <Clock size={15} className="text-blue-600" />, rows: toRows(dueToday, () => '今天', 'blue'), empty: '今天没有到期任务' },
    { key: 'prog', title: `进行中 (${inProgress.length})`, icon: <PlayCircle size={15} className="text-emerald-600" />, rows: toRows(inProgress, t => (t.dueDate ? `截止 ${t.dueDate.slice(5)}` : ''), 'gray'), empty: '暂无进行中任务' },
  ];

  const goalChip = (goalId: string | null) => {
    if (!goalId) return null;
    const g = goalById.get(goalId);
    if (!g) return null;
    return (
      <span
        className="inline-flex items-center gap-1 text-[10px] text-indigo-600 bg-indigo-50 dark:bg-indigo-900/30 dark:text-indigo-300 rounded-full px-1.5 py-0.5 mt-1"
        onClick={e => { e.stopPropagation(); onOpenDetail(g.id, 'goal'); }}
        role="button"
        tabIndex={0}
        onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); onOpenDetail(g.id, 'goal'); } }}
      >
        <Target size={10} /> {g.title.slice(0, 12)} {Math.round(g.progress || 0)}%
      </span>
    );
  };

  const attentionCount = unreadMentions.length + blocked.length;
  const everythingDone = remaining === 0 && inProgress.length === 0 && attentionCount === 0;

  return (
    <div className="space-y-4">
      {/* Hero */}
      <section className="rounded-2xl bg-gradient-to-br from-primary to-blue-500 text-white p-4 shadow-lg" aria-label="今日概览">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-xs opacity-80">{greeting}{firstName ? `，${firstName}` : ''}</p>
            <p className="text-2xl font-bold mt-1 leading-none">今日 {doneCount}/{totalCount} 完成</p>
          </div>
          {pct === 100 && <CheckCircle2 size={28} className="opacity-90" aria-label="今日已全部完成" />}
        </div>
        <div className="h-1.5 bg-white/25 rounded-full mt-3 overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-white rounded-full transition-all" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-xs mt-3 leading-relaxed opacity-95">💡 {suggestion}</p>
      </section>

      {/* Task stream */}
      {sections.map(sec => (
        <section key={sec.key} aria-label={sec.title}>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold mb-2">{sec.icon}{sec.title}</h3>
          {sec.rows.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2">{sec.empty}</p>
          ) : (
            <div className="space-y-2">
              {sec.rows.map(r => {
                const done = justDone.has(r.id);
                return (
                  <div key={r.id} className={`flex items-start gap-3 p-3 rounded-xl border bg-card transition-all ${done ? 'opacity-50' : 'border-border active:bg-muted'} ${!done && r.tone === 'red' ? 'border-red-200 dark:border-red-900/40' : ''}`}>
                    <button onClick={() => complete(r.id)} disabled={done} aria-label={done ? '已完成' : `完成 ${r.title}`} className="mt-0.5 shrink-0 text-muted-foreground hover:text-primary disabled:text-emerald-600">
                      {done ? <CheckCircle2 size={22} className="text-emerald-600" /> : <Circle size={22} />}
                    </button>
                    <div
                      className="flex-1 min-w-0 cursor-pointer"
                      onClick={() => { if (!done) onOpenDetail(r.id, 'task'); }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={e => { if (e.key === 'Enter' && !done) onOpenDetail(r.id, 'task'); }}
                    >
                      <p className={`text-sm leading-snug ${done ? 'line-through' : ''}`}>{r.title}</p>
                      {r.sub && <p className={`text-[11px] mt-0.5 ${r.tone === 'red' ? 'text-red-500' : 'text-muted-foreground'}`}>{r.sub}</p>}
                      {goalChip(r.goalId)}
                    </div>
                    <ChevronRight size={16} className="text-muted-foreground/50 shrink-0 mt-1" />
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ))}

      {/* 需要关注：@我 / 阻塞 */}
      {attentionCount > 0 && (
        <section aria-label="需要关注">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold mb-2"><AtSign size={15} className="text-purple-600" />需要关注 ({attentionCount})</h3>
          <div className="space-y-2">
            {unreadMentions.slice(0, 5).map(c => {
              const type: DetailType = c.itemType === 'goal' || c.itemType === 'project' ? c.itemType : 'task';
              return (
                <div key={c.id} className="flex items-start gap-3 p-3 rounded-xl border border-purple-200 dark:border-purple-900/40 bg-card cursor-pointer" role="button" tabIndex={0} onClick={() => onOpenDetail(c.itemId, type)} onKeyDown={e => { if (e.key === 'Enter') onOpenDetail(c.itemId, type); }}>
                  <AtSign size={18} className="text-purple-600 mt-0.5 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm line-clamp-2">{c.content?.slice(0, 80)}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">{c.memberName} · @了我</p>
                  </div>
                </div>
              );
            })}
            {blocked.slice(0, 5).map(t => (
              <div key={t.id} className="flex items-start gap-3 p-3 rounded-xl border border-amber-200 dark:border-amber-900/40 bg-card cursor-pointer" role="button" tabIndex={0} onClick={() => onOpenDetail(t.id, 'task')} onKeyDown={e => { if (e.key === 'Enter') onOpenDetail(t.id, 'task'); }}>
                <Lock size={18} className="text-amber-600 mt-0.5 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm line-clamp-2">{t.title}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">被 {t.blockedBy?.length ?? 0} 个任务阻塞</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {everythingDone && (
        <p className="text-center text-sm text-muted-foreground py-8">今天的事情都处理完了 🎉</p>
      )}
    </div>
  );
}
