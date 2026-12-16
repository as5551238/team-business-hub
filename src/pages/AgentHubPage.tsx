/**
 * Agent 协作（新增模块）
 *
 * 三层 Agent：个人（服务本人）、业务模块（推动一个业务的闭环）、团队（跨业务协调）。
 * 三层配置：团队原则（只读）→ 角色模板 → 个人微调（不能覆盖团队原则）。
 * 协调：团队 Agent 找出停滞的业务并给出方案，由人确认后写入业务。
 */
import {useState, type ReactNode, useSyncExternalStore } from 'react';
import { useStoreSelector } from '@/store/useStore';
import { isFeatureOn } from '@/lib/assistant/core';
import { getTeamSyncFailed, subscribeTeamSync } from '@/lib/assistant/teamCloud';
import { getPrinciples, loadAgents, saveAgents, ensureDefaultAgents, ensureModuleAgents, createAgent, updateAgentTuning, validateTuning, scanCoordination, applyCoordination, appendAudit, loadAudit, canTuneAgent, ROLE_TEMPLATES, type AgentDef, type AgentTuning, type AgentTier } from '@/lib/assistant/agents';
import { loadLoopStore, saveLoopStore, type LoopStore } from '@/lib/assistant/loop';
import { loadGrowth, levelOf } from '@/lib/assistant/growth';
import { emitAssistant } from '@/lib/assistant/core';
import { notify } from '@/lib/assistant/feedback';
import { activeGoals } from '@/store/shared';

const TIER: Record<AgentTier, string> = { team: '团队', module: '业务模块', personal: '个人' };
const STYLES: AgentTuning['style'][] = ['简洁要点', '详细说明', '先结论后依据'];
const PROS: AgentTuning['proactivity'][] = ['仅提醒', '先草稿后由我决定', '低风险事项代办'];
const PERSONAS = ['温和的同事', '干练的助手', '幽默的搭档'];
const FOCUS = ['业务闭环', '供应商', '团队协调', '检验', '审核'];
const input = 'border border-border rounded-md px-2 py-1 text-xs';

function Field({ label, children }: { label: string; children: ReactNode }) { return <div className="flex items-center justify-between gap-2 py-1.5 border-b border-border/60 last:border-0 text-xs"><span className="text-muted-foreground">{label}</span>{children}</div>; }

