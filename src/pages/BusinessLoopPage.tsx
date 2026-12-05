/**
 * 整体业务（新增模块）
 *
 * 把目标纳入「闭环跟踪」后，它沿 计划 → 跟踪 → 确认有效性 → 改进 → 跟踪 → 关闭 前进。
 * 阶段能否前进由放行条件决定。原有目标页不受影响。
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useStoreSelector } from '@/store/useStore';
import { isFeatureOn, emitAssistant } from '@/lib/assistant/core';
import {
  loadLoopStore, saveLoopStore, startLoop, stopLoop, setMetric, addReading, advanceLoop, nextInfo, sustained, latestReading, setImprovements, setFlags, closureGates, LOOP_STAGES, daysInStage,
  type LoopState, type LoopMetric, type LoopStore,
} from '@/lib/assistant/loop';
import { appendAudit, ensureModuleAgents, loadAgents } from '@/lib/assistant/agents';
import { notify } from '@/lib/assistant/feedback';

function StageBar({ s }: { s: LoopState }) {
  const idx = s.stage === 'done' ? 6 : LOOP_STAGES.findIndex(x => x.k === s.stage);
  return (
    <div className="flex items-center mt-2" data-testid="loop-stages">
      {LOOP_STAGES.map((st, i) => (
        <div key={st.k} className="flex-1 text-center text-[11px]" style={{ color: i === idx ? '#1e40af' : '#64748b', fontWeight: i === idx ? 700 : 400 }}>
          <div className="mx-auto w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold border-2" style={{ borderColor: i < idx || s.stage === 'done' ? '#9db4ea' : i === idx ? '#1e40af' : '#cbd5e1', background: i === idx ? '#1e40af' : i < idx || s.stage === 'done' ? '#dbe6fb' : '#fff', color: i === idx ? '#fff' : '#1e40af' }}>
            {i < idx || s.stage === 'done' ? '✓' : i + 1}
          </div>
          {st.n}
        </div>
      ))}
    </div>
  );
}

function MetricForm({ onSave }: { onSave: (m: LoopMetric) => void }) {
  const [name, setName] = useState(''); const [unit, setUnit] = useState(''); const [target, setTarget] = useState('');
  const [dir, setDir] = useState<'up' | 'down'>('down'); const [sustain, setSustain] = useState('4');
  const input = 'border border-border rounded-md px-2 py-1';
  return (
    <div className="flex flex-wrap items-end gap-2 text-xs bg-muted/30 rounded-lg p-2">
      <label className="flex flex-col gap-0.5">度量名称<input className={input} value={name} onChange={e => setName(e.target.value)} placeholder="如：来料不良率" /></label>
      <label className="flex flex-col gap-0.5">目标值<input className={`${input} w-20`} value={target} onChange={e => setTarget(e.target.value)} placeholder="500" /></label>
      <label className="flex flex-col gap-0.5">单位<input className={`${input} w-20`} value={unit} onChange={e => setUnit(e.target.value)} placeholder="PPM" /></label>
      <label className="flex flex-col gap-0.5">方向<select className={input} value={dir} onChange={e => setDir(e.target.value as 'up' | 'down')}><option value="down">越低越好</option><option value="up">越高越好</option></select></label>
      <label className="flex flex-col gap-0.5">连续达标周期数<input className={`${input} w-16`} value={sustain} onChange={e => setSustain(e.target.value)} /></label>
      <button className="px-3 py-1.5 rounded-md text-white" style={{ background: '#1e40af' }} onClick={() => { const t = Number(target); if (!name.trim() || !Number.isFinite(t)) { notify('请填写度量名称和数字目标值'); return; } onSave({ name: name.trim(), unit: unit.trim() || '单位', target: t, dir, cadence: '每周', sustain: Math.max(1, Number(sustain) || 4) }); }}>保存度量</button>
    </div>
  );
}

const Btn = ({ children, onClick, primary, testId }: { children: ReactNode; onClick: () => void; primary?: boolean; testId?: string }) => (
  <button className={`text-xs px-3 py-1.5 rounded-md ${primary ? 'text-white' : 'border border-border hover:bg-muted'}`} style={primary ? { background: '#1e40af' } : undefined} onClick={onClick} data-testid={testId}>{children}</button>
);

interface GoalLite { id: string; title: string; status: string; progress: number }

export default function BusinessLoopPage() {
  const state = useStoreSelector(s => s);
  const [, force] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const [reading, setReading] = useState('');
  const [improveText, setImproveText] = useState('');
  // 「关闭业务」和「取消跟踪」会影响已有的闭环记录，需要点两次确认（先确认后执行）
  const [confirm, setConfirm] = useState<{ id: string; kind: 'close' | 'cancel' } | null>(null);
  const goals = (state.goals as GoalLite[]).filter(g => g.status !== 'done' && g.status !== 'cancelled');
  const name = (id: string) => (state.goals as GoalLite[]).find(g => g.id === id)?.title ?? '业务';
  const store = loadLoopStore();

  useEffect(() => { ensureModuleAgents(loadAgents(), store, name); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isFeatureOn('biz')) return <div className="p-6 text-sm text-muted-foreground">「整体业务」模块已关闭。可在 管理中心 › 设置 › 新功能开关 里打开。</div>;

  const trackedIds = Object.keys(store);
  const currentId = sel && store[sel] ? sel : trackedIds[0] ?? null;
  const current = currentId ? store[currentId] : null;
  const userId = (state as { currentUser?: { id: string } }).currentUser?.id ?? '本人';

  function commit(next: LoopStore) { saveLoopStore(next); force(v => v + 1); window.dispatchEvent(new CustomEvent('tbh-assistant-changed')); }
  function toggle(g: GoalLite) {
    if (store[g.id]) { setSel(g.id); return; }
    commit(startLoop(store, g.id, g.title)); setSel(g.id);
    appendAudit(userId, `整体业务：「${g.title}」纳入闭环跟踪`, g.id);
  }
  function advance(s: LoopState) {
    // 「关闭业务」和「取消跟踪」分别确认：点过其中一个，不会让另一个跳过确认
    if (s.stage === 'close' && !(confirm && confirm.id === s.goalId && confirm.kind === 'close')) { setConfirm({ id: s.goalId, kind: 'close' }); notify('关闭业务会归档这个闭环，请再点一次确认'); return; }
    const r = advanceLoop(store, s.goalId, name(s.goalId));
    if (r.blocked) { notify(`暂不能推进：${r.blocked}`); return; }
    const ev = r.event; const after = r.store[s.goalId];
    if (ev) {
      if (ev.type === 'loop.advance') emitAssistant({ type: 'loop.advance', goalId: s.goalId, goalTitle: name(s.goalId), stage: after.stage });
      else if (ev.type === 'loop.verify') emitAssistant({ type: 'loop.verify', goalId: s.goalId, goalTitle: name(s.goalId), passed: !!ev.passed });
      else emitAssistant({ type: 'loop.close', goalId: s.goalId, goalTitle: name(s.goalId) });
      appendAudit(userId, `整体业务：「${name(s.goalId)}」${ev.type === 'loop.close' ? '已关闭' : ev.type === 'loop.verify' ? (ev.passed ? '验证有效' : '验证无效') : '推进到下一阶段'}`, s.goalId);
    }
    commit(r.store);
    setConfirm(null);
  }

  let body: ReactNode = <div className="text-sm text-muted-foreground p-6 border border-dashed rounded-xl">在左侧勾选一个业务，开始闭环跟踪。</div>;
  if (current) {
    const s = current; const info = nextInfo(s); const days = daysInStage(s); const m = s.metric;
    body = (
      <div className="bg-card border border-border rounded-xl p-4 space-y-3" data-testid="loop-detail">
        <div className="flex items-start justify-between gap-2">
          <div><div className="text-base font-semibold">{name(s.goalId)}</div><div className="text-xs text-muted-foreground">当前阶段已停留 {days} 天{s.rounds ? ` · 第 ${s.rounds + 1} 轮闭环` : ''}</div></div>
          <div className="flex gap-2">{s.stage !== 'done' && <Btn primary onClick={() => advance(s)} testId="loop-advance">{s.stage === 'close' && confirm?.id === s.goalId && confirm.kind === 'close' ? '确认关闭业务' : info.label}</Btn>}<Btn onClick={() => { if (!(confirm && confirm.id === s.goalId && confirm.kind === 'cancel')) { setConfirm({ id: s.goalId, kind: 'cancel' }); notify('取消跟踪会删除这个业务的闭环记录，请再点一次确认'); return; } commit(stopLoop(store, s.goalId)); appendAudit(userId, `整体业务：「${name(s.goalId)}」取消闭环跟踪`, s.goalId); setConfirm(null); notify(`已取消跟踪「${name(s.goalId)}」`); }}>{confirm && confirm.id === s.goalId && confirm.kind === 'cancel' ? '确认取消跟踪' : '取消跟踪'}</Btn></div>
        </div>
        <StageBar s={s} />
        {!info.ok && info.why.length > 0 && s.stage !== 'done' && <div className="text-xs" style={{ color: '#b45309' }}>待满足：{info.why.join('；')}</div>}
        {!m && <MetricForm onSave={x => commit(setMetric(store, s.goalId, x))} />}
        {m && (
          <div className="text-xs space-y-2">
            <div>有效性度量：<b>{m.name}</b>，目标 {m.dir === 'down' ? '≤' : '≥'} {m.target} {m.unit}，需连续 {m.sustain} 个周期达标（当前已连续 {sustained(s)} 个）</div>
            {s.readings.length > 0 && (
              <div className="flex items-end gap-1 h-16">{s.readings.slice(-10).map(r => { const max = Math.max(...s.readings.map(x => x.value), m.target); const ok = m.dir === 'down' ? r.value <= m.target : r.value >= m.target; return <div key={r.date} className="flex-1 rounded-t" title={`${r.date}：${r.value}`} style={{ height: `${Math.max(8, Math.round(r.value / max * 100))}%`, background: ok ? '#047857' : '#b91c1c' }} />; })}</div>
            )}
            <div className="flex items-center gap-2 flex-wrap">最近值：<b>{latestReading(s) ?? '—'}</b>
              <input className="border border-border rounded-md px-2 py-1 w-24" placeholder="本周数值" value={reading} onChange={e => setReading(e.target.value)} aria-label="本周数值" />
              <Btn onClick={() => { const v = Number(reading); if (!Number.isFinite(v) || reading.trim() === '') { notify('请输入数字'); return; } commit(addReading(store, s.goalId, v)); setReading(''); }}>录入本周数据</Btn>
            </div>
            {s.verifications.length > 0 && <div className="text-muted-foreground">验证记录：{s.verifications.map(v => `${v.date} ${v.passed ? '有效' : '无效'}（${v.text}）`).join('；')}</div>}
          </div>
        )}
        {s.stage === 'improve' && (
          <div className="text-xs space-y-1">
            <div className="font-semibold">改进措施</div>
            {s.improvements.map((x, i) => (
              <div key={i} className="flex items-center gap-2"><span className="flex-1">{x.what}</span>
                <select className="border border-border rounded-md px-1" value={x.status} onChange={e => commit(setImprovements(store, s.goalId, s.improvements.map((y, j) => j === i ? { ...y, status: e.target.value as typeof y.status } : y)))} aria-label={`${x.what} 的状态`}><option>未开始</option><option>进行中</option><option>已完成</option></select>
              </div>
            ))}
            <div className="flex gap-2"><input className="flex-1 border border-border rounded-md px-2 py-1" placeholder="添加一项改进措施" value={improveText} onChange={e => setImproveText(e.target.value)} /><Btn onClick={() => { if (!improveText.trim()) return; commit(setImprovements(store, s.goalId, [...s.improvements, { what: improveText.trim(), status: '未开始' }])); setImproveText(''); }}>添加</Btn></div>
            {days > 30 && <a href="#/agents" className="inline-block text-primary">改进已停滞 {days} 天，去 Agent 协作里请团队 Agent 协调</a>}
          </div>
        )}
        {s.stage === 'close' && (
          <div className="text-xs space-y-1">
            <div className="font-semibold">闭环条件</div>
            {closureGates(s).map(g => <div key={g.t} className="flex items-center gap-2"><span style={{ color: g.ok ? '#047857' : '#94a3b8' }}>{g.ok ? '✓' : '○'}</span><span className="flex-1">{g.t}</span></div>)}
            <div className="flex gap-3 pt-1 flex-wrap">
              <label className="flex items-center gap-1"><input type="checkbox" checked={s.standardized} onChange={e => commit(setFlags(store, s.goalId, { standardized: e.target.checked }))} />有效做法已写入规范或模板</label>
              <label className="flex items-center gap-1"><input type="checkbox" checked={s.ownerOk} onChange={e => commit(setFlags(store, s.goalId, { ownerOk: e.target.checked }))} />负责人确认</label>
            </div>
          </div>
        )}
        {s.stage === 'done' && <div className="text-xs" style={{ color: '#047857' }}>这个业务已关闭，复盘已归档。</div>}
        <div className="text-xs"><div className="font-semibold mb-1">闭环记录</div>{s.history.slice(0, 6).map((h, i) => <div key={i} className="text-muted-foreground">{h.at.slice(0, 10)} · {h.who === 'user' ? '本人' : h.who === 'agent' ? 'Agent' : '系统'}：{h.text}</div>)}</div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col animate-fade-in" data-testid="biz-page">
      <div className="flex-shrink-0 px-4 md:px-6 pt-4 md:pt-6 pb-2"><h1 className="text-xl font-bold">整体业务</h1><div className="text-xs text-muted-foreground mt-0.5">把重点业务纳入闭环跟踪：每个业务沿六个阶段前进，阶段能否前进由条件决定。已跟踪 {trackedIds.length} 个业务。</div></div>
      <div className="flex-1 overflow-y-auto px-4 md:px-6 pb-6 grid grid-cols-1 md:grid-cols-[280px_1fr] gap-4 items-start">
        <div className="space-y-2">
          <div className="text-xs font-semibold text-muted-foreground px-1">全部业务（点击勾选要跟踪的业务）</div>
          {goals.map(g => { const t = store[g.id]; return (
            <button key={g.id} onClick={() => toggle(g)} className="w-full text-left border rounded-xl p-3 flex items-start gap-2" style={{ borderColor: currentId === g.id ? '#1e40af' : undefined, boxShadow: currentId === g.id ? '0 0 0 3px #e8eefc' : undefined }} data-testid={`biz-item-${g.id}`}>
              <input type="checkbox" checked={!!t} readOnly className="mt-1" aria-label={`跟踪 ${g.title}`} />
              <div className="flex-1 min-w-0"><div className="text-sm font-medium truncate">{g.title}</div>
                <div className="text-xs text-muted-foreground">{t ? `${t.stage === 'done' ? '已关闭' : LOOP_STAGES.find(x => x.k === t.stage)?.n}${t.stage === 'improve' && daysInStage(t) > 30 ? ` · 停滞 ${daysInStage(t)} 天` : ''}` : `进度 ${g.progress}% · 未跟踪`}</div>
              </div>
            </button>); })}
          {goals.length === 0 && <div className="text-xs text-muted-foreground">没有可跟踪的业务。</div>}
        </div>
        <div>{body}</div>
      </div>
    </div>
  );
}
