/**
 * 「我的今日」（演示里的 myToday、whyOf、interactCards、openWhy、openTask）
 *
 * 左栏：今天的焦点、伙伴的建议；右栏：收进任何东西、与我相关、习惯与生活（仅本人可见）、需要我回应、收到的认可。
 * 挑哪几条做焦点、收进来的东西归到哪里、哪些事需要我回应，都由 lib/todayBoard.ts 和 lib/suggestions.ts 计算；
 * 这里只负责展示，以及调用 store 里已有的 action（ADD_TASK、UPDATE_TASK、ADD_COMMENT、ADD_NOTIFICATION）。
 */
import { lazy, Suspense, useMemo, useState } from 'react';
import type { Task } from '@/types';
import { useStore } from '@/store/useStore';
import { usePermissions } from '@/store/hooks';
import { uid as newId } from '@/lib/assistant/core';
import {
  RECOGNITION_TYPES, buildRecognitionNotifications, claimHelpRequest, dayKey, receivedRecognitions,
  type RecognitionContext, type RecognitionType,
} from '@/lib/interactions';
import {
  CAPTURE_SOURCES, FOCUS_LIMIT, buildCapturePayload, captureSource, completeTaskAction, deriveInbox,
  focusCandidates, homeNames, mergeFocusExtra, recentCaptures,
  type CaptureSource, type InboxEntry,
} from '@/lib/todayBoard';
import {
  TIER_LABELS, addFocusExtra, appendPartnerLog, buildSuggestions, buildWeeklyDraft, loadFocusExtra,
  reassignTaskAction, removeFocusExtra, type ReassignSuggestion, type Suggestion,
} from '@/lib/suggestions';
import { habitCheckedOn, habitStreak, toggleHabitToday } from '@/lib/personalSpace';
import { DemoMask, DemoModal, DemoToast } from './DemoUi';
import { demoNav, demoToast, type DemoPage } from './DemoShared';
import { useDemoPersonal, useDemoView, useEscapeClose } from './DemoBoardView';
import { CountdownRows, DemoBoardDrawer, HabitDots, KindTag } from './DemoBoardParts';
import { captureKind, parseRecognition } from './DemoBoardData';
import { useSe27 } from '@/hooks/useSe27';

/* 施耐德2027：工作台的三个图层。按需加载 */
const SeTodayTop = lazy(() => import('@/components/se2027/SeTodayTop').then(module => ({ default: module.SeTodayTop })));

/** 页面上打开的浮层，同一时间只有一个（与演示的 #drawer / #modal 相同） */
type Overlay =
  | { kind: 'none' }
  | { kind: 'why'; task: Task }
  | { kind: 'respond'; entry: InboxEntry }
  | { kind: 'forward'; entry: InboxEntry }
  | { kind: 'reassign'; suggestion: ReassignSuggestion }
  | { kind: 'draft' };

/** 演示里下拉框和输入框的内联样式 */
const SELECT_STYLE = { width: '100%', border: '1px solid var(--line)', borderRadius: 9, padding: '7px 9px', marginTop: 4 } as const;

const ITEM_TYPE_LABEL: Record<InboxEntry['itemType'], string> = { goal: '目标', project: '项目', task: '任务', knowledge: '知识' };

