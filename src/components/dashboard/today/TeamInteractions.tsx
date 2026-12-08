/**
 * 团队互动（只挂在优化布局的「团队」标签里）
 *
 * - 互助：列出还在等人认领的求助。「我来帮」认领一条；「发起求助」新建一条。
 * - 本周的认可：最近 7 天团队里送出的认可。「送出认可」给一位成员送上认可（类型 + 一句话说明）。
 * 求助和认可怎么存、怎么识别，都在 src/lib/interactions.ts；这里只负责展示，
 * 以及调用 store 里已有的 action（ADD_TASK 新增任务、UPDATE_TASK 更新任务、ADD_NOTIFICATION 新增通知）。
 */
import { useMemo, useState, type FormEvent } from 'react';
import { Award, HandHelping, Heart, LifeBuoy, Send } from 'lucide-react';
import type { Goal, Project, Task } from '@/types';
import { useStore } from '@/store/useStore';
import { useNavLayout } from '@/lib/navLayout';
import {
  HELP_CONTENT_MAX, HELP_DUE_DAYS, RECOGNITION_TYPES, RECOGNITION_WINDOW_DAYS,
  buildRecognitionNotifications, claimHelpRequest, createHelpRequestPayload, dayKey, helpContent, openHelpRequests, recentRecognitions,
  type RecognitionContext, type RecognitionType,
} from '@/lib/interactions';

interface TeamInteractionsProps {
  /** 打开某条求助对应的任务详情 */
  onOpenDetail?: (id: string, type: 'goal' | 'project' | 'task') => void;
}

const BTN = 'inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-border hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed transition-colors';
const BTN_PRIMARY = 'inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap';
const INPUT = 'flex-1 min-w-0 w-full text-sm px-3 py-2 rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-primary/30';
const SELECT = 'text-xs px-2 py-2 rounded-lg border border-input bg-background text-foreground max-w-full focus:outline-none focus:ring-2 focus:ring-primary/30';
const EMPTY = 'text-xs text-muted-foreground m-0';

const contextKey = (item: RecognitionContext) => `${item.type}:${item.id}`;

function showDay(value: string): string {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? new Date(time).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) : '';
}

/** 可以被认可「关于」的目标和项目：没有删除、没有取消的 */
function contextOptions(goals: Goal[], projects: Project[]): RecognitionContext[] {
  const usable = (item: Goal | Project) => !!item && !item.deletedAt && item.status !== 'cancelled' && typeof item.title === 'string' && item.title.trim() !== '';
  return [
    ...projects.filter(usable).map((item): RecognitionContext => ({ type: 'project', id: item.id, title: item.title })),
    ...goals.filter(usable).map((item): RecognitionContext => ({ type: 'goal', id: item.id, title: item.title })),
  ];
}

