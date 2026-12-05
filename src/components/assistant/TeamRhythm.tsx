/**
 * 团队节奏（管理员）与我的隐私（成员）
 *
 * - TeamRhythmCard：管理员按人查看逾期、今天到期、最重要的事；可以生成沟通要点发送给对方。
 *   管理员不直接改动对方的优先级——是否调整由对方决定（团队原则「先确认后执行」）。
 * - MyPrivacyCard：成员查看「谁看过我的界面」和收到的沟通。查看记录通过应用通知送达，
 *   所以在成员自己的设备上也能看到；本机记录作为补充。
 */
import { useRef, useState } from 'react';
import { useStore } from '@/store/useStore';
import { useViewingMember } from '@/store/hooks';
import { isFeatureOn, useAssistantFeatures, uid, todayISO } from '@/lib/assistant/core';
import { canViewMember, rangeFromViewing, recordMemberView, visibleTasks, teamRhythm, rhythmMessage, viewsOf, type RhythmRow, type VisibilityTask } from '@/lib/assistant/visibility';
import { rankPriorities, tasksToPriorities, type AssistantTask } from '@/lib/assistant/priorities';

const CARD = 'bg-card border border-border rounded-xl p-4';
const BTN = 'text-xs px-2.5 py-1 rounded-md border border-border hover:bg-muted disabled:opacity-50';
const BTN_P = 'text-xs px-2.5 py-1 rounded-md text-white disabled:opacity-50';
const LEVEL: Record<RhythmRow['level'], { t: string; bg: string; c: string }> = {
  ok: { t: '正常', bg: '#ecfdf5', c: '#047857' }, watch: { t: '需关注', bg: '#fffbeb', c: '#b45309' }, talk: { t: '建议沟通', bg: '#fef2f2', c: '#b91c1c' },
};
const New = () => <span style={{ fontSize: 10, background: '#c2410c', color: '#fff', borderRadius: 4, padding: '0 6px', fontWeight: 700, marginLeft: 6 }}>新增</span>;

/** 某位成员的优先级清单（逾期、今天到期、团队任务优先） */
function memberPriorities(tasks: VisibilityTask[], memberId: string) {
  const mine = visibleTasks(tasks, { id: memberId, role: 'member' }, 'my').map(t => ({ ...t, leaderId: t.leaderId ?? memberId })) as AssistantTask[];
  return rankPriorities(tasksToPriorities(mine)).slice(0, 3);
}