export default function DemoTodayMy({ onPageChange }: { onPageChange?: (page: string) => void }) {
  const { state, dispatch } = useStore();
  const { can } = usePermissions();
  const { me, mine, viewingOther, today } = useDemoView();
  const personal = useDemoPersonal(me?.id ?? '');
  /** 浮层里显示的内容；关闭后保留到下次打开，淡出动画期间不会出现空白框 */
  const [overlay, setOverlay] = useState<Overlay>({ kind: 'none' });
  const [overlayOpen, setOverlayOpen] = useState(false);
  const showOverlay = (next: Overlay) => { setOverlay(next); setOverlayOpen(true); };
  const closeOverlays = () => setOverlayOpen(false);
  useEscapeClose(overlayOpen, closeOverlays);

  const myId = me?.id ?? '';
  /** 「加入今日焦点」补进来的任务，只存在本机的清单里 */
  const [extraIds, setExtraIds] = useState<string[]>(() => loadFocusExtra(myId));
  const [source, setSource] = useState<CaptureSource>('手动');
  const [captureText, setCaptureText] = useState('');
  /** 已经处理过（做了或点了「暂不」）的建议，本次不再显示 */
  const [handled, setHandled] = useState<ReadonlySet<string>>(() => new Set());
  /** 已经转给别人的求助，本次不再显示 */
  const [forwarded, setForwarded] = useState<ReadonlySet<string>>(() => new Set());
  const [draftLogged, setDraftLogged] = useState(false);
  const canEditTasks = can('tasks_edit');

  // 今天的焦点：「我的今日」始终是当前登录用户的事；管理员正在查看某位成员时，看那位成员的
  const focusOwner = viewingOther ? (state.viewingMemberId ?? myId) : myId;
  const { tasks, goals, projects, members, comments, notifications } = state;
  const candidates = useMemo(() => focusCandidates(tasks, goals, projects, focusOwner, today), [tasks, goals, projects, focusOwner, today]);
  const focus = useMemo(() => mergeFocusExtra(candidates, extraIds), [candidates, extraIds]);
  const captures = useMemo(() => recentCaptures(tasks, myId), [tasks, myId]);
  const inbox = useMemo(() => deriveInbox(comments, tasks, members, myId, new Date()), [comments, tasks, members, myId]);
  const inboxShown = inbox.filter(entry => !(entry.kind === 'help' && forwarded.has(entry.id)));
  const recognitions = useMemo(() => receivedRecognitions(notifications, myId), [notifications, myId]);
  const suggestionData = useMemo(
    () => ({ tasks, goals, projects, members, extraFocusIds: extraIds }),
    [tasks, goals, projects, members, extraIds],
  );
  const suggestions = useMemo(() => buildSuggestions(suggestionData, myId, today), [suggestionData, myId, today]);
  const visibleSuggestions = suggestions.filter(suggestion => !handled.has(suggestion.id));
  const draft = useMemo(() => buildWeeklyDraft(suggestionData, myId, today), [suggestionData, myId, today]);

  const taskTitleOf = (taskId: string) => tasks.find(task => task.id === taskId)?.title?.trim() || '这条任务';

  function completeTask(task: Task) {
    dispatch({ type: 'UPDATE_TASK', payload: completeTaskAction(task.id) });
  }

  /** 撤销「加入今日焦点」：只改本机的补充清单 */
  function undoFocus(taskId: string) {
    setExtraIds(removeFocusExtra(myId, taskId));
    appendPartnerLog(myId, { kind: 'focus-undo', text: `撤销了「${taskTitleOf(taskId)}」的今日焦点` });
  }

  /** 收进任何东西：变成今天到期、由我负责的任务，能自动归位就挂到对应的目标或项目上 */
  function submitCapture() {
    if (!me) return;
    const text = captureText.trim();
    if (!text) {
      demoToast('先写点什么');
      return;
    }
    const { payload, home } = buildCapturePayload(
      { text, source, userId: me.id, today, teamId: state.currentTeamId || '__default__' },
      goals, projects,
    );
    dispatch({ type: 'ADD_TASK', payload });
    demoToast(home ? `已收进 TBH，归到「${home.title}」` : '已收进 TBH，等待归位');
    setCaptureText('');
  }

  function runSuggestion(suggestion: Suggestion) {
    if (suggestion.kind === 'focus') {
      setExtraIds(addFocusExtra(myId, suggestion.taskId));
      appendPartnerLog(myId, { kind: 'focus-add', text: `把「${taskTitleOf(suggestion.taskId)}」加入了今日焦点（只影响你自己，可撤销）` });
      setHandled(prev => new Set(prev).add(suggestion.id));
      demoToast('已加入今日焦点');
    } else if (suggestion.kind === 'weekly') {
      // 初稿只在弹层里显示，关掉就没有了；本次只为它记一次「伙伴做过什么」
      if (!draft.emptyReason && !draftLogged) {
        setDraftLogged(true);
        appendPartnerLog(myId, { kind: 'weekly-draft', text: '生成了「本周周报」初稿（先做后报，可撤销；没有保存）' });
      }
      showOverlay({ kind: 'draft' });
    } else if (canEditTasks) {
      showOverlay({ kind: 'reassign', suggestion });
    }
  }

  /** 只有这里会修改别人的任务：必须先在确认框里点「确认转派」 */
  function confirmReassign(suggestion: ReassignSuggestion) {
    dispatch({ type: 'UPDATE_TASK', payload: reassignTaskAction(suggestion.taskId, suggestion.toId) });
    // store 只会通知接手的人；这里再通知转出的人，与确认框里的说明一致
    dispatch({
      type: 'ADD_NOTIFICATION',
      payload: {
        id: newId('reassign'), type: 'assigned', title: '任务已转派',
        message: `「${suggestion.taskTitle}」已转给 ${suggestion.toName}，你不再是这条任务的负责人`,
        relatedId: suggestion.taskId, relatedType: 'task', memberId: suggestion.fromId, read: false, createdAt: new Date().toISOString(),
      },
    });
    appendPartnerLog(myId, { kind: 'reassign', text: `经你确认，把「${suggestion.taskTitle}」从 ${suggestion.fromName} 转给了 ${suggestion.toName}` });
    setHandled(prev => new Set(prev).add(suggestion.id));
    closeOverlays();
    demoToast(`已转派，已通知${suggestion.fromName}和${suggestion.toName}`);
  }

  /** 我来帮：把自己加进这条求助的参与人，并告诉发起人 */
  function claimHelp(entry: InboxEntry) {
    const task = entry.taskId ? tasks.find(item => item.id === entry.taskId) : undefined;
    if (!me || !task) return;
    dispatch({ type: 'UPDATE_TASK', payload: claimHelpRequest(task, me.id) });
    dispatch({
      type: 'ADD_NOTIFICATION',
      payload: {
        id: `nclaim_${today}_${task.id}`, type: 'assigned', title: '有人来帮忙了',
        message: `${me.name} 认领了你的求助「${entry.content}」`,
        relatedId: task.id, relatedType: 'task', memberId: task.leaderId, read: false, createdAt: new Date().toISOString(),
      },
    });
    demoToast(`已告诉${entry.fromName}，你来帮忙`);
  }

  /** 转给别人之后，这条求助本次不再出现在「需要我回应」里 */
  function forwardHelp(toName: string) {
    if (overlay.kind === 'forward') setForwarded(prev => new Set(prev).add(overlay.entry.id));
    closeOverlays();
    demoToast(`已转给${toName}`);
  }

  function toggleHabit(habitId: string) {
    const next = toggleHabitToday(myId, habitId, personal.today);
    personal.setHabits(next);
    const habit = next.find(item => item.id === habitId);
    if (!habit) return;
    demoToast(habitCheckedOn(habit, personal.today) ? `已打卡 · 连续 ${habitStreak(habit, personal.today)} 天` : '已取消今天的打卡');
  }

  const modalOpen = overlayOpen && (overlay.kind === 'forward' || overlay.kind === 'reassign' || overlay.kind === 'draft');
  // 伙伴的建议、与我相关、需要我回应、收到的认可都是本人的内容：管理员正在查看某位成员时不显示
  const showPersonal = !viewingOther;
  const showSuggestions = !viewingOther;
  // 施耐德2027 的图层是否显示（决定要不要加载它的组件）
  const se27 = useSe27();

  return (
    <>
      <div className="card-h" style={{ marginBottom: 8 }}>
        <h2>我的今日</h2>
        <span className="hint">只放今天最重要的不超过 3 件事，并写明为了什么</span>
      </div>
      {/* 施耐德2027：横幅、成长面板、快捷入口，放在原有内容之前。管理员正在查看某位成员时不显示成长面板 */}
      {(se27.band || se27.growth || se27.hub) && (
        <Suspense fallback={null}>
          <SeTodayTop onNavigate={page => demoNav(page as DemoPage)} viewingOther={viewingOther} />
        </Suspense>
      )}
      {focus.length > FOCUS_LIMIT && (
        <div className="muted-note" style={{ margin: '0 0 10px' }}>今天的事超过 3 件了。专注更少，完成更多。</div>
      )}
      <div className="grid g-today">
        <div>
          {/* ── 今天的焦点 ── */}
          <div className="card">
            <div className="card-h"><h3>今天的焦点</h3></div>
            {focus.length === 0 && <div className="why">今天没有排在焦点里的任务。</div>}
            {focus.map(item => (
              <div key={item.task.id} className="focus">
                <button type="button" className="chk" aria-label="完成" onClick={() => completeTask(item.task)} />
                <div className="grow">
                  <div className="ttl"><KindTag kind="业务" /> {item.task.title}</div>
                  <FocusPurpose task={item.task} onOpenWhy={task => showOverlay({ kind: 'why', task })} />
                  {item.pinned && (
                    <div className="why">
                      <button type="button" onClick={() => undoFocus(item.task.id)}>撤销</button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* ── 伙伴的建议 ── */}
          {showSuggestions && (
          <div className="card">
            <div className="card-h"><h3>伙伴的建议</h3><span className="hint">做不做由你定</span></div>
            {visibleSuggestions.length === 0 && <div className="why">今天的建议都处理完了。</div>}
            {visibleSuggestions.map(suggestion => (
              <div key={suggestion.id} className="sug">
                <div>{suggestion.text}</div>
                <div className="lv">{TIER_LABELS[suggestion.tier]}</div>
                <div className="acts">
                  {suggestion.actionLabel && (
                    <button
                      type="button"
                      className={'btn ' + (suggestion.tier === 'confirm' ? 'warn' : 'pri') + ' sm'}
                      disabled={suggestion.kind === 'reassign' && !canEditTasks}
                      title={suggestion.kind === 'reassign' && !canEditTasks ? '你没有编辑任务的权限，不能转派' : undefined}
                      onClick={() => runSuggestion(suggestion)}
                    >
                      {suggestion.actionLabel}
                    </button>
                  )}
                  <button type="button" className="btn sm" onClick={() => setHandled(prev => new Set(prev).add(suggestion.id))}>暂不</button>
                </div>
              </div>
            ))}
          </div>
          )}
        </div>

        <div>
          {/* ── 收进任何东西 ── */}
          <div className="card capture">
            <div className="card-h"><h3>收进任何东西</h3><span className="hint">进来后由伙伴归位</span></div>
            <textarea placeholder="随手记一句话，或者转发微信、邮件、照片、文档进来" value={captureText} onChange={event => setCaptureText(event.target.value)} />
            <div className="srcs">
              {CAPTURE_SOURCES.map(item => (
                <button key={item} type="button" className={'src' + (source === item ? ' on' : '')} onClick={() => setSource(item)}>{item}</button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button type="button" className="btn pri" onClick={submitCapture}>收进 TBH</button>
              <span className="why">伙伴会归到对应的目标</span>
            </div>
          </div>

          {/* ── 与我相关：最近收进来的内容 ── */}
          {showPersonal && (
          <div className="card">
            <div className="card-h"><h3>与我相关</h3><span className="hint">所有类型混在一起</span></div>
            {captures.length === 0 && <div className="why">还没有收进来的内容。</div>}
            <div className="stream">
              {captures.slice(0, 4).map(task => {
                const names = homeNames(task, goals, projects);
                return (
                  <div key={task.id} className="row">
                    <div className="ic">{captureKind(captureSource(task)).icon}</div>
                    <div className="body">
                      <div className="ttl">{task.title}</div>
                      <div className="meta">
                        <span>来自 {captureSource(task) ?? '手动'}</span>
                        {names.length > 0 ? <span>归到「{names.join(' · ')}」</span> : <span className="free">待归位</span>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          )}

          {/* ── 习惯与生活（仅本人可见）：演示在「我的视角」下始终显示这张卡片，「管理者视角」下不显示（myToday 里的 if (S.who === 'me')） ── */}
          {mine && (
            <div className="card">
              <div className="card-h"><h3>习惯与生活</h3><span className="tag t-grow">仅本人可见</span></div>
              {personal.habits.length === 0 && (
                <div className="why">{personal.countdowns.length === 0 ? '还没有习惯和倒数日。' : '还没有习惯。'}</div>
              )}
              {personal.habits.map(habit => (
                <div key={habit.id} className="grow-item">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b>{habit.name}</b>
                    <div className="why">{[habit.target, `连续 ${habitStreak(habit, personal.today)} 天`].filter(Boolean).join(' · ')}</div>
                  </div>
                  <HabitDots habit={habit} today={personal.today} onToggle={() => toggleHabit(habit.id)} />
                </div>
              ))}
              <CountdownRows countdowns={personal.countdowns} today={personal.today} />
            </div>
          )}

          {/* ── 需要我回应 ── */}
          {showPersonal && (
            <div className="card">
              <div className="card-h"><h3>需要我回应</h3><span className="hint">{inboxShown.length > 0 ? `${inboxShown.length} 件` : '都处理完了'}</span></div>
              {inboxShown.length === 0 && <div className="why">没有等你回应的事。</div>}
              {inboxShown.map(entry => (
                <div key={entry.id} className="sug">
                  <div><span className="tag t-biz">{entry.kind === 'help' ? '求助' : '提及'}</span> {entry.fromName}：{entry.content}</div>
                  <div className="acts">
                    {entry.kind === 'mention' ? (
                      <button type="button" className="btn pri sm" onClick={() => showOverlay({ kind: 'respond', entry })}>回应</button>
                    ) : (
                      <>
                        <button type="button" className="btn pri sm" onClick={() => claimHelp(entry)}>我来帮</button>
                        <button type="button" className="btn sm" onClick={() => showOverlay({ kind: 'forward', entry })}>转给别人</button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ── 收到的认可 ── */}
          {showPersonal && (
            <div className="card">
              <div className="card-h"><h3>收到的认可</h3><span className="hint">不排名，不进考核</span></div>
              {recognitions.length === 0 && <div className="why">还没有收到认可。</div>}
              {recognitions.map(notification => {
                const parts = parseRecognition(notification.message);
                return (
                  <div key={notification.id} className="kv">
                    <span>
                      <b>{parts?.senderName || '团队成员'}</b> · {parts?.type || '认可'}
                      {(parts?.contextTitle || parts?.note) && (
                        <div className="why">{[parts?.contextTitle ? `关于「${parts.contextTitle}」` : '', parts?.note].filter(Boolean).join('：')}</div>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ── 浮层 ── */}
      {overlay.kind === 'why' && (
        <DemoBoardDrawer open={overlayOpen} onClose={closeOverlays} label="这件事为了什么">
          <WhyContent task={overlay.task} onClose={closeOverlays} onPageChange={onPageChange} />
        </DemoBoardDrawer>
      )}
      {overlay.kind === 'respond' && me && (
        <DemoBoardDrawer open={overlayOpen} onClose={closeOverlays} label="回应">
          <RespondContent entry={overlay.entry} myId={me.id} myName={me.name} onDone={closeOverlays} />
        </DemoBoardDrawer>
      )}
      <DemoModal open={modalOpen} onClose={closeOverlays}>
        {overlay.kind === 'reassign' && (
          <>
            <h2>这件事会影响同事</h2>
            <div className="sec">
              <div>{overlay.suggestion.text}</div>
              <div className="why" style={{ marginTop: 8 }}>转派后{overlay.suggestion.fromName}和{overlay.suggestion.toName}都会收到通知。可以撤销。</div>
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
              <button type="button" className="btn" onClick={closeOverlays}>再想想</button>
              <button type="button" className="btn warn" onClick={() => confirmReassign(overlay.suggestion)}>确认转派</button>
            </div>
          </>
        )}
        {overlay.kind === 'draft' && (
          <>
            <h2>本周周报初稿</h2>
            <div className="sec">
              <div className="why">
                {draft.emptyReason
                  ? '本周没有可以写进周报的内容。'
                  : `按本周已完成的任务和进行中的目标拼出，共 ${draft.completedCount} 件任务、${draft.goalCount} 个目标。没有保存，请复制后自行修改。`}
              </div>
              {draft.emptyReason ? <div style={{ marginTop: 8 }}>{draft.emptyReason}</div> : <textarea className="ar" readOnly aria-label="本周周报初稿" value={draft.text} style={{ minHeight: 220 }} />}
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', marginTop: 12 }}>
              {!draft.emptyReason && (
                <button type="button" className="btn" onClick={() => {
                  navigator.clipboard?.writeText(draft.text).then(() => demoToast('已复制'), () => demoToast('复制没有成功，请选中文字手动复制'));
                }}>复制</button>
              )}
              <button type="button" className="btn pri" onClick={closeOverlays}>不用了</button>
            </div>
          </>
        )}
        {overlay.kind === 'forward' && me && (
          <ForwardContent entry={overlay.entry} myId={me.id} myName={me.name} onClose={closeOverlays} onForward={forwardHelp} />
        )}
      </DemoModal>
      <DemoMask open={overlayOpen} onClose={closeOverlays} />
      <DemoToast />
    </>
  );
}

/** 「为了：某目标 · 某项目」（演示里的 whyOf）。挂着的第一个目标或项目可以点开看「这件事为了什么」 */
function FocusPurpose({ task, onOpenWhy }: { task: Task; onOpenWhy: (task: Task) => void }) {
  const { state } = useStore();
  const goal = task.goalId ? state.goals.find(item => item.id === task.goalId && !item.deletedAt) : undefined;
  const project = task.projectId ? state.projects.find(item => item.id === task.projectId && !item.deletedAt) : undefined;
  const goalTitle = goal?.title?.trim();
  const projectTitle = project?.title?.trim();
  if (!goalTitle && !projectTitle) return <div className="why">还没有挂在目标或项目上</div>;
  const linked = goalTitle ? goal : project;
  return (
    <div className="why">
      为了：
      {linked && <button type="button" onClick={() => onOpenWhy(task)}>{linked.title}</button>}
      {goalTitle && projectTitle ? ` · ${projectTitle}` : ''}
    </div>
  );
}

/** 「这件事为了什么」（演示里的 openWhy） */
function WhyContent({ task, onClose, onPageChange }: { task: Task; onClose: () => void; onPageChange?: (page: string) => void }) {
  const { state } = useStore();
  const goal = task.goalId ? state.goals.find(item => item.id === task.goalId && !item.deletedAt) : undefined;
  const project = task.projectId ? state.projects.find(item => item.id === task.projectId && !item.deletedAt) : undefined;
  return (
    <>
      <h2 style={{ margin: '10px 0 12px' }}>这件事为了什么</h2>
      {goal && <div className="sec"><div className="why">团队目标</div><div><b>{goal.title}</b></div></div>}
      {project && <div className="sec"><div className="why">项目</div><div><b>{project.title}</b></div></div>}
      <div className="sec">
        <button type="button" className="btn sm" onClick={() => { onClose(); onPageChange?.('goals'); window.scrollTo(0, 0); }}>到目标页查看</button>
      </div>
    </>
  );
}

/** 回应一条 @ 到我的评论（演示里的 openTask）：看讨论、回复，或者送对方一份认可 */
function RespondContent({ entry, myId, myName, onDone }: { entry: InboxEntry; myId: string; myName: string; onDone: () => void }) {
  const { state, dispatch } = useStore();
  const today = dayKey();
  const [text, setText] = useState('');
  const taskRow = entry.itemType === 'task' ? state.tasks.find(item => item.id === entry.itemId) : undefined;
  const row = taskRow
    ?? (entry.itemType === 'goal' ? state.goals.find(item => item.id === entry.itemId)
      : entry.itemType === 'project' ? state.projects.find(item => item.id === entry.itemId)
        : state.knowledge.find(item => item.id === entry.itemId));
  const project = taskRow?.projectId ? state.projects.find(item => item.id === taskRow.projectId && !item.deletedAt) : undefined;
  const leaderId = row && 'leaderId' in row ? row.leaderId : '';
  const { comments } = state;
  const discussion = useMemo(
    () => comments.filter(comment => comment.itemType === entry.itemType && comment.itemId === entry.itemId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [comments, entry.itemType, entry.itemId],
  );

  function send() {
    const content = text.trim();
    if (!content) {
      demoToast('先写点什么');
      return;
    }
    // 回复对方 @ 我的评论：带上 @对方，对方才会收到提醒
    const body = content.includes('@') ? content : `@${entry.fromName} ${content}`;
    dispatch({
      type: 'ADD_COMMENT',
      payload: {
        itemId: entry.itemId, itemType: entry.itemType, memberId: myId, memberName: myName,
        content: body, mentionedMemberIds: [entry.fromId], isRead: false, followUpRequired: false, followUpStatus: 'none',
      },
    });
    setText('');
    demoToast('已发送');
  }

  function sendKudo(type: RecognitionType) {
    const recipient = state.members.find(member => member.id === entry.fromId);
    if (!recipient) return;
    const context: RecognitionContext | null = entry.itemType === 'project' && row ? { type: 'project', id: row.id, title: row.title }
      : entry.itemType === 'goal' && row ? { type: 'goal', id: row.id, title: row.title }
        : project ? { type: 'project', id: project.id, title: project.title } : null;
    buildRecognitionNotifications({
      recipientId: recipient.id, recipientName: recipient.name, senderId: myId, senderName: myName,
      type, note: '', context, today, createdAt: new Date().toISOString(),
    }).forEach(payload => dispatch({ type: 'ADD_NOTIFICATION', payload }));
    demoToast(`认可已送给 ${recipient.name}`);
    onDone();
  }

  const about = [project?.title ? `挂在「${project.title}」` : '', leaderId ? `负责人 ${leaderId === myId ? '我' : memberName(state, leaderId)}` : ''].filter(Boolean).join(' · ');

  return (
    <>
      <h2 style={{ margin: '10px 0 4px' }}>{row?.title ?? `已删除的${ITEM_TYPE_LABEL[entry.itemType]}`}</h2>
      <div className="why">{about}</div>
      <div className="sec">
        <h3>讨论</h3>
        {discussion.length === 0 && <div className="why">还没有讨论。</div>}
        {discussion.map(comment => (
          <div key={comment.id} className="risk"><b>{comment.memberId === myId ? '我' : comment.memberName}</b>：{comment.content}</div>
        ))}
        <div className="ask" style={{ marginTop: 8 }}>
          <input placeholder="回复，可以用 @ 提及同事" value={text} onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) send(); }} />
          <button type="button" className="btn pri sm" onClick={send}>发送</button>
        </div>
      </div>
      <div className="sec">
        <h3>认可与感谢</h3>
        <div className="why">对方会收到。不排名，不进考核。</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          {RECOGNITION_TYPES.map(type => <button key={type} type="button" className="btn sm" onClick={() => sendKudo(type)}>{type}</button>)}
        </div>
      </div>
    </>
  );
}

function memberName(state: { members: { id: string; name: string }[] }, memberId: string): string {
  return state.members.find(member => member.id === memberId)?.name?.trim() || '团队成员';
}

/** 把一条求助转给另一位成员（演示里的「转给别人」）：对方收到一条指向这条求助的提醒 */
function ForwardContent({ entry, myId, myName, onClose, onForward }: {
  entry: InboxEntry; myId: string; myName: string; onClose: () => void; onForward: (toName: string) => void;
}) {
  const { state, dispatch } = useStore();
  const others = state.members.filter(member => member.status === 'active' && member.id !== myId && member.id !== entry.fromId);
  const [toId, setToId] = useState(others[0]?.id ?? '');

  function forward() {
    const to = others.find(member => member.id === toId);
    if (!to || !entry.taskId) return;
    dispatch({
      type: 'ADD_NOTIFICATION',
      payload: {
        id: newId('help'), type: 'assigned', title: '有一条求助转给你',
        message: `${myName} 把 ${entry.fromName} 的求助转给你：「${entry.content}」，可以在工作台「团队」标签的「互助」里认领`,
        relatedId: entry.taskId, relatedType: 'task', memberId: to.id, read: false, createdAt: new Date().toISOString(),
      },
    });
    onForward(to.name);
  }

  return (
    <>
      <h2>转给别人</h2>
      <div className="sec">
        <div><span className="tag t-biz">求助</span> {entry.fromName}：{entry.content}</div>
        <div className="why" style={{ marginTop: 8 }}>转给谁</div>
        <select style={SELECT_STYLE} value={toId} onChange={event => setToId(event.target.value)} aria-label="转给谁">
          {others.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
        </select>
        {others.length === 0 && <div className="why" style={{ marginTop: 6 }}>团队里还没有其他成员可以转。</div>}
        <div className="why" style={{ marginTop: 6 }}>对方会收到一条提醒。</div>
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
        <button type="button" className="btn" onClick={onClose}>再想想</button>
        <button type="button" className="btn pri" disabled={!toId} onClick={forward}>转给 TA</button>
      </div>
    </>
  );
}