export default function AgentHubPage() {
  const state = useStoreSelector(s => s);
  const user = (state as { currentUser?: { id: string; name: string; role?: string } }).currentUser;
  const [selId, setSelId] = useState<string | null>(null);
  const [creating, setCreating] = useState<null | 'personal' | 'module'>(null);
  const [cRole, setCRole] = useState('通用');
  const [cName, setCName] = useState('');
  const [cGoal, setCGoal] = useState('');
  const [violation, setViolation] = useState('');
  const goalTitle = (id: string) => (state.goals as { id: string; title: string }[]).find(g => g.id === id)?.title ?? '业务';
  // 最近一次保存到团队是否失败（「团队共同记忆上云」打开时才有意义）
  const syncFailed = useSyncExternalStore(subscribeTeamSync, getTeamSyncFailed, getTeamSyncFailed);
  const [proposals, setProposals] = useState(() => scanCoordination(loadLoopStore(), goalTitle));
  /**
   * Agent 列表放在状态里。首次进入时补齐默认 Agent（团队中枢 / 个人伙伴 / 已跟踪业务的模块 Agent），
   * 之后任何增改都调用 refresh() 重新读取，页面与存储始终一致。
   */
  const [agents, setAgents] = useState<AgentDef[]>(() => {
    if (!user) return loadAgents();
    const before = loadAgents();
    let a = ensureDefaultAgents(user.id, user.name, user.role ?? '通用');
    a = ensureModuleAgents(a, loadLoopStore(), goalTitle);
    // 只有列表确实有变化时才保存（避免每次进入页面都保存并上传一次）
    if (JSON.stringify(a) !== JSON.stringify(before)) saveAgents(a);
    else a = before;
    return a;
  });
  function refresh() { setAgents(loadAgents()); }

  if (!isFeatureOn('agents')) return <div className="p-6 text-sm text-muted-foreground">「Agent 协作」模块已关闭。可在 管理中心 › 设置 › 新功能开关 里打开。</div>;

  const principles = getPrinciples();
  const selected = agents.find(a => a.id === selId) ?? agents.find(a => a.tier === 'personal' && a.ownerUserId === user?.id) ?? agents[0];
  const lv = levelOf(loadGrowth().xp).l;

  function card(a: AgentDef) {
    return (
      <button key={a.id} onClick={() => setSelId(a.id)} className="text-left border rounded-xl p-3" style={{ borderColor: selected?.id === a.id ? '#6d28d9' : undefined, boxShadow: selected?.id === a.id ? '0 0 0 3px #f3efff' : undefined }} data-testid={`agent-${a.tier}`}>
        <div className="text-xs font-bold" style={{ color: '#6d28d9' }}>{TIER[a.tier]}</div>
        <div className="text-sm font-semibold">{a.name}</div>
        <div className="text-xs text-muted-foreground truncate">{a.ownerUserId ? (a.ownerUserId === user?.id ? '服务：本人' : '服务：其他成员') : a.goalId ? `服务：「${goalTitle(a.goalId)}」` : '服务：整个团队'}</div>
      </button>
    );
  }
  function confirmProposal(goalId: string) {
    const p = proposals.find(x => x.goalId === goalId); if (!p) return;
    const store: LoopStore = applyCoordination(loadLoopStore(), p);
    saveLoopStore(store);
    emitAssistant({ type: 'coordination.confirmed', goalId, goalTitle: p.goalTitle });
    appendAudit('团队中枢 Agent', `协调「${p.goalTitle}」：${p.reason} 方案已由本人确认。`, goalId);
    setProposals(scanCoordination(store, goalTitle)); refresh();
    window.dispatchEvent(new CustomEvent('tbh-assistant-changed'));
    notify('已确认协调方案，改进步骤已写入业务');
  }

  return (
    <div className="h-full flex flex-col animate-fade-in" data-testid="agents-page">
      <div className="flex-shrink-0 px-4 md:px-6 pt-4 md:pt-6 pb-2 flex items-start justify-between gap-3 flex-wrap">
        <div><h1 className="text-xl font-bold">Agent 协作</h1><div className="text-xs text-muted-foreground mt-0.5">三层 Agent 共用同一套团队原则{isFeatureOn('teamMemory') ? '（保存在团队里；其他成员重新打开应用或重新登录后看到同一份）' : '（目前保存在本机浏览器）'}。{syncFailed ? '有改动还没有同步到团队：请检查网络，或确认你所在团队已在云端建好数据表。' : ''}个人 Agent 可由本人微调；影响他人的操作始终需要确认。</div></div>
        <div className="flex gap-2">
          <button className="text-xs px-3 py-1.5 rounded-md border border-border hover:bg-muted" onClick={() => setCreating('personal')} data-testid="agent-create">＋ 创建个人 Agent</button>
          <button className="text-xs px-3 py-1.5 rounded-md border border-border hover:bg-muted" onClick={() => setCreating('module')}>＋ 创建业务 Agent</button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-4 md:px-6 pb-6 grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4 items-start">
        <div className="space-y-4">
          {(['team', 'module', 'personal'] as AgentTier[]).filter(t => agents.some(a => a.tier === t)).map(t => (
            <div key={t}>
              <div className="text-xs font-semibold text-muted-foreground mb-2">{TIER[t]} Agent{t === 'team' ? '（跨业务协调，只提建议）' : t === 'module' ? '（推动一个业务的闭环）' : '（先服务本人）'}</div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">{agents.filter(a => a.tier === t).map(card)}</div>
            </div>
          ))}
          <div className="bg-card border border-border rounded-xl p-4 space-y-2" data-testid="coordination-panel">
            <div className="flex items-center justify-between"><div className="text-sm font-semibold">团队 Agent 的协调建议</div><button className="text-xs px-2 py-1 rounded-md text-white" style={{ background: '#6d28d9' }} onClick={() => { setProposals(scanCoordination(loadLoopStore(), goalTitle)); }}>重新巡检</button></div>
            <div className="text-xs text-muted-foreground">找出改进停滞超过 30 天的业务，给出拆分方案。方案由你确认后才会写入业务。</div>
            {proposals.length === 0 && <div className="text-xs text-muted-foreground">目前没有需要协调的业务。</div>}
            {proposals.map(p => (
              <div key={p.goalId} className="border border-border rounded-lg p-2 text-xs space-y-1" style={{ background: '#fafafd' }} data-testid="coordination-proposal">
                <div>{p.reason}</div>
                <ol className="list-decimal ml-4 text-muted-foreground">{p.steps.map(s => <li key={s.what}>{s.what}</li>)}</ol>
                <button className="px-2 py-1 rounded-md text-white" style={{ background: '#1e40af' }} onClick={() => confirmProposal(p.goalId)}>确认方案</button>
              </div>
            ))}
          </div>
          <div className="bg-card border border-border rounded-xl p-4" data-testid="agent-audit">
            <div className="text-sm font-semibold mb-2">操作记录</div>
            {loadAudit().length === 0 && <div className="text-xs text-muted-foreground">暂无记录。Agent 的每个动作都会记录在这里。</div>}
            {loadAudit().slice(0, 8).map(a => <div key={a.id} className="flex gap-2 text-xs py-0.5"><span className="text-muted-foreground w-32 shrink-0">{a.at.replace('T', ' ').slice(0, 16)}</span><span className="w-28 shrink-0 truncate">{a.who}</span><span className="flex-1 truncate">{a.action}</span></div>)}
          </div>
        </div>

        <div className="space-y-3">
          {creating && (
            <div className="bg-card border border-border rounded-xl p-4 space-y-2 text-xs" data-testid="agent-create-form">
              <div className="text-sm font-semibold">创建{creating === 'personal' ? '个人' : '业务模块'} Agent</div>
              <Field label="名称"><input className={input} value={cName} onChange={e => setCName(e.target.value)} placeholder="例如：我的伙伴" /></Field>
              <Field label="角色模板"><select className={input} value={cRole} onChange={e => setCRole(e.target.value)}>{Object.keys(ROLE_TEMPLATES).map(r => <option key={r}>{r}</option>)}</select></Field>
              {creating === 'module' && (
                <Field label="服务的业务">
                  <select className={input} value={cGoal} onChange={e => setCGoal(e.target.value)} aria-label="选择要服务的业务" data-testid="agent-create-goal">
                    <option value="">请选择一个业务</option>
                    {activeGoals(state.goals as Parameters<typeof activeGoals>[0]).map(g => <option key={g.id} value={g.id}>{(g as { title?: string }).title}</option>)}
                  </select>
                </Field>
              )}
              <div className="text-muted-foreground">将自动继承 {principles.length} 条团队原则，并带上「{cRole}」的默认配置。</div>
              <div className="flex gap-2"><button className="px-3 py-1.5 rounded-md text-white" style={{ background: '#6d28d9' }} onClick={() => { if (!cName.trim()) { notify('请填写名称'); return; } if (creating === 'module' && !cGoal) { notify('请选择这个 Agent 要服务的业务'); return; } const list = createAgent({ tier: creating, name: cName.trim(), role: cRole, ownerUserId: creating === 'personal' ? user?.id : undefined, goalId: creating === 'module' ? cGoal : undefined, tuning: { persona: '温和的同事', style: '简洁要点', proactivity: '先草稿后由我决定', focus: [...(ROLE_TEMPLATES[cRole]?.focus ?? [])], quietHours: '22:00–07:30' } }); setSelId(list[list.length - 1].id); setCreating(null); setCName(''); setCGoal(''); refresh(); appendAudit('本人', `创建 Agent「${cName.trim()}」，继承团队原则`); notify('已创建'); }}>创建</button><button className="px-3 py-1.5 rounded-md border border-border" onClick={() => { setCreating(null); setCGoal(''); }}>取消</button></div>
            </div>
          )}
          {selected && (
            <div className="bg-card border border-border rounded-xl p-4 space-y-3 text-xs" data-testid="agent-config">
              <div className="text-sm font-semibold">{selected.name}<div className="text-xs font-normal text-muted-foreground">{TIER[selected.tier]} Agent</div></div>
              <div className="rounded-lg p-2" style={{ background: '#fafafd' }} data-testid="agent-principles">
                <div className="font-semibold mb-1">🔒 第一层 · 团队原则（所有 Agent 都要遵守，个人微调不能覆盖）</div>
                {principles.map(p => <div key={p.id} className="flex gap-2 py-0.5"><b className="shrink-0">{p.title}</b><span className="text-muted-foreground">{p.desc}</span></div>)}
              </div>
              <div className="rounded-lg border border-border/60 p-2"><div className="font-semibold mb-1">第二层 · 角色模板</div><div>角色：{selected.role}</div></div>
              {selected.tier === 'personal' && !canTuneAgent(selected, user?.id) ? (
                <div className="rounded-lg border border-border/60 p-2 text-muted-foreground" data-testid="agent-readonly">第三层 · 个人微调：这是其他成员的个人 Agent，只能查看，不能调整。</div>
              ) : selected.tier === 'personal' ? (
                <div className="rounded-lg border border-border/60 p-2 space-y-1" data-testid="agent-tuning">
                  <div className="font-semibold">第三层 · 个人微调（只影响「怎么做」）</div>
                  <Field label={`伙伴性格${lv >= 3 ? '' : `（Lv.3 解锁，当前 Lv.${lv}）`}`}>{lv >= 3 ? <select className={input} value={selected.tuning.persona} onChange={e => { updateAgentTuning(selected.id, { persona: e.target.value as AgentTuning['persona'] }); refresh(); }}>{PERSONAS.map(p => <option key={p}>{p}</option>)}</select> : <span className="text-muted-foreground">🔒 未解锁</span>}</Field>
                  <Field label="沟通风格"><select className={input} value={selected.tuning.style} onChange={e => { updateAgentTuning(selected.id, { style: e.target.value as AgentTuning['style'] }); refresh(); }}>{STYLES.map(s => <option key={s}>{s}</option>)}</select></Field>
                  <Field label="主动程度"><select className={input} value={selected.tuning.proactivity} onChange={e => { updateAgentTuning(selected.id, { proactivity: e.target.value as AgentTuning['proactivity'] }); refresh(); }}>{PROS.map(s => <option key={s}>{s}</option>)}</select></Field>
                  <Field label="安静时段"><input className={input} value={selected.tuning.quietHours} onChange={e => { updateAgentTuning(selected.id, { quietHours: e.target.value }); refresh(); }} /></Field>
                  <div className="py-1"><div className="text-muted-foreground mb-1">关注重点</div><div className="flex flex-wrap gap-1">{FOCUS.map(f => { const on = selected.tuning.focus.includes(f); return <button key={f} className="text-[11px] px-2 py-0.5 rounded-full border" style={{ borderColor: on ? '#6d28d9' : undefined, color: on ? '#6d28d9' : '#64748b', background: on ? '#f3efff' : '#fff' }} onClick={() => { updateAgentTuning(selected.id, { focus: on ? selected.tuning.focus.filter(x => x !== f) : [...selected.tuning.focus, f] }); refresh(); }}>{f}</button>; })}</div></div>
                  <div className="flex items-center justify-between py-1 border-t border-border/60"><span>修改他人任务时免确认<span className="text-muted-foreground block">试着打开，看会怎样</span></span>
                    <button type="button" role="switch" aria-checked={false} aria-label="修改他人任务时免确认" style={{ width: 38, height: 22, borderRadius: 999, background: '#cbd5e1', position: 'relative', border: 0 }} onClick={() => { const v = validateTuning({ skipConfirm: true }); if (!v.ok) { setViolation(v.violations[0].reason); notify(v.violations[0].reason); } }}><span style={{ position: 'absolute', top: 2, left: 2, width: 18, height: 18, borderRadius: '50%', background: '#fff' }} /></button>
                  </div>
                  {violation && <div className="text-[11px] rounded-md p-2" style={{ background: '#fef2f2', color: '#b91c1c' }} data-testid="violation-message">不能开启：{violation}</div>}
                </div>
              ) : (
                <div className="rounded-lg p-2 text-muted-foreground" style={{ background: '#fafafd' }}>第三层 · 个人微调：只有个人 Agent 可以由本人微调；{TIER[selected.tier]} Agent 的行为由团队原则统一约束。</div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
