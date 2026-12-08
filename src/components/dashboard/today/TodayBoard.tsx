/**
 * 今日看板（只挂在优化布局的「我的今日」最上方）
 *
 * 六块：今日焦点 / 需要我回应 / 伙伴建议 / 与我相关 / 收进任何东西 / 收到的认可，底部一条是习惯打卡。
 * 该挑哪几条、收进来的东西归到哪里、哪些事需要我回应，都由 src/lib/todayBoard.ts 计算；
 * 认可的识别在 src/lib/interactions.ts。这里只负责展示，以及调用 store 里已有的 action
 * （ADD_TASK 新增任务、UPDATE_TASK 更新任务）。
 * - 今日焦点可以由用户通过「伙伴建议」里的「加入今日焦点」补充，补充的清单只存在本机（见 src/lib/suggestions.ts），可以撤销。
 * - 伙伴建议（SuggestionCards）、与我相关（RelatedStream）、习惯打卡（HabitStrip）是三个独立的组件，都只在这里挂载。
 */
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { AtSign, Award, Heart, Inbox, LifeBuoy, MessageSquareReply, Target, Undo2 } from 'lucide-react';
import type { Member, Task, TaskPriority } from '@/types';
import { useStore } from '@/store/useStore';
import { useViewingMember } from '@/store/hooks';
import { useNavLayout } from '@/lib/navLayout';
import { TabErrorBoundary } from '@/components/TabErrorBoundary';
import { claimHelpRequest, dayKey, receivedRecognitions } from '@/lib/interactions';
import { loadFocusExtra, removeFocusExtra } from '@/lib/suggestions';
import {
  CAPTURE_SOURCES, FOCUS_LIMIT, OVERLOAD_HINT,
  buildCapturePayload, captureSource, completeTaskAction, deriveInbox, focusCandidates, homeNames, isPendingHome, mergeFocusExtra, recentCaptures,
  type CaptureSource, type FocusDue, type InboxEntry,
} from '@/lib/todayBoard';
import SuggestionCards from './SuggestionCards';
import RelatedStream from './RelatedStream';
import HabitStrip from './HabitStrip';

interface TodayBoardProps {
  onPageChange: (page: string) => void;
  /** 打开某个事项的详情。「回应」用它直接打开被 @ 的那条事项；没有传入时只跳到事项所在的页面 */
  onOpenDetail?: (id: string, type: 'goal' | 'project' | 'task') => void;
}

const CARD = 'bg-card border border-border rounded-xl p-4';
const BTN = 'inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-border hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed transition-colors';
const BTN_PRIMARY = 'inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap';
const INPUT = 'w-full text-sm px-3 py-2 rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-primary/30';
const SELECT = 'text-xs px-2 py-1.5 rounded-lg border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30';
const BADGE = 'text-[10px] px-1.5 py-0.5 rounded whitespace-nowrap';

const DUE_BADGE: Record<FocusDue, { text: string; className: string } | null> = {
  overdue: { text: '已逾期', className: 'bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-300' },
  today: { text: '今天到期', className: 'bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300' },
  later: null,
};

const PRIORITY_BADGE: Record<TaskPriority, { text: string; className: string }> = {
  urgent: { text: '紧急', className: 'bg-red-100 text-red-700 border border-red-200' },
  high: { text: '高', className: 'bg-orange-100 text-orange-700 border border-orange-200' },
  medium: { text: '中', className: 'bg-blue-100 text-blue-700 border border-blue-200' },
  low: { text: '低', className: 'bg-gray-100 text-gray-600 border border-gray-200' },
};

const TYPE_LABEL: Record<InboxEntry['itemType'], string> = { goal: '目标', project: '项目', task: '任务', knowledge: '知识' };

/** 「回应」打不开详情时，跳到这个事项所在的页面 */
const PAGE_OF: Record<InboxEntry['itemType'], string> = { goal: 'goals', project: 'projects', task: 'tasks', knowledge: 'knowledge' };

/** 列表里最多显示几条 */
const LIST_LIMIT = 5;