export default function TeamInteractions({ onOpenDetail }: TeamInteractionsProps) {
  const { state, dispatch } = useStore();
  // 双保险：「团队」标签本身只在优化布局出现，这里再按布局确认一次
  const [layout] = useNavLayout();
  const [helpText, setHelpText] = useState('');
  const [helpNotice, setHelpNotice] = useState<string | null>(null);
  const [recipientId, setRecipientId] = useState('');
  const [recType, setRecType] = useState<RecognitionType>(RECOGNITION_TYPES[0]);
  const [recNote, setRecNote] = useState('');
  const [recContextKey, setRecContextKey] = useState('');
  const [recNotice, setRecNotice] = useState<string | null>(null);

  const me = state.currentUser;
  const today = dayKey();

  const open = useMemo(() => openHelpRequests(state.tasks), [state.tasks]);
  const recent = useMemo(() => recentRecognitions(state.notifications, new Date()), [state.notifications]);
  const recipients = useMemo(() => state.members.filter(m => m && m.status !== 'inactive' && m.id !== me?.id), [state.members, me?.id]);
  const contexts = useMemo(() => contextOptions(state.goals, state.projects), [state.goals, state.projects]);
  const knownNotificationIds = useMemo(() => new Set(state.notifications.map(n => n.id)), [state.notifications]);

  if (layout !== 'optimized') return null;

  const nameOf = (memberId: string | undefined) => state.members.find(m => m.id === memberId)?.name?.trim() || '团队成员';
  const avatarOf = (memberId: string | undefined) => state.members.find(m => m.id === memberId)?.avatar || nameOf(memberId).charAt(0);

  function submitHelp(event: FormEvent) {
    event.preventDefault();
    const content = helpText.trim();
    if (!content || !me) return;
    dispatch({ type: 'ADD_TASK', payload: createHelpRequestPayload({ content, requesterId: me.id, today, teamId: state.currentTeamId || '__default__' }) });
    setHelpNotice(`已发起求助，${HELP_DUE_DAYS} 天内等人认领。有人认领后，会出现在这条求助的参与人里。`);
    setHelpText('');
  }

  function claim(task: Task) {
    if (!me) return;
    dispatch({ type: 'UPDATE_TASK', payload: claimHelpRequest(task, me.id) });
    setHelpNotice(`已认领「${helpContent(task)}」，你已加入这条求助的参与人。`);
  }

  function sendRecognition(event: FormEvent) {
    event.preventDefault();
    const recipient = state.members.find(m => m.id === recipientId);
    if (!me || !recipient || recipient.id === me.id) return;
    const context = contexts.find(item => contextKey(item) === recContextKey) ?? null;
    const payloads = buildRecognitionNotifications({
      recipientId: recipient.id, recipientName: recipient.name,
      senderId: me.id, senderName: me.name,
      type: recType, note: recNote, context, today, createdAt: new Date().toISOString(),
    });
    // 第一条发给对方，第二条留在自己的通知里
    for (const payload of payloads) dispatch({ type: 'ADD_NOTIFICATION', payload });
    const repeated = payloads.length > 0 && payloads.some(payload => knownNotificationIds.has(payload.id));
    setRecNotice(repeated ? `今天已经把这份认可送给 ${recipient.name} 了，没有重复发送。` : `已把认可送给 ${recipient.name}，对方会在通知里看到。`);
    if (!repeated) {
      setRecNote('');
      setRecContextKey('');
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4" data-testid="team-interactions">
      {/* ── 互助 ── */}
      <div data-testid="team-help">
        <h3 className="text-sm font-semibold m-0 mb-2 flex items-center gap-1.5">
          <HandHelping size={14} className="text-primary" />
          互助
          <span className="text-xs font-normal text-muted-foreground">卡住的事说出来，看看谁能搭把手</span>
          <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">{open.length} 个待认领</span>
        </h3>
        <form onSubmit={submitHelp} className="flex items-center gap-2">
          <input
            type="text"
            className={INPUT}
            value={helpText}
            maxLength={HELP_CONTENT_MAX}
            onChange={e => setHelpText(e.target.value)}
            placeholder={`需要谁帮个忙？比如：帮我核对一下报价单`}
            aria-label="求助内容"
            data-testid="help-input"
          />
          <button type="submit" className={BTN_PRIMARY} disabled={!helpText.trim()} data-testid="help-submit">
            发起求助
          </button>
        </form>
        <p role="status" className="text-xs text-muted-foreground m-0 mt-2 min-h-[1rem]" data-testid="help-notice">{helpNotice}</p>
        {open.length === 0 ? (
          <p className={`${EMPTY} mt-2`}>现在没有等待认领的求助。</p>
        ) : (
          <ul className="space-y-1.5 m-0 p-0 mt-2 list-none" aria-label="待认领的求助">
            {open.map(task => {
              const mine = task.leaderId === me?.id;
              const expired = !!task.dueDate && task.dueDate.slice(0, 10) < today;
              return (
                <li key={task.id} className="flex items-start gap-2.5 p-2.5 rounded-lg border border-border" data-testid="help-item">
                  <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center text-[11px] font-bold shrink-0" aria-hidden="true">{avatarOf(task.leaderId)}</div>
                  <div className="flex-1 min-w-0">
                    {onOpenDetail ? (
                      <button type="button" onClick={() => onOpenDetail(task.id, 'task')} className="text-sm text-left w-full break-words hover:text-primary hover:underline">
                        {helpContent(task)}
                      </button>
                    ) : (
                      <p className="text-sm m-0 break-words">{helpContent(task)}</p>
                    )}
                    <p className="text-[11px] text-muted-foreground m-0">
                      {nameOf(task.leaderId)} 发起 · {task.dueDate ? `${task.dueDate.slice(0, 10)} 截止` : '未设截止日期'}
                      {expired && <span className="text-red-600">（已过截止日期，仍可认领）</span>}
                    </p>
                  </div>
                  {mine
                    ? <span className="text-[10px] text-muted-foreground shrink-0 mt-1.5">我发起的</span>
                    : me && (
                      <button type="button" className={BTN} onClick={() => claim(task)} data-testid="help-claim">
                        <LifeBuoy size={14} />
                        我来帮
                      </button>
                    )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* ── 本周的认可 ── */}
      <div data-testid="team-recognition">
        <h3 className="text-sm font-semibold m-0 mb-2 flex items-center gap-1.5">
          <Award size={14} className="text-pink-600" />
          本周的认可
          <span className="text-xs font-normal text-muted-foreground">最近 {RECOGNITION_WINDOW_DAYS} 天</span>
          <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">{recent.length}</span>
        </h3>
        {me && recipients.length === 0 ? (
          <p className={EMPTY}>团队里还没有其他成员，等人加入后再送出认可。</p>
        ) : me && (
          <form onSubmit={sendRecognition} className="space-y-2" data-testid="recognition-form">
            <div className="flex flex-wrap items-center gap-2">
              <select className={SELECT} value={recipientId} onChange={e => setRecipientId(e.target.value)} aria-label="认可的成员" data-testid="recognition-recipient">
                <option value="">选择成员</option>
                {recipients.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <div role="group" aria-label="认可类型" className="flex flex-wrap items-center gap-1">
                {RECOGNITION_TYPES.map(type => (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={recType === type}
                    onClick={() => setRecType(type)}
                    className={`text-xs px-2.5 py-1.5 rounded-lg border transition-colors ${recType === type ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}
                    data-testid={`recognition-type-${type}`}
                  >
                    {type}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="text"
              className={INPUT}
              value={recNote}
              maxLength={60}
              onChange={e => setRecNote(e.target.value)}
              placeholder="一句话说明（可以不填），比如：帮我及时改好了报告"
              aria-label="一句话说明"
              data-testid="recognition-note"
            />
            <div className="flex flex-wrap items-center gap-2">
              <select className={SELECT} value={recContextKey} onChange={e => setRecContextKey(e.target.value)} aria-label="关于哪个项目或目标" data-testid="recognition-context">
                <option value="">关于（可选）</option>
                {contexts.map(item => <option key={contextKey(item)} value={contextKey(item)}>{`${item.type === 'project' ? '项目' : '目标'} · ${item.title}`}</option>)}
              </select>
              <button type="submit" className={BTN_PRIMARY} disabled={!recipientId} data-testid="recognition-submit">
                <Send size={14} />
                送出认可
              </button>
            </div>
          </form>
        )}
        <p role="status" className="text-xs text-muted-foreground m-0 mt-2 min-h-[1rem]" data-testid="recognition-notice">{recNotice}</p>
        {recent.length === 0 ? (
          <p className={`${EMPTY} mt-2`}>最近还没有认可。注意到谁帮了忙，可以当场说一声。</p>
        ) : (
          <ul className="space-y-1.5 m-0 p-0 mt-2 list-none" aria-label="最近的认可">
            {recent.map(n => (
              <li key={n.id} className="flex items-start gap-2 text-xs" data-testid="team-recognition-item">
                <Heart size={14} className="text-pink-500 shrink-0 mt-0.5" />
                <span className="flex-1 min-w-0 break-words">{n.message}</span>
                <span className="text-muted-foreground shrink-0">{showDay(n.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
