/**
 * TBH 助手层 · 界面组件
 *
 * 这些组件只出现在「开关打开」的时候，挂载在原有页面里，不替换任何现有内容。
 * - GreetingCard        开场问候（工作台顶部）
 * - AssistantTodayPanels 我的业务优先级 / 外部信息 / 贴合度 / 做成的事 / 团队花园（「我的今日」）
 * - WeeklyProgressCard  本周我的进步（「业务现况」）
 * - ReportsAssistantCards 团队主业务看板 + 团队花园（报告页）
 * - ExternalBar         导入外部信息 / 推送到外部（任务中心、知识库）
 * - GrowthDrawer        我的成长（头像旁的按钮打开）
 *
 * 全局监听（任务完成 → 庆祝 + 成长值）在 AssistantBridge.tsx，单独按需加载。
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { X, Upload, Send, Plug } from 'lucide-react';
import { useStore } from '@/store/useStore';
import {
  isFeatureOn, useAssistantFeatures, emitAssistant, todayISO,
} from '@/lib/assistant/core';
import { getMainCategories, isMainCategory, rankPriorities, tasksToPriorities, computeAlignment, computeWins, computeWeeklyProgress, myTasks, alignmentRows, mostUrgentOverdue, type AssistantTask } from '@/lib/assistant/priorities';
import { getGreetingSettings, setGreetingSettings, mottoShownToday, markMottoShown, inferContext, pickQuote, markGreetingSeen, shouldShowGreeting, helloByHour, greetingNews, quoteLibsFor, quoteLibsForPick, type GreetingSettings } from '@/lib/assistant/greeting';
import { loadLoopStore, loopPriorities, gardenLeaves, GARDEN_GOAL } from '@/lib/assistant/loop';
import { loadGrowth, levelOf, nextLevel, unlockedRewards, XP_RULES } from '@/lib/assistant/growth';
import { loadInbox, saveInbox, markInboxDone, makeInboxItem, SOURCE_LABEL, OUTBOUND_LABEL, canCollect, type InboxItem } from '@/lib/assistant/inbox';
import { ensureSnapshot, mainBusinessBoard } from '@/lib/assistant/progressSnap';
import { notify, loadWins, mergeWins } from '@/lib/assistant/feedback';
import { NOTE_COLORS } from '@/pages/admin/constants';
import { getPushConfig, pushNotification } from '@/lib/pushConnector';
import { isManagerRole } from '@/lib/roleUtils';
import { canUseTeamFeatures } from '@/lib/assistant/scope';
import { requestOpenDetail } from '@/lib/openDetail';

const New = () => <span style={{ fontSize: 10, background: '#c2410c', color: '#fff', borderRadius: 4, padding: '0 6px', fontWeight: 700, marginLeft: 6 }}>新增</span>;
const Card = ({ title, extra, children, style }: { title: ReactNode; extra?: ReactNode; children: ReactNode; style?: React.CSSProperties }) => (
  <div className="bg-card border border-border rounded-xl p-4" style={style}>
    <div className="flex items-center justify-between gap-2 mb-2"><h3 className="text-sm font-semibold m-0 flex items-center">{title}</h3>{extra}</div>
    {children}
  </div>
);

/* ================= 开场问候 ================= */
/** mobile=true：在移动端「今日」页内使用（外层已有左右边距，不再额外缩进） */
export function GreetingCard({ mobile = false }: { mobile?: boolean } = {}) {
  const { master } = useAssistantFeatures();
  const { state } = useStore();
  const [seed, setSeed] = useState(0);
  const [hidden, setHidden] = useState(false);
  // 问候自选：设置面板（只在开关打开时使用）
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<GreetingSettings | null>(null);
  // 先判断开关：关闭时不做任何新增计算，本机数据异常也不会影响原有页面
  if (!master || !isFeatureOn('greet') || hidden) return null;
  const plus = isFeatureOn('greetPlus');
  // 个人聚焦：非管理员只使用个人界面，问候里不出现团队喜讯（团队花园的进展）
  const showTeamNews = canUseTeamFeatures(state.currentUser);
  const uid = state.currentUser?.id;
  const settings = getGreetingSettings(plus ? uid : undefined);
  const today = todayISO();
  if (!shouldShowGreeting(settings, today)) return null;
  // 只统计与本人有关的任务，否则管理员看到的会是全团队的逾期数量
  const mine = myTasks(state.tasks as AssistantTask[], state.currentUser?.id);
  const overdue = mine.filter(t => t.status !== 'done' && t.dueDate && t.dueDate < today).length;
  const wins = computeWins(mine.filter(t => t.leaderId === state.currentUser?.id), 1, today);
  const ctx = inferContext({ overdue, winsToday: wins.length });
  // 自己的座右铭每天最多出现一次；个人界面里「团队喜讯」不参与轮换
  const q = pickQuote({ ...settings, libs: quoteLibsForPick(settings.libs, showTeamNews) }, ctx, seed, !plus || !mottoShownToday(uid));
  if (plus && q && q.lib === 'motto' && !mottoShownToday(uid)) markMottoShown(uid);
  const news = greetingNews({ showTeamNews, teamNewsWanted: settings.libs.includes('team'), gardenNow: gardenLeaves(loadLoopStore(), today), gardenGoal: GARDEN_GOAL, wins });
  // 逾期提示可以点开：打开最要紧的那一件逾期任务（个人聚焦打开时）
  const firstOverdue = isFeatureOn('focus') ? mostUrgentOverdue(mine, today) : null;
  return (
    <div className={mobile ? 'rounded-2xl p-4 border border-border' : 'mx-4 md:mx-6 mt-3 mb-2 rounded-2xl p-4 md:p-5 border border-border'} style={{ background: 'linear-gradient(135deg,#fff7ed,#fdf2f8 55%,#eef2ff)' }} data-testid="greeting-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold">{mobile ? '' : `${helloByHour()}，${state.currentUser?.name}`}<New /><span className="ml-2 text-xs font-normal text-muted-foreground">开场问候</span></div>
          <div className="mt-2 text-lg md:text-xl font-semibold leading-relaxed" style={{ maxWidth: 680 }} data-testid="greeting-headline">{news || q?.text}</div>
          {(q && !news) && <div className="text-sm text-muted-foreground mt-1">{q.more}</div>}
          {overdue > 0 && firstOverdue ? (
            <button type="button" className="block text-left text-xs text-muted-foreground mt-2 hover:text-foreground" style={{ textDecoration: 'underline dotted', textUnderlineOffset: 4 }} data-testid="greeting-overdue-link" title="打开最早逾期的那一件任务" onClick={() => requestOpenDetail(firstOverdue.id, 'task')}>今天有 {overdue} 项任务已逾期，先做最要紧的一件就好。</button>
          ) : (
            <div className="text-xs text-muted-foreground mt-2">{overdue > 0 ? `今天有 ${overdue} 项任务已逾期，先做最要紧的一件就好。` : '今天没有逾期的事。'}</div>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {plus && <button className="text-xs px-2 py-1 rounded-md border border-border hover:bg-muted" data-testid="greet-settings" onClick={() => { setDraft(getGreetingSettings(uid)); setEditing(e => !e); }}>设置问候内容</button>}
          <button className="text-xs px-2 py-1 rounded-md border border-border hover:bg-muted" onClick={() => { setSeed(s => s + 1); notify('已换一条'); }}>换一条</button>
          <button className="text-xs px-2 py-1 rounded-md border border-border hover:bg-muted" onClick={() => { markGreetingSeen(today); setHidden(true); }} aria-label="关闭开场问候"><X size={14} /></button>
        </div>
      </div>
      {plus && editing && draft && (
        <div className="mt-3 pt-3 border-t border-border/60 space-y-2" data-testid="greet-settings-panel">
          <div className="text-xs font-medium">选择你喜欢的内容（可多选）</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {quoteLibsFor(showTeamNews).map(l => (
              <label key={l.k} className="flex items-start gap-2 text-xs">
                <input type="checkbox" data-testid={`greet-lib-${l.k}`} className="mt-0.5" checked={draft.libs.includes(l.k)} onChange={e => setDraft({ ...draft, libs: e.target.checked ? [...draft.libs, l.k] : draft.libs.filter(x => x !== l.k) })} />
                <span><b>{l.n}</b><span className="block text-muted-foreground">{l.d}</span></span>
              </label>
            ))}
          </div>
          <div className="text-xs">
            <div className="text-muted-foreground mb-1">我的座右铭（每行一条，每天最多出现一次）</div>
            <textarea data-testid="greet-mottos" className="w-full border border-border rounded-md p-2 text-xs bg-card" rows={3} value={(draft.mottos ?? []).join('\n')} onChange={e => setDraft({ ...draft, mottos: e.target.value.split('\n') })} />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted-foreground">显示频率</span>
            <select data-testid="greet-frequency" className="border border-border rounded-md px-2 py-1 text-xs bg-card" value={draft.frequency} onChange={e => setDraft({ ...draft, frequency: e.target.value as GreetingSettings['frequency'] })}>
              <option value="daily">每天一次</option><option value="monday">每周一</option><option value="always">每次打开</option><option value="off">关闭问候</option>
            </select>
            <button className="px-2.5 py-1 rounded-md text-white" style={{ background: '#1e40af' }} data-testid="greet-save" onClick={() => { const none = draft.libs.length === 0; setGreetingSettings(none ? { ...draft, libs: [], frequency: 'off' } : draft, uid); setEditing(false); setSeed(0); notify(none ? '没有选择任何内容，已关闭问候' : '已保存，问候会按你的选择显示'); }}>保存</button>
            <button className="px-2.5 py-1 rounded-md border border-border" onClick={() => setEditing(false)}>取消</button>
          </div>
          <div className="text-[11px] text-muted-foreground">有真实的团队进展时会优先显示。设置只保存在本机，换设备需要重新设置。</div>
        </div>
      )}
    </div>
  );
}

/* ================= 「我的今日」面板 ================= */
/** 贴合度、最近做的事右上角的「查看明细 / 收起明细」 */
function DetailToggle({ open, onClick, testId }: { open: boolean; onClick: () => void; testId: string }) {
  return <button type="button" className="text-xs text-primary shrink-0" aria-expanded={open} data-testid={testId} onClick={onClick}>{open ? '收起明细' : '查看明细'}</button>;
}

/** mobile=true：在移动端「今日」页内使用（外层已有底部间距）
 *  only：手机上「今日」页把这块内容拆成两处时使用——'priorities' 只显示「我的业务优先级」，'insights' 显示其余卡片；不传时全部显示（电脑端和展开后的手机页面） */
export function AssistantTodayPanels({ mobile = false, only }: { mobile?: boolean; only?: 'priorities' | 'insights' } = {}) {
  const { master } = useAssistantFeatures();
  const { state } = useStore();
  const [loopVersion, setLoopVersion] = useState(0);
  // 只作为「外部信息清单有变化」的刷新信号，不读取值
  const [, setInboxVersion] = useState(0);
  // 个人聚焦：贴合度、最近做的事点开后在原地展开明细
  const [detail, setDetail] = useState<'align' | 'succ' | null>(null);
  useEffect(() => {
    const h = () => { setLoopVersion(v => v + 1); setInboxVersion(v => v + 1); };
    window.addEventListener('tbh-assistant-changed', h); window.addEventListener('focus', h);
    return () => { window.removeEventListener('tbh-assistant-changed', h); window.removeEventListener('focus', h); };
  }, []);
  const today = todayISO();
  const me = state.currentUser?.id;
  // 只统计与本人有关的任务（本人负责或参与），否则管理员看到的是全团队的数字，却标成了「我的」
  const tasks = useMemo(() => myTasks(state.tasks as AssistantTask[], me), [state.tasks, me]);
  const goals = state.goals as { id: string; title: string; category?: string; progress: number }[];
  const goalTitle = (id: string) => goals.find(g => g.id === id)?.title ?? '业务';
  // 个人聚焦：员工和经理只使用个人界面。业务闭环属于「整体业务」，团队层面的卡片也只对管理员显示
  const teamForMe = canUseTeamFeatures(state.currentUser);
  const bizOn = isFeatureOn('biz') && teamForMe;
  const focus = isFeatureOn('focus');

  const priorities = useMemo(() => {
    if (!master || !isFeatureOn('prio')) return [];
    const loopItems = bizOn ? loopPriorities(loadLoopStore(), goalTitle, today) : [];
    const taskItems = rankPriorities(tasksToPriorities(tasks, getMainCategories()), today).slice(0, 3).map(x => ({ ...x, when: '' }));
    return [...loopItems, ...taskItems];
  }, [tasks, loopVersion, today, master, bizOn]); // eslint-disable-line react-hooks/exhaustive-deps

  // 先判断开关：全部关闭时不做任何新增计算，本机数据异常也不会影响原有页面
  if (!master || (!isFeatureOn('prio') && !isFeatureOn('align') && !isFeatureOn('succ') && !isFeatureOn('ext') && !bizOn)) return null;
  const loopStore = loadLoopStore();
  const mainCats = getMainCategories();
  const alignment = isFeatureOn('align') ? computeAlignment(tasks, mainCats, today) : null;
  // 贴合度的构成明细：统计范围内的每个任务是否属于团队主业务（与上面的数字用同一个范围）
  const alignRows = focus && detail === 'align' && isFeatureOn('align') ? alignmentRows(tasks, mainCats, today) : [];
  // 「做成的事」只算本人负责的任务，并且和已记录的条目合并去重
  const allWins = isFeatureOn('succ') ? mergeWins(loadWins(), computeWins(tasks.filter(t => t.leaderId === me), 3, today)) : [];
  const wins = focus && detail === 'succ' ? allWins : allWins.slice(0, 5);
  const inbox = isFeatureOn('ext') ? loadInbox().filter(x => !x.done) : [];
  const leaves = gardenLeaves(loopStore, today);
  const open = bizOn ? loopPriorities(loopStore, goalTitle, today) : [];
  const allDone = bizOn && open.length === 0;
  const showPriorities = !only || only === 'priorities';
  const showInsights = !only || only === 'insights';

  return (
    <div className={mobile ? 'space-y-3' : 'space-y-3 mb-4'} data-testid="assistant-today-panels">
      {showPriorities && allDone && bizOn && Object.keys(loopStore).length > 0 && (
        <div className="rounded-xl p-3 text-sm" style={{ background: '#ecfdf5', border: '1px solid #a7f3d0' }}><b>需要你处理的闭环事项都完成了。</b><div className="text-muted-foreground">剩下的交给明天。</div></div>
      )}
      {showPriorities && isFeatureOn('prio') && (
        <Card title={<>我的业务优先级<New /></>} extra={<span className="text-xs text-muted-foreground">自动排序</span>}>
          {priorities.length === 0 && <div className="text-xs text-muted-foreground">现在没有要紧的事。</div>}
          {priorities.map((p, i) => {
            const body = (
              <>
                <span className="w-6 h-6 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0" style={{ background: p.kind === 'loop' ? '#1d4ed8' : '#94a3b8' }}>{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{p.title}</div>
                  <div className="flex flex-wrap gap-1 mt-0.5">
                    {p.reasons.map(r => <span key={r} className="text-[11px] px-1.5 py-0 rounded" style={{ background: r.includes('逾期') ? '#fef2f2' : r.includes('今天') ? '#fffbeb' : '#f1f5f9', color: r.includes('逾期') ? '#b91c1c' : r.includes('今天') ? '#b45309' : '#475569' }}>{r}</span>)}
                  </div>
                </div>
                {p.kind === 'loop' && <a href="#/biz" className="text-xs text-primary shrink-0">去处理</a>}
              </>
            );
            const cls = 'flex items-center gap-3 py-2 border-b border-border/60 last:border-0';
            const style = p.isMain ? { boxShadow: 'inset 3px 0 0 #1d4ed8' } : undefined;
            // 开关关闭时保持原样（只展示，不能点）
            if (!focus) return <div key={p.id + p.kind} className={cls} style={style} data-testid="priority-item">{body}</div>;
            // 任务：在当前页面打开这条任务的详情
            if (p.kind === 'task') return <button key={p.id + p.kind} type="button" className={`${cls} w-full text-left hover:bg-muted/40 transition-colors`} style={style} data-testid="priority-item" data-kind="task" onClick={() => requestOpenDetail(p.id, 'task')}>{body}</button>;
            // 业务闭环的事项：跳到整体业务页处理
            return <div key={p.id + p.kind} role="button" tabIndex={0} className={`${cls} cursor-pointer hover:bg-muted/40 transition-colors`} style={style} data-testid="priority-item" data-kind="loop" onClick={() => { window.location.hash = '#/biz'; }} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); window.location.hash = '#/biz'; } }}>{body}</div>;
          })}
        </Card>
      )}
      {showInsights && isFeatureOn('ext') && (
        <Card title={<>来自外部渠道的信息<New /></>} extra={<a href={isManagerRole(state.currentUser?.role) && teamForMe ? '#/admin' : '#/privacy'} className="text-xs text-primary" data-testid="manage-connections">管理连接</a>}>
          {inbox.length === 0 && <div className="text-xs text-muted-foreground">外部信息都已处理完。可以在任务中心或知识库导入。</div>}
          {inbox.slice(0, 4).map(x => <InboxRow key={x.id} item={x} onChanged={() => setInboxVersion(v => v + 1)} />)}
        </Card>
      )}
      {showInsights && <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {isFeatureOn('align') && (
          <Card title={<>我的工作与团队主业务的贴合度<New /></>} extra={focus ? <DetailToggle open={detail === 'align'} onClick={() => setDetail(d => d === 'align' ? null : 'align')} testId="align-detail-toggle" /> : undefined}>
            <div className="flex items-end gap-3"><div className="text-3xl font-bold" style={{ color: '#1d4ed8' }}>{alignment?.pct ?? 0}%</div><div className="text-xs text-muted-foreground pb-1">本周的工作落在团队主业务上</div></div>
            <div className="flex h-3 rounded-full overflow-hidden mt-2">{Object.entries(alignment?.byCategory ?? {}).map(([k, n]) => <i key={k} style={{ width: `${Math.round(n / Math.max(alignment?.total ?? 0, 1) * 100)}%`, background: isMainCategory(k, mainCats) ? '#1d4ed8' : '#cbd5e1', display: 'block', height: '100%' }} title={`${k} ${n}`} />)}</div>
            <div className="flex flex-wrap gap-2 mt-2 text-[11px] text-muted-foreground">{Object.entries(alignment?.byCategory ?? {}).map(([k, n]) => <span key={k}>{k} {n}</span>)}</div>
            {focus && detail === 'align' && (
              <div className="mt-3 pt-2 border-t border-border/60" data-testid="align-detail">
                <div className="text-xs text-muted-foreground mb-1">{alignRows.length === 0 ? '本周还没有可以统计的任务。' : `本周 ${alignRows.length} 项工作，其中 ${alignRows.filter(r => r.isMain).length} 项属于团队主业务。点一条可以打开任务。`}</div>
                <ul className="m-0 p-0 list-none">
                  {alignRows.map(r => (
                    <li key={r.id}>
                      <button type="button" className="w-full flex items-center gap-2 py-1.5 px-1 text-left text-sm rounded hover:bg-muted/40 transition-colors" data-testid="align-row" data-main={r.isMain ? '1' : '0'} onClick={() => requestOpenDetail(r.id, 'task')}>
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: r.isMain ? '#1d4ed8' : '#cbd5e1' }} />
                        <span className="flex-1 min-w-0 truncate">{r.title}</span>
                        <span className="text-xs shrink-0" style={{ color: r.isMain ? '#1d4ed8' : '#6b7280' }}>{r.isMain ? '属于团队主业务' : '不属于团队主业务'} · {r.category}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
        )}
        {isFeatureOn('succ') && (
          <Card title={<>最近我做成的事<New /></>} extra={focus ? <DetailToggle open={detail === 'succ'} onClick={() => setDetail(d => d === 'succ' ? null : 'succ')} testId="wins-detail-toggle" /> : undefined}>
            {wins.length === 0 && <div className="text-xs text-muted-foreground">完成任务、确认有效或关闭业务后，会出现在这里。</div>}
            {focus && detail === 'succ' && wins.length > 0 && <div className="text-xs text-muted-foreground mb-1" data-testid="wins-detail">最近 3 天做成的 {wins.length} 件事。点任务可以打开详情。</div>}
            {wins.map(w => {
              const inner = <><span style={{ color: '#047857' }}>✓</span><span className="flex-1 truncate">{w.title}</span><span className="text-xs text-muted-foreground shrink-0">{w.when}</span></>;
              // 由任务推算出来的条目可以点开对应的任务；开关关闭时保持原样
              const taskId = w.kind === 'task' ? w.id : w.taskId;
              if (!focus || !taskId) return <div key={w.id} className="flex items-start gap-2 py-1 text-sm">{inner}</div>;
              return <button key={w.id} type="button" className="w-full flex items-start gap-2 py-1 px-1 text-left text-sm rounded hover:bg-muted/40 transition-colors" data-testid="win-row" onClick={() => requestOpenDetail(taskId, 'task')}>{inner}</button>;
            })}
          </Card>
        )}
      </div>}
      {/* 团队花园的数据来自业务闭环，随「整体业务」开关一起显示或隐藏；它是团队层面的内容，个人界面上不显示 */}
      {showInsights && bizOn && (
        <Card title={<>🌳 团队花园<New /></>} extra={<a href="#/insight" className="text-xs text-primary">查看花园</a>}>
          <div className="flex items-center gap-3"><div className="flex-1 h-2.5 rounded-full overflow-hidden bg-muted"><div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.round(leaves / GARDEN_GOAL * 100))}%`, background: '#16a34a' }} /></div><span className="text-xs text-muted-foreground">{leaves} / {GARDEN_GOAL}</span></div>
          <div className="text-xs text-muted-foreground mt-1">团队每推进一个闭环节点，长出一片叶子。只有团队总进度；目前只统计本机记录的闭环进展，团队共享开放后合并显示。</div>
        </Card>
      )}
    </div>
  );
}

/* ================= 外部信息行 ================= */
const ACTION_TEXT: Record<InboxItem['suggestion']['action'], string> = { task: '转为任务', note: '存为笔记', todos: '提取待办为任务', reminder: '设提醒' };
const ROW_BTN = 'text-xs px-2 py-1 rounded-md transition-colors';
export function InboxRow({ item, onChanged }: { item: InboxItem; onChanged: () => void }) {
  const { state, dispatch } = useStore();
  const goals = state.goals as { id: string; title: string }[];
  const goalId = item.suggestion.goalId && goals.some(g => g.id === item.suggestion.goalId) ? item.suggestion.goalId : null;
  // 个人聚焦打开时：在原地提供「转为任务」「存为笔记」「忽略」三个明确的按钮，不用离开页面；
  // 关闭时保持原来的「确认处理」（按建议处理）和「忽略」。存为笔记时，打开状态下放到「个人」文件夹
  const focus = isFeatureOn('focus');
  const leader = state.currentUser?.id || '';
  const base = { projectId: null, parentId: null, status: 'todo' as const, priority: 'high' as const, leaderId: leader, supporterIds: [], tags: [], category: item.category || '', startDate: null, reminderDate: null, completedAt: null, subtasks: [], attachments: [], trackingRecords: [], repeatCycle: 'none' as const, summary: '', description: item.text.slice(0, 500), appType: 'personal' as const, discussionThreadId: null, teamId: '__default__', blockedBy: [], sprintId: null };
  function finish(msg: string) {
    markInboxDone(item.id);
    emitAssistant({ type: 'inbox.processed', itemId: item.id, title: item.title });
    window.dispatchEvent(new CustomEvent('tbh-assistant-changed'));
    notify(msg); onChanged();
  }
  function addTask(title: string, dueDate: string | null) { dispatch({ type: 'ADD_TASK', payload: { ...base, title, goalId, dueDate } }); }
  function addNote() {
    dispatch({ type: 'ADD_NOTE', payload: { title: item.title, content: `<p>${item.text.replace(/</g, '&lt;')}</p>`, folder: focus ? '个人' : '工作', color: NOTE_COLORS[0], isPinned: false, category: item.category || '', tags: ['外部导入'], linkedItemId: goalId, linkedItemType: goalId ? 'goal' : null, createdBy: leader, updatedBy: leader } });
  }
  /** 转为任务：按这条信息的建议来——会议内容拆成几句待办，涉及时间安排的设为今天到期 */
  function toTask() {
    const a = item.suggestion.action;
    const todos = a === 'todos' ? item.suggestion.todos ?? [] : [];
    if (todos.length > 0) { todos.forEach(t => addTask(t, todayISO())); finish(`已转为 ${todos.length} 项任务`); return; }
    addTask(a === 'reminder' ? `提醒：${item.title}` : item.title, a === 'reminder' ? todayISO() : null);
    finish('已转为任务');
  }
  function ignore() { markInboxDone(item.id); window.dispatchEvent(new CustomEvent('tbh-assistant-changed')); onChanged(); }
  /** 原来的做法：按建议的动作处理 */
  function confirm() {
    const a = item.suggestion.action;
    if (a === 'note') addNote();
    else if (a === 'todos' && item.suggestion.todos?.length) item.suggestion.todos.forEach(t => addTask(t, todayISO()));
    else addTask(a === 'reminder' ? `提醒：${item.title}` : item.title, a === 'reminder' ? todayISO() : null);
    finish(`已处理：${ACTION_TEXT[a]}`);
  }
  return (
    <div className="flex items-start gap-2 py-2 border-b border-border/60 last:border-0" data-testid="inbox-item">
      <span className="text-[10px] px-1.5 py-0 rounded shrink-0" style={{ background: '#ede9fe', color: '#6d28d9' }}>{SOURCE_LABEL[item.source]}</span>
      <div className="flex-1 min-w-0">
        <div className="text-sm truncate">{item.title}</div>
        <div className="text-xs text-muted-foreground line-clamp-2">{item.text}</div>
        <div className="text-xs mt-0.5" style={{ color: '#1e40af' }}>建议：{ACTION_TEXT[item.suggestion.action]}{item.suggestion.goalName ? ` · 关联「${item.suggestion.goalName}」` : ''}<span className="text-muted-foreground">（{item.suggestion.reason}）</span></div>
      </div>
      {focus ? (
        <div className="flex flex-col sm:flex-row sm:justify-end gap-1 shrink-0" data-testid="inbox-actions">
          <button type="button" className={`${ROW_BTN} text-white hover:opacity-90`} style={{ background: '#1e40af', minHeight: 36 }} data-testid="inbox-to-task" onClick={toTask}>转为任务</button>
          <button type="button" className={`${ROW_BTN} border border-border hover:bg-muted`} style={{ minHeight: 36 }} data-testid="inbox-to-note" onClick={() => { addNote(); finish('已存为笔记，放在「个人」文件夹'); }}>存为笔记</button>
          <button type="button" className={`${ROW_BTN} border border-border text-muted-foreground hover:bg-muted`} style={{ minHeight: 36 }} data-testid="inbox-ignore" onClick={ignore}>忽略</button>
        </div>
      ) : (
        <div className="flex flex-col gap-1 shrink-0">
          <button className="text-xs px-2 py-1 rounded-md text-white" style={{ background: '#1e40af' }} onClick={confirm}>确认处理</button>
          <button className="text-xs px-2 py-1 rounded-md border border-border" onClick={ignore}>忽略</button>
        </div>
      )}
    </div>
  );
}

/* ================= 导入 / 推送栏 ================= */
/**
 * tasksMode：任务页专用——多一个「选择本人任务 → 推送到外部」的入口，把 TBH 的信息发出去。
 * 只列出本人负责、未完成的任务；推送目标渠道需要在「管理中心 › 集成 › 推送」里先配置。
 */
export function ExternalBar({ defaultSource = 'file', contextTitle, tasksMode = false }: { defaultSource?: InboxItem['source']; contextTitle?: string; tasksMode?: boolean }) {
  const { master } = useAssistantFeatures();
  const { state } = useStore();
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState('');
  const [taskId, setTaskId] = useState('');
  const [taskQuery, setTaskQuery] = useState('');
  const [sendTitle, setSendTitle] = useState(contextTitle ?? '');
  const [sendBody, setSendBody] = useState(contextTitle ?? '');
  if (!master || !isFeatureOn('ext')) return null;
  const goals = (state.goals as { id: string; title: string }[]).map(g => ({ id: g.id, name: g.title }));
  const me = state.currentUser?.id;
  const myOpenTasks = (state.tasks as { id: string; title: string; status: string; leaderId: string; description?: string | null; dueDate?: string | null; deletedAt?: string | null }[])
    .filter(t => !t.deletedAt && t.status !== 'done' && t.status !== 'cancelled' && t.leaderId === me)
    .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
  // 下拉框最多列 50 项；未完成任务较多时提供关键字筛选，保证每一项都能被找到
  const q = taskQuery.trim().toLowerCase();
  const shownTasks = (q ? myOpenTasks.filter(t => t.title.toLowerCase().includes(q)) : myOpenTasks).slice(0, 50);
  const picked = shownTasks.find(t => t.id === taskId) ?? shownTasks[0];

  function importItem(source: InboxItem['source'], title: string, body: string) {
    if (!canCollect(source)) { notify('这个渠道还没有授权，请先到「隐私与设置 › 信息连接与授权」里打开'); return; }
    const item = makeInboxItem(source, title, body, goals);
    const list = [item, ...loadInbox()]; saveInbox(list);
    window.dispatchEvent(new CustomEvent('tbh-assistant-changed'));
    notify('已加入「我的今日」的外部信息清单');
  }
  return (
    <div className="flex flex-wrap items-center gap-2 p-2.5 mb-3 rounded-xl border border-border bg-card text-xs" data-testid="external-bar">
      <span className="font-medium flex items-center gap-1"><Plug size={14} /> 外部信息连接<New /></span>
      <span className="text-muted-foreground hidden md:inline">把外面的信息收进来，把 TBH 的信息发出去</span>
      <div className="ml-auto flex items-center gap-2">
        <label className="inline-flex items-center gap-1 px-2 py-1 min-h-[44px] md:min-h-0 rounded-md border border-border cursor-pointer hover:bg-muted"><Upload size={13} /> 导入文件或照片
          <input type="file" className="hidden" accept="text/*,.md,.txt,.csv,image/*" onChange={e => { const f = e.target.files?.[0]; if (!f) return;
            if (f.type.startsWith('image/')) importItem('photo', f.name, `（照片：${f.name}）`);
            else f.text().then(t => importItem(defaultSource === 'minutes' ? 'minutes' : 'file', f.name, t)).catch(() => notify('无法读取这个文件'));
            e.target.value = ''; }} />
        </label>
        <button className="px-2 py-1 min-h-[44px] md:min-h-0 rounded-md border border-border hover:bg-muted" onClick={() => setPasting(true)}>粘贴内容</button>
        {contextTitle && <button className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-white" style={{ background: '#6d28d9' }} onClick={() => { setSendTitle(contextTitle); setSendBody(contextTitle); setSending(true); }}><Send size={13} /> 推送到外部</button>}
      </div>
      {tasksMode && (
        <div className="w-full flex flex-wrap items-center gap-2" data-testid="external-task-row">
          <select className="min-w-0 flex-1 border border-border rounded-md px-1 py-1 text-xs bg-card" value={picked?.id ?? ''} onChange={e => setTaskId(e.target.value)} aria-label="选择要推送的任务" data-testid="external-task-select">
            {myOpenTasks.length === 0 && <option value="">（你名下没有未完成的任务）</option>}
            {myOpenTasks.length > 0 && shownTasks.length === 0 && <option value="">（没有符合关键字的任务）</option>}
            {shownTasks.map(t => <option key={t.id} value={t.id}>{t.title}{t.dueDate ? ` · ${t.dueDate.slice(5)}` : ''}</option>)}
          </select>
          <button className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-white disabled:opacity-50" style={{ background: '#6d28d9' }} disabled={!picked} data-testid="external-task-push"
            onClick={() => { if (!picked) return; setSendTitle(picked.title); setSendBody([picked.description?.trim(), picked.dueDate ? `截止：${picked.dueDate}` : ''].filter(Boolean).join('\n') || picked.title); setMsg(''); setSending(true); }}>
            <Send size={13} /> 推送所选任务到外部
          </button>
          {myOpenTasks.length > 50 && (
            <input className="w-full border border-border rounded-md px-2 py-1 text-xs bg-card" placeholder={`你有 ${myOpenTasks.length} 项未完成任务，可输入关键字查找`} value={taskQuery} onChange={e => setTaskQuery(e.target.value)} aria-label="按关键字查找要推送的任务" data-testid="external-task-filter" />
          )}
        </div>
      )}
      {pasting && (
        <div className="w-full flex gap-2 mt-1">
          <select className="text-xs border border-border rounded-md px-1" defaultValue="im" id="tbh-paste-source">{['im', 'minutes', 'email', 'share'].map(s => <option key={s} value={s}>{SOURCE_LABEL[s as InboxItem['source']]}</option>)}</select>
          <input className="flex-1 border border-border rounded-md px-2 py-1 text-xs" placeholder="粘贴来自聊天、邮件或会议纪要的内容" value={text} onChange={e => setText(e.target.value)} />
          <button className="px-2 py-1 rounded-md text-white" style={{ background: '#1e40af' }} onClick={() => { if (!text.trim()) return; const src = (document.getElementById('tbh-paste-source') as HTMLSelectElement).value as InboxItem['source']; importItem(src, text.trim().slice(0, 40), text.trim()); setText(''); setPasting(false); }}>加入清单</button>
        </div>
      )}
      {sending && (
        <div className="w-full flex gap-2 mt-1 items-center">
          <span className="text-muted-foreground">发送「{sendTitle}」到：</span>
          {(['wechat_work', 'dingtalk', 'feishu'] as const).map(c => { const cfg = getPushConfig(c); return <button key={c} className="px-2 py-1 rounded-md border border-border" disabled={!cfg} title={cfg ? '' : '尚未在「集成」里配置'} style={{ opacity: cfg ? 1 : 0.5 }} onClick={async () => { const r = await pushNotification({ title: sendTitle, content: sendBody }, [c]); const hit = r.find(x => x.channel === c); const ok = hit?.success; setMsg(ok ? `已推送到${OUTBOUND_LABEL[c]}` : `推送到${OUTBOUND_LABEL[c]}失败：${hit?.error || '请检查集成配置'}`); }}>{OUTBOUND_LABEL[c]}{!cfg ? '（未配置）' : ''}</button>; })}
          <button className="px-2 py-1 rounded-md border border-border" onClick={() => { setMsg('邮件推送请在「管理中心 › 集成」里配置'); }}>邮件</button>
          <button className="text-muted-foreground" onClick={() => { setSending(false); setMsg(''); }}><X size={14} /></button>
          {msg && <span className="text-muted-foreground">{msg}</span>}
        </div>
      )}
    </div>
  );
}

/* ================= 本周我的进步 ================= */
export function WeeklyProgressCard() {
  const { master } = useAssistantFeatures();
  const { state } = useStore();
  if (!master || !isFeatureOn('prog')) return null;
  // 「和自己的上周比」：只统计与本人有关的任务
  const tasks = myTasks(state.tasks as AssistantTask[], state.currentUser?.id);
  const p = computeWeeklyProgress(tasks);
  const a = computeAlignment(tasks);
  const leaves = gardenLeaves(loadLoopStore());
  // 个人聚焦：「团队花园」是团队层面的内容，个人界面上不显示这一项
  const rows: [string, string, string][] = [
    ['完成任务', String(p.completedThisWeek), `${p.completedThisWeek - p.completedLastWeek >= 0 ? '+' : ''}${p.completedThisWeek - p.completedLastWeek}`],
    ['主业务贴合度', `${a.pct}%`, ''],
    ...(canUseTeamFeatures(state.currentUser) ? [['团队花园', `${leaves} 片`, ''] as [string, string, string]] : []),
  ];
  return (
    <Card title={<>本周我的进步<New /></>} style={{ marginBottom: 12 }}>
      <div className={`grid gap-3 ${rows.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`} data-testid="weekly-progress-rows">{rows.map(r => <div key={r[0]}><div className="text-xs text-muted-foreground">{r[0]}</div><div className="text-xl font-bold">{r[1]} {r[2] && <span className="text-xs font-semibold" style={{ color: r[2].startsWith('-') ? '#b91c1c' : '#047857' }}>{r[2]}</span>}</div></div>)}</div>
      <div className="text-[11px] text-muted-foreground mt-1">和自己的上周比，不和别人比。</div>
    </Card>
  );
}

/* ================= 报告页卡片 ================= */
export function ReportsAssistantCards() {
  const { master } = useAssistantFeatures();
  const { state } = useStore();
  if (!master || (!isFeatureOn('align') && !isFeatureOn('biz'))) return null;
  // 这两张卡片（团队主业务看板、团队花园）都是团队层面的内容：个人聚焦打开后只对管理员显示
  if (!canUseTeamFeatures(state.currentUser)) return null;
  // 进度快照：每周第一次打开报告页时记一次，用来显示「较上次记录」的变化
  const snap = isFeatureOn('align') ? ensureSnapshot(state.goals as { id: string; progress: number }[]) : null;
  const board = isFeatureOn('align') ? mainBusinessBoard(state.goals, snap) : [];
  const leaves = gardenLeaves(loadLoopStore());
  const noDelta = board.length > 0 && board.every(b => b.delta === null);
  const deltaText = (d: number | null) => d === null ? '' : d > 0 ? ` · 较上次记录 +${d}` : d < 0 ? ` · 较上次记录 ${d}` : ' · 与上次记录持平';
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 px-4 md:px-6 pb-2" data-testid="reports-assistant-cards">
      {isFeatureOn('align') && (
        <Card title={<>团队主业务看板<New /></>} extra={<span className="text-xs text-muted-foreground">只看团队汇总</span>}>
          {board.length === 0 && <div className="text-xs text-muted-foreground">目标还没有按业务分类归类。在目标里填写「分类」后，这里会显示每项主业务的进度。</div>}
          {board.map(b => <div key={b.name} className="py-1.5 border-b border-border/60 last:border-0"><div className="flex flex-wrap justify-between gap-x-3 text-sm"><span className="font-medium">{b.name}</span><span className="text-muted-foreground">{b.progress}% · {b.goalCount} 个目标 · {b.members} 人参与</span></div><div className="h-1.5 rounded-full bg-muted mt-1 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${b.progress}%`, background: '#1d4ed8' }} /></div><div className="text-[11px] mt-0.5" style={{ color: b.delta && b.delta < 0 ? '#b91c1c' : '#475569' }}>{deltaText(b.delta)}</div></div>)}
          {noDelta && <div className="text-[11px] text-muted-foreground mt-1">已记录本周进度，下次打开时会显示与这次相比的变化。</div>}
        </Card>
      )}
      {isFeatureOn('biz') && (
      <Card title={<>🌳 团队花园<New /></>} extra={<span className="text-xs text-muted-foreground">{leaves} / {GARDEN_GOAL}</span>}>
        <div className="flex-1 h-2.5 rounded-full overflow-hidden bg-muted"><div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.round(leaves / GARDEN_GOAL * 100))}%`, background: '#16a34a' }} /></div>
        <div className="text-xs text-muted-foreground mt-2">本月目标：团队一起推进 {GARDEN_GOAL} 个闭环节点。只有团队总进度，没有个人排名；目前只统计本机记录的闭环进展。</div>
      </Card>
      )}
    </div>
  );
}

/* ================= 我的成长 ================= */
export function GrowthDrawer({ onClose }: { onClose: () => void }) {
  const g = loadGrowth();
  const lv = levelOf(g.xp); const nx = nextLevel(g.xp);
  const pct = nx ? Math.min(100, Math.round((g.xp - lv.need) / (nx.need - lv.need) * 100)) : 100;
  const [sync, setSync] = useState(0);
  useEffect(() => { const h = () => setSync(v => v + 1); window.addEventListener('tbh-assistant-changed', h); return () => window.removeEventListener('tbh-assistant-changed', h); }, []);
  return (
    <div className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label="我的成长" onClick={onClose} style={{ background: 'rgba(15,23,42,.45)' }}>
      <div className="absolute right-0 top-0 bottom-0 w-full max-w-md bg-card border-l border-border shadow-2xl overflow-y-auto p-5" onClick={e => e.stopPropagation()} data-testid="growth-drawer">
        <div className="flex items-center justify-between"><h2 className="text-base font-semibold m-0">我的成长<New /></h2><button onClick={onClose} className="p-1 rounded hover:bg-muted" aria-label="关闭"><X size={16} /></button></div>
        <div className="flex items-center gap-4 mt-4">
          <svg width="96" height="96" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="none" stroke="#eef1f6" strokeWidth="9" /><circle cx="50" cy="50" r="40" fill="none" stroke="#1e40af" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${251 * pct / 100} 251`} transform="rotate(-90 50 50)" /><text x="50" y="50" textAnchor="middle" fontSize="16" fontWeight="700" fill="#1e40af" dominantBaseline="middle">{sync >= 0 ? `Lv.${lv.l}` : ''}</text></svg>
          <div><div className="font-semibold">{lv.n}</div><div className="text-xs text-muted-foreground">成长值 {g.xp}{nx ? ` · 距 ${nx.n} 还差 ${nx.need - g.xp}` : ' · 已达最高等级'}</div></div>
        </div>
        <div className="mt-4"><div className="text-sm font-semibold mb-1">成长值怎么算</div><div className="text-xs text-muted-foreground leading-relaxed">业务结果（确认有效、关闭业务、贴合主业务）权重更高；工作量（完成任务、整理外部信息）也计入，但同一类小额操作每天有计分上限，防止刷分。不做个人排名，成长数据只有本人可见。</div></div>
        <div className="mt-4"><div className="text-sm font-semibold mb-1">最近获得</div>
          {g.events.length === 0 && <div className="text-xs text-muted-foreground">完成任务、推进业务后会记录在这里。</div>}
          {g.events.slice(0, 8).map(e => <div key={e.ts + e.type} className="flex items-center gap-2 py-1 text-xs"><span className="text-muted-foreground w-16 shrink-0">{e.day.slice(5)}</span><span className="flex-1 truncate">{e.label}{e.n === 0 ? '（今日已达上限）' : ''}</span><b style={{ color: '#047857' }}>+{e.n}</b></div>)}
        </div>
        <div className="mt-4"><div className="text-sm font-semibold mb-1">奖励</div>
          {unlockedRewards(g.xp).map(r => <div key={r.n} className="flex items-center gap-2 py-1 text-xs" style={{ opacity: r.unlocked ? 1 : 0.55 }}><span className="flex-1">{r.n}</span><span className="text-muted-foreground">{r.unlocked ? '已解锁' : `Lv.${r.lv} 解锁`}</span></div>)}
        </div>
        <div className="mt-4"><div className="text-sm font-semibold mb-1">成长值规则</div><div className="grid grid-cols-2 gap-1 text-[11px] text-muted-foreground">{(Object.keys(XP_RULES) as (keyof typeof XP_RULES)[]).map(k => <span key={k}>{XP_RULES[k].label} +{XP_RULES[k].n}</span>)}</div></div>
      </div>
    </div>
  );
}
