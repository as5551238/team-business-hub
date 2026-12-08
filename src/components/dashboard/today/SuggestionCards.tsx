/**
 * 伙伴建议（今日看板的一块，放在「今日焦点」下方；只随今日看板出现在优化布局下）
 *
 * 建议由 src/lib/suggestions.ts 按固定规则从现有数据推导，不调用大模型，
 * 界面上注明「按规则生成的建议，做不做由你决定」。每条建议写明文字、依据、档位，并带一个操作按钮。
 * - 加入今日焦点（低风险 · 可撤销）：只改本机的补充清单，今日看板合并显示，可以撤销。
 * - 生成周报初稿（先做后报 · 可撤销）：文字只在弹层里显示，可以复制，不保存到云端。
 * - 转派任务（需你确认 · 影响他人）：先弹出确认框，写明影响哪两个人、转哪条任务；
 *   只有点「确认转派」才用现有的更新任务 action 修改负责人，点「再想想」不做任何修改。
 *
 * 伙伴做过的每件事都记进本机的「伙伴做过什么」清单（见文末的 PartnerLogPanel）。
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Check, Copy, History, Sparkles, Undo2, X } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { usePermissions } from '@/store/hooks';
import { useNavLayout } from '@/lib/navLayout';
import { PartnerPanel } from '@/components/partner/Panel';
import {
  PARTNER_LOG_SHOW, SUGGESTION_NOTE, TIER_LABELS,
  addFocusExtra, appendPartnerLog, buildSuggestions, buildWeeklyDraft, recentPartnerLog, removeFocusExtra, reassignTaskAction,
  type FocusSuggestion, type ReassignSuggestion, type Suggestion, type SuggestionTier,
} from '@/lib/suggestions';

const BTN = 'inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-border hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed transition-colors';
const BTN_PRIMARY = 'inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap';
const BADGE = 'text-[10px] px-1.5 py-0.5 rounded whitespace-nowrap border';

const TIER_CLASS: Record<SuggestionTier, string> = {
  low: 'bg-green-50 text-green-700 border-green-200 dark:bg-green-900/20 dark:text-green-300',
  report: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/20 dark:text-blue-300',
  confirm: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:text-amber-300',
};

interface SuggestionCardsProps {
  userId: string;
  /** 本地日期 YYYY-MM-DD */
  today: string;
  /** 本机补充清单里已有的任务 id：这些任务已经在今日焦点里，不再建议 */
  extraFocusIds: readonly string[];
  /** 补充清单变化后通知今日看板重新合并显示 */
  onExtraFocusChange: (next: string[]) => void;
  onOpenDetail?: (id: string, type: 'goal' | 'project' | 'task') => void;
}

/** 弹层：盖住整个窗口，右上角关闭，按 Esc 也可以关闭 */
function Modal({ title, onClose, testId, children }: { title: string; onClose: () => void; testId: string; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={e => { if (e.key === 'Escape') onClose(); }}
        className="relative bg-card rounded-xl shadow-xl border w-full max-w-lg max-h-[85vh] overflow-y-auto animate-slide-up"
        data-testid={testId}
      >
        <div className="px-5 py-4 border-b flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">{title}</h3>
          <button type="button" aria-label="关闭" onClick={onClose} className="p-1 rounded hover:bg-muted transition-colors shrink-0">
            <X size={16} />
          </button>
        </div>
        <div className="px-5 py-4 space-y-3">{children}</div>
      </div>
    </div>
  );
}