export function TeamRhythmCard() {
  const { state, dispatch } = useStore();
  const { setViewingMember } = useViewingMember();
  const { master } = useAssistantFeatures();
  const [openId, setOpenId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sent, setSent] = useState('');
  const [cooling, setCooling] = useState(false);
  const lastSent = useRef({ text: '', at: 0 });
  if (!master || !isFeatureOn('rhythm')) return null;
  const me = state.currentUser;
  if (!me || me.role !== 'admin') return null;
  const tasks = state.tasks as VisibilityTask[];
  const today = todayISO(); // 按本地日期计算，避免北京时间早上 8 点前差一天
  const rows = teamRhythm(state.members, tasks, today);

  function open(row: RhythmRow) {
    const fresh = recordMemberView({ id: me!.id, role: me!.role, name: me!.name }, row.id);
    setOpenId(row.id); setSent('');
    setText(`${rhythmMessage(row)}\n优先处理：${memberPriorities(tasks, row.id).map((p, i) => `${i + 1}) ${p.title}`).join('；') || '暂无'}`);
    if (fresh) dispatch({ type: 'ADD_NOTIFICATION', payload: { id: uid('view'), type: 'mentioned', title: '管理员查看了你的个人界面', message: `${me!.name} 查看了你的个人界面（团队节奏）。管理员查看会留下记录。`, relatedId: '', relatedType: 'note', memberId: row.id, read: false, createdAt: new Date().toISOString() } });
  }
  function send(row: RhythmRow) {
    const msg = text.trim();
    // 防止连点或短时间内重复发送同一段话
    if (!msg || cooling || (lastSent.current.text === msg && Date.now() - lastSent.current.at < 10000)) return;
    lastSent.current = { text: msg, at: Date.now() };
    setCooling(true); setTimeout(() => setCooling(false), 3000);
    dispatch({ type: 'ADD_NOTIFICATION', payload: { id: uid('talk'), type: 'mentioned', title: `来自 ${me!.name} 的沟通`, message: msg.slice(0, 500), relatedId: '', relatedType: 'note', memberId: row.id, read: false, createdAt: new Date().toISOString() } });
    setSent('已发送，对方会在应用通知和「我的 › 我的隐私」里看到');
  }

  return (
    <div className={CARD} data-testid="team-rhythm-card">
      <h3 className="text-sm font-semibold m-0 mb-2">团队节奏<New /><span className="ml-2 text-xs font-normal text-muted-foreground">按人查看逾期与优先事项，用沟通推动；查看会留痕</span></h3>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead><tr className="text-muted-foreground"><th className="text-left py-1 pr-3 font-medium">成员</th><th className="text-left py-1 pr-3 font-medium">逾期</th><th className="text-left py-1 pr-3 font-medium">今天到期</th><th className="text-left py-1 pr-3 font-medium">本周完成</th><th className="text-left py-1 pr-3 font-medium font-normal">最重要的一件事</th><th className="text-left py-1 pr-3 font-medium">状态</th><th /></tr></thead>
          <tbody>{rows.filter(r => r.id !== me.id).map(r => (
            <tr key={r.id} data-testid="rhythm-row" data-member={r.id} className="border-t border-border/60">
              <td className="py-1.5 pr-3"><div className="font-medium">{r.name}</div><div className="text-muted-foreground">{r.department}</div></td>
              <td className="py-1.5 pr-3">{r.overdue}</td><td className="py-1.5 pr-3">{r.dueToday}</td><td className="py-1.5 pr-3">{r.doneThisWeek}</td>
              <td className="py-1.5 pr-3 max-w-[180px] truncate text-muted-foreground">{openId === r.id ? r.top : '点开后查看'}</td>
              <td className="py-1.5 pr-3"><span style={{ background: LEVEL[r.level].bg, color: LEVEL[r.level].c }} className="px-1.5 rounded">{LEVEL[r.level].t}</span></td>
              <td className="py-1.5"><button className={BTN} data-testid={`rhythm-open-${r.id}`} onClick={() => (openId === r.id ? setOpenId(null) : open(r))}>{openId === r.id ? '收起' : '查看并沟通'}</button></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {openId && rows.filter(r => r.id === openId).map(r => (
        <div key={openId} className="mt-3 rounded-lg border border-border/60 p-3 space-y-2" data-testid="rhythm-detail">
          <div className="text-xs font-medium">与 {r.name} 沟通 <span className="text-muted-foreground font-normal">（已记录你的查看；对方可见）</span></div>
          <div className="text-xs text-muted-foreground">最重要的一件事：{r.top}。优先事项：{memberPriorities(tasks, r.id).map(p => p.title).join('、') || '暂无'}</div>
          <textarea data-testid="rhythm-text" className="w-full border border-border rounded-md p-2 text-xs" rows={4} value={text} onChange={e => setText(e.target.value)} />
          <div className="flex flex-wrap items-center gap-2">
            <button className={BTN_P} style={{ background: '#1e40af' }} data-testid="rhythm-send" disabled={!text.trim() || cooling} onClick={() => send(r)}>发送给{r.name}</button>
            <button className={BTN} data-testid="rhythm-view-profile" onClick={() => { recordMemberView({ id: me.id, role: me.role, name: me.name }, r.id); setViewingMember(r.id); }}>打开他的「我的」界面</button>
            {sent && <span className="text-xs" style={{ color: '#047857' }}>{sent}</span>}
          </div>
          <div className="text-[11px] text-muted-foreground">不会直接改动对方的优先级、负责人或截止日期；这些调整由对方确认后生效。</div>
        </div>
      ))}
    </div>
  );
}

export function MyPrivacyCard() {
  const { state } = useStore();
  const { viewingMemberId } = useViewingMember();
  const { master } = useAssistantFeatures();
  if (!master || !isFeatureOn('rhythm')) return null;
  const me = state.currentUser;
  if (!me) return null;
  // 只在「我的」范围显示；管理员查看别人时不显示对方的隐私卡
  if (isFeatureOn('layers') && rangeFromViewing(viewingMemberId, me.id) !== 'my') return null;
  if (!canViewMember({ id: me.id, role: me.role }, me.id)) return null;
  const notes = state.notifications.filter(n => n.memberId === me.id && n.relatedType === 'note' && (n.id.startsWith('view-') || n.id.startsWith('talk-'))).slice(-6).reverse();
  const local = viewsOf(me.id).slice(0, 3);
  return (
    <div className={CARD} data-testid="my-privacy-card">
      <h3 className="text-sm font-semibold m-0 mb-2">我的隐私<New /><span className="ml-2 text-xs font-normal text-muted-foreground">个人任务只属于你和管理员；管理员查看会留下记录</span></h3>
      <div className="text-xs">
        <div className="text-muted-foreground mb-1">谁看过我的界面</div>
        {notes.filter(n => n.id.startsWith('view-')).length === 0 && local.length === 0 ? <div className="text-muted-foreground">还没有人查看过</div> : null}
        {notes.filter(n => n.id.startsWith('view-')).map(n => <div key={n.id} className="py-0.5 truncate">· {n.message}</div>)}
        {local.map(v => <div key={v.at} className="py-0.5 truncate">· {v.whoName} 在本机查看了你的个人界面</div>)}
        <div className="text-muted-foreground mt-2 mb-1">收到的沟通</div>
        {notes.filter(n => n.id.startsWith('talk-')).length === 0 ? <div className="text-muted-foreground">暂无</div> : notes.filter(n => n.id.startsWith('talk-')).map(n => <div key={n.id} className="py-0.5 line-clamp-2">· {n.message.split('\n')[0]}</div>)}
      </div>
    </div>
  );
}