function BlockTitle({ icon, title, count, hint }: { icon: ReactNode; title: string; count?: number; hint?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2 mb-2">
      <h3 className="text-sm font-semibold m-0 flex items-center gap-1.5">{icon}{title}</h3>
      {count !== undefined && <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">{count}</span>}
      {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
    </div>
  );
}

function showDay(value: string): string {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? new Date(time).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) : '';
}

export default function TodayBoard(props: TodayBoardProps) {
  const { state } = useStore();
  const { viewingMemberId } = useViewingMember();
  // 双保险：工作台只在优化布局下挂载今日看板，这里再按布局确认一次，现有布局下绝不会渲染
  const [layout] = useNavLayout();
  const me = state.currentUser;

  // 今日看板都是个人的内容：没有登录用户时不显示；管理员切到「查看某位成员」时也不显示
  // （否则会把管理员自己的收件与认可混在对方的界面里，与「我的隐私」卡的做法一致）
  if (layout !== 'optimized' || !me) return null;
  if (viewingMemberId && viewingMemberId !== me.id) return null;

  // 以用户 id 作为 key：换了登录用户时整块重建，焦点补充清单、「暂不」过的建议这些个人状态不会带过来
  return <TodayBoardBody key={me.id} me={me} {...props} />;
}

function TodayBoardBody({ me, onPageChange, onOpenDetail }: TodayBoardProps & { me: Member }) {
  const { state, dispatch } = useStore();
  // 「加入今日焦点」补进来的任务，只存在本机的清单里
  const [extraIds, setExtraIds] = useState<string[]>(() => loadFocusExtra(me.id));
  const [captureText, setCaptureText] = useState('');
  const [source, setSource] = useState<CaptureSource>('手动');
  const [captureNotice, setCaptureNotice] = useState<string | null>(null);
  const [claimNotice, setClaimNotice] = useState<string | null>(null);

  const userId = me.id;
  // 按本地日期算「今天」，避免北京时间早上 8 点前被算成前一天
  const today = dayKey();

  const candidates = useMemo(() => focusCandidates(state.tasks, state.goals, state.projects, userId, today), [state.tasks, state.goals, state.projects, userId, today]);
  /** 今日焦点：自动挑出的前几条，加上用户补进来的 */
  const focus = useMemo(() => mergeFocusExtra(candidates, extraIds), [candidates, extraIds]);
  /** 自动挑出的候选里，还没有显示在今日焦点里的件数（用来提示还有多少件排在后面） */
  const waiting = useMemo(() => {
    const shown = new Set(focus.map(item => item.task.id));
    return candidates.filter(item => !shown.has(item.task.id)).length;
  }, [candidates, focus]);
  const captures = useMemo(() => recentCaptures(state.tasks, userId), [state.tasks, userId]);
  const inbox = useMemo(() => deriveInbox(state.comments, state.tasks, state.members, userId, new Date()), [state.comments, state.tasks, state.members, userId]);
  const recognitions = useMemo(() => receivedRecognitions(state.notifications, userId), [state.notifications, userId]);

  function completeTask(task: Task) {
    dispatch({ type: 'UPDATE_TASK', payload: completeTaskAction(task.id) });
  }

  /** 撤销「加入今日焦点」：只改本机的补充清单 */
  function undoFocus(taskId: string) {
    setExtraIds(removeFocusExtra(userId, taskId));
  }

  function submitCapture(event: FormEvent) {
    event.preventDefault();
    const text = captureText.trim();
    if (!text) return;
    const { payload, home } = buildCapturePayload(
      { text, source, userId, today, teamId: state.currentTeamId || '__default__' },
      state.goals, state.projects,
    );
    dispatch({ type: 'ADD_TASK', payload });
    setCaptureNotice(home ? `已收进 TBH，归到「${home.title}」` : '已收进 TBH，等待归位');
    setCaptureText('');
  }

  function respond(entry: InboxEntry) {
    if (onOpenDetail && entry.itemType !== 'knowledge') {
      onOpenDetail(entry.itemId, entry.itemType);
      return;
    }
    onPageChange(PAGE_OF[entry.itemType]);
  }

  function claim(entry: InboxEntry) {
    const task = entry.taskId ? state.tasks.find(t => t.id === entry.taskId) : undefined;
    if (!task) return;
    dispatch({ type: 'UPDATE_TASK', payload: claimHelpRequest(task, userId) });
    setClaimNotice(`已认领「${entry.content}」，你已加入这条求助的参与人`);
  }

  const itemTitleOf = (entry: InboxEntry) =>
    entry.itemType === 'goal' ? state.goals.find(g => g.id === entry.itemId)?.title
      : entry.itemType === 'project' ? state.projects.find(p => p.id === entry.itemId)?.title
        : state.tasks.find(t => t.id === entry.itemId)?.title;

  return (
    <section className={`${CARD} mb-4`} data-testid="today-board" aria-label="今日看板">
      <h2 className="text-sm font-semibold m-0 mb-3 flex items-center gap-2">
        <Target size={16} className="text-primary" />
        今日看板
        <span className="text-xs font-normal text-muted-foreground">先做要紧的几件事；想到什么先收进来</span>
      </h2>

      {/* 宽屏下两列：左边是我的事（焦点、建议、收进），右边是别人和我之间的事（回应、与我相关、认可）；窄屏下按这里的先后顺序排列 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* ── 今日焦点 ── */}
        <div data-testid="today-focus">
          <BlockTitle icon={<Target size={14} className="text-primary" />} title="今日焦点" count={focus.length} hint={`自动挑选最多 ${FOCUS_LIMIT} 件`} />
          {focus.length === 0 ? (
            <p className="text-xs text-muted-foreground m-0">今天没有等你处理的任务。</p>
          ) : (
            <ul className="space-y-1.5 m-0 p-0 list-none">
              {focus.map(item => {
                const due = DUE_BADGE[item.due];
                const priority = PRIORITY_BADGE[item.task.priority] ?? PRIORITY_BADGE.medium;
                return (
                  <li key={item.task.id} className="flex items-start gap-2.5 p-2.5 rounded-lg border border-border" data-testid="focus-item" data-pinned={item.pinned ? 'true' : 'false'}>
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4 shrink-0 accent-primary"
                      checked={false}
                      onChange={() => completeTask(item.task)}
                      aria-label={`完成「${item.task.title}」`}
                      data-testid="focus-complete"
                    />
                    <div className="flex-1 min-w-0">
                      {onOpenDetail ? (
                        <button type="button" onClick={() => onOpenDetail(item.task.id, 'task')} className="text-sm text-left w-full truncate hover:text-primary hover:underline" title={item.task.title}>
                          {item.task.title}
                        </button>
                      ) : (
                        <p className="text-sm m-0 truncate" title={item.task.title}>{item.task.title}</p>
                      )}
                      {item.purpose && <p className="text-[11px] text-muted-foreground m-0 truncate">{item.purpose}</p>}
                    </div>
                    <div className="flex flex-wrap justify-end gap-1 shrink-0 max-w-[45%]">
                      {due && <span className={`${BADGE} ${due.className}`}>{due.text}</span>}
                      <span className={`${BADGE} border ${priority.className}`}>{priority.text}</span>
                      {isPendingHome(item.task) && <span className={`${BADGE} bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300`}>待归位</span>}
                      {item.pinned && <span className={`${BADGE} bg-violet-50 text-violet-700 dark:bg-violet-900/20 dark:text-violet-300`}>你加进来的</span>}
                      {item.pinned && (
                        <button type="button" className={BTN} onClick={() => undoFocus(item.task.id)} data-testid="focus-extra-undo" aria-label={`把「${item.task.title}」移出今日焦点`}>
                          <Undo2 size={12} />
                          撤销
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {waiting > 0 && (
            <p role="status" className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-2 mb-0" data-testid="focus-overload">
              {OVERLOAD_HINT}（今天还有 {waiting} 件排在后面）
            </p>
          )}
        </div>

        {/* ── 需要我回应 ── */}
        <div data-testid="today-inbox">
          <BlockTitle icon={<AtSign size={14} className="text-purple-600" />} title="需要我回应" count={inbox.length} />
          {inbox.length === 0 ? (
            <p className="text-xs text-muted-foreground m-0">暂时没有需要你回应的事。</p>
          ) : (
            <ul className="space-y-1.5 m-0 p-0 list-none">
              {inbox.slice(0, LIST_LIMIT).map(entry => {
                const itemTitle = itemTitleOf(entry);
                return (
                  <li key={entry.id} className="p-2.5 rounded-lg border border-border" data-testid="inbox-item" data-kind={entry.kind}>
                    <p className="text-[11px] text-muted-foreground m-0 truncate">
                      <span className="text-foreground font-medium">{entry.fromName}</span>
                      {entry.kind === 'help' ? ' 发起求助' : ' @了你'}
                      {` · ${TYPE_LABEL[entry.itemType]}「${itemTitle || `已删除的${TYPE_LABEL[entry.itemType]}`}」`}
                    </p>
                    <p className="text-sm m-0 mt-0.5 line-clamp-2 break-words">{entry.content}</p>
                    <div className="flex flex-wrap gap-2 mt-2">
                      <button type="button" className={BTN_PRIMARY} onClick={() => respond(entry)} data-testid="inbox-respond">
                        <MessageSquareReply size={14} />
                        回应
                      </button>
                      {entry.kind === 'help' && (
                        <button type="button" className={BTN} onClick={() => claim(entry)} data-testid="inbox-claim">
                          <LifeBuoy size={14} />
                          我来帮
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {claimNotice && <p role="status" className="text-xs text-green-700 m-0 mt-2">{claimNotice}</p>}
        </div>

        {/* ── 伙伴建议：放在「今日焦点」下方 ── */}
        <TabErrorBoundary name="伙伴建议">
          <SuggestionCards
            userId={userId}
            today={today}
            extraFocusIds={extraIds}
            onExtraFocusChange={setExtraIds}
            onOpenDetail={onOpenDetail}
          />
        </TabErrorBoundary>

        {/* ── 与我相关 ── */}
        <TabErrorBoundary name="与我相关">
          <RelatedStream onOpenDetail={onOpenDetail} />
        </TabErrorBoundary>

        {/* ── 收进任何东西 ── */}
        <div data-testid="today-capture">
          <BlockTitle icon={<Inbox size={14} className="text-primary" />} title="收进任何东西" />
          <form onSubmit={submitCapture} className="space-y-2">
            <input
              type="text"
              className={INPUT}
              value={captureText}
              maxLength={60}
              onChange={e => setCaptureText(e.target.value)}
              placeholder="想到什么先写在这里，比如：给张工回个电话"
              aria-label="要收进 TBH 的内容"
              data-testid="capture-input"
            />
            <div className="flex items-center gap-2">
              <select
                className={SELECT}
                value={source}
                onChange={e => setSource(e.target.value as CaptureSource)}
                aria-label="来源"
                data-testid="capture-source"
              >
                {CAPTURE_SOURCES.map(source => <option key={source} value={source}>{source}</option>)}
              </select>
              <button type="submit" className={BTN_PRIMARY} disabled={!captureText.trim()} data-testid="capture-submit">
                收进 TBH
              </button>
            </div>
          </form>
          <p role="status" className="text-xs text-muted-foreground m-0 mt-2 min-h-[1rem]" data-testid="capture-notice">{captureNotice}</p>
          {captures.length > 0 && (
            <ul className="space-y-1 m-0 p-0 mt-1 list-none" aria-label="最近收进" data-testid="capture-recent">
              {captures.map(task => {
                const names = homeNames(task, state.goals, state.projects);
                return (
                  <li key={task.id} className="flex items-center gap-2 text-xs">
                    <span className="text-muted-foreground shrink-0">来自{captureSource(task)}</span>
                    <span className="flex-1 min-w-0 truncate" title={task.title}>{task.title}</span>
                    {names.length > 0
                      ? <span className={`${BADGE} bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-300`}>已归位：{names.join(' · ')}</span>
                      : <span className={`${BADGE} bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300`}>待归位</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* ── 收到的认可 ── */}
        <div data-testid="today-recognition">
          <BlockTitle icon={<Award size={14} className="text-pink-600" />} title="收到的认可" count={recognitions.length} />
          {recognitions.length === 0 ? (
            <p className="text-xs text-muted-foreground m-0">还没有收到认可。在「团队 › 互动」里可以先认可帮过你的伙伴。</p>
          ) : (
            <ul className="space-y-1.5 m-0 p-0 list-none">
              {recognitions.slice(0, LIST_LIMIT).map(n => (
                <li key={n.id} className="flex items-start gap-2 text-xs" data-testid="recognition-item">
                  <Heart size={14} className="text-pink-500 shrink-0 mt-0.5" />
                  <span className="flex-1 min-w-0 break-words">{n.message}</span>
                  <span className="text-muted-foreground shrink-0">{showDay(n.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* ── 习惯打卡（仅本人可见） ── */}
      <div className="mt-4 pt-4 border-t border-border">
        <TabErrorBoundary name="习惯打卡">
          <HabitStrip />
        </TabErrorBoundary>
      </div>
    </section>
  );
}