export default function SuggestionCards({ userId, today, extraFocusIds, onExtraFocusChange, onOpenDetail }: SuggestionCardsProps) {
  const { state, dispatch } = useStore();
  const { can } = usePermissions();
  const [layout] = useNavLayout();
  /** 点过「暂不」的建议：本次不再显示（只记在组件状态里） */
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [draftOpen, setDraftOpen] = useState(false);
  /** 本次是否已经为周报初稿记过一笔「伙伴做过什么」，避免反复打开时重复记录 */
  const [draftLogged, setDraftLogged] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'ok' | 'fail'>('idle');
  /** 等待确认的转派建议；为 null 时没有确认框 */
  const [pending, setPending] = useState<ReassignSuggestion | null>(null);
  const [notice, setNotice] = useState<{ text: string; undoTaskId?: string } | null>(null);

  const data = useMemo(
    () => ({ tasks: state.tasks, goals: state.goals, projects: state.projects, members: state.members, extraFocusIds }),
    [state.tasks, state.goals, state.projects, state.members, extraFocusIds],
  );
  const suggestions = useMemo(() => buildSuggestions(data, userId, today), [data, userId, today]);
  const draft = useMemo(() => buildWeeklyDraft(data, userId, today), [data, userId, today]);
  const visible = suggestions.filter(suggestion => !dismissed.has(suggestion.id));
  const canEditTasks = can('tasks_edit');

  // 双保险：今日看板只在优化布局下挂载，这里再确认一次，现有布局下绝不会渲染
  if (layout !== 'optimized') return null;

  const taskTitleOf = (taskId: string) => state.tasks.find(task => task.id === taskId)?.title?.trim() || '这条任务';

  function dismiss(suggestion: Suggestion) {
    setDismissed(prev => new Set(prev).add(suggestion.id));
  }

  function addToFocus(suggestion: FocusSuggestion) {
    const title = taskTitleOf(suggestion.taskId);
    onExtraFocusChange(addFocusExtra(userId, suggestion.taskId));
    appendPartnerLog(userId, { kind: 'focus-add', text: `把「${title}」加入了今日焦点（只影响你自己，可撤销）` });
    dismiss(suggestion);
    setNotice({ text: `已把「${title}」加入今日焦点。`, undoTaskId: suggestion.taskId });
  }

  function undoFocus(taskId: string) {
    const title = taskTitleOf(taskId);
    onExtraFocusChange(removeFocusExtra(userId, taskId));
    appendPartnerLog(userId, { kind: 'focus-undo', text: `撤销了「${title}」的今日焦点` });
    setNotice({ text: `已把「${title}」从今日焦点里移出去。` });
  }

  /** 打开周报初稿。初稿只在弹层里显示，关掉就没有了，所以每次打开都按当前数据重新拼 */
  function openDraft() {
    setDraftOpen(true);
    setCopyState('idle');
    if (draft.emptyReason || draftLogged) return;
    setDraftLogged(true);
    appendPartnerLog(userId, { kind: 'weekly-draft', text: '生成了「本周周报」初稿（先做后报，可撤销；没有保存）' });
  }

  async function copyDraft() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(draft.text);
      setCopyState('ok');
    } catch {
      setCopyState('fail');
    }
  }

  /** 只有这里会修改别人的任务：必须先在确认框里点「确认转派」 */
  function confirmReassign() {
    if (!pending || !canEditTasks) return;
    dispatch({ type: 'UPDATE_TASK', payload: reassignTaskAction(pending.taskId, pending.toId) });
    appendPartnerLog(userId, { kind: 'reassign', text: `经你确认，把「${pending.taskTitle}」从 ${pending.fromName} 转给了 ${pending.toName}` });
    setNotice({ text: `已把「${pending.taskTitle}」从 ${pending.fromName} 转给 ${pending.toName}。如需改回，请在这条任务的详情里修改负责人。` });
    setPending(null);
  }

  const runAction = (suggestion: Suggestion) => {
    setNotice(null);
    if (suggestion.kind === 'focus') addToFocus(suggestion);
    else if (suggestion.kind === 'weekly') openDraft();
    else setPending(suggestion);
  };

  return (
    <div data-testid="today-suggestions">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <h3 className="text-sm font-semibold m-0 flex items-center gap-1.5"><Sparkles size={14} className="text-amber-500" />伙伴建议</h3>
        <span className="text-xs font-normal text-muted-foreground">{SUGGESTION_NOTE}</span>
      </div>

      {visible.length === 0 ? (
        <p className="text-xs text-muted-foreground m-0" data-testid="suggestion-empty">
          {suggestions.length === 0 ? '今天暂时没有新的建议。' : '今天的建议都处理完了。'}
        </p>
      ) : (
        <ul className="space-y-2 m-0 p-0 list-none">
          {visible.map(suggestion => {
            const disabled = suggestion.kind === 'reassign' && !canEditTasks;
            // 「加入今日焦点」建议里的任务名称可以点开查看
            const focusTaskId = suggestion.kind === 'focus' ? suggestion.taskId : '';
            const quoted = focusTaskId ? `「${taskTitleOf(focusTaskId)}」` : '';
            const rest = quoted && suggestion.text.startsWith(quoted) ? suggestion.text.slice(quoted.length) : suggestion.text;
            return (
              <li key={suggestion.id} className="p-2.5 rounded-lg border border-border" data-testid="suggestion-card" data-kind={suggestion.kind}>
                <div className="flex flex-wrap items-center gap-1.5 mb-1">
                  <span className={`${BADGE} ${TIER_CLASS[suggestion.tier]}`}>{TIER_LABELS[suggestion.tier]}</span>
                  <span className="text-[11px] text-muted-foreground">
                    {suggestion.kind === 'focus' ? '加入今日焦点' : suggestion.kind === 'weekly' ? '本周周报初稿' : '转派任务'}
                  </span>
                </div>
                <p className="text-sm m-0 break-words">
                  {quoted && onOpenDetail ? (
                    <button
                      type="button"
                      className="text-primary hover:underline text-left break-all"
                      onClick={() => onOpenDetail(focusTaskId, 'task')}
                      title="打开这条任务"
                      data-testid="suggestion-task-link"
                    >
                      {quoted}
                    </button>
                  ) : quoted}
                  {rest}
                </p>
                <p className="text-[11px] text-muted-foreground m-0 mt-1 break-words">依据：{suggestion.basis}</p>
                {/* 每条建议都可以点「暂不」；只作说明的建议没有操作按钮 */}
                <div className="flex flex-wrap gap-2 mt-2">
                  {suggestion.actionLabel && (
                    <button
                      type="button"
                      className={suggestion.tier === 'confirm' ? BTN : BTN_PRIMARY}
                      disabled={disabled}
                      title={disabled ? '你没有编辑任务的权限，不能转派' : undefined}
                      onClick={() => runAction(suggestion)}
                      data-testid="suggestion-action"
                    >
                      {suggestion.actionLabel}
                    </button>
                  )}
                  <button type="button" className={BTN} onClick={() => dismiss(suggestion)} data-testid="suggestion-dismiss">
                    暂不
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {notice && (
        <p role="status" className="text-xs text-green-700 dark:text-green-400 m-0 mt-2 flex flex-wrap items-center gap-2" data-testid="suggestion-notice">
          <Check size={14} className="shrink-0" />
          <span className="flex-1 min-w-0 break-words">{notice.text}</span>
          {notice.undoTaskId && (
            <button type="button" className={BTN} onClick={() => undoFocus(notice.undoTaskId ?? '')} data-testid="suggestion-undo">
              <Undo2 size={14} />
              撤销
            </button>
          )}
        </p>
      )}

      {draftOpen && (
        <Modal title="本周周报初稿" onClose={() => setDraftOpen(false)} testId="weekly-dialog">
          <p className="text-xs text-muted-foreground m-0">
            {draft.emptyReason
              ? '本周没有可以写进周报的内容。'
              : `按本周已完成的任务和进行中的目标拼出，共 ${draft.completedCount} 件任务、${draft.goalCount} 个目标。没有保存，请复制后自行修改。`}
          </p>
          {draft.emptyReason ? (
            <p className="text-sm m-0" data-testid="weekly-empty">{draft.emptyReason}</p>
          ) : (
            <pre className="text-sm m-0 whitespace-pre-wrap break-words rounded-lg border border-border bg-background/50 p-3 font-[inherit]" data-testid="weekly-text">{draft.text}</pre>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {!draft.emptyReason && (
              <button type="button" className={BTN_PRIMARY} onClick={copyDraft} data-testid="weekly-copy">
                <Copy size={14} />
                复制
              </button>
            )}
            <button type="button" className={BTN} onClick={() => setDraftOpen(false)} data-testid="weekly-close">
              <X size={14} />
              不用了
            </button>
            <span role="status" className="text-xs text-muted-foreground" data-testid="weekly-copy-state">
              {copyState === 'ok' ? '已复制' : copyState === 'fail' ? '复制没有成功，请选中文字手动复制' : ''}
            </span>
          </div>
        </Modal>
      )}

      {pending && (
        <Modal title="确认转派" onClose={() => setPending(null)} testId="reassign-dialog">
          <p className="text-sm m-0">这一步会影响两个人：</p>
          <ul className="text-sm m-0 p-0 list-none space-y-1">
            <li className="rounded-lg border border-border p-2">
              <span className="font-medium">{pending.fromName}</span>
              <span className="text-muted-foreground"> · 名下未完成任务 {pending.fromCount} 项，转出后 {Math.max(0, pending.fromCount - 1)} 项</span>
            </li>
            <li className="rounded-lg border border-border p-2">
              <span className="font-medium">{pending.toName}</span>
              <span className="text-muted-foreground"> · 名下未完成任务 {pending.toCount} 项，接手后 {pending.toCount + 1} 项</span>
            </li>
          </ul>
          <p className="text-sm m-0 break-words">转派的任务：「<span className="font-medium">{pending.taskTitle}</span>」</p>
          <p className="text-xs text-muted-foreground m-0">
            点「确认转派」才会修改这条任务的负责人，{pending.toName} 会收到一条任务分配通知。点「再想想」不会做任何修改。
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="button" className={BTN_PRIMARY} disabled={!canEditTasks} onClick={confirmReassign} data-testid="reassign-confirm">
              确认转派
            </button>
            <button type="button" className={BTN} onClick={() => setPending(null)} data-testid="reassign-cancel">
              再想想
            </button>
            {!canEditTasks && <span className="text-xs text-muted-foreground">你没有编辑任务的权限，不能转派。</span>}
          </div>
        </Modal>
      )}
    </div>
  );
}

/** 「伙伴做过什么」：本机清单里最近的几条。放在伙伴页的「个人伙伴」页签 */
export function PartnerLogPanel() {
  const { state } = useStore();
  const [layout] = useNavLayout();
  const uid = state.currentUser?.id;
  // 清单存在 localStorage 里，它的变化不会触发重新渲染：切回本页面时更新一个版本号，触发重新读取
  const [, bump] = useState(0);
  useEffect(() => {
    const refresh = () => bump(value => value + 1);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  // 每次渲染都重新读取（只有几十条，开销很小），这样伙伴刚做过的事马上能看到
  const entries = uid ? recentPartnerLog(uid, PARTNER_LOG_SHOW) : [];

  // 伙伴页本身只在优化布局渲染，这里再确认一次
  if (layout !== 'optimized') return null;

  return (
    <PartnerPanel title="伙伴做过什么" hint={`最近 ${PARTNER_LOG_SHOW} 条，只保存在你的设备上`} testId="partner-log">
      {entries.length === 0 ? (
        <p className="text-xs text-muted-foreground m-0" data-testid="partner-log-empty">
          伙伴还没有动手。在「工作台 › 我的今日」里接受了伙伴的建议，这里会记下伙伴做过什么。
        </p>
      ) : (
        <ul className="m-0 p-0 list-none divide-y divide-border/50">
          {entries.map(entry => (
            <li key={entry.id} className="flex items-start gap-2 py-1.5 text-sm" data-testid="partner-log-item">
              <History size={14} className="text-muted-foreground shrink-0 mt-0.5" />
              <span className="flex-1 min-w-0 break-words">{entry.text}</span>
              <span className="text-xs text-muted-foreground shrink-0">{showLogTime(entry.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </PartnerPanel>
  );
}

/** 清单里的时间：有时刻的显示到分钟，没有时刻的留空 */
function showLogTime(value: string): string {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return '';
  return new Date(time).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
