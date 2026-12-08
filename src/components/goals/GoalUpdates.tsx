/**
 * 目标进展更新（仅优化布局）
 *
 * 由 pages/Goals.tsx 挂在目标行下方；现有布局下 Goals.tsx 不渲染它。
 * - 「进展更新」就是这条目标上的评论（itemType = 'goal'），用现有的 ADD_COMMENT 提交：
 *   会同步给全组，也会出现在目标详情的讨论框和目标行上的评论数角标里
 * - admin / manager / leader 可以在别人最新一条进展旁点「回应一句」，一键发布一句固定的话；
 *   自己发的进展旁边不显示这个按钮
 */
import { useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ChevronDown, MessageSquare, Send, Sparkles } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { cn } from '@/lib/utils';
import type { Comment, Goal } from '@/types';

/** 可以回应成员进展的角色 */
const RESPONDER_ROLES: readonly string[] = ['admin', 'manager', 'leader'];
/** 点「回应一句」时发布的内容 */
export const QUICK_REPLY = '收到，有需要协调的随时说。';
/** AI 助手在讨论区的身份标记（与 DetailComments 相同）：不是成员，不需要回应 */
const AI_MEMBER_ID = '__ai_assistant__';
/** 默认只显示最近几条，更早的点开再看 */
const VISIBLE_COUNT = 3;

const INPUT = 'flex-1 min-w-0 border border-border rounded-lg px-3 py-1.5 text-xs bg-card focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary';
const BTN_PRIMARY = 'inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-primary text-primary-foreground font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const BTN_REPLY = 'shrink-0 text-xs px-2 py-1 rounded-lg border border-primary text-primary hover:bg-primary/5 transition-colors';

function timeOf(c: Comment): number {
  const t = Date.parse(c.createdAt);
  return Number.isNaN(t) ? 0 : t;
}

/** 某条目标下的全部进展，按时间从早到晚 */
function updatesOf(comments: Comment[], goalId: string): Comment[] {
  return comments
    .filter(c => c.itemType === 'goal' && c.itemId === goalId)
    .sort((a, b) => timeOf(a) - timeOf(b) || a.createdAt.localeCompare(b.createdAt));
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function GoalUpdates({ goalId, className }: { goalId: string; className?: string }) {
  const { state, dispatch } = useStore();
  const me = state.currentUser;
  const [draft, setDraft] = useState('');
  const [showAll, setShowAll] = useState(false);

  const updates = useMemo(() => updatesOf(state.comments, goalId), [state.comments, goalId]);
  const canRespond = !!me && RESPONDER_ROLES.includes(me.role);
  // 最新一条由成员发布的进展：「回应一句」只显示在它旁边
  const latestByPerson = [...updates].reverse().find(c => c.memberId !== AI_MEMBER_ID);
  const canReply = canRespond && !!latestByPerson && latestByPerson.memberId !== me.id;
  const visible = showAll ? updates : updates.slice(-VISIBLE_COUNT);
  const hiddenCount = updates.length - visible.length;

  const publish = (content: string) => {
    const text = content.trim();
    if (!me || !text) return;
    dispatch({
      type: 'ADD_COMMENT',
      payload: {
        itemId: goalId, itemType: 'goal', memberId: me.id, memberName: me.name || '未知',
        content: text, mentionedMemberIds: [], isRead: false, followUpRequired: false, followUpStatus: 'none',
      },
    });
  };

  const submitDraft = () => {
    publish(draft);
    setDraft('');
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitDraft();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // 回车发布。中文输入法里用来确认候选词的回车不算，否则字还没选好就发出去了
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!e.nativeEvent.isComposing) submitDraft();
    }
  };

  return (
    <section
      aria-label="进展更新"
      data-testid="goal-updates"
      className={cn('rounded-xl border border-dashed border-border bg-muted/20 px-3 py-2.5 md:px-4 md:py-3 space-y-2', className)}
    >
      <h3 className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
        <MessageSquare size={13} className="text-primary" />
        <span>进展更新</span>
        {updates.length > 0 && <span className="font-normal">· {updates.length} 条</span>}
      </h3>

      {updates.length === 0 ? (
        <p className="text-xs text-muted-foreground">还没有进展。写一句今天推进了什么，或者卡在哪里。</p>
      ) : (
        <ul className="space-y-1.5">
          {visible.map(c => {
            const isAi = c.memberId === AI_MEMBER_ID;
            const mine = !!me && c.memberId === me.id;
            return (
              <li key={c.id} className="flex items-start gap-2 text-xs">
                <span
                  className={cn(
                    'w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-medium shrink-0',
                    isAi ? 'bg-blue-100 text-blue-700' : mine ? 'bg-primary text-primary-foreground' : 'bg-primary/10 text-primary',
                  )}
                >
                  {isAi ? <Sparkles size={11} /> : (c.memberName || '?').charAt(0)}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-medium">{c.memberName || '未知'}</span>
                    <span className="text-[10px] text-muted-foreground">{formatTime(c.createdAt)}</span>
                  </div>
                  <p className="text-foreground/90 break-words whitespace-pre-wrap">{c.content}</p>
                </div>
                {canReply && c.id === latestByPerson.id && (
                  <button type="button" onClick={() => publish(QUICK_REPLY)} className={BTN_REPLY}>
                    回应一句
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {updates.length > VISIBLE_COUNT && (
        <button
          type="button"
          onClick={() => setShowAll(value => !value)}
          aria-expanded={showAll}
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          <ChevronDown size={12} className={cn('transition-transform', showAll && 'rotate-180')} />
          {showAll ? '收起' : `查看更早的 ${hiddenCount} 条`}
        </button>
      )}

      {me ? (
        <form onSubmit={onSubmit} className="flex items-center gap-2">
          <input
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="写一句进展或困难"
            aria-label="写一句进展或困难"
            className={INPUT}
          />
          <button type="submit" disabled={!draft.trim()} className={BTN_PRIMARY}>
            <Send size={12} /> 发布
          </button>
        </form>
      ) : (
        <p className="text-xs text-muted-foreground">登录后可以发布进展。</p>
      )}
    </section>
  );
}

/**
 * 清单 / 四象限视图：目标行由列表组件自己渲染，行里放不下，
 * 所以改在视图下方选一个目标，再看或发布它的进展。
 */
export function GoalUpdatesPicker({ goals, commentCounts }: { goals: Goal[]; commentCounts: Map<string, number> }) {
  const [pickedId, setPickedId] = useState('');
  // 选中的目标被筛掉或删除后，回到「未选择」
  const current = goals.some(g => g.id === pickedId) ? pickedId : '';

  return (
    <section className="bg-card border border-border rounded-xl p-4 md:p-5 space-y-3" aria-label="进展更新">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <h2 className="text-sm font-semibold flex items-center gap-2 shrink-0">
          <MessageSquare size={16} className="text-primary" />进展更新
        </h2>
        <select
          value={current}
          onChange={e => setPickedId(e.target.value)}
          aria-label="选择要查看进展的目标"
          className={cn(INPUT, 'sm:ml-auto sm:max-w-xs')}
        >
          <option value="">选择一个目标</option>
          {goals.map(g => {
            const count = commentCounts.get(g.id) || 0;
            return <option key={g.id} value={g.id}>{g.title}{count > 0 ? `（${count} 条进展）` : ''}</option>;
          })}
        </select>
      </div>
      {current ? (
        <GoalUpdates goalId={current} />
      ) : (
        <p className="text-xs text-muted-foreground">选择一个目标，查看或发布它的进展。</p>
      )}
    </section>
  );
}
